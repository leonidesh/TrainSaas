import test from 'node:test'
import assert from 'node:assert/strict'
import { service } from './service.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

test('East 和 West 初始样例、同名隔离与重复启动', async (t) => {
  const { api, start, stop } = await service(t, { quick: true })
  const tenants = await api('tenants')
  assert.deepEqual(
    tenants.map((x) => [x.name, x.admin, x.zone]),
    [
      ['East', 'alice@east.test', 'Australia/Sydney'],
      ['West', 'bob@west.test', 'Australia/Perth'],
    ],
  )
  assert.notEqual(tenants[0].token, tenants[1].token)
  for (const tenant of ['a', 'b']) {
    const opt = { tenant }
    const list = await api('enrollments', null, opt)
    assert.equal(list.length, 3)
    assert.ok(list.every((r) => r.courseName === 'Safety 101'))
    assert.deepEqual(
      list.map((r) => [r.studentName, r.status, r.certificateStatus]),
      [
        ['Alex Lee', 'completed', ''],
        ['Sam Taylor', 'enrolled', ''],
        ['Jamie Chen', 'completed', 'valid'],
      ],
    )
    const [c] = (await api('certificates', null, opt)).items
    assert.equal(c.operator, tenants[tenant === 'a' ? 0 : 1].admin)
    assert.equal((await api('certificates/' + c.id + '/png', null, opt)).toString('ascii', 1, 4), 'PNG')
    await api('certificates/' + c.id, null, { tenant: tenant === 'a' ? 'b' : 'a', reject: true })
    const roster = await api('batches/preview', { courseId: c.courseId }, opt)
    assert.equal(roster.filter((x) => x.status === 'pending').length, 1)
  }
  const [alex] = await api('enrollments')
  await api('certificates', { enrollmentId: alex.id, requestId: crypto.randomUUID() })
  await stop()
  await start()
  assert.equal((await api('certificates')).total, 2)
  assert.equal((await api('certificates', null, { tenant: 'b' })).total, 1)
  assert.equal((await api('enrollments')).length, 3)
})

test('West 10 万证书压测库不修改快速启动文件，分页、原图和审计日志可用', async (t) => {
  mkdirSync('work', { recursive: true })
  const cwd = mkdtempSync(resolve('work', 'isolated-'))
  const quick = resolve(cwd, 'data/train.sqlite')
  mkdirSync(resolve(cwd, 'data'))
  writeFileSync(quick, 'DO NOT TOUCH')
  const script = resolve('build/load.js')
  const run = () =>
    execFileSync(process.execPath, [script, 'West'], {
      cwd,
      env: { ...process.env, DB_PATH: quick },
      windowsHide: true,
    })
  run()
  run()
  assert.equal(readFileSync(quick, 'utf8'), 'DO NOT TOUCH')
  const { api } = await service(t, { quick: true, path: resolve(cwd, 'data/load-west.sqlite') })
  const west = { tenant: 'b' }
  assert.equal((await api('certificates')).total, 1)
  const last = await api('certificates?page=5000&pageSize=20', null, west)
  assert.equal(last.total, 100000)
  assert.equal(last.items.length, 20)
  const c = last.items[0]
  assert.equal(c.operator, 'bob@west.test')
  assert.equal((await api('certificates/' + c.id, null, west)).logs.length, 1)
  assert.equal((await api('certificates/' + c.id + '/png', null, west)).toString('ascii', 1, 4), 'PNG')
  assert.equal((await api('certificates?q=' + c.number)).total, 0)
  assert.equal((await api('certificates?q=' + c.number, null, west)).total, 1)
})
