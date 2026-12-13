import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { DateTime } from 'luxon'
import { RequestError, atomic, calendarDay, now, required, text } from './core.js'
import type { Art } from './cert-image.js'

export type Form = {
  issuedOn?: string
  expiresOn?: string
  enrollmentId?: number
  courseId?: number
  requestId?: string
}
type Dates = { issuedOn: string; expiresOn: string }
type Tenant = { id: number; name: string; signature: string; admin: string; zone: string; logo: string }
type Enrollment = {
  studentId: number
  studentName: string
  studentCode: string
  courseId: number
  courseName: string
  enrollmentId: number
  completedOn: string
  active: number
  status: string
  lastId?: number
  revokedAt?: string
  lastNumber?: string
}
type Cert = Omit<Enrollment, 'active' | 'lastId' | 'lastNumber'> &
  Dates & {
    id: number
    operator: string
    createdAt: string
    number: string
    tenantId: number
    batchId: number | null
  }
export type Candidate = Pick<Enrollment, 'studentId' | 'studentName' | 'studentCode' | 'enrollmentId'> & {
  reason: string
  status: string
  number: string
}
export type Batch = Dates & {
  id: number
  courseId: number
  tenantId: number
  courseName: string
  logo: string
  signature: string
  operator: string
}

export function requestId(form: Form) {
  const id = required(form.requestId, '请求编号')
  if (id.length > 128) throw new RequestError('请求编号过长')
  return id
}

function status(day: string, expiresOn: string) {
  return expiresOn && expiresOn < day ? 'expired' : 'valid'
}
export const statusSql =
  "CASE WHEN revokedAt IS NOT NULL THEN 'revoked' WHEN expiresOn<>'' AND expiresOn<? THEN 'expired' ELSE 'valid' END"
const enrolSql = `SELECT e.id enrollmentId,e.status,e.completedOn,e.courseId,e.studentId,s.name studentName,
  s.code studentCode,s.active,c.name courseName,k.id lastId,k.revokedAt,k.number lastNumber
  FROM enrollments e
  JOIN students s ON s.tenantId=e.tenantId AND s.id=e.studentId
  JOIN courses c ON c.tenantId=e.tenantId AND c.id=e.courseId
  LEFT JOIN certificates k ON k.id=(SELECT MAX(id) FROM certificates
     WHERE tenantId=e.tenantId AND enrollmentId=e.id)
  WHERE e.tenantId=?`

export function eligibility(e: Enrollment, d: Dates, batch: boolean) {
  if (e.status === 'withdrawn') return '已退课'
  if (!e.active) return '学员已停用'
  if (e.status !== 'completed') return '尚未结业'
  if (!e.completedOn || e.completedOn > d.issuedOn) return '颁发日期不能早于结业日期'
  if (e.lastId && !e.revokedAt) return '本次选课已有证书'
  if (batch && e.lastId) return '历史证书已吊销，请单独重新颁发'
  return ''
}

// Only rendering leaves the main thread. Short synchronous transactions keep eligibility,
// certificate, PNG, audit and batch updates in one atomic commit.
class Renderer {
  worker?: Worker
  seq = 0
  waiting = new Map<number, { resolve: (b: Buffer) => void; reject: (e: Error) => void }>()
  render(art: Art) {
    if (!this.worker) {
      const w = new Worker(new URL('./cert-image.js', import.meta.url))
      this.worker = w
      w.on('message', ({ id, png, error }) => {
        const task = this.waiting.get(id)
        this.waiting.delete(id)
        if (error) task?.reject(new RequestError(error))
        else task?.resolve(Buffer.from(png))
      })
      w.on('error', (error) => console.error(error))
      w.on('exit', () => {
        if (this.worker !== w) return
        this.worker = undefined
        for (const task of this.waiting.values()) task.reject(new RequestError('绘图线程中断，请重试'))
        this.waiting.clear()
      })
    }
    return new Promise<Buffer>((resolve, reject) => {
      const id = ++this.seq
      this.waiting.set(id, { resolve, reject })
      this.worker!.postMessage({ id, art })
    })
  }
}

export class CertStore {
  renderer = new Renderer()
  constructor(readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS certificates (
        id INTEGER PRIMARY KEY, tenantId INTEGER NOT NULL, enrollmentId INTEGER NOT NULL,
        studentId INTEGER NOT NULL, studentName TEXT NOT NULL, studentCode TEXT NOT NULL,
        courseId INTEGER NOT NULL, courseName TEXT NOT NULL, operator TEXT NOT NULL,
        number TEXT NOT NULL UNIQUE, issuedOn TEXT NOT NULL, expiresOn TEXT NOT NULL,
        completedOn TEXT NOT NULL, createdAt TEXT NOT NULL, revokedAt TEXT,
        previousId INTEGER, batchId INTEGER, requestId TEXT NOT NULL, UNIQUE(tenantId,requestId)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS cert_active ON certificates(tenantId,enrollmentId) WHERE revokedAt IS NULL;
      CREATE INDEX IF NOT EXISTS cert_history ON certificates(tenantId,enrollmentId,id);
      CREATE INDEX IF NOT EXISTS cert_by_date ON certificates(tenantId,issuedOn,number);
      CREATE TABLE IF NOT EXISTS cert_images (
        certificateId INTEGER PRIMARY KEY REFERENCES certificates(id), png BLOB NOT NULL
      );
      CREATE TABLE IF NOT EXISTS cert_logs(
        id INTEGER PRIMARY KEY, tenantId INTEGER NOT NULL, certificateId INTEGER NOT NULL,
        action TEXT NOT NULL, operator TEXT NOT NULL, createdAt TEXT NOT NULL, reason TEXT NOT NULL,
        fromStatus TEXT NOT NULL, toStatus TEXT NOT NULL, batchId INTEGER, issuedOn TEXT NOT NULL,
        number TEXT NOT NULL, studentId INTEGER NOT NULL, courseId INTEGER NOT NULL, enrollmentId INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS cert_by_log ON cert_logs(tenantId,certificateId,id);
      CREATE TABLE IF NOT EXISTS cert_batches(
        id INTEGER PRIMARY KEY, tenantId INTEGER NOT NULL, courseId INTEGER NOT NULL, courseName TEXT NOT NULL,
        operator TEXT NOT NULL, createdAt TEXT NOT NULL, issuedOn TEXT NOT NULL, expiresOn TEXT NOT NULL,
        logo TEXT NOT NULL, signature TEXT NOT NULL, retryOf INTEGER, requestId TEXT NOT NULL, UNIQUE(tenantId,requestId)
      );
      CREATE TABLE IF NOT EXISTS cert_items(
        id INTEGER PRIMARY KEY, batchId INTEGER NOT NULL REFERENCES cert_batches(id), enrollmentId INTEGER NOT NULL,
        studentId INTEGER NOT NULL, studentName TEXT NOT NULL, studentCode TEXT NOT NULL, status TEXT NOT NULL,
        reason TEXT NOT NULL, number TEXT NOT NULL, UNIQUE(batchId,studentId)
      );
      CREATE INDEX IF NOT EXISTS cert_pending ON cert_items(id) WHERE status='pending';
    `)
  }

  one<T>(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).get(...args) as T | undefined
  }
  need<T>(sql: string, ...args: SQLInputValue[]) {
    const row = this.one<T>(sql, ...args)
    if (!row) throw new RequestError('记录不存在，请刷新后重试', 404)
    return row
  }
  tenant(id: number) {
    return this.need<Tenant>('SELECT * FROM tenants WHERE id=?', id)
  }
  day(tenant: Tenant) {
    return DateTime.now().setZone(tenant.zone).toISODate()!
  }
  dates(t: Tenant, form: Form): Dates {
    const today = this.day(t)
    const issuedOn = text(form.issuedOn) || today
    const expiresOn = text(form.expiresOn)
    calendarDay(issuedOn, t.zone)
    if (issuedOn > today) throw new RequestError('颁发日期不能晚于机构当地今天')
    if (expiresOn) {
      calendarDay(expiresOn, t.zone)
      if (expiresOn < issuedOn) throw new RequestError('到期日期不能早于颁发日期')
    }
    return { issuedOn, expiresOn }
  }
  cert(t: Tenant, id: number) {
    return this.need<Cert>(
      'SELECT *, ' + statusSql + ' status FROM certificates WHERE tenantId=? AND id=?',
      this.day(t),
      t.id,
      id,
    )
  }
  existing(t: Tenant, key: string) {
    return this.one<Cert>(
      'SELECT *, ' + statusSql + ' status FROM certificates WHERE tenantId=? AND requestId=?',
      this.day(t),
      t.id,
      key,
    )
  }
  enrollment(tid: number, eid: number) {
    return this.need<Enrollment>(enrolSql + ' AND e.id=?', tid, eid)
  }
  roster(tid: number, courseId: number, dates: Dates) {
    // Most recent non-withdrawn record wins even when a later attempt was withdrawn.
    const rows = this.db
      .prepare(
        `SELECT * FROM (
      SELECT a.*, ROW_NUMBER() OVER (PARTITION BY studentId ORDER BY status='withdrawn',enrollmentId DESC) rn
      FROM (${enrolSql} AND e.courseId=?) a
    ) WHERE rn=1 ORDER BY enrollmentId`,
      )
      .all(tid, courseId) as Enrollment[]
    return rows.map((e) => {
      const reason = eligibility(e, dates, true)
      return {
        studentId: e.studentId,
        studentName: e.studentName,
        studentCode: e.studentCode,
        enrollmentId: e.enrollmentId,
        reason,
        status: reason ? 'skipped' : 'pending',
        number: e.lastNumber || '',
      }
    })
  }
  log(
    c: Cert,
    operator: string,
    action: string,
    at: string,
    reason: string,
    from: string,
    to: string,
    batchId: number | null,
  ) {
    this.db
      .prepare(
        `INSERT INTO cert_logs(tenantId,certificateId,action,operator,createdAt,reason,fromStatus,toStatus,
      batchId,issuedOn,number,studentId,courseId,enrollmentId) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        c.tenantId,
        c.id,
        action,
        operator,
        at,
        reason,
        from,
        to,
        batchId,
        c.issuedOn,
        c.number,
        c.studentId,
        c.courseId,
        c.enrollmentId,
      )
  }
  revoke(t: Tenant, id: number, reason: string) {
    return atomic(this.db, () => {
      const c = this.cert(t, id)
      if (c.revokedAt) throw new RequestError('该证书已吊销', 409)
      const at = now()
      this.db.prepare('UPDATE certificates SET revokedAt=? WHERE tenantId=? AND id=?').run(at, t.id, id)
      this.log(c, t.admin, '吊销', at, reason, c.status, 'revoked', null)
      return { ok: true }
    })
  }
  buildArt(t: Tenant, e: Enrollment, d: Dates, key: string, b?: Batch, item?: Candidate): Art {
    const digest = createHash('sha256')
      .update(t.id + ':' + key)
      .digest('hex')
      .slice(0, 14)
      .toUpperCase()
    return {
      no: 'C' + t.id + '-' + digest,
      name: item?.studentName ?? e.studentName,
      course: b?.courseName ?? e.courseName,
      logo: b?.logo ?? t.logo,
      signature: b?.signature || t.signature || t.name,
      issued: d.issuedOn,
      expiry: d.expiresOn,
      status: status(this.day(t), d.expiresOn) === 'expired' ? '已过期' : '有效',
    }
  }
  save(t: Tenant, e: Enrollment, d: Dates, key: string, art: Art, png: Buffer, b?: Batch) {
    const at = now()
    const row = this.db
      .prepare(
        `INSERT INTO certificates(tenantId,enrollmentId,studentId,studentName,studentCode,
      courseId,courseName,operator,number,issuedOn,expiresOn,completedOn,createdAt,previousId,batchId,requestId)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        t.id,
        e.enrollmentId,
        e.studentId,
        art.name,
        e.studentCode,
        e.courseId,
        art.course,
        b?.operator ?? t.admin,
        art.no,
        d.issuedOn,
        d.expiresOn,
        e.completedOn,
        at,
        e.lastId ?? null,
        b?.id ?? null,
        key,
      )
    this.db.prepare('INSERT INTO cert_images(certificateId,png) VALUES(?,?)').run(row.lastInsertRowid, png)
    const cert = this.cert(t, Number(row.lastInsertRowid))
    this.log(
      cert,
      cert.operator,
      e.lastId ? '重新颁发' : '颁发',
      at,
      '',
      e.lastId ? 'revoked' : '',
      cert.status,
      b?.id ?? null,
    )
    return cert
  }

  async single(t: Tenant, form: Form, preview: boolean) {
    const key = 'single:' + requestId(form)
    const prior = this.existing(t, key)
    if (prior) {
      if (prior.enrollmentId !== Number(form.enrollmentId) || preview)
        throw new RequestError('请求已提交，请刷新', 409)
      return prior
    }
    const dates = this.dates(t, form)
    const e = this.enrollment(t.id, Number(form.enrollmentId))
    const reason = eligibility(e, dates, false)
    if (reason) throw new RequestError(reason, 409)
    const art = this.buildArt(t, e, dates, key)
    const png = await this.renderer.render(art)
    if (preview) return png
    return atomic(this.db, () => {
      const duplicate = this.existing(t, key)
      if (duplicate) return duplicate
      const latest = this.enrollment(t.id, e.enrollmentId)
      const current = this.tenant(t.id)
      if (
        JSON.stringify(e) !== JSON.stringify(latest) ||
        JSON.stringify(art) !== JSON.stringify(this.buildArt(current, latest, dates, key))
      )
        throw new RequestError('发证资料已变化，请重新核对', 409)
      return this.save(current, latest, dates, key, art, png)
    })
  }
}
