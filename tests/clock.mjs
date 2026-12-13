import { mock } from 'node:test'

// Only the isolated child process needs a frozen date. Keep real I/O and timeout timers.
export const stamp = '2026-01-10T13:30:00Z'
mock.timers.enable({ apis: ['Date'], now: Date.parse(stamp) })
