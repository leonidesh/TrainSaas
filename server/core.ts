import type { DatabaseSync } from 'node:sqlite'
import { DateTime, IANAZone } from 'luxon'

declare module 'fastify' {
  interface FastifyRequest {
    tenantId: number
  }
}

export class RequestError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message)
  }
}

export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
export const now = () => new Date().toISOString()
export function required(value: unknown, label: string) {
  const result = text(value)
  if (!result) throw new RequestError('请填写' + label)
  return result
}

export function timeZone(value: unknown) {
  const zone = text(value)
  if (!zone || !IANAZone.isValidZone(zone)) throw new RequestError('请选择有效时区')
  return zone
}

export function calendarDay(value: unknown, zone: string) {
  const day = text(value)
  const date = DateTime.fromISO(day, { zone })
  if (!date.isValid || date.toISODate() !== day) throw new RequestError('请填写有效日期')
  return date
}

// Only synchronous SQLite operations are allowed inside this block.
export function atomic<T>(db: DatabaseSync, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}
