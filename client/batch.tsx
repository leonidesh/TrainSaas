import { useEffect, useState } from 'react'
import { Button, DatePicker, Form, Modal, Progress, Select } from 'antd'
import { DownloadOutlined, PlusOutlined, RedoOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  Badge,
  Blank,
  Grid,
  Moment,
  Warning,
  options,
  past,
  pick,
  today,
  useAction,
  useLoad,
  useWork,
  type Overlay,
  type Row,
} from './shared'

type Result = 'issued' | 'failed' | 'skipped' | 'pending'
type Item = {
  studentId: number
  studentName: string
  studentCode: string
  enrollmentId: number
  status: Result
  number: string
  reason: string
}
type Batch = {
  id: number
  courseId: number
  courseName: string
  issuedOn: string
  expiresOn: string
  createdAt: string
  operator: string
  retryOf?: number
  items: Item[]
  issued: number
  skipped: number
  failed: number
  total: number
  done: boolean
  downloadable: number
}
type Input = { courseId: number; issuedOn: string; expiresOn: string }
const bodyStyle = { body: { maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto' as const } }
const count = (b: Batch) => b.issued + b.skipped + b.failed

function Results({ items, preview = false }: { items: Item[]; preview?: boolean }) {
  const [status, filter] = useState<string>()
  const rows = status ? items.filter((i) => i.status === status) : items
  const choices = preview ? ['pending', 'skipped'] : ['issued', 'skipped', 'failed', 'pending']
  return (
    <div className="col">
      <div className="split">
        <h3>
          {preview ? '学员名单' : '处理结果'} · {rows.length} 人
        </h3>
        <Select
          aria-label="筛选处理结果"
          placeholder="全部结果"
          style={{ width: 146 }}
          allowClear
          value={status}
          options={options(choices)}
          onChange={filter}
        />
      </div>
      <Grid
        rows={rows}
        compact
        rowKey="studentId"
        width={712}
        resetKey={status || ''}
        empty={<Blank name="学员" empty={!!status} reset={() => filter(undefined)} />}
        columns={[
          {
            title: '学员',
            width: 148,
            render: (_: unknown, r: Row) => (
              <>
                <b>{r.studentName}</b>
                <p className="small">{r.studentCode}</p>
              </>
            ),
          },
          { title: '选课记录', width: 86, render: (_: unknown, r: Row) => '#' + r.enrollmentId },
          {
            title: preview ? '预计结果' : '结果',
            width: 110,
            render: (_: unknown, r: Row) => <Badge status={r.status} />,
          },
          {
            title: '证书编号',
            width: 180,
            render: (_: unknown, r: Row) => <span className="mono">{r.number || '—'}</span>,
          },
          { title: '原因', render: (_: unknown, r: Row) => r.reason || '—' },
        ]}
      />
    </div>
  )
}

function Preview({ form, lock }: { form: Input; lock: (value: boolean) => void }) {
  const { api, t, back, open, dirty } = useWork()
  const { run, busy } = useAction()
  const [requestId] = useState(() => crypto.randomUUID())
  const { data, loading, error, retry } = useLoad<Item[]>(() => api('batches/preview', form), [])
  if (loading || error || !data)
    return <Blank name="课程名单" loading={loading} error={error} retry={retry} />
  if (!data.length) return <Blank name="选课记录" desc="请先为这门课程添加学员并确认结业。" />
  const pending = data.filter((i) => i.status === 'pending').length
  const submit = () =>
    run(async () => {
      lock(true)
      try {
        const batch = await api('batches', { ...form, requestId })
        dirty(false)
        back()
        open('batch', batch.id)
      } finally {
        lock(false)
      }
    })
  return (
    <>
      <div className="split inset">
        <b>
          {t.name} · 共 {data.length} 人
        </b>
        <div className="row">
          <span style={{ color: '#10835a' }}>预计颁发 {pending} 人</span>
          <span className="muted">跳过 {data.length - pending} 人</span>
        </div>
      </div>
      {!pending && <Warning>没有符合条件的学员，请核对结业情况、颁发日期和跳过原因。</Warning>}
      {form.expiresOn && form.expiresOn < today(t) && (
        <Warning>到期日期已过，生成的证书将按已过期归档，无法打包下载。</Warning>
      )}
      <Results items={data} preview />
      <div
        className="split"
        style={{
          position: 'sticky',
          bottom: 0,
          zIndex: 3,
          background: 'white',
          borderTop: '1px solid #e7ebf2',
          paddingTop: 14,
        }}
      >
        <p className="small">提交时会复核整门课程的发证资格，名单筛选不影响颁发范围。</p>
        <div className="row">
          <Button onClick={back} disabled={busy}>
            取消
          </Button>
          <Button type="primary" onClick={submit} loading={busy} disabled={!pending || busy}>
            确认颁发（{pending} 人）
          </Button>
        </div>
      </div>
    </>
  )
}

function CreateBatch({ initial }: { initial?: number }) {
  const { t, courses, back, dirty } = useWork()
  const [busy, lock] = useState(false)
  const [courseId, course] = useState<number | undefined>(initial)
  const [issuedOn, issue] = useState(today(t))
  const [expiresOn, expire] = useState('')
  const invalid = !!expiresOn && expiresOn < issuedOn
  return (
    <Modal
      open
      centered
      width={844}
      styles={bodyStyle}
      title="批量颁发证书"
      footer={null}
      onCancel={back}
      maskClosable={false}
      keyboard={!busy}
      closable={!busy}
    >
      <div className="col">
        <Form layout="vertical" disabled={busy}>
          <Form.Item label="课程" required style={{ marginBottom: 0 }}>
            <Select
              value={courseId}
              disabled={busy || initial !== undefined}
              showSearch
              optionFilterProp="label"
              options={pick(courses)}
              placeholder="请选择一门课程"
              notFoundContent="暂无课程"
              onChange={(id) => {
                course(id)
                dirty(true)
              }}
            />
          </Form.Item>
          <div className="twin">
            <Form.Item label={'颁发日期 · ' + t.zone} required style={{ marginBottom: 0 }}>
              <DatePicker
                value={dayjs(issuedOn)}
                allowClear={false}
                disabledDate={(date) => past(date, t)}
                onChange={(date) => {
                  issue(date.format('YYYY-MM-DD'))
                  dirty(true)
                }}
              />
            </Form.Item>
            <Form.Item
              label="到期日期"
              validateStatus={invalid ? 'error' : undefined}
              help={invalid ? '不得早于颁发日期' : undefined}
              style={{ marginBottom: 0 }}
            >
              <DatePicker
                placeholder="留空表示长期有效"
                value={expiresOn ? dayjs(expiresOn) : null}
                disabledDate={(date) => date.format('YYYY-MM-DD') < issuedOn}
                onChange={(date) => {
                  expire(date?.format('YYYY-MM-DD') || '')
                  dirty(true)
                }}
              />
            </Form.Item>
          </div>
        </Form>
        <p>按每位学员最近一次未退课的记录判断资格，已结业且尚未发过证的学员可参与。</p>
        {!!courseId && !invalid && (
          <Preview
            key={[courseId, issuedOn, expiresOn].join('/')}
            lock={lock}
            form={{ courseId, issuedOn, expiresOn }}
          />
        )}
      </div>
    </Modal>
  )
}

// Keep the last result visible while polling. Stop when the dialog closes or a task ends.
function usePolling<T>(path: string, incomplete: (data: T) => boolean, refreshOnLoad = true) {
  const { api, refresh } = useWork()
  const [n, retry] = useState(0)
  const [state, set] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    let active = true,
      timer: number | undefined
    let polling = false
    set({})
    async function read() {
      try {
        const data: T = await api(path)
        if (!active) return
        set({ data })
        if (incomplete(data)) {
          polling = true
          timer = window.setTimeout(read, 1000)
        } else if (polling || refreshOnLoad) refresh()
      } catch (e: any) {
        if (active) set({ error: e.message || '加载失败' })
      }
    }
    void read()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [path, n, refreshOnLoad])
  return { ...state, retry: () => retry(n + 1) }
}

const batchPath = (id?: number) => (id ? 'batches?courseId=' + id : 'batches')

export function CourseBatchActions({ courseId }: { courseId: number }) {
  const { open } = useWork()
  const { data, error, retry } = usePolling<Batch[]>(
    batchPath(courseId),
    (rows) => rows.some((row) => !row.done),
    false,
  )
  const running = data?.find((row) => !row.done)
  return (
    <div className="flexline">
      {error ? (
        <Button onClick={retry}>重新加载批次</Button>
      ) : (
        !!data?.length && (
          <Button type="link" onClick={() => open('batches', courseId)}>
            颁发记录
          </Button>
        )
      )}
      {running ? (
        <Button type="primary" onClick={() => open('batch', running.id)}>
          查看进度（{count(running)}/{running.total}）
        </Button>
      ) : (
        <Button
          type="primary"
          disabled={!data}
          icon={<SafetyCertificateOutlined />}
          onClick={() => open('batchNew', courseId)}
        >
          批量颁发证书
        </Button>
      )}
    </div>
  )
}

function History({ courseId }: { courseId?: number }) {
  const { open, back } = useWork()
  const { data, error, retry } = usePolling<Batch[]>(batchPath(courseId), (rows) => rows.some((r) => !r.done))
  return (
    <Modal open centered width={880} title="颁发批次" onCancel={back} styles={bodyStyle} footer={null}>
      <div className="col">
        <div className="split">
          <p>查看批量颁发进度、逐人结果及有效证书压缩包。</p>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!!courseId && (!data || data.some((r) => !r.done))}
            onClick={() => open('batchNew', courseId)}
          >
            批量颁发
          </Button>
        </div>
        {!data ? (
          <Blank name="颁发批次" loading={!error} error={error} retry={retry} />
        ) : (
          <Grid
            rows={data}
            compact
            width={775}
            empty={<Blank name="颁发批次" />}
            columns={[
              { title: '批次', width: 64, render: (_: unknown, r: Row) => '#' + r.id },
              {
                title: '课程',
                render: (_: unknown, r: Row) => (
                  <>
                    <b>{r.courseName}</b>
                    {r.retryOf && <p className="small">重试自 #{r.retryOf}</p>}
                  </>
                ),
              },
              {
                title: '提交时间',
                width: 154,
                render: (_: unknown, r: Row) => <Moment value={r.createdAt} />,
              },
              {
                title: '进度',
                width: 120,
                render: (_: unknown, r: Batch) =>
                  r.done ? (
                    '已完成'
                  ) : (
                    <span style={{ color: '#275fe3' }}>
                      处理中 {count(r)}/{r.total}
                    </span>
                  ),
              },
              {
                title: '颁发 / 跳过 / 失败',
                width: 170,
                render: (_: unknown, r: Row) => (
                  <span>
                    {r.issued} / {r.skipped} /{' '}
                    <span style={{ color: r.failed ? '#ce3139' : undefined }}>{r.failed}</span>
                  </span>
                ),
              },
              {
                title: '操作',
                width: 82,
                render: (_: unknown, r: Row) => (
                  <button className="copy" onClick={() => open('batch', r.id)}>
                    查看详情
                  </button>
                ),
              },
            ]}
          />
        )}
      </div>
    </Modal>
  )
}

function Detail({ id }: { id: number }) {
  const { api, back, open, t } = useWork()
  const { data: b, retry, error } = usePolling<Batch>('batches/' + id, (b) => !b.done)
  const { run, busy, download } = useAction()
  const [requestId] = useState(() => crypto.randomUUID())
  const rerun = () =>
    run(async () => {
      const { id: newId } = await api('batches/' + id + '/retry', { requestId })
      open('batch', newId)
    })
  const excluded = b ? b.issued - b.downloadable : 0
  return (
    <Modal
      open
      centered
      width={880}
      styles={bodyStyle}
      onCancel={back}
      title={'颁发批次 #' + id}
      footer={null}
    >
      {!b ? (
        <Blank name="批次详情" loading={!error} error={error} retry={retry} />
      ) : (
        <div className="col">
          <div>
            <h2>{b.courseName}</h2>
            <p>
              {t.name} · {b.operator} · <Moment value={b.createdAt} /> 提交
              {b.retryOf ? ' · 重试自批次 #' + b.retryOf : ''}
            </p>
            <p>
              颁发日期 {b.issuedOn} · {b.expiresOn ? '到期日期 ' + b.expiresOn : '长期有效'}（{t.zone}）
            </p>
          </div>
          <div className="inset" aria-live="polite">
            <div className="split">
              <b>
                {b.done ? '处理完成' : '正在处理'} · {count(b)} / {b.total} 人
              </b>
              <div className="flexline">
                <span style={{ color: '#10835a' }}>已颁发 {b.issued}</span>
                <span style={{ color: '#a86a0b' }}>已跳过 {b.skipped}</span>
                <span style={{ color: '#ce3139' }}>失败 {b.failed}</span>
              </div>
            </div>
            <Progress
              percent={Math.floor((count(b) * 100) / b.total)}
              format={(n) => n + '%'}
              style={{ marginTop: 6 }}
            />
            {!b.done && <p className="small">每秒更新一次。保持本机服务运行，关闭页面后仍会继续处理。</p>}
          </div>
          {b.done && (
            <div className="split">
              <p>
                {excluded > 0
                  ? '已排除 ' + excluded + ' 张过期或已吊销的证书。'
                  : '每张有效证书以证书编号命名。'}
              </p>
              <div className="flexline">
                {b.failed > 0 && (
                  <Button icon={<RedoOutlined />} disabled={busy} onClick={rerun}>
                    重试失败项（{b.failed}）
                  </Button>
                )}
                <Button
                  type="primary"
                  icon={<DownloadOutlined />}
                  disabled={!b.downloadable || busy}
                  loading={busy}
                  onClick={() => download('batches/' + id + '/zip', '证书批次-' + id + '.zip')}
                >
                  下载 ZIP（{b.downloadable} 张）
                </Button>
              </div>
            </div>
          )}
          <Results items={b.items} />
        </div>
      )}
    </Modal>
  )
}

export function BatchOverlay({ kind, data }: Overlay) {
  if (kind === 'batchNew') return <CreateBatch initial={data} />
  if (kind === 'batches') return <History courseId={data} />
  return <Detail id={data} />
}
