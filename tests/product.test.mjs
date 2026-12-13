import test from 'node:test'
import assert from 'node:assert/strict'
import { service } from './service.mjs'
import Excel from 'exceljs'
import { DateTime } from 'luxon'
import { writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
const today = DateTime.now().setZone('Australia/Sydney').toISODate()
const issue = { issuedOn: today, expiresOn: '' }
const tenantB = { tenant: 'b' }

test('机构隔离、Excel 导入导出及国际号码', async (t) => {
  const { api } = await service(t)
  assert.equal((await api('tenants')).length, 2)
  assert.equal((await api('students')).length, 0)
  const wb = new Excel.Workbook()
  await wb.xlsx.load(await api('students/template'))
  const sheet = wb.worksheets[0]
  sheet.spliceRows(2, sheet.rowCount)
  sheet.addRows([
    ['周晴', 'Jane', '', '0012345'],
    ['', 'Empty'],
    ['周晴', 'June', '', '+44 20 123456'],
  ])
  const rows = await api('students/preview', {
    file: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'),
  })
  assert.equal(rows.length, 3)
  assert.ok(rows[1].error)
  const result = await api('students/import', { rows })
  assert.equal(result.filter((x) => !x.error).length, 2)
  const people = await api('students')
  assert.equal(people.length, 2)
  assert.notEqual(people[0].code, people[1].code)
  assert.deepEqual(await api('students', null, tenantB), [])
  const out = new Excel.Workbook()
  await out.xlsx.load(await api('students/export?ids=' + people.map((s) => s.id)))
  assert.ok(JSON.stringify(out.worksheets[0].getSheetValues()).includes('0012345'))
  await api(
    'settings',
    { zone: 'Asia/Shanghai', userZone: 'Asia/Kathmandu', signature: '新学堂', name: '新学堂', logo: '' },
    { method: 'PATCH' },
  )
  assert.equal((await api('tenants'))[0].userZone, 'Asia/Kathmandu')
})

test('单人颁发、PNG 快照、吊销重发、复训与状态', async (t) => {
  const { api } = await service(t)
  const s = await api('students', { name: '陈嘉 Chen Jia' })
  const c = await api('courses', { name: '国际项目管理和跨文化沟通技巧', status: 'draft' })
  const selection = { studentIds: [s.id], courseIds: [c.id] }
  assert.equal((await api('enrollments', selection))[0].ok, false)
  await api('courses/' + c.id, { status: 'published' }, { method: 'PATCH' })
  const both = await Promise.all([api('enrollments', selection), api('enrollments', selection)])
  assert.equal(both.flat().filter((x) => x.ok).length, 1)
  const enrollmentId = (await api('enrollments'))[0].id
  const body = { ...issue, enrollmentId, requestId: randomUUID() }
  await api('certificates', body, { reject: true })
  await api('enrollments/complete', { ids: [enrollmentId], completedOn: today })
  const preview = await api('certificates/preview', body)
  assert.equal(preview.toString('ascii', 1, 4), 'PNG')
  const cert = await api('certificates', body)
  const path = 'certificates/' + cert.id
  const png = await api(path + '/png')
  assert.deepEqual(png, preview, '预览与成品应一致')
  await writeFile('work/sample.png', png)
  await api(path + '/png', null, { ...tenantB, reject: true })
  await api('students/' + s.id, { name: '陈嘉欣' }, { method: 'PATCH' })
  assert.ok(png.equals(await api(path + '/png')))
  assert.equal(
    (
      await api(
        'certificates?q=' + encodeURIComponent('陈嘉') + '&operator=' + encodeURIComponent('alice@east.test'),
      )
    ).total,
    1,
  )
  assert.equal((await api('certificates', null, tenantB)).total, 0)
  await api(path + '/revoke', { reason: '姓名变更' })
  assert.equal((await api(path)).logs.length, 2)
  await api(path + '/png', null, { reject: true })
  const next = await api('certificates', { ...body, requestId: randomUUID() })
  assert.notEqual(next.number, cert.number)
  assert.ok((await api('enrollments', selection))[0].ok)
  assert.equal((await api('enrollments')).length, 2)
})
test('批次去重、部分完成后重启、跨租户、排序分页与 ZIP', async (t) => {
  const svc = await service(t),
    { api, poll } = svc
  const c = await api('courses', { name: '基础课程', status: 'published' })
  const rows = Array.from({ length: 24 }, (_, i) => ({ row: i + 2, name: '学员' + (i + 1) }))
  await api('students/import', { rows })
  const studentIds = (await api('students')).map((s) => s.id)
  assert.equal(studentIds.length, 24)
  await api('enrollments', { studentIds, courseIds: [c.id] })
  const ids = (await api('enrollments')).map((e) => e.id).slice(0, 22)
  await api('enrollments/complete', { ids, completedOn: today })
  const batch = { courseId: c.id, ...issue, requestId: randomUUID() }
  const pre = await api('batches/preview', batch)
  assert.equal(pre.filter((x) => x.status === 'pending').length, 22)
  const [a, b] = await Promise.all([api('batches', batch), api('batches', batch)])
  assert.equal(a.id, b.id)
  const partial = await poll(a.id, (b) => b.issued > 0)
  assert.ok(!partial.done, '中断前仍有待处理项')
  await svc.stop()
  await svc.start()
  assert.deepEqual(await api('batches', null, tenantB), [])
  const final = await poll(a.id)
  assert.deepEqual([final.total, final.issued, final.skipped, final.failed], [24, 22, 2, 0])
  assert.equal(new Set(final.items.map((i) => i.studentId)).size, 24)
  const list = await api('certificates?sort=number&order=asc&pageSize=20&page=1')
  const last = await api('certificates?sort=number&order=asc&pageSize=20&page=2')
  assert.equal(last.items.length, 2)
  assert.equal(list.total, 22)
  assert.ok(list.items.at(-1).number < last.items[0].number)
  const one = list.items[0]
  assert.equal((await api('certificates/' + one.id)).logs.length, 1)
  await api('certificates/' + one.id + '/revoke', { reason: '信息更正' })
  assert.equal((await api('batches/' + a.id)).downloadable, 21)
  const archive = await api('batches/' + a.id + '/zip')
  assert.equal(archive.toString('ascii', 0, 2), 'PK')
  assert.equal(archive.readUInt16LE(archive.length - 12), 21)
  assert.ok(!archive.includes(one.number + '.png'))
  const after = await api('batches/preview', batch)
  assert.equal(after.filter((x) => x.status === 'pending').length, 0)
})
test('批次失败后只重试已修正的学员，保留原结果', async (t) => {
  const { api, poll } = await service(t)
  const course = await api('courses', { name: '视觉设计', status: 'published' })
  const a = await api('students', { name: 'W'.repeat(180) })
  const b = await api('students', { name: '任小满' })
  await api('enrollments', { studentIds: [a.id, b.id], courseIds: [course.id] })
  await api('enrollments/complete', { ids: (await api('enrollments')).map((e) => e.id), completedOn: today })
  const task = await api('batches', { courseId: course.id, ...issue, requestId: randomUUID() })
  const original = await poll(task.id)
  assert.equal(original.failed, 1)
  assert.equal(original.issued, 1)
  await api('students/' + a.id, { name: '王行' }, { method: 'PATCH' })
  const retry = await api('batches/' + task.id + '/retry', { requestId: randomUUID() })
  const result = await poll(retry.id)
  assert.equal(result.issued, 1)
  assert.equal(result.total, 1)
  assert.equal(result.items[0].studentName, '王行')
  assert.equal((await api('batches/' + task.id)).failed, 1)
  assert.equal((await api('certificates')).total, 2)
})

test('批次请求跨重启重放，拒绝同键更换课程、日期、负载或操作', async (t) => {
  const svc = await service(t, { quick: true })
  const { api, poll } = svc
  const courseId = (await api('courses'))[0].id
  const requestId = randomUUID()
  const body = { courseId, requestId }
  const first = await api('batches', body)
  const original = await poll(first.id)
  await svc.stop()
  await svc.start()
  assert.deepEqual(await api('batches', { requestId, courseId }), first)
  for (const [route, payload] of [
    ['batches', { ...body, courseId: 99 }],
    ['batches', { ...body, expiresOn: '2099-12-31' }],
    ['batches', { ...body, issuedOn: original.issuedOn }],
    ['batches', { ...body, studentIds: [1] }],
    ['batches/' + first.id + '/retry', { requestId }],
  ]) {
    await assert.rejects(api(route, payload), / 409 /)
  }
  assert.deepEqual(await api('batches/' + first.id), original)
  assert.equal((await api('batches')).length, 1)
})
