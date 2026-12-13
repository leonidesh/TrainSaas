import type { CertStore } from './cert-store.js'
import { now } from './core.js'

// Only runs once per database. Later edits, revocations and completed training stay intact.
export async function seedQuickStart(store: CertStore) {
  const db = store.db
  if (db.prepare("SELECT 1 FROM fixtures WHERE name='safety-v1'").get()) return
  db.exec('BEGIN IMMEDIATE')
  try {
    const first = db.prepare("INSERT OR IGNORE INTO fixtures VALUES ('safety-v1')").run()
    if (first.changes)
      for (const id of [1, 2]) {
        const t = store.tenant(id)
        const stamp = now(),
          day = store.day(t)
        const code = (table: 'courses' | 'students') => {
          const row = db
            .prepare('SELECT max(CAST(substr(code,2) AS INTEGER)) AS n FROM ' + table + ' WHERE tenantId=?')
            .get(id)
          return (table === 'courses' ? 'C' : 'S') + String(Number(row?.n || 0) + 1).padStart(6, '0')
        }
        const courseId = db
          .prepare(
            `INSERT INTO courses(tenantId,code,name,category,description,status,createdAt,updatedAt)
        VALUES(?,?,'Safety 101','入门培训','基础安全意识与日常工作规范','published',?,?)`,
          )
          .run(id, code('courses'), stamp, stamp).lastInsertRowid
        for (const [name, phase] of [
          ['Jamie Chen', 'issued'],
          ['Sam Taylor', 'enrolled'],
          ['Alex Lee', 'completed'],
        ]) {
          const studentId = db
            .prepare(
              `INSERT INTO students(tenantId,code,name,englishName,email,createdAt,updatedAt)
          VALUES(?,?,?,?,?,?,?)`,
            )
            .run(
              id,
              code('students'),
              name,
              name,
              name.toLowerCase().replace(' ', '.') + '@' + t.admin.split('@')[1],
              stamp,
              stamp,
            ).lastInsertRowid
          const complete = phase !== 'enrolled'
          const eid = Number(
            db
              .prepare(
                `INSERT INTO enrollments(tenantId,studentId,courseId,status,createdAt,completedOn)
          VALUES(?,?,?,?,?,?)`,
              )
              .run(id, studentId, courseId, complete ? 'completed' : 'enrolled', stamp, complete ? day : '')
              .lastInsertRowid,
          )
          const log = db.prepare(
            "INSERT INTO enrollmentLogs(tenantId,enrollmentId,action,reason,operator,createdAt) VALUES(?,?,?,'',?,?)",
          )
          log.run(id, eid, '选课', t.admin, stamp)
          if (complete) log.run(id, eid, '确认结业', t.admin, stamp)
          if (phase === 'issued') {
            const e = store.enrollment(id, eid),
              dates = { issuedOn: day, expiresOn: '' },
              key = 'quick:safety-v1'
            const art = store.buildArt(t, e, dates, key)
            store.save(t, e, dates, key, art, await store.renderer.render(art))
          }
        }
      }
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}
