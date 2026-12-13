// Opt-in evidence collection. Run npm run build first, then node tests/acceptance.mjs.
import { service } from './service.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import ExcelJS from 'exceljs'
import { isDeepStrictEqual as equal } from 'node:util'

mkdirSync('work', { recursive: true })
const dir = mkdtempSync(resolve('work', 'acceptance-'))
const results = {}
async function inspect(path, run) {
  const cleanup = []
  try {
    const s = await service({ after: (f) => cleanup.push(f) }, { quick: true, path: resolve(dir, path) })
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
await inspect('time.sqlite', async (s, db, req, tenants) => {
  const stamp = '2026-01-10T13:30:00Z'
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const times = (results.A5 = { stamp, chrome: browser.version(), cases: [] })
    for (const t of tenants) {
      const day = t.id === 1 ? '2026-01-11' : '2026-01-10'
      db.prepare('UPDATE certificates SET createdAt=?,issuedOn=? WHERE tenantId=?').run(stamp, day, t.id)
      const c = (await req(t.id - 1, 'certificates')).data.items[0]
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
        await link.click()
        const drawer = page.locator('.ant-drawer-body:visible')
        await drawer.getByText('实际颁发时间').waitFor()
        const text = await drawer.innerText()
        times.cases.push({
          zone: t.zone,
          timezoneId,
          list: row,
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
})
execFileSync(process.execPath, [resolve('build/load.js'), 'East'], { cwd: dir, windowsHide: true })
await inspect('data/load-east.sqlite', async (s, db, req) => {
  const query = 'q=Learner&sort=studentName&order=asc'
  const expected = db
    .prepare(
      "SELECT id,studentName FROM certificates WHERE tenantId=1 AND studentName LIKE '%Learner%' ORDER BY studentName COLLATE NOCASE ASC,number DESC",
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
  async function download(route) {
    const r = await req(0, route + '?' + query)
    a.exports.push({ route, status: r.status, type: r.type, ms: r.ms })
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
  await Promise.all([download('certificates/export.csv'), list(1)])
  await download('certificates/export.csv')
  await download('certificates/export')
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
