import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function service(t, { quick = false, path, fixedClock = false } = {}) {
  let child, base
  const db = path || resolve('work', 'test-' + crypto.randomUUID() + '.sqlite')
  async function stop() {
    if (child && child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit')
      child.kill('SIGKILL')
      await exit
    }
  }
  t.after(stop)
  async function start() {
    const preload = fixedClock ? ['--import', './tests/clock.mjs'] : []
    child = spawn(process.execPath, [...preload, 'build/index.js'], {
      windowsHide: true,
      env: { ...process.env, PORT: '0', TRAIN_EMPTY: quick ? '0' : '1', DB_PATH: db },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    base = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(Error('启动超时')), 15000)
      child.stdout.on('data', (d) => {
        const url = String(d).match(/http:\/\/127\.0\.0\.1:\d+/)
        if (url) {
          clearTimeout(timer)
          ok(url[0])
        }
      })
      child.on('exit', () => {
        clearTimeout(timer)
        fail(Error('服务未启动'))
      })
    })
  }
  await start()
  const tenants = await (await fetch(base + '/api/tenants')).json()
  async function api(path, body, options = {}) {
    const res = await fetch(base + '/api/' + path, {
      method: options.method || (body ? 'POST' : 'GET'),
      headers: {
        authorization: 'Bearer ' + tenants[options.tenant === 'b' ? 1 : 0].token,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (options.reject) {
      assert.ok(res.status >= 400 && res.status < 500, path + ' expected refusal: ' + res.status)
      return
    }
    if (!res.ok) throw Error(path + ' ' + res.status + ' ' + (await res.text()).slice(0, 250))
    if (res.headers.get('content-type')?.includes('application/json')) return res.json()
    return Buffer.from(await res.arrayBuffer())
  }
  async function poll(id, check = (b) => b.done) {
    for (let n = 0; n < 300; n++) {
      const b = await api('batches/' + id)
      if (check(b)) return b
      await wait(100)
    }
    throw Error('批次等待超时')
  }
  return {
    api,
    poll,
    stop,
    start,
    db,
    get url() {
      return base
    },
  }
}
