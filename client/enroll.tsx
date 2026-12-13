import React, { useState } from 'react'
import { Button, Input, Modal, Form, Select, DatePicker, Drawer } from 'antd'
import { SearchOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  useWork,
  useAction,
  useLoad,
  options,
  includes,
  pick,
  today,
  local,
  past,
  Sheet,
  Grid,
  Log,
  Badge,
  Moment,
  Blank,
  type Row,
  type Overlay,
} from './shared'

function EnrollmentActions({ r, detail = false }: { r: Row; detail?: boolean }) {
  const { open, students } = useWork()
  const enabled = !!students.find((s) => s.id === r.studentId)?.active
  return (
    <div className="actions">
      {!detail && (
        <button className="copy" onClick={() => open('enrollment', r.id)}>
          详情
        </button>
      )}
      {r.status === 'enrolled' && (
        <>
          <button disabled={!enabled} className="copy" onClick={() => open('complete', [r])}>
            确认结业
          </button>
          <button className="copy danger" onClick={() => open('withdraw', r)}>
            退课
          </button>
        </>
      )}
      {r.status === 'completed' && (
        <>
          {r.certificateId && (
            <button className="copy" onClick={() => open('certificate', r.certificateId)}>
              查看证书
            </button>
          )}
          {(!r.certificateId || r.certificateStatus === 'revoked') && (
            <>
              <button disabled={!enabled} className="copy" onClick={() => open('issue', r)}>
                {r.certificateId ? '重新颁发' : '颁发证书'}
              </button>
              <button className="copy danger" onClick={() => open('undo', r)}>
                撤回结业
              </button>
            </>
          )}
        </>
      )}
    </div>
  )
}
export function EnrollmentTable({ scope }: { scope?: { studentId?: number; courseId?: number } }) {
  const { t, open, enrollments, students } = useWork()
  const [q, Q] = useState(''),
    [status, S] = useState<string>(),
    [range, D] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  const [ids, I] = useState<React.Key[]>([])
  const matches = (r: Row) => {
    if (
      (scope?.studentId && r.studentId !== scope.studentId) ||
      (scope?.courseId && r.courseId !== scope.courseId)
    )
      return false
    if (range) {
      const d = local(t, r.createdAt).toISODate()!
      if (d < range[0].format('YYYY-MM-DD') || d > range[1].format('YYYY-MM-DD')) return false
    }
    return (
      (!status || r.status === status) &&
      includes(q, r.studentName, r.courseName, r.studentCode, r.courseCode)
    )
  }
  const rows = enrollments.filter(matches)
  const active = new Set(students.filter((s) => s.active).map((s) => s.id))
  const selectable = (r: Row) => r.status === 'enrolled' && active.has(r.studentId)
  const eligible = rows.filter(selectable)
  const chosen = new Set(ids)
  const selected = eligible.filter((r) => chosen.has(r.id))
  const target = ids.length ? selected : eligible
  const filtered = !!(q.trim() || range || status)
  const reset = () => {
    Q('')
    S(undefined)
    D(null)
    I([])
  }
  const columns = [
    ...(!scope?.studentId
      ? [
          {
            title: '学员',
            render: (_: unknown, r: Row) => (
              <>
                <button className="copy" onClick={() => open('student', r.studentId)}>
                  {r.studentName}
                </button>
                <p className="small">{r.studentCode}</p>
              </>
            ),
          },
        ]
      : []),
    ...(!scope?.courseId
      ? [
          {
            title: '课程',
            render: (_: unknown, r: Row) => (
              <>
                <button className="copy" onClick={() => open('course', r.courseId)}>
                  {r.courseName}
                </button>
                <p className="small">{r.courseCode}</p>
              </>
            ),
          },
        ]
      : []),
    { title: '选课状态', width: 102, render: (_: unknown, r: Row) => <Badge status={r.status} /> },
    { title: '选课时间', width: 167, render: (_: unknown, r: Row) => <Moment value={r.createdAt} /> },
    { title: '结业日期', dataIndex: 'completedOn', width: 120, render: (v: string) => v || '—' },
    { title: '证书状态', width: 101, render: (_: unknown, r: Row) => <Badge status={r.certificateStatus} /> },
    {
      title: '操作',
      width: 225,
      fixed: 'right',
      render: (_: unknown, r: Row) => <EnrollmentActions r={r} />,
    },
  ]
  return (
    <>
      {!scope && (
        <div className="title">
          <div>
            <h1>选课管理</h1>
            <p>为学员选课、确认结业并颁发证书</p>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => open('enroll')}>
            新增选课
          </Button>
        </div>
      )}
      <div className="card">
        <div className="filter">
          <Input
            className="search"
            prefix={<SearchOutlined className="muted" />}
            placeholder="搜索学员、学号、课程名称或编号"
            allowClear
            value={q}
            onChange={(e) => {
              Q(e.target.value)
              I([])
            }}
          />
          <Select
            allowClear
            placeholder="全部状态"
            options={options(['enrolled', 'completed', 'withdrawn'])}
            value={status}
            onChange={(v) => {
              S(v)
              I([])
            }}
          />
          <DatePicker.RangePicker
            value={range}
            placeholder={['选课开始日期', '选课结束日期']}
            onChange={(v) => {
              D(v as [dayjs.Dayjs, dayjs.Dayjs] | null)
              I([])
            }}
          />
          {(q || range || status) && (
            <Button type="text" onClick={reset}>
              清空筛选
            </Button>
          )}
          {!scope?.courseId && !!selected.length && (
            <Button type="primary" onClick={() => open('complete', selected)}>
              批量结业（{selected.length}）
            </Button>
          )}
        </div>
        {!!scope?.courseId && (
          <div className="split completion-bar">
            <div className="flexline">
              <span>
                {filtered ? '筛选结果' : '本课程'}可结业 <b>{eligible.length}</b> 人
              </span>
              {ids.length > 0 ? (
                <Button size="small" type="link" onClick={() => I([])}>
                  取消选择
                </Button>
              ) : (
                <span className="small">默认跨页处理，勾选后只处理已选学员。</span>
              )}
            </div>
            <Button type="primary" disabled={!target.length} onClick={() => open('complete', target)}>
              批量结业（{ids.length ? '已选' : filtered ? '筛选' : '全部'} {target.length} 人）
            </Button>
          </div>
        )}
        <Grid
          rows={rows}
          columns={columns}
          compact={!!scope}
          width={scope ? 865 : 1020}
          resetKey={JSON.stringify([q, range, status])}
          select={
            rows.length
              ? {
                  selectedRowKeys: selected.map((r) => r.id),
                  preserveSelectedRowKeys: true,
                  onChange: I,
                  getCheckboxProps: (r: Row) => ({ disabled: !selectable(r) }),
                }
              : undefined
          }
          empty={
            <Blank
              large={!scope}
              empty={!!(q || status || range)}
              reset={reset}
              name="选课记录"
              desc="启用的学员可以选择已发布的课程。"
            />
          }
        />
      </div>
    </>
  )
}

function EnrollDialog({ complete, data }: { complete: boolean; data?: any }) {
  const { students, courses, t, api, back, refresh, dirty } = useWork()
  const { run, busy } = useAction()
  const [results, R] = useState<Row[]>()
  const [studentIds, S] = useState<number[]>(data?.studentIds || [])
  const [courseIds, C] = useState<number[]>(data?.courseIds || [])
  const [date, D] = useState(dayjs(today(t)))
  const studentsAvailable = students.filter((r) => r.active)
  const coursesAvailable = courses.filter((r) => r.status === 'published')
  const name = (list: Row[], id: number) => {
    const r = list.find((i) => i.id === id)
    return r ? r.name + ' · ' + r.code : '—'
  }
  const action = complete ? '确认结业' : '确认选课'
  const count = complete ? data.length : studentIds.length * courseIds.length
  const req = async () =>
    run(async () => {
      const payload = complete
        ? { ids: data.map((r: Row) => r.id), completedOn: date.format('YYYY-MM-DD') }
        : { studentIds, courseIds }
      R(await api(complete ? 'enrollments/complete' : 'enrollments', payload))
      dirty(false)
      refresh()
    })
  const failed = results?.filter((r) => !r.ok) || []
  const retry = () =>
    run(async () => {
      if (complete) {
        const retried: Row[] = await api('enrollments/complete', {
          ids: failed.map((r) => r.id),
          completedOn: date.format('YYYY-MM-DD'),
        })
        const byId = new Map(retried.map((r) => [r.id, r]))
        R(results!.map((r) => byId.get(r.id) ?? r))
        refresh()
        return
      }
      const updated: Row[] = []
      for (const r of results!) {
        if (r.ok) {
          updated.push(r)
          continue
        }
        const next = await api('enrollments', { studentIds: [r.studentId], courseIds: [r.courseId] })
        updated.push(next[0])
      }
      R(updated)
      refresh()
    })
  const columns = [
    { title: '学员', dataIndex: 'studentId', render: (v: number) => name(students, v) },
    { title: '课程', dataIndex: 'courseId', render: (v: number) => name(courses, v) },
  ]
  return (
    <Modal
      open
      title={results ? '操作结果' : complete ? (count > 1 ? '批量结业' : '确认结业') : '为学员选课'}
      onCancel={back}
      closable={!busy}
      keyboard={!busy}
      cancelButtonProps={{ disabled: busy }}
      styles={{ body: { maxHeight: 'calc(100dvh - 200px)', overflowY: 'auto' } }}
      confirmLoading={busy}
      width={640}
      maskClosable={false}
      footer={
        results ? (
          <div className="actions" style={{ justifyContent: 'flex-end' }}>
            {failed.length > 0 && (
              <Button loading={busy} onClick={retry}>
                仅重试未成功项
              </Button>
            )}
            <Button type="primary" disabled={busy} onClick={back}>
              完成
            </Button>
          </div>
        ) : undefined
      }
      okText={action}
      okButtonProps={{ disabled: !count || busy }}
      onOk={req}
    >
      {results ? (
        <div className="col">
          <p>
            共 {results.length} 条，成功 {results.length - failed.length} 条，未成功 {failed.length} 条。
          </p>
          <Grid
            compact
            rows={results}
            width={560}
            rowKey={(r: Row) => r.id ?? r.studentId + '-' + r.courseId}
            columns={[
              ...columns,
              {
                title: '结果',
                dataIndex: 'message',
                render: (v: string, r: Row) => (
                  <span style={{ color: r.ok ? '#10835a' : '#bd5f19' }}>{v}</span>
                ),
              },
            ]}
          />
        </div>
      ) : (
        <div className="col">
          <div className="inset">
            {t.name} ·{' '}
            {complete
              ? '将为 ' + data.length + ' 条选课记录确认结业'
              : '已选 ' +
                studentIds.length +
                ' 名学员、' +
                courseIds.length +
                ' 门课程，共 ' +
                count +
                ' 条选课记录'}
          </div>
          {complete ? (
            <>
              <div>结业日期（{t.zone}）</div>
              <DatePicker
                disabled={busy}
                value={date}
                allowClear={false}
                disabledDate={(v) => past(v, t)}
                onChange={(v) => {
                  D(v)
                  dirty(true)
                }}
              />
              <p>确认后仅更新结业状态。需要发证时，请另行颁发证书。</p>
              <Grid rows={data} columns={columns} compact width={550} />
            </>
          ) : (
            <>
              <div>选择学员</div>
              <Select
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="搜索姓名或学号，可多选"
                value={studentIds}
                options={pick(studentsAvailable)}
                notFoundContent="没有符合条件的启用学员"
                onChange={(v) => {
                  S(v)
                  dirty(true)
                }}
              />
              <div>选择课程</div>
              <Select
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="搜索课程名称或编号，可多选"
                value={courseIds}
                options={pick(coursesAvailable)}
                notFoundContent="没有符合条件的已发布课程"
                onChange={(v) => {
                  C(v)
                  dirty(true)
                }}
              />
              <p>每位选中学员都会加入所选的全部课程，已在读的课程将自动跳过。</p>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
function EnrollmentDetail({ id }: { id: number }) {
  const { api, enrollments, back, revision } = useWork()
  const r = enrollments.find((e) => e.id === id)
  const logs = useLoad<Row[]>(() => api('enrollments/' + id + '/logs'), [revision, id])
  return (
    <Drawer open title={'选课记录 #' + id} width={580} onClose={back}>
      {r && (
        <div className="col">
          <Sheet
            values={{
              学员: r.studentName,
              学号: r.studentCode,
              课程: r.courseName,
              课程编号: r.courseCode,
              选课状态: <Badge status={r.status} />,
              选课时间: <Moment value={r.createdAt} />,
              结业日期: r.completedOn,
              证书编号: r.certificateNumber,
            }}
          />
          <EnrollmentActions r={r} detail />
          {logs.data ? (
            <Log logs={logs.data} />
          ) : (
            <Blank name="操作记录" loading={logs.loading} retry={logs.retry} error={logs.error} />
          )}
        </div>
      )}
    </Drawer>
  )
}
export function EnrollmentOverlay({ kind, data }: Overlay) {
  const { api, refresh, back, dirty } = useWork()
  const { run, busy, message } = useAction()
  if (kind === 'enroll' || kind === 'complete')
    return <EnrollDialog complete={kind === 'complete'} data={data} />
  if (kind === 'enrollment') return <EnrollmentDetail id={data} />
  const label = kind === 'undo' ? '撤回结业' : '退课'
  return (
    <Modal
      open
      title={label}
      onCancel={back}
      okText={'确认' + label}
      confirmLoading={busy}
      okButtonProps={{ htmlType: 'submit', form: 'enrollReason', danger: true }}
    >
      <Form
        id="enrollReason"
        layout="vertical"
        onValuesChange={() => dirty(true)}
        onFinish={(v) =>
          run(async () => {
            await api('enrollments/' + data.id + '/' + kind, v)
            refresh()
            back()
            message.success('已' + label)
          })
        }
      >
        <p>
          确定为 {data.studentName}（{data.studentCode}）办理《{data.courseName}》{label}吗？
        </p>
        <Form.Item
          name="reason"
          label={label + '原因'}
          style={{ marginTop: 14 }}
          rules={[{ required: true, whitespace: true, message: '请填写原因' }]}
        >
          <Input.TextArea rows={3} maxLength={500} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
