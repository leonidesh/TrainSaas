import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { RequestError, required, text } from './core.js'
import { CertStore, statusSql, type Form } from './cert-store.js'
import { registerBatches } from './cert-batches.js'
import { certificateStream } from './cert-csv.js'

type Id = { Params: { id: string } }
const columns = ['number', 'studentName', 'issuedOn', 'expiresOn']

type Query = { Querystring: Record<string, string> }
function certificateQuery(q: Query['Querystring'], tenantId: number, day: string) {
  const filters: string[] = []
  const values: Array<number | string> = [day, tenantId]
  const filter = (sql: string, ...args: string[]) => {
    filters.push(sql)
    values.push(...args)
  }
  if (text(q.q))
    filter('(instr(lower(studentName),lower(?)) OR instr(lower(number),lower(?)))', q.q.trim(), q.q.trim())
  if (text(q.studentCode)) filter('instr(lower(studentCode),lower(?))', q.studentCode.trim())
  for (const key of ['studentId', 'courseId', 'operator', 'status']) {
    if (text(q[key])) filter(key + '=?', q[key].trim())
  }
  if (text(q.from)) filter('issuedOn>=?', q.from)
  if (text(q.to)) filter('issuedOn<=?', q.to)
  const sort = columns.includes(q.sort) ? q.sort : 'issuedOn'
  const order = q.order === 'asc' ? 'ASC' : 'DESC'
  const by =
    (sort === 'expiresOn' ? "(expiresOn='') ASC, " : '') +
    sort +
    (sort === 'number' || sort === 'studentName' ? ' COLLATE NOCASE ' : ' ') +
    order +
    ', number DESC'
  const records =
    `FROM (SELECT *,${statusSql} status FROM certificates WHERE tenantId=?)` +
    (filters.length ? ' WHERE ' + filters.join(' AND ') : '')
  return { records, values, ordered: records + ' ORDER BY ' + by }
}

export function registerCertificates(app: FastifyInstance, db: DatabaseSync) {
  const s = new CertStore(db)
  db.exec(`CREATE INDEX IF NOT EXISTS cert_by_student_name
    ON certificates(tenantId,studentName COLLATE NOCASE ASC,number DESC)`)
  app.get<Query>('/api/certificates', async (req) => {
    const t = s.tenant(req.tenantId)
    const q = req.query
    const { records, ordered, values } = certificateQuery(q, t.id, s.day(t))
    const page = Math.max(1, Math.floor(Number(q.page) || 1))
    const size = Math.min(100, Math.max(1, Math.floor(Number(q.pageSize) || 20)))
    const { total } = s.need<{ total: number }>('SELECT COUNT(*) total ' + records, ...values)
    const items = db
      .prepare('SELECT * ' + ordered + ' LIMIT ? OFFSET ?')
      .all(...values, size, (page - 1) * size)
    return { items, total }
  })
  for (const suffix of ['export.csv', 'export']) {
    app.get<Query>('/api/certificates/' + suffix, async (req, reply) => {
      const t = s.tenant(req.tenantId)
      const day = s.day(t)
      const { ordered, values } = certificateQuery(req.query, t.id, day)
      const sql =
        'SELECT number, studentName, courseName, issuedOn, expiresOn, operator, status, studentCode, createdAt ' +
        ordered
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="certificates-' + day + '.csv"')
        .header('Cache-Control', 'no-store')
        .send(certificateStream(db, { sql, values, zone: t.zone }))
    })
  }
  app.get<Id>('/api/certificates/:id', async (req) => {
    const t = s.tenant(req.tenantId)
    const c = s.cert(t, Number(req.params.id))
    const logs = db
      .prepare('SELECT * FROM cert_logs WHERE tenantId=? AND certificateId=? ORDER BY id DESC')
      .all(t.id, c.id)
    const { attempt } = s.need<{ attempt: number }>(
      `SELECT COUNT(*) attempt FROM enrollments
      WHERE tenantId=? AND studentId=? AND courseId=? AND id<=? AND status='completed'`,
      t.id,
      c.studentId,
      c.courseId,
      c.enrollmentId,
    )
    return { ...c, attempt: Math.max(1, attempt), logs }
  })
  app.get<Id>('/api/certificates/:id/png', async (req, reply) => {
    const c = s.cert(s.tenant(req.tenantId), Number(req.params.id))
    if (c.status !== 'valid') throw new RequestError('仅有效证书允许下载', 409)
    let image = s.one<{ png: Uint8Array }>('SELECT png FROM cert_images WHERE certificateId=?', c.id)
    if (!image && c.number.startsWith('LOAD-')) {
      const png = await s.renderer.render({
        no: c.number,
        name: c.studentName,
        course: c.courseName,
        logo: '',
        signature: c.tenantId === 1 ? 'East' : 'West',
        issued: c.issuedOn,
        expiry: c.expiresOn,
        status: '有效',
      })
      if (s.cert(s.tenant(req.tenantId), c.id).status !== 'valid') throw new RequestError('此证书已失效', 409)
      s.db.prepare('INSERT OR IGNORE INTO cert_images(certificateId,png) VALUES(?,?)').run(c.id, png)
      image = { png }
    }
    if (!image) throw new RequestError('证书图片不存在', 404)
    return reply
      .type('image/png')
      .header('Cache-Control', 'no-store')
      .header('Content-Disposition', 'inline; filename="' + c.number + '.png"')
      .send(Buffer.from(image.png))
  })
  app.post<{ Body: Form }>('/api/certificates/preview', async (req, reply) => {
    const png = await s.single(s.tenant(req.tenantId), req.body ?? {}, true)
    return reply.type('image/png').header('Cache-Control', 'no-store').send(png)
  })
  app.post<{ Body: Form }>('/api/certificates', async (req) =>
    s.single(s.tenant(req.tenantId), req.body ?? {}, false),
  )
  app.post<Id & { Body: { reason: string } }>('/api/certificates/:id/revoke', async (req) =>
    s.revoke(s.tenant(req.tenantId), Number(req.params.id), required(req.body?.reason, '吊销原因')),
  )
  registerBatches(app, s)
  return s
}
