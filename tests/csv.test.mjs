import test from 'node:test'
import assert from 'node:assert/strict'
import { parseString } from '@fast-csv/parse'
import { service } from './service.mjs'

test('证书 CSV 隔离、筛选、分页与机构日期，涵盖悉尼夏令时', async (t) => {
  const { api } = await service(t, { quick: true, fixedClock: true })
  const east = (await api('certificates')).items[0]
  for (const [tenant, date, time] of [
    ['a', '2026-01-11', '00:30'],
    ['b', '2026-01-10', '21:30'],
  ]) {
    const get = (route) => api(route, null, { tenant })
    const c = (await get('certificates')).items[0]
    assert.equal(c.issuedOn, date)
    assert.equal(c.createdAt, '2026-01-10T13:30:00.000Z')
    const csv = async (query) => {
      const file = await get('certificates/export.csv?' + query)
      assert.equal(file[0], 239)
      const rows = []
      for await (const r of parseString(file.toString(), { headers: true })) rows.push(r)
      return rows
    }
    const rows = await csv('tenantId=1&page=22&pageSize=1&q=Jamie&status=valid&from=' + date + '&to=' + date)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].证书编号, c.number)
    assert.equal(rows[0].颁发日期, date)
    assert.equal(rows[0].实际颁发时间, date + ' ' + time)
    assert.equal(rows[0].操作者, c.operator)
    assert.deepEqual(await csv('status=revoked'), [])
    if (tenant === 'b') {
      assert.deepEqual(await csv('courseId=' + east.courseId), [])
      assert.deepEqual(await csv('q=' + east.number), [])
    }
  }
})
