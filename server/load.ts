import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, copyFileSync, constants, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { initialize } from './schema.js'
import { CertStore } from './cert-store.js'
import { seedQuickStart } from './quickstart.js'
import { atomic } from './core.js'

const args = process.argv.slice(2)
const serve = args[0] === '--serve'
if (serve) args.shift()
const name = args[0]?.toLowerCase()
if (args.length !== 1 || !['east', 'west'].includes(name)) throw Error('请选择一个租户：East 或 West')
const id = name === 'east' ? 1 : 2
// The output is always a dedicated file. Never inherit DB_PATH for generation.
const target = resolve('data', 'load-' + name + '.sqlite')
const marker = 'load-v1-' + name
if (existsSync(target)) {
  const check = new DatabaseSync(target, { readOnly: true })
  try {
    if (!check.prepare('SELECT 1 FROM fixtures WHERE name=?').get(marker))
      throw Error('目标文件已存在且不是对应的压测库，已停止')
    console.log('复用已有压测库，未重复写入：', target)
  } finally {
    check.close()
  }
} else if (serve) {
  throw Error('请先运行 npm run seed:load -- ' + name)
} else {
  mkdirSync('data', { recursive: true })
  const scratch = target + '.' + randomUUID() + '.sqlite'
  try {
    const db = new DatabaseSync(scratch)
    const store = new CertStore(db)
    try {
      initialize(db)
      await seedQuickStart(store)
      const tenant = store.tenant(id)
      const dates = Array.from({ length: 100 }, (_, i) =>
        DateTime.now()
          .setZone(tenant.zone)
          .minus({ days: 100 - i })
          .toISODate()!,
      )
      atomic(db, () => {
        // Each learner can have multiple completed attempts. Retain the existing Safety 101 certificate.
        const base = Number(db.prepare('SELECT count(*) AS n FROM certificates WHERE tenantId=?').get(id)!.n)
        const extra = 100000 - base
        const stamp = dates[0] + 'T00:00:00.000Z'
        const course = db
          .prepare(
            "INSERT INTO courses(tenantId,code,name,status,createdAt,updatedAt) VALUES(?,'C000002','Safety Review','published',?,?)",
          )
          .run(id, stamp, stamp).lastInsertRowid
        const student = db.prepare(
          'INSERT INTO students(tenantId,code,name,createdAt,updatedAt) VALUES(?,?,?,?,?)',
        )
        const students = Array.from(
          { length: 1000 },
          (_, i) =>
            student.run(
              id,
              'S' + String(i + 4).padStart(6, '0'),
              'Learner ' + String(i + 1).padStart(4, '0'),
              stamp,
              stamp,
            ).lastInsertRowid,
        )
        const enroll = db.prepare(
          "INSERT INTO enrollments(tenantId,studentId,courseId,status,createdAt,completedOn) VALUES(?,?,?,'completed',?,?)",
        )
        for (let i = 0; i < extra; i++) {
          const day = dates[Math.floor(i / 1000)]
          enroll.run(id, students[i % 1000], course, day + 'T00:00:00.000Z', day)
        }
        db.prepare(
          `INSERT INTO certificates(tenantId,enrollmentId,studentId,studentCode,studentName,courseId,courseName,operator,number,issuedOn,expiresOn,completedOn,createdAt,requestId)
     SELECT e.tenantId,e.id,s.id,s.code,s.name,c.id,c.name,t.admin,printf('LOAD-%d-%07d',t.id,e.id),e.completedOn,'',e.completedOn,e.completedOn||'T01:00:00.000Z','load:'||e.id
     FROM enrollments e JOIN tenants t ON t.id=e.tenantId JOIN students s ON s.id=e.studentId AND s.tenantId=t.id JOIN courses c ON c.id=e.courseId AND c.tenantId=t.id
     WHERE e.tenantId=? AND e.courseId=?`,
        ).run(id, course)
        db.prepare(
          `INSERT INTO cert_logs(tenantId,certificateId,action,operator,createdAt,reason,fromStatus,toStatus,issuedOn,number,studentId,courseId,enrollmentId)
      SELECT tenantId,id,'颁发',operator,createdAt,'','','valid',issuedOn,number,studentId,courseId,enrollmentId FROM certificates WHERE tenantId=? AND courseId=?`,
        ).run(id, course)
        const count = db.prepare('SELECT count(*) AS n FROM certificates WHERE tenantId=?')
        if (count.get(id)?.n !== 100000 || count.get(3 - id)?.n !== 1) throw Error('证书数量校验失败')
        db.prepare('INSERT INTO fixtures VALUES(?)').run(marker)
      })
    } finally {
      await store.renderer.worker?.terminate()
      db.close()
    }
    // Publish a fully built database without overwriting a concurrent run.
    copyFileSync(scratch, target, constants.COPYFILE_EXCL)
    console.log(tenantLabel(id) + ' 100000 条，另一机构 1 条。压测库：', target)
  } finally {
    if (existsSync(scratch)) unlinkSync(scratch)
  }
}
function tenantLabel(tid: number) {
  return tid === 1 ? 'East' : 'West'
}
if (serve) {
  process.env.DB_PATH = target
  process.env.PORT = process.env.PORT || '3211'
  await import('./index.js')
}
