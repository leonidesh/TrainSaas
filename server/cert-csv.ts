import type { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { Worker } from 'node:worker_threads'

export type CsvQuery = { sql: string; values: Array<number | string>; zone: string }
const states = { valid: '有效', expired: '已过期', revoked: '已吊销' }
const header = '\uFEFF证书编号,学员,课程,颁发日期,到期日期,操作者,状态,学号,实际颁发时间\r\n'

function escapeCell(value: string) {
  // Spreadsheet apps interpret formula prefixes even inside quoted fields.
  const safe = /^[=+@\-\t\r]/.test(value) ? "'" + value : value
  return /[,"\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

export function* csvChunks(db: DatabaseSync, query: CsvQuery) {
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: query.zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const formatted = new Map<string, string>()
  const rows = db.prepare(query.sql).iterate(...query.values)
  let chunk = header
  for (const record of rows) {
    const row = record as Record<string, string>
    let timestamp = formatted.get(row.createdAt)
    if (!timestamp) {
      timestamp = date.format(new Date(row.createdAt))
      if (formatted.size >= 512) formatted.clear()
      formatted.set(row.createdAt, timestamp)
    }
    chunk +=
      [
        row.number,
        row.studentName,
        row.courseName,
        row.issuedOn,
        row.expiresOn || '长期有效',
        row.operator,
        states[row.status as keyof typeof states],
        row.studentCode,
        timestamp,
      ]
        .map(escapeCell)
        .join(',') + '\r\n'
    if (chunk.length >= 32768) {
      yield chunk
      chunk = ''
    }
  }
  if (chunk) yield chunk
}

export function certificateStream(db: DatabaseSync, query: CsvQuery) {
  const path = db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get()?.file
  // An in-memory test DB cannot be reopened by a separate thread.
  if (!path) return Readable.from(csvChunks(db, query), { objectMode: false })
  const worker = new Worker(new URL('./cert-csv-worker.js', import.meta.url), { workerData: { path, query } })
  // One _read request authorizes one chunk. A paused socket stops further SQLite iteration.
  const stream = new Readable({
    read() {
      worker.postMessage('next')
    },
    destroy(error, done) {
      void worker.terminate()
      done(error)
    },
  })
  let complete = false
  worker.on('message', (chunk: string | null) => {
    complete = chunk === null
    stream.push(chunk)
  })
  worker.on('error', (err) => stream.destroy(err))
  worker.on('exit', () => {
    if (!stream.destroyed && !complete) {
      stream.destroy(new Error('导出线程意外结束'))
    }
  })
  return stream
}
