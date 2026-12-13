import type { DatabaseSync } from 'node:sqlite'

export function initialize(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      admin TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      zone TEXT NOT NULL,
      userZone TEXT NOT NULL DEFAULT '',
      logo TEXT NOT NULL DEFAULT '',
      signature TEXT NOT NULL DEFAULT '',
      updatedAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ) STRICT;
    INSERT OR IGNORE INTO tenants(id,name,admin,token,zone,signature) VALUES
      (1,'East','alice@east.test',lower(hex(randomblob(24))),'Australia/Sydney','East'),
      (2,'West','bob@west.test',lower(hex(randomblob(24))),'Australia/Perth','West');
    UPDATE tenants SET name='East',admin='alice@east.test',zone='Australia/Sydney',
      signature=CASE WHEN signature='机构 A' THEN 'East' ELSE signature END
      WHERE id=1 AND name='机构 A' AND admin='管理员 A';
    UPDATE tenants SET name='West',admin='bob@west.test',zone='Australia/Perth',
      signature=CASE WHEN signature='机构 B' THEN 'West' ELSE signature END
      WHERE id=2 AND name='机构 B' AND admin='管理员 B';
    CREATE UNIQUE INDEX IF NOT EXISTS tenant_admin ON tenants(admin COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS fixtures (name TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY,
      tenantId INTEGER NOT NULL REFERENCES tenants(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      englishName TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE (tenantId, code),
      UNIQUE (tenantId, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY,
      tenantId INTEGER NOT NULL REFERENCES tenants(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('draft','published','offline')),
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE (tenantId, code),
      UNIQUE (tenantId, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY,
      tenantId INTEGER NOT NULL REFERENCES tenants(id),
      studentId INTEGER NOT NULL,
      courseId INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('enrolled','completed','withdrawn')),
      createdAt TEXT NOT NULL,
      completedOn TEXT NOT NULL DEFAULT '',
      UNIQUE (tenantId, id),
      FOREIGN KEY (tenantId, studentId) REFERENCES students(tenantId, id),
      FOREIGN KEY (tenantId, courseId) REFERENCES courses(tenantId, id)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_enrollment
      ON enrollments(tenantId, studentId, courseId) WHERE status = 'enrolled';
    CREATE INDEX IF NOT EXISTS course_roster
      ON enrollments(tenantId, courseId, studentId, id DESC);
    CREATE TABLE IF NOT EXISTS enrollmentLogs (
      id INTEGER PRIMARY KEY,
      tenantId INTEGER NOT NULL REFERENCES tenants(id),
      enrollmentId INTEGER NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      operator TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (tenantId, enrollmentId) REFERENCES enrollments(tenantId, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS enrollment_history
      ON enrollmentLogs(tenantId, enrollmentId, id DESC);
  `)
}
