import React, { useState, useEffect } from 'react'
import { Button, DatePicker, Drawer, Image, Input, Modal, Select, Table } from 'antd'
import { DownloadOutlined, HistoryOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  useWork,
  useAction,
  useLoad,
  Pager,
  Blank,
  Badge,
  Log,
  Sheet,
  Warning,
  Moment,
  today,
  past,
  pick,
  options,
  query,
  type Row,
  type Overlay,
} from './shared'
import { BatchOverlay } from './batch'

const defaults = { page: 1, pageSize: 20, sort: 'issuedOn', order: 'desc' }
export function CertificateTable({ scope }: { scope?: { studentId?: number; courseId?: number } }) {
  const { t, api, courses, open, revision } = useWork()
  const { download, busy } = useAction()
  const { download: exportCsv, busy: exporting } = useAction()
  const [filters, F] = useState<Row>({})
  const [order, O] = useState(defaults)
  const change = (part: Row) => {
    F({ ...filters, ...part })
    O({ ...order, page: 1 })
  }
  const clear = () => {
    F({})
    O({ ...order, page: 1 })
  }
  const criteria = { ...filters, ...scope, sort: order.sort, order: order.order }
  const params = query({ ...criteria, page: order.page, pageSize: order.pageSize })
  const { data, loading, error, retry } = useLoad<{ items: Row[]; total: number }>(
    () => api('certificates?' + params),
    [revision, params],
  )
  const sorted = (key: string) => ({
    dataIndex: key,
    sorter: true,
    sortOrder: order.sort === key ? (order.order === 'asc' ? 'ascend' : 'descend') : null,
  })
  const detail = (c: Row) => open('certificate', c.id)
  const columns: any[] = [
    {
      title: '证书编号',
      ...sorted('number'),
      width: 206,
      render: (n: string, c: Row) => (
        <Button type="link" style={{ padding: 0 }} onClick={() => detail(c)}>
          {n}
        </Button>
      ),
    },
    { title: '学员', ...sorted('studentName'), width: 128, ellipsis: true },
    { title: '课程', dataIndex: 'courseName', ellipsis: true },
    { title: '颁发日期', ...sorted('issuedOn'), width: 136 },
    { title: '到期日期', ...sorted('expiresOn'), width: 136, render: (v: string) => v || '长期有效' },
    { title: '操作者', dataIndex: 'operator', width: 112 },
    { title: '状态', width: 106, render: (r: Row) => <Badge status={r.status} /> },
    {
      title: '操作',
      width: 112,
      fixed: 'right',
      render: (r: Row) => (
        <div className="row">
          <Button type="link" style={{ padding: 0 }} onClick={() => detail(r)}>
            详情
          </Button>
          {r.status === 'valid' && (
            <Button
              size="small"
              type="text"
              title="下载 PNG"
              disabled={busy}
              icon={<DownloadOutlined />}
              onClick={() => download('certificates/' + r.id + '/png', r.number + '.png')}
            />
          )}
        </div>
      ),
    },
  ]
  return (
    <>
      {!scope && (
        <div className="title">
          <div>
            <h1>证书管理</h1>
            <p>颁发日期和到期日期按机构时区 {t.zone} 显示</p>
          </div>
          <div className="flexline">
            <Button
              icon={<DownloadOutlined />}
              title="按当前筛选和排序导出全部匹配证书"
              loading={exporting}
              disabled={exporting || loading || !data?.total}
              onClick={() => exportCsv('certificates/export.csv?' + query(criteria), '证书名单.csv')}
            >
              导出 CSV
            </Button>
            <Button onClick={() => open('batches')} icon={<HistoryOutlined />}>
              颁发批次
            </Button>
            <Button onClick={() => open('batchNew')}>批量颁发</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => open('issue')}>
              颁发证书
            </Button>
          </div>
        </div>
      )}
      <div className={scope ? '' : 'card'}>
        {!scope && (
          <div className="filter">
            <Input
              prefix={<SearchOutlined />}
              style={{ width: 260 }}
              placeholder="输入学员姓名或证书编号"
              allowClear
              value={filters.q || ''}
              onChange={(e) => change({ q: e.target.value })}
            />
            <Input
              style={{ width: 135 }}
              placeholder="学号"
              allowClear
              value={filters.studentCode || ''}
              onChange={(e) => change({ studentCode: e.target.value })}
            />
            <Select
              showSearch
              optionFilterProp="label"
              style={{ width: 158 }}
              placeholder="全部课程"
              allowClear
              options={pick(courses)}
              value={filters.courseId}
              onChange={(courseId) => change({ courseId })}
            />
            <Select
              placeholder="全部操作者"
              allowClear
              options={[{ label: t.admin, value: t.admin }]}
              value={filters.operator}
              onChange={(operator) => change({ operator })}
            />
            <Select
              placeholder="全部状态"
              allowClear
              options={options(['valid', 'expired', 'revoked'])}
              value={filters.status}
              onChange={(status) => change({ status })}
            />
            <DatePicker.RangePicker
              placeholder={['颁发起始日', '颁发截止日']}
              value={filters.from ? [dayjs(filters.from), dayjs(filters.to)] : null}
              onChange={(_, d) => change({ from: d[0], to: d[1] })}
            />
            <Button type="text" onClick={clear}>
              重置
            </Button>
          </div>
        )}
        <Table<Row>
          size={scope ? 'small' : 'middle'}
          rowKey="id"
          dataSource={loading || error ? [] : data?.items || []}
          columns={columns}
          scroll={{ x: 1110 }}
          pagination={false}
          sortDirections={['ascend', 'descend', 'ascend']}
          onChange={(_, __, s) => {
            if (!Array.isArray(s))
              O({ ...order, page: 1, sort: String(s.field), order: s.order === 'ascend' ? 'asc' : 'desc' })
          }}
          locale={{
            emptyText: (
              <Blank
                name="证书"
                loading={loading}
                error={error}
                retry={retry}
                empty={!!query(filters)}
                reset={clear}
                desc="学员手动确认结业后，即可为其颁发证书。"
              />
            ),
          }}
        />
        {!!data?.total && (
          <Pager
            total={data.total}
            page={order.page}
            size={order.pageSize}
            change={(page, pageSize) => O({ ...order, page, pageSize })}
          />
        )}
      </div>
    </>
  )
}

function Issue({ record }: { record?: Row }) {
  const { t, enrollments, students, back, api, refresh, dirty } = useWork()
  const { run, busy, message } = useAction()
  const [id, I] = useState<number | undefined>(record?.id)
  const [issuedOn, D] = useState(today(t)),
    [expiresOn, E] = useState('')
  const [preview, P] = useState<{ url: string; body: Row }>()
  const [done, S] = useState<Row>()
  const eligible = enrollments.filter(
    (e) =>
      e.status === 'completed' &&
      (!e.certificateId || e.certificateStatus === 'revoked') &&
      students.some((s) => s.id === e.studentId && s.active),
  )
  const r = eligible.find((e) => e.id === id)
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url)
    },
    [preview],
  )
  const submit = () =>
    run(async () => {
      if (!preview) {
        const body = { enrollmentId: id, issuedOn, expiresOn, requestId: crypto.randomUUID() }
        const blob = await api('certificates/preview', body, 'POST', true)
        P({ url: URL.createObjectURL(blob), body })
      } else {
        const cert = await api('certificates', preview.body)
        S(cert)
        dirty(false)
        refresh()
        message.success('证书已颁发')
      }
    })
  return (
    <Modal
      title={done ? '颁发成功' : preview ? '确认颁发证书' : '颁发证书'}
      width={preview ? 740 : 560}
      open
      onCancel={back}
      maskClosable={false}
      footer={
        done ? (
          <div className="flexline" style={{ justifyContent: 'flex-end' }}>
            <Button onClick={back}>完成</Button>
            {done.status === 'valid' && (
              <Button type="primary" href={preview?.url} download={done.number + '.png'}>
                下载 PNG
              </Button>
            )}
          </div>
        ) : undefined
      }
      okText={preview ? '确认颁发' : '预览证书'}
      cancelText="取消"
      onOk={submit}
      confirmLoading={busy}
      okButtonProps={{ disabled: !r || !!(expiresOn && expiresOn < issuedOn) }}
    >
      {preview ? (
        <div className="col">
          <Image preview={false} alt="证书预览" src={preview.url} />
          {!done && (
            <Button type="link" disabled={busy} onClick={() => P(undefined)}>
              修改颁发信息
            </Button>
          )}
        </div>
      ) : (
        <div className="col">
          <b>已结业的选课记录</b>
          <Select
            value={id}
            showSearch
            optionFilterProp="label"
            placeholder="搜索学员、学号或课程"
            notFoundContent="暂无符合条件的结业记录"
            onChange={(v) => {
              I(v)
              dirty(true)
            }}
            options={eligible.map((e) => ({
              value: e.id,
              label:
                e.studentName +
                ' · ' +
                e.studentCode +
                ' / ' +
                e.courseName +
                ' · #' +
                e.id +
                ' · ' +
                e.completedOn +
                (e.certificateStatus === 'revoked' ? '（重新颁发）' : ''),
            }))}
          />
          {r?.certificateStatus === 'revoked' && <Warning>原证书已吊销，重新颁发将生成新编号。</Warning>}
          <div className="twin">
            <div className="col">
              <b>颁发日期</b>
              <DatePicker
                allowClear={false}
                value={dayjs(issuedOn)}
                disabledDate={(d) => past(d, t) || !!(r && d.format('YYYY-MM-DD') < r.completedOn)}
                onChange={(d) => {
                  D(d.format('YYYY-MM-DD'))
                  dirty(true)
                }}
              />
            </div>
            <div className="col">
              <b>到期日期</b>
              <DatePicker
                placeholder="长期有效"
                value={expiresOn ? dayjs(expiresOn) : null}
                disabledDate={(d) => d.format('YYYY-MM-DD') < issuedOn}
                onChange={(d) => {
                  E(d?.format('YYYY-MM-DD') || '')
                  dirty(true)
                }}
              />
            </div>
          </div>
          <p>机构时区 {t.zone}。颁发日期不得早于结业日期，到期日当天仍有效。</p>
          {expiresOn && expiresOn < issuedOn && <Warning>到期日期不能早于颁发日期</Warning>}
        </div>
      )}
    </Modal>
  )
}
function Detail({ id }: { id: number }) {
  const { api, t, revision, refresh, open, back, enrollments, dirty } = useWork()
  const { download, busy, message, run } = useAction()
  const load = useLoad<Row>(() => api('certificates/' + id), [revision, id])
  const c = load.data
  const [revoke, R] = useState(false),
    [reason, V] = useState('')
  const [img, M] = useState('')
  useEffect(() => {
    if (c?.status !== 'valid') {
      M('')
      return
    }
    let alive = true,
      url = ''
    api('certificates/' + id + '/png', undefined, 'GET', true)
      .then((blob) => {
        if (alive) {
          url = URL.createObjectURL(blob)
          M(url)
        }
      })
      .catch(() => {
        if (alive) message.error('原图加载失败')
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, c?.status])
  const e = enrollments.find((e) => e.id === c?.enrollmentId)
  const cancel = () => {
    R(false)
    V('')
    dirty(false)
  }
  return (
    <Drawer title="证书详情" open onClose={back} width={660}>
      {!c ? (
        <Blank name="证书" {...load} />
      ) : (
        <div className="col">
          <div className="split">
            <b>{c.number}</b>
            <Badge status={c.status} />
          </div>
          {img && c.status === 'valid' && <Image alt="证书原图" src={img} />}
          <Sheet
            values={{
              学员: c.studentName,
              学号: c.studentCode,
              课程: c.courseName,
              选课记录: (
                <Button
                  type="link"
                  style={{ padding: 0, height: 'auto' }}
                  onClick={() => open('enrollment', c.enrollmentId)}
                >
                  #{c.enrollmentId} · 第 {c.attempt} 次结业
                </Button>
              ),
              结业日期: c.completedOn,
              颁发日期: c.issuedOn,
              到期日期: c.expiresOn || '长期有效',
              机构时区: t.zone,
              操作者: c.operator,
              实际颁发时间: (
                <>
                  <Moment value={c.createdAt} zone={t.zone} />
                  <p>机构时区 · {t.zone}</p>
                </>
              ),
            }}
          />
          <div className="flexline">
            {c.status === 'valid' && (
              <Button
                type="primary"
                icon={<DownloadOutlined />}
                loading={busy}
                onClick={() => download('certificates/' + id + '/png', c.number + '.png')}
              >
                下载 PNG
              </Button>
            )}
            {c.status !== 'revoked' ? (
              <Button danger onClick={() => R(true)}>
                吊销证书
              </Button>
            ) : (
              e?.certificateId === id &&
              e?.status === 'completed' && (
                <Button type="primary" onClick={() => open('issue', e)}>
                  重新颁发
                </Button>
              )
            )}
          </div>
          <Log logs={c.logs} />
          <Modal
            open={revoke}
            title="确认吊销这张证书？"
            okText="确认吊销"
            okButtonProps={{ danger: true, disabled: !reason.trim() }}
            confirmLoading={busy}
            onCancel={cancel}
            onOk={() =>
              run(async () => {
                await api('certificates/' + id + '/revoke', { reason })
                cancel()
                refresh()
                load.retry()
                message.success('证书已吊销')
              })
            }
          >
            <div className="col">
              <b>
                {c.studentName} · {c.courseName} · {c.number}
              </b>
              <Warning>吊销后无法恢复，该证书将不能下载。</Warning>
              <Input.TextArea
                rows={3}
                placeholder="请填写吊销原因"
                value={reason}
                onChange={(e) => {
                  V(e.target.value)
                  dirty(true)
                }}
              />
            </div>
          </Modal>
        </div>
      )}
    </Drawer>
  )
}
export function CertificateOverlay({ kind, data }: Overlay) {
  if (kind === 'certificate') return <Detail id={data} />
  if (kind === 'issue') return <Issue record={data} />
  return <BatchOverlay kind={kind} data={data} />
}
