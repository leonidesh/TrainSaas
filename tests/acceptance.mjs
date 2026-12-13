// Opt-in evidence collection. Run npm run build first, then node tests/acceptance.mjs.
import { service } from './service.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import ExcelJS from 'exceljs'
import { isDeepStrictEqual as equal } from 'node:util'
import { parseString } from '@fast-csv/parse'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

async function csvRows(file) {
  const rows = []
  for await (const row of parseString(file.toString(), { headers: true })) rows.push(row)
  return rows
}

mkdirSync('work', { recursive: true })
const dir = mkdtempSync(resolve('work', 'acceptance-'))
const results = {}
async function inspect(path, run, fixedClock = false) {
  const cleanup = []
  try {
    const s = await service(
      { after: (f) => cleanup.push(f) },
      { quick: true, path: resolve(dir, path), fixedClock },
    )
    const db = new DatabaseSync(s.db)
    cleanup.push(() => db.close())
    const tenants = await s.api('tenants')
    async function request(index, route, body) {
      const start = performance.now()
      const res = await fetch(s.url + '/api/' + route, {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + tenants[index].token,
          ...(body && { 'content-type': 'application/json' }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(61000),
      })
      const type = res.headers.get('content-type')
      const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer())
      return { status: res.status, type, data, ms: Math.round(performance.now() - start) }
    }
    await run(s, db, request, tenants)
  } finally {
    for (const f of cleanup.reverse()) await f()
    writeFileSync(resolve(dir, 'evidence.json'), JSON.stringify(results, null, 2))
  }
}
console.log(dir)
await inspect('quick.sqlite', async (s, db, req, tenants) => {
  const { api } = s
  const east = (await api('certificates')).items[0]
  const { courseId, studentId } = east
  const bob = (route, body) => req(1, route, body)
  const counts = () =>
    Object.fromEntries(
      ['certificates', 'cert_logs', 'cert_batches', 'cert_items'].map((k) => [
        k,
        db.prepare('SELECT count(*) n FROM ' + k).get().n,
      ]),
    )
  const detail = 'certificates/' + east.id
  const cross = await bob(detail)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await bob('students/export?ids=' + studentId)).data)
  const a = (results.A1 = {
    before: counts(),
    list: (await bob('certificates?tenantId=1')).data.items.map((x) => x.tenantId),
    filtered: (await bob('certificates?courseId=' + courseId)).data.total,
    detail: cross.status,
    sameAsMissing: equal(cross.data, (await bob('certificates/9999999')).data),
    png: (await bob(detail + '/png')).status,
    courseExport: (await bob('courses/' + courseId + '/export')).status,
    studentRows: wb.worksheets[0].rowCount - 1,
    preview: (await bob('batches/preview', { courseId })).status,
    submit: (await bob('batches', { courseId, requestId: crypto.randomUUID() })).status,
    after: counts(),
  })
  const body = { courseId, requestId: crypto.randomUUID() }
  const west = (await bob('certificates')).data.items[0]
  const exported = await csvRows((await bob('certificates/export.csv?tenantId=1')).data)
  a.csvWestOnly = equal(
    exported.map((r) => r.证书编号),
    [west.number],
  )
  a.csvEastRows = (await csvRows((await bob('certificates/export.csv?courseId=' + courseId)).data)).length
  const send = () => api('batches', body)
  const calls = await Promise.all(Array.from({ length: 10 }, send))
  const id = calls[0].id
  const batch = await s.poll(id)
  calls.push(await send(), await send())
  const read = () => api('batches/' + id)
  const responses = await Promise.all(calls.map((x) => api('batches/' + x.id)))
  results.A2 = {
    ids: calls.map((x) => x.id),
    same: responses.every((x) => equal(x, batch)),
    after: counts(),
    audit: db
      .prepare(
        "SELECT c.studentId,count(l.id) logs FROM certificates c LEFT JOIN cert_logs l ON l.certificateId=c.id AND l.action='颁发' WHERE c.batchId=? GROUP BY c.id",
      )
      .all(id),
  }
  results.A4 = batch.items.map(({ studentName, status, reason }) => ({ studentName, status, reason }))
  a.zip = (await bob('batches/' + id + '/zip')).status
  a.batch = (await bob('batches/' + id)).status
  const course = await api('courses', { name: 'Second', status: 'published' })
  await api('enrollments', { studentIds: [studentId], courseIds: [course.id] })
  const e = db.prepare('SELECT id FROM enrollments WHERE courseId=?').get(course.id)
  await api('enrollments/complete', { ids: [e.id] })
  const misuse = []
  for (const change of [{ courseId: course.id }, { expiresOn: '2099-12-31' }]) {
    const r = await req(0, 'batches', { ...body, ...change })
    misuse.push({ change, status: r.status, id: r.data.id })
  }
  results.A3 = { misuse, unchanged: equal(batch, await read()), after: counts() }
  const revoke = () => req(0, detail + '/revoke', { reason: '验收' })
  const state = async () => {
    const c = await api(detail)
    return { status: c.status, logs: c.logs.filter((x) => x.action === '吊销').length }
  }
  results.A7 = [await state(), (await revoke()).status, await state(), (await revoke()).status, await state()]
  console.log(JSON.stringify(results))
})
await inspect(
  'time.sqlite',
  async (s, db, req, tenants) => {
    const stamp = '2026-01-10T13:30:00Z'
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
      const times = (results.A5 = { stamp, chrome: browser.version(), cases: [] })
      for (const t of tenants) {
        const day = t.id === 1 ? '2026-01-11' : '2026-01-10'
        const c = (await req(t.id - 1, 'certificates')).data.items[0]
        assert.equal(Date.parse(c.createdAt), Date.parse(stamp))
        assert.equal(c.issuedOn, day)
        for (const timezoneId of ['UTC', t.zone]) {
          const page = await browser.newPage({
            timezoneId,
            locale: 'zh-CN',
            viewport: { width: 1440, height: 900 },
          })
          page.setDefaultTimeout(6000)
          await page.addInitScript((id) => localStorage.setItem('train-tenant', String(id)), t.id)
          await page.goto(s.url)
          await page.locator('nav button').filter({ hasText: '证书管理' }).click()
          const link = page.getByText(c.number, { exact: true }).first()
          const row = await link.locator('xpath=ancestor::tr').innerText()
          const download = page.waitForEvent('download')
          await page.getByRole('button', { name: '导出 CSV' }).click()
          const file = await download
          const [entry] = await csvRows(readFileSync(await file.path()))
          assert.equal(entry.证书编号, c.number)
          await link.click()
          const drawer = page.locator('.ant-drawer-body:visible')
          await drawer.getByText('实际颁发时间').waitFor()
          const text = await drawer.innerText()
          times.cases.push({
            zone: t.zone,
            timezoneId,
            list: row,
            csvDay: entry.颁发日期,
            csvTime: entry.实际颁发时间,
            detail: text.match(/实际颁发时间\s*([0-9: -]+)/)?.[1] || text.slice(0, 300),
          })
          await page.screenshot({ path: resolve(dir, t.id + '-' + timezoneId.replace('/', '-') + '.png') })
          await page.close()
        }
      }
      console.log(times)
    } finally {
      await browser.close()
    }
  },
  true,
)
execFileSync(process.execPath, [resolve('build/load.js'), 'East'], { cwd: dir, windowsHide: true })
await inspect('data/load-east.sqlite', async (s, db, req, tenants) => {
  const query = 'q=Learner&sort=studentName&order=asc'
  const expected = db
    .prepare(
      "SELECT id,number,studentName,issuedOn,operator FROM certificates WHERE tenantId=1 AND studentName LIKE '%Learner%' ORDER BY studentName COLLATE NOCASE ASC,number DESC",
    )
    .all()
  const a = (results.A6 = {
    counts: db.prepare('SELECT tenantId,count(*) n FROM certificates GROUP BY tenantId').all(),
    query,
    matches: expected.length,
    distinct: new Set(expected.map((r) => r.studentName)).size,
    exports: [],
    pages: [],
  })
  async function download(first) {
    const start = performance.now()
    const res = await fetch(s.url + '/api/certificates/export.csv?' + query, {
      headers: { authorization: 'Bearer ' + tenants[0].token },
      signal: AbortSignal.timeout(60000),
    })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^text\/csv/)
    const chunks = []
    let listing
    for await (const part of res.body) {
      chunks.push(part)
      if (first && chunks.length === 1) {
        a.firstByteMs = Math.round(performance.now() - start)
        listing = list(1).then(() => {
          a.listDoneMs = Math.round(performance.now() - start)
        })
      }
    }
    const ms = Math.round(performance.now() - start)
    await listing
    const bytes = Buffer.concat(chunks)
    const rows = await csvRows(bytes)
    const match =
      rows.length === expected.length &&
      rows.every((r, i) => {
        const e = expected[i]
        return (
          r.证书编号 === e.number &&
          r.学员 === e.studentName &&
          r.颁发日期 === e.issuedOn &&
          r.操作者 === e.operator
        )
      })
    a.exports.push({
      status: res.status,
      ms,
      bytes: bytes.length,
      rows: rows.length,
      match,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
  }
  async function list(page) {
    const r = await req(0, 'certificates?' + query + '&pageSize=100&page=' + page)
    a.pages.push({
      page,
      status: r.status,
      ms: r.ms,
      total: r.data.total,
      rows: r.data.items.length,
      match:
        r.data.items.every((x) => x.tenantId === 1) &&
        equal(
          r.data.items.map((x) => x.id),
          expected.slice((page - 1) * 100, page * 100).map((x) => x.id),
        ),
    })
  }
  await download(true)
  await download(false)
  for (const page of [2, 1000, 1, 2, 1000]) await list(page)
  a.dates = []
  for (const order of ['asc', 'desc']) {
    const rows = (await req(0, 'certificates?sort=issuedOn&order=' + order + '&pageSize=100')).data.items
    a.dates.push({
      order,
      day: rows[0].issuedOn,
      match: equal(
        rows.map((r) => r.id),
        db
          .prepare(
            'SELECT id FROM certificates WHERE tenantId=1 ORDER BY issuedOn ' +
              order +
              ',number DESC LIMIT 100',
          )
          .all()
          .map((r) => r.id),
      ),
    })
  }
  console.log(JSON.stringify(a))
})

const { A1, A2, A3, A4, A5, A6, A7 } = results
assert.deepEqual(A1.list, [2])
assert.equal(A1.filtered + A1.studentRows + A1.csvEastRows, 0)
assert.ok(A1.sameAsMissing && A1.csvWestOnly)
for (const key of ['detail', 'png', 'courseExport', 'preview', 'submit', 'zip', 'batch'])
  assert.equal(A1[key], 404, key)
assert.deepEqual(A1.before, A1.after)
assert.equal(A2.ids.length, 12)
assert.equal(new Set(A2.ids).size, 1)
assert.ok(A2.same)
assert.deepEqual(A2.after, { certificates: 3, cert_logs: 3, cert_batches: 1, cert_items: 3 })
assert.deepEqual(
  A2.audit.map((x) => x.logs),
  [1],
)
assert.deepEqual(
  A3.misuse.map((x) => x.status),
  [409, 409],
)
assert.ok(A3.unchanged)
assert.deepEqual(A3.after, A2.after)
assert.deepEqual(Object.fromEntries(A4.map((x) => [x.studentName, [x.status, x.reason]])), {
  'Alex Lee': ['issued', ''],
  'Sam Taylor': ['skipped', '尚未结业'],
  'Jamie Chen': ['skipped', '本次选课已有证书'],
})
assert.equal(A5.cases.length, 4)
for (const c of A5.cases) {
  const time = c.zone === 'Australia/Sydney' ? '2026-01-11 00:30' : '2026-01-10 21:30'
  assert.equal(c.detail, time)
  assert.equal(c.csvTime, time)
  assert.equal(c.csvDay, time.slice(0, 10))
  assert.ok(c.list.includes(c.csvDay))
}
assert.ok(A6.dates.every((d) => d.match))
assert.equal(A6.counts.find((x) => x.tenantId === 1).n, 100000)
assert.equal(A6.matches, 99999)
assert.ok(A6.distinct < A6.matches)
assert.ok(A6.pages.every((p) => p.match && p.status === 200 && p.total === A6.matches))
assert.ok(A6.exports.every((x) => x.match && x.ms < 60000))
assert.equal(A6.exports[0].sha256, A6.exports[1].sha256)
assert.ok(A6.firstByteMs <= A6.listDoneMs && A6.listDoneMs < A6.exports[0].ms)
assert.deepEqual(A7, [
  { status: 'valid', logs: 0 },
  200,
  { status: 'revoked', logs: 1 },
  409,
  { status: 'revoked', logs: 1 },
])
console.log('A1–A7 PASS')
