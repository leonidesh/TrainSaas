import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Pagination, Spin, Table, Tooltip } from 'antd'
import { ExclamationCircleOutlined, SearchOutlined, InboxOutlined } from '@ant-design/icons'
import { DateTime } from 'luxon'
import dayjs from 'dayjs'

export type Row = Record<string, any>
export type Page = 'students' | 'courses' | 'enrollments' | 'certificates' | 'settings'
export interface Tenant {
  id: number
  name: string
  token: string
  zone: string
  userZone: string
  signature: string
  admin: string
  logo: string
  updatedAt?: string
}
export interface Overlay {
  kind: string
  data?: any
}
export const labels: Record<string, string> = {
  students: '学员管理',
  courses: '课程管理',
  enrollments: '选课管理',
  certificates: '证书管理',
  settings: '系统设置',
  batches: '颁发批次',
  draft: '草稿',
  published: '已发布',
  offline: '已下架',
  enrolled: '已选课',
  completed: '已结业',
  withdrawn: '已退课',
  valid: '有效',
  expired: '已过期',
  revoked: '已吊销',
  active: '启用',
  inactive: '停用',
  pending: '待颁发',
  issued: '已颁发',
  skipped: '已跳过',
  failed: '失败',
  running: '处理中',
}
export const options = (items: string[]) => items.map((value) => ({ value, label: labels[value] || value }))
export const pick = (items: Row[]) => items.map((i) => ({ value: i.id, label: i.name + ' · ' + i.code }))
export const includes = (q: string, ...values: string[]) =>
  values.some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()))
export function zoneOf(t: Tenant) {
  return t.userZone || Intl.DateTimeFormat().resolvedOptions().timeZone || t.zone || 'UTC'
}
export function today(t: Tenant) {
  return DateTime.now().setZone(t.zone).toISODate()!
}
export function local(t: Tenant, time: string) {
  return DateTime.fromISO(time, { zone: 'utc' }).setZone(zoneOf(t))
}
export function Moment({ value, zone }: { value: string; zone?: string }) {
  const { t } = useWork()
  const date = zone ? DateTime.fromISO(value, { zone: 'utc' }).setZone(zone) : local(t, value)
  return value ? (
    <Tooltip title={date.toFormat('yyyy-MM-dd HH:mm:ss ZZZZ') + ' (' + date.toFormat('ZZ') + ')'}>
      <span style={{ whiteSpace: 'nowrap' }}>{date.toFormat('yyyy-MM-dd HH:mm')}</span>
    </Tooltip>
  ) : (
    <>—</>
  )
}
export function Badge({ status }: { status: string }) {
  const [color, background] = ['active', 'published', 'completed', 'valid', 'issued'].includes(status)
    ? ['#10835a', '#e9f9f2']
    : ['enrolled', 'pending', 'running'].includes(status)
      ? ['#275fe3', '#edf4ff']
      : ['failed', 'revoked'].includes(status)
        ? ['#ce3139', '#ffefef']
        : ['expired', 'skipped'].includes(status)
          ? ['#a86a0b', '#fff5dd']
          : ['#637187', '#eef1f6']
  return status ? (
    <span className="badge" style={{ background, color }}>
      {labels[status] || status}
    </span>
  ) : (
    <>—</>
  )
}
export const fromFile = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(Error('无法读取文件'))
    r.readAsDataURL(file)
  })
export async function request(
  t: Tenant | null,
  url: string,
  body?: any,
  method = body ? 'POST' : 'GET',
  binary = false,
) {
  const r = await fetch('/api/' + url, {
    method,
    headers: {
      ...(t ? { Authorization: 'Bearer ' + t.token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).message || '请求失败，请稍后重试')
  return binary ? r.blob() : r.json()
}
export const query = (obj: Row) =>
  new URLSearchParams(Object.entries(obj).filter(([, v]) => v != null && v !== '')).toString()
export function useLoad<T>(loader: () => Promise<T>, deps: any[]) {
  const [seq, retry] = React.useReducer((x) => x + 1, 0)
  const [state, set] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: true })
  useEffect(() => {
    let alive = true
    set((old) => ({ loading: true, data: old.data }))
    loader()
      .then((data) => alive && set({ data, loading: false }))
      .catch((e) => alive && set({ error: e.message, loading: false }))
    return () => {
      alive = false
    }
  }, [...deps, seq])
  return { ...state, retry }
}
interface Workspace {
  t: Tenant
  students: Row[]
  courses: Row[]
  enrollments: Row[]
  revision: number
  api: (url: string, body?: any, method?: string, binary?: boolean) => Promise<any>
  open: (kind: string, data?: any) => void
  close: () => void
  back: () => void
  refresh: () => void
  navigate: (page: Page) => void
  setTenant: (t: Tenant) => void
  dirty: (value: boolean) => void
}
export const Context = createContext<Workspace>(null!)
export const useWork = () => useContext(Context)
export function useAction() {
  const [busy, set] = useState(false),
    lock = useRef(false)
  const { message } = App.useApp()
  const { api } = useWork()
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    set(true)
    try {
      await action()
    } catch (e: any) {
      message.error(e.message || '操作失败，请重试')
    } finally {
      lock.current = false
      set(false)
    }
  }
  const download = (path: string, name: string) =>
    run(async () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await api(path, undefined, 'GET', true))
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    })
  return { run, busy, download, message }
}
export function Blank({
  name,
  empty = false,
  reset,
  error,
  retry,
  loading,
  large = false,
  children,
  desc,
}: {
  name: string
  empty?: boolean
  reset?: () => void
  error?: string
  retry?: () => void
  loading?: boolean
  large?: boolean
  children?: React.ReactNode
  desc?: string
}) {
  return (
    <div className={'blank' + (large ? ' large' : '')}>
      {loading ? (
        <>
          <Spin size="large" />
          <p>正在加载{name}…</p>
        </>
      ) : error ? (
        <>
          <ExclamationCircleOutlined className="bigicon" />
          <h3>{name}加载失败</h3>
          <p>{error}</p>
          <Button onClick={retry}>重试</Button>
        </>
      ) : empty ? (
        <>
          <SearchOutlined className="bigicon" />
          <h3>未找到符合条件的{name}</h3>
          <Button type="link" onClick={reset}>
            清空筛选
          </Button>
        </>
      ) : (
        <>
          {name === '学员' && large ? <img src="/empty.svg" alt="" /> : <InboxOutlined className="bigicon" />}
          <h3>暂无{name}</h3>
          {desc && <p>{desc}</p>}
          {children}
        </>
      )}
    </div>
  )
}
export function Pager({
  total,
  page,
  size,
  change,
}: {
  total: number
  page: number
  size: number
  change: (page: number, size: number) => void
}) {
  return (
    <div className="paging row">
      <Pagination
        showSizeChanger
        pageSizeOptions={[10, 20, 50]}
        current={page}
        pageSize={size}
        total={total}
        showTotal={(n) => '共 ' + n + ' 条'}
        onChange={(p, s) => change(size === s ? p : 1, s)}
      />
    </div>
  )
}
export function Grid({
  rows,
  columns,
  width = 780,
  empty,
  select,
  compact = false,
  rowKey = 'id',
  resetKey = '',
}: {
  rows: Row[]
  columns: any[]
  width?: number
  empty?: React.ReactNode
  select?: any
  compact?: boolean
  rowKey?: any
  resetKey?: string
}) {
  const [size, S] = useState(compact ? 10 : 20),
    [page, P] = useState(1)
  useEffect(() => P(1), [resetKey])
  const current = Math.min(page, Math.ceil(rows.length / size) || 1)
  return (
    <>
      <Table<Row>
        columns={columns}
        rowKey={rowKey}
        rowSelection={select}
        dataSource={rows.slice((current - 1) * size, current * size)}
        size={compact ? 'small' : 'middle'}
        pagination={false}
        scroll={rows.length ? { x: width } : undefined}
        locale={{ emptyText: empty || <Blank name="记录" /> }}
      />
      {(!compact || rows.length > 10) && (
        <Pager
          total={rows.length}
          size={size}
          page={current}
          change={(p, s) => {
            P(p)
            S(s)
          }}
        />
      )}
    </>
  )
}
export function Log({ logs }: { logs: Row[] }) {
  return (
    <div className="col">
      <h3>操作历史</h3>
      {logs?.length ? (
        logs.map((r, i) => (
          <div className="inset" key={i}>
            <div className="split">
              <b>{r.action}</b>
              <Moment value={r.createdAt} />
            </div>
            <p>
              {r.operator}
              {r.batchId ? ' · 批次 #' + r.batchId : ''}
              {r.reason ? ' · ' + r.reason : ''}
            </p>
          </div>
        ))
      ) : (
        <p>暂无操作记录</p>
      )}
    </div>
  )
}
export function Sheet({ values }: { values: Record<string, React.ReactNode> }) {
  return (
    <div className="sheet">
      {Object.entries(values).map(([name, value]) => (
        <div key={name}>
          <p>{name}</p>
          {value || '—'}
        </div>
      ))}
    </div>
  )
}
export const labelOf = (row: Row) => row.name + ' · ' + row.code
export const past = (date: dayjs.Dayjs, t: Tenant) => date.format('YYYY-MM-DD') > today(t)
export function Warning({ children }: { children: React.ReactNode }) {
  return <Alert showIcon type="warning" message={children} />
}
