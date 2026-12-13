import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import fastify from 'fastify'
import serveStatic from '@fastify/static'
import { registerCertificates } from './certificates.js'
import { seedQuickStart } from './quickstart.js'
import { initialize } from './schema.js'
import { registerCore } from './routes.js'

const dbPath = process.env.DB_PATH || resolve('data', 'train.sqlite')
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
const db = new DatabaseSync(dbPath)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
initialize(db)

const app = fastify({ bodyLimit: 24 * 1024 * 1024 })
app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
  const status = err.statusCode || 500
  if (status >= 500) console.error(err)
  const message =
    status === 413 ? '上传的文件过大，请分批上传' : status >= 500 ? '操作未完成，请重试' : err.message
  return reply.code(status).send({ message })
})

registerCore(app, db)
const store = registerCertificates(app, db)
if (process.env.TRAIN_EMPTY !== '1') await seedQuickStart(store)
const dist = resolve('dist')
if (existsSync(dist)) await app.register(serveStatic, { root: dist })
app.setNotFoundHandler((req, reply) => {
  if (
    req.method === 'GET' &&
    req.headers.accept?.includes('text/html') &&
    !req.url.startsWith('/api/') &&
    existsSync(resolve(dist, 'index.html'))
  ) {
    return reply.sendFile('index.html')
  }
  return reply.code(404).send({ message: '未找到请求的页面或记录' })
})

const address = await app.listen({ host: '127.0.0.1', port: Number(process.env.PORT || 3210) })
console.log('培训管理后台 ' + address)
let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  await app.close()
  db.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
