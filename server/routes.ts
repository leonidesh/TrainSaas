import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { atomic, now, required, RequestError, text, timeZone } from './core.js'
import { fields, readWorkbook, sendWorkbook } from './workbooks.js'
import { registerEnrollments } from './enrollments.js'

type IdParam = { id: string }
type Input = Record<string, unknown>
type Tenant = {
  name: string
  signature: string
  zone: string
  userZone: string
  logo: string
  updatedAt: string
}
type Student = {
  id: number
  name: string
  englishName: string
  email: string
  phone: string
  code: string
  active: number
  updatedAt: string
}
type Course = {
  id: number
  name: string
  category: string
  description: string
  status: string
  updatedAt: string
}

function activeFlag(value: unknown) {
  if (value === 0 || value === false) return 0
  if (value === 1 || value === true || value === undefined) return 1
  throw new RequestError('无效的学员状态')
}
function courseStatus(value: unknown) {
  if (value !== 'draft' && value !== 'published' && value !== 'offline')
    throw new RequestError('无效的课程状态')
  return value
}
function ensureFresh(input: Input, current: { updatedAt: string }) {
  if (input.updatedAt && input.updatedAt !== current.updatedAt)
    throw new RequestError('记录已发生变化，请刷新后核对', 409)
}

const roster = ['学号', ...fields, '状态']
const studentRow = (s: Student) => [
  s.code,
  s.name,
  s.englishName,
  s.email,
  s.phone,
  s.active ? '启用' : '停用',
]
const phoneKey = (value: string) => value.replace(/[\s()-]/g, '')
const emailKey = (value: string) => value.toLowerCase()

export function registerCore(app: FastifyInstance, db: DatabaseSync) {
  const tenantByToken = db.prepare('SELECT id FROM tenants WHERE token=?')
  app.decorateRequest('tenantId', 0)
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0]
    if (!path.startsWith('/api/')) return
    reply.header('Cache-Control', 'no-store')
    if (path === '/api/tenants' && req.method === 'GET') return
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || ''
    const tenant = tenantByToken.get(token)
    if (!tenant) throw new RequestError('请选择有效的演示管理员', 401)
    req.tenantId = Number(tenant.id)
  })

  app.get('/api/tenants', async () => db.prepare('SELECT * FROM tenants ORDER BY id').all())
  app.patch<{ Body: Input }>('/api/settings', async ({ tenantId, body }) => {
    const current = db.prepare('SELECT * FROM tenants WHERE id=?').get(tenantId) as Tenant
    ensureFresh(body, current)
    const data = { ...current, ...body }
    const name = required(data.name, '机构名称')
    const signature =
      body.signature === undefined && current.signature === current.name ? name : text(data.signature) || name
    const logo = text(data.logo)
    if (logo && !/^data:image\/[\w.+-]+;base64,/i.test(logo)) throw new RequestError('请上传有效的 Logo 图片')
    return db
      .prepare(
        'UPDATE tenants SET name=?,signature=?,logo=?,zone=?,userZone=?,updatedAt=? WHERE id=? RETURNING *',
      )
      .get(
        name,
        signature,
        logo,
        timeZone(data.zone),
        data.userZone ? timeZone(data.userZone) : '',
        now(),
        tenantId,
      )
  })

  // Records are never deleted. Allocate the next local number under the write lock.
  function nextCode(tenantId: number, table: 'students' | 'courses') {
    const last = db
      .prepare('SELECT code FROM ' + table + ' WHERE tenantId=? ORDER BY id DESC LIMIT 1')
      .get(tenantId)
    const index = last ? Number(String(last.code).slice(1)) + 1 : 1
    return (table === 'students' ? 'S' : 'C') + String(index).padStart(6, '0')
  }

  const studentById = db.prepare('SELECT * FROM students WHERE tenantId=? AND id=?')
  const listStudents = db.prepare('SELECT * FROM students WHERE tenantId=? ORDER BY id DESC')
  const insertStudent = db.prepare(`INSERT INTO students
    (tenantId,code,name,englishName,email,phone,active,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?) RETURNING *`)
  function addStudent(t: number, data: Input) {
    const stamp = now()
    return insertStudent.get(
      t,
      nextCode(t, 'students'),
      required(data.name, '学员姓名'),
      text(data.englishName),
      text(data.email),
      text(data.phone),
      activeFlag(data.active),
      stamp,
      stamp,
    ) as Student
  }
  app.get('/api/students', async ({ tenantId }) => listStudents.all(tenantId))
  app.post<{ Body: Input }>('/api/students', async ({ tenantId, body }) =>
    atomic(db, () => addStudent(tenantId, body)),
  )
  app.patch<{ Params: IdParam; Body: Input }>('/api/students/:id', async ({ tenantId, params, body }) =>
    atomic(db, () => {
      const student = studentById.get(tenantId, params.id) as Student | undefined
      if (!student) throw new RequestError('未找到学员', 404)
      ensureFresh(body, student)
      const data = { ...student, ...body }
      return db
        .prepare(
          `UPDATE students SET name=?,englishName=?,email=?,phone=?,active=?,updatedAt=?
        WHERE tenantId=? AND id=? RETURNING *`,
        )
        .get(
          required(data.name, '学员姓名'),
          text(data.englishName),
          text(data.email),
          text(data.phone),
          activeFlag(data.active),
          now(),
          tenantId,
          params.id,
        )
    }),
  )

  app.get('/api/students/template', async (_, reply) => sendWorkbook(reply, '学员导入模板', fields))
  app.get<{ Querystring: { ids?: string } }>('/api/students/export', async ({ tenantId, query }, reply) => {
    const ids = query.ids === undefined ? null : new Set(query.ids.split(',').map(Number))
    const students = listStudents.all(tenantId) as Student[]
    return sendWorkbook(
      reply,
      '学员名单',
      roster,
      students.filter((s) => !ids || ids.has(s.id)).map(studentRow),
    )
  })
  app.post<{ Body: { file: string } }>('/api/students/preview', async ({ tenantId, body }) => {
    const rows = await readWorkbook(required(body.file, '文件'))
    const contacts = listStudents.all(tenantId) as Student[]
    const phones = new Set(contacts.map((s) => phoneKey(s.phone)))
    const emails = new Set(contacts.map((s) => emailKey(s.email)))
    return rows.map(({ row, values: [name, englishName, email, phone] }) => {
      const phoneId = phoneKey(phone),
        emailId = emailKey(email)
      const warnings: string[] = []
      if (phoneId && phones.has(phoneId)) warnings.push('电话重复')
      if (emailId && emails.has(emailId)) warnings.push('邮箱重复')
      if (name) {
        phones.add(phoneId)
        emails.add(emailId)
      }
      return {
        row,
        name,
        englishName,
        email,
        phone,
        error: name ? '' : '姓名不能为空',
        warning: warnings.join('、'),
      }
    })
  })
  app.post<{ Body: { rows: Input[] } }>('/api/students/import', async ({ tenantId, body }) => {
    if (!Array.isArray(body.rows) || !body.rows.length) throw new RequestError('请选择要导入的学员')
    return atomic(db, () =>
      body.rows.map((entry, index) => {
        const result = { row: Number(entry?.row) || index + 2, name: text(entry?.name), code: '', error: '' }
        try {
          result.code = addStudent(tenantId, entry || {}).code
        } catch (err) {
          if (!(err instanceof RequestError)) throw err
          result.error = err.message
        }
        return result
      }),
    )
  })

  app.get('/api/courses', async ({ tenantId }) =>
    db.prepare('SELECT * FROM courses WHERE tenantId=? ORDER BY id DESC').all(tenantId),
  )
  app.post<{ Body: Input }>('/api/courses', async ({ tenantId, body }) =>
    atomic(db, () => {
      const stamp = now()
      const status = courseStatus(body.status ?? 'draft')
      if (status === 'offline') throw new RequestError('新课程只能保存草稿或直接发布')
      return db
        .prepare(
          `INSERT INTO courses
        (tenantId, code, name, category, description, status, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?) RETURNING *`,
        )
        .get(
          tenantId,
          nextCode(tenantId, 'courses'),
          required(body.name, '课程名称'),
          text(body.category),
          text(body.description),
          status,
          stamp,
          stamp,
        )
    }),
  )
  app.patch<{ Params: IdParam; Body: Input }>('/api/courses/:id', async ({ tenantId, params, body }) =>
    atomic(db, () => {
      const course = db
        .prepare('SELECT * FROM courses WHERE tenantId=? AND id=?')
        .get(tenantId, params.id) as Course | undefined
      if (!course) throw new RequestError('未找到课程', 404)
      ensureFresh(body, course)
      const data = { ...course, ...body }
      const status = courseStatus(data.status)
      if (course.status !== status && course.status !== 'published' && status !== 'published')
        throw new RequestError('无效的课程状态变更')
      if (course.status !== 'draft' && status === 'draft')
        throw new RequestError('已发布的课程不能转为草稿，请选择下架')
      return db
        .prepare(
          `UPDATE courses SET name=?,category=?,description=?,status=?,updatedAt=?
        WHERE tenantId=? AND id=? RETURNING *`,
        )
        .get(
          required(data.name, '课程名称'),
          text(data.category),
          text(data.description),
          status,
          now(),
          tenantId,
          params.id,
        )
    }),
  )
  app.get<{ Params: IdParam }>('/api/courses/:id/export', async ({ tenantId, params }, reply) => {
    if (!db.prepare('SELECT 1 FROM courses WHERE tenantId=? AND id=?').get(tenantId, params.id))
      throw new RequestError('未找到课程', 404)
    const students = db
      .prepare(
        `SELECT s.*, e.id AS enrollmentId,e.status,e.completedOn FROM enrollments e
      JOIN students s ON s.id=e.studentId AND s.tenantId=e.tenantId
      WHERE e.tenantId=? AND e.courseId=? ORDER BY e.id DESC`,
      )
      .all(tenantId, params.id) as (Student & {
      enrollmentId: number
      status: 'completed' | 'enrolled' | 'withdrawn'
      completedOn: string
    })[]
    const status = { enrolled: '已选课', completed: '已结业', withdrawn: '已退课' }
    return sendWorkbook(
      reply,
      '课程学员名单',
      [...roster, '选课记录编号', '选课状态', '结业日期'],
      students.map((s) => [...studentRow(s), String(s.enrollmentId), status[s.status], s.completedOn]),
    )
  })

  registerEnrollments(app, db)
}
