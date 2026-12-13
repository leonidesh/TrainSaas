import type { FastifyInstance } from 'fastify'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { setImmediate as nextTurn } from 'node:timers/promises'
import archiver from 'archiver'
import { RequestError, atomic, now } from './core.js'
import { CertStore, eligibility, requestId, type Batch, type Candidate, type Form } from './cert-store.js'

type Task = Candidate & { id: number; batchId: number }
type Summary = Batch & {
  total: number
  issued: number
  skipped: number
  failed: number
  downloadable: number
}
const summarySql = `SELECT b.id,b.courseId,b.courseName,b.createdAt,b.issuedOn,b.expiresOn,b.operator,b.retryOf,
  COUNT(*) total,SUM(i.status='issued') issued,SUM(i.status='skipped') skipped,SUM(i.status='failed') failed,
  SUM(CASE WHEN i.status='issued' AND c.revokedAt IS NULL AND (c.expiresOn='' OR c.expiresOn>=?) THEN 1 ELSE 0 END) downloadable
  FROM cert_batches b JOIN cert_items i ON i.batchId=b.id
  LEFT JOIN certificates c ON c.tenantId=b.tenantId AND c.number=i.number AND c.batchId=b.id
  WHERE b.tenantId=?`

export function registerBatches(app: FastifyInstance, s: CertStore) {
  const db = s.db
  if (!db.prepare("SELECT 1 FROM pragma_table_info('cert_batches') WHERE name='payloadHash'").get())
    db.exec('ALTER TABLE cert_batches ADD COLUMN payloadHash TEXT')
  const byBatch = (tid: number, id: number) =>
    s.need<Batch>('SELECT * FROM cert_batches WHERE tenantId=? AND id=?', tid, id)
  const results = (id: number) =>
    db
      .prepare(
        'SELECT studentId,studentName,studentCode,enrollmentId,status,reason,number FROM cert_items WHERE batchId=? ORDER BY id',
      )
      .all(id) as Candidate[]
  const setResult = db.prepare(
    "UPDATE cert_items SET status=?,reason=?,number=? WHERE id=? AND status='pending'",
  )
  const skip = (item: Task, reason: string, number = '') => setResult.run('skipped', reason, number, item.id)
  const first = db.prepare("SELECT * FROM cert_items WHERE status='pending' ORDER BY id LIMIT 1")

  async function processOne(item: Task) {
    const b = s.need<Batch>('SELECT * FROM cert_batches WHERE id=?', item.batchId)
    const tenant = s.tenant(b.tenantId)
    const e = s.enrollment(b.tenantId, item.enrollmentId)
    const reason = eligibility(e, b, true)
    if (reason) return skip(item, reason, e.lastNumber)
    const key = 'batch:' + b.id + ':' + item.enrollmentId
    const art = s.buildArt(tenant, e, b, key, b, item)
    const png = await s.renderer.render(art)
    atomic(db, () => {
      const after = s.enrollment(b.tenantId, item.enrollmentId)
      const reason = eligibility(after, b, true)
      if (reason) return skip(item, reason, after.lastNumber)
      const c = s.save(s.tenant(b.tenantId), after, b, key, art, png, b)
      setResult.run('issued', '', c.number, item.id)
    })
  }

  // An item stays pending while its image is being drawn. If the process dies,
  // reopening the local DB resumes only items without a committed final result.
  let closing = false
  let running: Promise<void> | undefined
  async function drain() {
    while (!closing) {
      const item = first.get() as Task | undefined
      if (!item) return
      try {
        await processOne(item)
      } catch (err) {
        if (!(err instanceof RequestError)) app.log.error(err)
        setResult.run(
          'failed',
          err instanceof RequestError ? err.message : '图片或记录保存失败，请重试',
          '',
          item.id,
        )
      }
      await nextTurn()
    }
  }
  function wake() {
    if (!running && !closing) {
      running = drain()
        .catch((err) => app.log.error(err))
        .finally(() => {
          running = undefined
        })
    }
  }
  app.addHook('onReady', async () => {
    wake()
  })
  app.addHook('onClose', async () => {
    closing = true
    await running
    await s.renderer.worker?.terminate()
  })

  function create(tid: number, form: Form, retryOf?: number) {
    const t = s.tenant(tid)
    const key = requestId(form)
    // Hash the submitted JSON before resolving defaults so retries survive local midnight.
    const canonical = JSON.stringify([retryOf ?? null, form], (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    )
    const hash = createHash('sha256').update(canonical).digest('hex')
    const existing = s.one<Batch & { payloadHash: string | null; retryOf: number | null }>(
      'SELECT id,courseId,issuedOn,expiresOn,retryOf,payloadHash FROM cert_batches WHERE tenantId=? AND requestId=?',
      tid,
      key,
    )
    if (existing) {
      // Older installations only retained the effective course and dates.
      const matches =
        existing.payloadHash !== null
          ? existing.payloadHash === hash
          : existing.retryOf === (retryOf ?? null) &&
            (retryOf !== undefined ||
              (existing.courseId === Number(form.courseId) &&
                (!form.issuedOn || existing.issuedOn === form.issuedOn) &&
                existing.expiresOn === (form.expiresOn || '')))
      if (!matches) throw new RequestError('请求编号已用于其他批量操作，请使用新的请求编号', 409)
      return { id: existing.id }
    }
    const source = retryOf !== undefined ? byBatch(tid, retryOf) : undefined
    const cid = source?.courseId ?? Number(form.courseId)
    const course = s.need<{ name: string }>('SELECT name FROM courses WHERE tenantId=? AND id=?', tid, cid)
    const dates = source ?? s.dates(t, form)
    const rows = source
      ? results(source.id)
          .filter((r) => r.status === 'failed')
          .map((r) => {
            // Allow a corrected name to render on retry without rewriting the failed batch's snapshot.
            const current = s.enrollment(tid, r.enrollmentId)
            return { ...r, studentName: current.studentName, status: 'pending', reason: '', number: '' }
          })
      : s.roster(tid, cid, dates)
    if (!rows.some((r) => r.status === 'pending'))
      throw new RequestError(source ? '没有失败项可重试' : '没有符合条件的学员，请核对结业与颁发日期')
    const id = atomic(db, () => {
      const active = db
        .prepare(
          `SELECT b.id FROM cert_items i JOIN cert_batches b ON i.batchId=b.id
        WHERE i.status='pending' AND b.tenantId=? AND b.courseId=? LIMIT 1`,
        )
        .get(tid, cid)
      if (active) throw new RequestError('本课程的批次 #' + active.id + ' 正在颁发，请查看进度', 409)
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO cert_batches(tenantId,courseId,courseName,operator,createdAt,
        issuedOn,expiresOn,logo,signature,retryOf,requestId,payloadHash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          tid,
          cid,
          course.name,
          t.admin,
          now(),
          dates.issuedOn,
          dates.expiresOn,
          t.logo,
          t.signature || t.name,
          retryOf ?? null,
          key,
          hash,
        )
      const add =
        db.prepare(`INSERT INTO cert_items(batchId,studentId,studentName,studentCode,enrollmentId,status,reason,number)
        VALUES(?,?,?,?,?,?,?,?)`)
      for (const r of rows)
        add.run(
          lastInsertRowid,
          r.studentId,
          r.studentName,
          r.studentCode,
          r.enrollmentId,
          r.status,
          r.reason,
          r.number,
        )
      return Number(lastInsertRowid)
    })
    wake()
    return { id }
  }

  app.post<{ Body: Form }>('/api/batches/preview', async (req) => {
    const t = s.tenant(req.tenantId)
    const id = Number(req.body?.courseId)
    s.need('SELECT id FROM courses WHERE id=? AND tenantId=?', id, t.id)
    return s.roster(t.id, id, s.dates(t, req.body))
  })
  app.post<{ Body: Form }>('/api/batches', async (req) => create(req.tenantId, req.body ?? {}))
  app.post<{ Params: { id: string }; Body: Form }>('/api/batches/:id/retry', async (req) =>
    create(req.tenantId, req.body ?? {}, Number(req.params.id)),
  )

  function describe(b: Summary) {
    return { ...b, done: b.total === b.issued + b.failed + b.skipped }
  }
  app.get<{ Querystring: { courseId?: string } }>('/api/batches', async (req) => {
    const t = s.tenant(req.tenantId)
    const courseId = req.query.courseId
    const rows = db
      .prepare(summarySql + (courseId ? ' AND b.courseId=?' : '') + ' GROUP BY b.id ORDER BY b.id DESC')
      .all(s.day(t), t.id, ...(courseId ? [courseId] : [])) as Summary[]
    return rows.map(describe)
  })
  app.get<{ Params: { id: string } }>('/api/batches/:id', async (req) => {
    const t = s.tenant(req.tenantId)
    const row = s.need<Summary>(
      summarySql + ' AND b.id=? GROUP BY b.id',
      s.day(t),
      t.id,
      Number(req.params.id),
    )
    return { ...describe(row), items: results(row.id) }
  })
  app.get<{ Params: { id: string } }>('/api/batches/:id/zip', async (req, reply) => {
    const t = s.tenant(req.tenantId)
    const row = describe(
      s.need<Summary>(summarySql + ' AND b.id=? GROUP BY b.id', s.day(t), t.id, Number(req.params.id)),
    )
    if (!row.done) throw new RequestError('批次仍在处理中，请稍后下载')
    if (!row.downloadable) throw new RequestError('没有可下载的有效证书')
    const files = db
      .prepare(
        `SELECT id,number FROM certificates WHERE tenantId=? AND batchId=?
      AND revokedAt IS NULL AND (expiresOn='' OR expiresOn>=?) ORDER BY id`,
      )
      .all(t.id, row.id, s.day(t))
    const archive = archiver('zip', { store: true })
    const load = db.prepare('SELECT png FROM cert_images WHERE certificateId=?')
    for (const file of files) {
      // Delay each DB blob read until Archiver starts consuming its stream.
      const source = Readable.from(
        (function* () {
          const image = load.get(file.id)
          if (!image) throw new Error('缺少证书图片')
          yield Buffer.from(image.png as Uint8Array)
        })(),
      )
      source.on('error', (err) => archive.destroy(err))
      archive.append(source, { name: file.number + '.png' })
    }
    void archive.finalize().catch((err) => archive.destroy(err))
    return reply
      .type('application/zip')
      .header('Content-Disposition', 'attachment; filename="certificates-' + row.id + '.zip"')
      .header('X-Excluded-Count', row.issued - row.downloadable)
      .send(archive)
  })
}
