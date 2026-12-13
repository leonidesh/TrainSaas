import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { service } from './service.mjs'
test('Chrome 管理员操作全流程', async (t) => {
  const { api, url } = await service(t)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1440, height: 920 }, locale: 'zh-CN' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5500)
  const btn = (name, root = p) => root.locator('button:visible').filter({ hasText: name }).first()
  const modal = p.locator('.ant-modal:visible').last()
  const shot = async (name) => {
    await p.waitForTimeout(400)
    await p.screenshot({ path: 'work/' + name + '.png' })
  }
  try {
    await p.goto(url)
    await p.getByText('暂无学员', { exact: true }).first().waitFor()
    await shot('home')
    await btn('新增学员').click()
    await p.getByPlaceholder('请输入学员姓名').fill('林晓')
    await modal.locator('.ant-btn-primary').click()
    await p.getByText('林晓', { exact: true }).first().waitFor()
    await btn('课程管理').click()
    await btn('新增课程').click()
    await p.getByPlaceholder('请输入课程名称').fill('商务英语')
    await modal.getByText('已发布').click()
    await modal.locator('.ant-btn-primary').click()
    await p.getByText('商务英语', { exact: true }).first().waitFor()
    await btn('选课管理').click()
    await btn('新增选课').click()
    for (const index of [0, 1]) {
      await modal.locator('.ant-select').nth(index).click()
      await p.keyboard.press('Enter')
      await modal.locator('.ant-modal-title').click()
      await p.waitForTimeout(300)
    }
    for (const action of ['确认选课', '确认结业']) {
      if (action === '确认结业') await btn(action).click()
      await btn(action, modal).click()
      await modal.getByText('操作结果').waitFor()
      await modal.locator('.ant-btn-primary').click()
      await modal.waitFor({ state: 'hidden' })
    }
    await btn('颁发证书').click()
    await btn('预览证书', modal).click()
    await modal.locator('img').first().waitFor()
    await shot('preview')
    await btn('确认颁发', modal).click()
    await modal.getByText('颁发成功').waitFor()
    await modal.locator('.ant-modal-close').click()
    await btn('证书管理').click()
    await p.getByText('林晓', { exact: true }).first().waitFor()
    await shot('list')
    await p.locator('td .ant-btn-link').first().click()
    await btn('吊销证书').click()
    await p.getByPlaceholder('请填写吊销原因').fill('测试')
    await btn('确认吊销').click()
    await p.locator('.ant-drawer-body').getByText('已吊销', { exact: true }).first().waitFor()
    await p.locator('.ant-drawer-close').first().click()
    const [s] = await api('students')
    const [c] = await api('courses')
    await api('enrollments', { studentIds: [s.id], courseIds: [c.id] })
    const e = (await api('enrollments')).find((x) => x.status === 'enrolled')
    await api('enrollments/complete', { ids: [e.id], completedOn: '2026-01-01' })
    await btn('批量颁发').click()
    await modal.locator('.ant-select').first().click()
    await p.keyboard.press('Enter')
    await modal.getByRole('button', { name: /确认颁发.*1/ }).click()
    const zip = modal.getByRole('button', { name: /下载 ZIP/ })
    await zip.waitFor()
    await shot('batch')
    const [download] = await Promise.all([p.waitForEvent('download'), zip.click()])
    assert.match(download.suggestedFilename(), /zip$/)
    await modal.locator('.ant-modal-close').click()
    const account = p.locator('#bar').getByRole('button', { name: /切换管理员.*alice@east\.test/ })
    await account.click()
    await p.getByRole('menuitem', { name: /bob@west\.test/ }).click()
    await p.locator('#bar').getByText('bob@west.test').waitFor()
    await p.getByText('暂无学员', { exact: true }).first().waitFor()
    assert.deepEqual(errors, [])
  } catch (e) {
    console.log(errors, (await p.locator('body').innerText()).slice(-450))
    await shot('problem')
    throw e
  }
})

test('证书列表：加载、空数据、第二页查询出错与保留条件重试', async (t) => {
  const { url } = await service(t)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 850 } })
  p.setDefaultTimeout(6000)
  let fail = true
  const requests = []
  await p.route('**/api/certificates?*', async (route) => {
    const url = new URL(route.request().url()),
      query = url.searchParams
    if (!query.has('q')) {
      await new Promise((r) => setTimeout(r, 500))
      return route.continue()
    }
    if (query.get('page') === '2') {
      requests.push(url.search)
      if (fail) {
        fail = false
        return route.fulfill({ status: 503, json: { message: '本次查询失败' } })
      }
    }
    const number = query.get('page') === '2' ? 'C1-21' : 'C1-01'
    return route.fulfill({
      json: {
        items: [
          {
            id: 1,
            number,
            studentName: '学员',
            courseName: '课程',
            issuedOn: '2026-01-01',
            status: 'valid',
            operator: 'alice@east.test',
          },
        ],
        total: 21,
      },
    })
  })
  await p.goto(url)
  await p.locator('nav button').filter({ hasText: '证书管理' }).click()
  await p.getByText('正在加载证书…').waitFor()
  await p.getByText('暂无证书', { exact: true }).waitFor()
  await p.getByPlaceholder('输入学员姓名或证书编号').fill('学员')
  await p.locator('.ant-pagination-item-2').click()
  await p.getByText('证书加载失败').waitFor()
  await p.locator('.blank button').click()
  await p.getByText('C1-21').waitFor()
  assert.equal(requests.length, 2)
  assert.equal(requests[0], requests[1])
  assert.equal(new URLSearchParams(requests[1]).get('q'), '学员')
})

test('右上角账号下拉菜单切换后，证书请求跟随当前身份', async (t) => {
  const { url, api } = await service(t, { quick: true })
  const tenants = await api('tenants')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 1366, height: 820 } })
  p.setDefaultTimeout(6000)
  await p.goto(url)
  await p.getByText('Alex Lee', { exact: true }).first().waitFor()
  assert.equal(await p.locator('.switcher').count(), 0)
  for (const tenant of tenants) {
    if (tenant.id === 2) {
      await p.locator('#bar .admin-trigger').click()
      await p.getByRole('menuitem', { name: /bob@west/ }).waitFor()
      await p.screenshot({ path: 'work/admin-menu.png' })
      await p.getByRole('menuitem', { name: /bob@west/ }).click()
      await p.locator('#bar').getByText(tenant.admin).waitFor()
    }
    const query = p.waitForRequest((r) => r.url().includes('/api/certificates?'))
    await p.locator('nav button').filter({ hasText: '证书管理' }).click()
    const request = await query
    assert.ok(request.headers().authorization === 'Bearer ' + tenant.token, '凭据应匹配所选管理员')
    await p.locator('tbody').getByText(tenant.admin, { exact: true }).first().waitFor()
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await p.locator('#bar .admin-trigger').click()
  await p.getByRole('menuitem', { name: /alice@east/ }).click()
  await p.getByRole('button', { name: /切换管理员.*alice/ }).waitFor()
})
