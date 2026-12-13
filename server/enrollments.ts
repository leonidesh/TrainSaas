import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import { DateTime } from 'luxon'
import { atomic, calendarDay, now, required, RequestError } from './core.js'

type Enrollment = {
  id: number
  tenantId: number
  studentId: number
  courseId: number
  status: string
  active: number
}
type Tenant = { id: number; admin: string; zone: string }
type Change = { Params: { id: string }; Body: { reason: string } }

function ids(value: unknown) {
  if (!Array.isArray(value) || !value.length || !value.every((v) => Number.isSafeInteger(v) && v > 0))
    throw new RequestError('请选择有效记录')
  return [...new Set<number>(value)]
}

export function registerEnrollments(app: FastifyInstance, db: DatabaseSync) {
  const tenantInfo = db.prepare('SELECT id,admin,zone FROM tenants WHERE id=?')
  const findEnrollment = db.prepare(`SELECT e.*,s.active FROM enrollments e
    JOIN students s ON e.studentId=s.id AND s.tenantId=e.tenantId WHERE e.tenantId=? AND e.id=?`)
  const findActive = db.prepare(`SELECT id FROM enrollments
    WHERE tenantId=? AND studentId=? AND courseId=? AND status='enrolled'`)
  const addLog =
    db.prepare(`INSERT INTO enrollmentLogs (tenantId,enrollmentId,action,reason,operator,createdAt)
    VALUES (?,?,?,?,?,?)`)
  function log(tenant: Tenant, id: number, action: string, reason = '') {
    addLog.run(tenant.id, id, action, reason, tenant.admin, now())
  }

  app.get('/api/enrollments', async ({ tenantId }) => {
    const tenant = tenantInfo.get(tenantId) as Tenant
    const today = DateTime.now().setZone(tenant.zone).toISODate()!
    return db
      .prepare(
        `SELECT e.*,s.name AS studentName,s.code AS studentCode,
      c.name AS courseName,c.code AS courseCode,t.id AS certificateId,coalesce(t.number,'') AS certificateNumber,
      CASE WHEN t.id IS NULL THEN '' WHEN t.revokedAt IS NOT NULL THEN 'revoked'
        WHEN t.expiresOn != '' AND t.expiresOn < ? THEN 'expired' ELSE 'valid' END AS certificateStatus
      FROM enrollments e
      JOIN students s ON e.studentId=s.id AND s.tenantId=e.tenantId
      JOIN courses c ON e.courseId=c.id AND c.tenantId=e.tenantId
      LEFT JOIN certificates t ON t.id=(
        SELECT max(id) FROM certificates WHERE tenantId=e.tenantId AND enrollmentId=e.id
      )
      WHERE e.tenantId=? ORDER BY e.id DESC`,
      )
      .all(today, tenantId)
  })
  app.get<{ Params: { id: string } }>('/api/enrollments/:id/logs', async ({ tenantId, params }) => {
    if (!findEnrollment.get(tenantId, params.id)) throw new RequestError('未找到选课记录', 404)
    return db
      .prepare(
        `SELECT action,createdAt,reason,operator FROM enrollmentLogs
      WHERE tenantId=? AND enrollmentId=? ORDER BY id DESC`,
      )
      .all(tenantId, params.id)
  })

  const getStudent = db.prepare('SELECT active FROM students WHERE tenantId=? AND id=?')
  const getCourse = db.prepare('SELECT status FROM courses WHERE tenantId=? AND id=?')
  const insert = db.prepare(`INSERT INTO enrollments (tenantId,studentId,courseId,status,createdAt)
    VALUES (?,?,?,'enrolled',?)`)
  app.post<{ Body: { studentIds: number[]; courseIds: number[] } }>(
    '/api/enrollments',
    async ({ tenantId, body }) => {
      const students = ids(body.studentIds),
        courses = ids(body.courseIds)
      const tenant = tenantInfo.get(tenantId) as Tenant
      return atomic(db, () =>
        students.flatMap((studentId) => {
          const student = getStudent.get(tenantId, studentId)
          return courses.map((courseId) => {
            const course = getCourse.get(tenantId, courseId)
            const skip = (message: string) => ({ studentId, courseId, ok: false, message })
            if (!student || !course) return skip('未找到学员或课程')
            if (!student.active) return skip('学员已停用')
            if (course.status !== 'published') return skip('课程未发布或已下架')
            if (findActive.get(tenantId, studentId, courseId)) return skip('已选课，请勿重复提交')
            const id = Number(insert.run(tenantId, studentId, courseId, now()).lastInsertRowid)
            log(tenant, id, '选课')
            return { studentId, courseId, ok: true, message: '选课成功' }
          })
        }),
      )
    },
  )

  const complete = db.prepare(
    "UPDATE enrollments SET status='completed',completedOn=? WHERE tenantId=? AND id=?",
  )
  app.post<{ Body: { ids: number[]; completedOn: string } }>(
    '/api/enrollments/complete',
    async ({ tenantId, body }) => {
      const tenant = tenantInfo.get(tenantId) as Tenant
      const today = DateTime.now().setZone(tenant.zone).toISODate()!
      const date = calendarDay(body.completedOn || today, tenant.zone).toISODate()!
      if (date > today) throw new RequestError('结业日期不能晚于机构当地今天')
      return atomic(db, () =>
        ids(body.ids).map((id) => {
          const e = findEnrollment.get(tenantId, id) as Enrollment | undefined
          const result = { id, studentId: e?.studentId || 0, courseId: e?.courseId || 0, ok: false }
          if (!e) return { ...result, message: '未找到选课记录' }
          if (!e.active) return { ...result, message: '学员已停用' }
          if (e.status !== 'enrolled') return { ...result, message: '记录已结业或已退课' }
          complete.run(date, tenantId, id)
          log(tenant, id, '确认结业', '结业日期 ' + date)
          return { ...result, ok: true, message: '已结业' }
        }),
      )
    },
  )

  function updateEnrollment(tenantId: number, id: string, reason: string, undo: boolean) {
    return atomic(db, () => {
      const tenant = tenantInfo.get(tenantId) as Tenant
      const e = findEnrollment.get(tenantId, id) as Enrollment | undefined
      if (!e) throw new RequestError('未找到选课记录', 404)
      if (undo) {
        if (e.status !== 'completed') throw new RequestError('仅已结业记录可撤回')
        if (
          db
            .prepare('SELECT 1 FROM certificates WHERE tenantId=? AND enrollmentId=? AND revokedAt IS NULL')
            .get(tenantId, e.id)
        )
          throw new RequestError('请先吊销该选课记录的证书')
        if (findActive.get(tenantId, e.studentId, e.courseId))
          throw new RequestError('已有进行中的复训，无法撤回结业')
      } else if (e.status !== 'enrolled') {
        throw new RequestError('仅在读学员可退课，已结业时请先撤回结业')
      }
      db.prepare("UPDATE enrollments SET status=?,completedOn='' WHERE tenantId=? AND id=?").run(
        undo ? 'enrolled' : 'withdrawn',
        tenantId,
        e.id,
      )
      log(tenant, e.id, undo ? '撤回结业' : '退课', reason)
      return { ok: true }
    })
  }
  app.post<Change>('/api/enrollments/:id/withdraw', async ({ tenantId, params, body }) =>
    updateEnrollment(tenantId, params.id, required(body?.reason, '退课原因'), false),
  )
  app.post<Change>('/api/enrollments/:id/undo', async ({ tenantId, params, body }) =>
    updateEnrollment(tenantId, params.id, required(body?.reason, '撤回原因'), true),
  )
}
