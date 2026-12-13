import React, { useState } from 'react'
import {
  Button,
  Input,
  Select,
  Modal,
  Form,
  Upload,
  App,
  Drawer,
  Radio,
  Avatar,
  Tabs,
  Checkbox,
  Dropdown,
} from 'antd'
import {
  SearchOutlined,
  PlusOutlined,
  UploadOutlined,
  DownloadOutlined,
  MoreOutlined,
  InboxOutlined,
  ReadOutlined,
} from '@ant-design/icons'
import {
  useWork,
  useAction,
  options,
  includes,
  Blank,
  Moment,
  Grid,
  Badge,
  fromFile,
  Sheet,
  Warning,
  type Row,
  type Overlay,
} from './shared'
import { EnrollmentTable } from './enroll'
import { CertificateTable } from './cert'
import { CourseBatchActions } from './batch'

const phoneKey = (phone: string) => phone?.replace(/[\s()-]/g, '') || ''
const emailKey = (email: string) => email?.trim().toLowerCase() || ''

function validateImport(rows: Row[], students: Row[]) {
  const emails = new Set(students.map((s) => emailKey(s.email)))
  const phones = new Set(students.map((s) => phoneKey(s.phone)))
  return rows.map((r) => {
    const phone = phoneKey(r.phone),
      email = emailKey(r.email)
    const warning = [phone && phones.has(phone) && '电话重复', email && emails.has(email) && '邮箱重复']
      .filter(Boolean)
      .join('、')
    if (!r.error) {
      emails.add(email)
      phones.add(phone)
    }
    return { ...r, warning }
  })
}

export function Directory({ student }: { student: boolean }) {
  const { students, courses, open } = useWork()
  const { download, busy } = useAction()
  const [q, Q] = useState(''),
    [category, C] = useState<string>(),
    [status, S] = useState<string>()
  const [ids, I] = useState<React.Key[]>([])
  const rows = (student ? students : courses).filter(
    (r) =>
      includes(q, r.name, r.code, ...(student ? [r.email, r.phone] : [])) &&
      (!category || category === r.category) &&
      (!status || status === (student ? (r.active ? 'active' : 'inactive') : r.status)),
  )
  const name = student ? '学员' : '课程'
  const edit = (data?: Row) => open(student ? 'editStudent' : 'editCourse', data)
  const view = (r: Row) => open(student ? 'student' : 'course', r.id)
  const reset = () => {
    Q('')
    C(undefined)
    S(undefined)
    I([])
  }
  const columns = [
    {
      title: student ? '学号' : '课程编号',
      dataIndex: 'code',
      width: '13%',
      render: (v: string) => <span className="mono">{v}</span>,
    },
    {
      title: student ? '姓名' : '课程名称',
      dataIndex: 'name',
      width: student ? '16%' : '28%',
      render: (v: string, r: Row) => (
        <button className="copy" onClick={() => view(r)}>
          {v}
        </button>
      ),
    },
    ...(student
      ? [
          { title: '邮箱', dataIndex: 'email', render: (v: string) => v || '—' },
          { title: '电话', dataIndex: 'phone', width: '14%', render: (v: string) => v || '—' },
        ]
      : [{ title: '分类', dataIndex: 'category', render: (v: string) => v || '未分类' }]),
    {
      title: '状态',
      width: student ? 85 : 101,
      render: (_: unknown, r: Row) => (
        <Badge status={student ? (r.active ? 'active' : 'inactive') : r.status} />
      ),
    },
    { title: '创建时间', dataIndex: 'createdAt', width: 166, render: (v: string) => <Moment value={v} /> },
    {
      title: '操作',
      width: 155,
      fixed: 'right',
      render: (_: unknown, r: Row) => (
        <div className="actions">
          <button className="copy" onClick={() => view(r)}>
            详情
          </button>
          <button className="copy" onClick={() => edit(r)}>
            编辑
          </button>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'enroll',
                  label: student ? '选课' : '添加学员',
                  disabled: student ? !r.active : r.status !== 'published',
                },
                {
                  key: 'toggle',
                  label: student ? (r.active ? '停用' : '恢复') : r.status === 'published' ? '下架' : '发布',
                  danger: student ? !!r.active : r.status === 'published',
                },
              ],
              onClick: ({ key }) =>
                key === 'enroll'
                  ? open('enroll', student ? { studentIds: [r.id] } : { courseIds: [r.id] })
                  : open('toggle', { student, r }),
            }}
          >
            <Button size="small" type="text" aria-label="更多操作" icon={<MoreOutlined />} />
          </Dropdown>
        </div>
      ),
    },
  ]
  return (
    <>
      <div className="title">
        <div>
          <h1>{name}管理</h1>
          <p>{student ? '管理学员档案、选课记录和已获证书' : '维护课程信息、发布状态和学员名单'}</p>
        </div>
        <div className="flexline">
          {student && (
            <>
              <Button
                icon={<DownloadOutlined />}
                disabled={!rows.length}
                loading={busy}
                onClick={() =>
                  download(
                    'students/export' +
                      (students.length === rows.length ? '' : '?ids=' + rows.map((r) => r.id).join(',')),
                    '学员名单.xlsx',
                  )
                }
              >
                导出名单
              </Button>
              <Button icon={<UploadOutlined />} onClick={() => open('import')}>
                导入学员
              </Button>
            </>
          )}
          <Button type="primary" icon={<PlusOutlined />} onClick={() => edit()}>
            新增{name}
          </Button>
        </div>
      </div>
      <div className="card">
        <div className="filter">
          <Input
            className="search"
            prefix={<SearchOutlined className="muted" />}
            placeholder={student ? '搜索姓名、学号、邮箱或电话' : '搜索课程名称或编号'}
            value={q}
            allowClear
            onChange={(e) => {
              Q(e.target.value)
              I([])
            }}
          />
          {!student && (
            <Select
              placeholder="全部分类"
              allowClear
              options={options([...new Set(courses.map((r) => r.category).filter(Boolean))])}
              value={category}
              onChange={C}
            />
          )}
          <Select
            placeholder="全部状态"
            allowClear
            options={options(student ? ['active', 'inactive'] : ['draft', 'published', 'offline'])}
            value={status}
            onChange={(v) => {
              S(v)
              I([])
            }}
          />
          {(q || category || status) && (
            <Button type="text" onClick={reset}>
              清空筛选
            </Button>
          )}
          <span className="fill" />
          {student && ids.length > 0 ? (
            <>
              <span>已选 {ids.length} 人</span>
              <Button onClick={() => I([])}>取消选择</Button>
              <Button type="primary" onClick={() => open('enroll', { studentIds: ids })}>
                批量选课
              </Button>
            </>
          ) : (
            <span className="muted">
              共 {rows.length} {student ? '名学员' : '门课程'}
            </span>
          )}
        </div>
        <Grid
          {...{ rows, columns }}
          width={student ? 992 : 820}
          resetKey={JSON.stringify([q, status, category])}
          select={
            student && rows.length
              ? {
                  selectedRowKeys: ids,
                  onChange: I,
                  preserveSelectedRowKeys: true,
                  getCheckboxProps: (r: Row) => ({ disabled: !r.active }),
                }
              : undefined
          }
          empty={
            <Blank
              name={name}
              large
              empty={!!(q || category || status)}
              reset={reset}
              desc={
                student
                  ? '新增第一位学员，或通过 Excel 批量导入学员档案。'
                  : '创建并发布第一门课程，即可为学员选课。'
              }
            >
              <div className="flexline">
                <Button icon={<PlusOutlined />} onClick={() => edit()}>
                  新增{name}
                </Button>
                {student && (
                  <Button type="link" onClick={() => open('import')}>
                    从 Excel 导入
                  </Button>
                )}
              </div>
            </Blank>
          }
        />
      </div>
    </>
  )
}
function Edit({ student, data }: { student: boolean; data?: Row }) {
  const { api, refresh, students, courses, back, dirty } = useWork()
  const { run, message, busy } = useAction()
  const { modal } = App.useApp()
  const label = student ? '学员' : '课程'
  function save(v: Row) {
    for (const key in v) if (typeof v[key] === 'string') v[key] = v[key].trim()
    const duplicate = (student ? students : courses).filter(
      (r) =>
        r.id !== data?.id &&
        (student
          ? (phoneKey(v.phone) && phoneKey(r.phone) === phoneKey(v.phone)) ||
            (v.email && emailKey(r.email) === emailKey(v.email))
          : r.name === v.name),
    )
    const commit = () =>
      run(async () => {
        const path = student ? 'students' : 'courses'
        await api(
          path + (data ? '/' + data.id : ''),
          { ...v, updatedAt: data?.updatedAt },
          data ? 'PATCH' : 'POST',
        )
        message.success(label + '已保存')
        refresh()
        back()
      })
    if (duplicate.length)
      modal.confirm({
        title: student ? '存在相同的邮箱或电话' : '存在同名课程',
        content: (
          <>
            {duplicate.map((r) => (
              <p key={r.id}>
                {r.code} · {r.name}
              </p>
            ))}
            <p>请核对后确认是否继续保存。</p>
          </>
        ),
        okText: '继续保存',
        onOk: commit,
      })
    else commit()
  }
  return (
    <Modal
      open
      title={(data ? '编辑' : '新增') + label}
      confirmLoading={busy}
      onCancel={back}
      okText="保存"
      okButtonProps={{ htmlType: 'submit', form: 'edit' }}
      maskClosable={false}
    >
      <Form
        id="edit"
        layout="vertical"
        initialValues={data || { status: 'draft' }}
        onFinish={save}
        onValuesChange={() => dirty(true)}
      >
        <Form.Item
          label={student ? '姓名' : '课程名称'}
          name="name"
          rules={[{ required: true, whitespace: true, message: '请填写' + (student ? '姓名' : '课程名称') }]}
        >
          <Input autoFocus maxLength={128} placeholder={student ? '请输入学员姓名' : '请输入课程名称'} />
        </Form.Item>
        {student ? (
          <>
            <Form.Item name="englishName" label="英文名">
              <Input maxLength={128} />
            </Form.Item>
            <Form.Item name="email" label="邮箱">
              <Input maxLength={254} />
            </Form.Item>
            <Form.Item name="phone" label="电话">
              <Input placeholder="支持国际区号" maxLength={40} />
            </Form.Item>
          </>
        ) : (
          <>
            <Form.Item name="category" label="课程分类">
              <Input maxLength={64} placeholder="例如：专业技能" />
            </Form.Item>
            <Form.Item name="description" label="课程简介">
              <Input.TextArea rows={4} maxLength={2000} />
            </Form.Item>
            {!data && (
              <Form.Item name="status" label="课程状态">
                <Radio.Group options={options(['draft', 'published'])} />
              </Form.Item>
            )}
          </>
        )}
        {!data && <p>保存后系统将自动生成{student ? '学号' : '课程编号'}。</p>}
      </Form>
    </Modal>
  )
}
function ImportDialog() {
  const { api, refresh, back, dirty, students } = useWork()
  const { download, busy, run, message } = useAction()
  const [draftRows, R] = useState<Row[]>([]),
    [name, N] = useState(''),
    [done, D] = useState(0)
  const rows: Row[] = React.useMemo(() => validateImport(draftRows, students), [draftRows, students])
  const [ack, A] = useState(false)
  const warning = rows.some((r) => r.warning)
  const valid = rows.filter((r) => !r.error)
  const commit = () =>
    run(async () => {
      const result: Row[] = await api('students/import', { rows: valid })
      const codes = new Map(result.map((r) => [r.row, r]))
      const left = rows
        .filter((r) => !codes.get(r.row)?.code)
        .map((r) => ({ ...r, error: codes.get(r.row)?.error || r.error }))
      const count = rows.length - left.length
      refresh()
      D(done + count)
      R(left)
      A(false)
      if (!left.length) {
        message.success('已导入 ' + (count + done) + ' 名学员')
        back()
      }
    })
  return (
    <Modal
      width={820}
      title="导入学员"
      open
      onCancel={back}
      maskClosable={false}
      confirmLoading={busy}
      okButtonProps={{ disabled: !valid.length || (warning && !ack) }}
      okText={'确认导入 ' + valid.length + ' 人'}
      onOk={commit}
    >
      <div className="col">
        <div className="split">
          <p>请按模板填写姓名、英文名、邮箱和电话，姓名必填。</p>
          <Button
            icon={<DownloadOutlined />}
            onClick={() => download('students/template', '学员导入模板.xlsx')}
          >
            下载模板
          </Button>
        </div>
        <Upload.Dragger
          disabled={busy}
          showUploadList={false}
          accept=".xlsx"
          beforeUpload={(file) => {
            run(async () => {
              const data = await api('students/preview', { file: (await fromFile(file)).split(',')[1] })
              N(file.name)
              R(data)
              A(false)
              D(0)
              dirty(true)
              if (!data.length) message.warning('未找到可导入的数据行')
            })
            return false
          }}
        >
          <InboxOutlined style={{ fontSize: 28, color: '#2765e8' }} />
          <div>{busy ? '处理中…' : name || '点击或拖入 .xlsx 文件'}</div>
        </Upload.Dragger>
        {rows.length > 0 && (
          <>
            <p>
              {done
                ? '已导入 ' + done + ' 人，剩余行可直接修改后重试。'
                : '共 ' + rows.length + ' 行，可导入 ' + valid.length + ' 行。请在表格内修正错误。'}
            </p>
            <Grid
              compact
              width={720}
              rows={rows}
              rowKey="row"
              columns={[
                { title: '行号', dataIndex: 'row', width: 56 },
                ...['name', 'englishName', 'email', 'phone'].map((k, i) => ({
                  title: ['姓名', '英文名', '邮箱', '电话'][i],
                  dataIndex: k,
                  render: (v: string, x: Row) => (
                    <Input
                      value={v}
                      onChange={(e) => {
                        A(false)
                        R(
                          rows.map((r) =>
                            r.row === x.row
                              ? {
                                  ...r,
                                  [k]: e.target.value,
                                  error: String(k === 'name' ? e.target.value : r.name).trim()
                                    ? ''
                                    : '姓名不能为空',
                                }
                              : r,
                          ),
                        )
                        dirty(true)
                      }}
                    />
                  ),
                })),
                {
                  title: '校验结果',
                  width: 145,
                  render: (_: unknown, r: Row) => (
                    <span style={{ color: r.error ? '#bd2739' : r.warning ? '#ab6900' : '#08815c' }}>
                      {r.error || r.warning || '通过'}
                    </span>
                  ),
                },
              ]}
            />
            {warning && (
              <Checkbox checked={ack} onChange={(e) => A(e.target.checked)}>
                已核对重复联系方式，确认继续导入
              </Checkbox>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
export function RecordOverlay({ kind, data }: Overlay) {
  const { api, students, courses, enrollments, back, open, refresh } = useWork()
  const { run, busy, download, message } = useAction()
  if (kind === 'import') return <ImportDialog />
  if (kind.startsWith('edit')) return <Edit student={kind === 'editStudent'} data={data} />
  if (kind === 'toggle') {
    const { student, r } = data
    const label = student ? (r.active ? '停用' : '恢复') : r.status === 'published' ? '下架' : '发布'
    return (
      <Modal
        open
        title={label + (student ? '学员' : '课程')}
        okText={'确认' + label}
        onCancel={back}
        confirmLoading={busy}
        onOk={() =>
          run(async () => {
            await api(
              (student ? 'students/' : 'courses/') + r.id,
              {
                ...(student
                  ? { active: r.active ? 0 : 1 }
                  : { status: r.status === 'published' ? 'offline' : 'published' }),
                updatedAt: r.updatedAt,
              },
              'PATCH',
            )
            message.success('已' + label)
            refresh()
            back()
          })
        }
      >
        <div className="col">
          <b>
            {r.name} · {r.code}
          </b>
          {student && !!r.active ? (
            <Warning>
              当前有 {enrollments.filter((e) => e.studentId === r.id && e.status === 'enrolled').length}{' '}
              条在读记录。停用后无法再选课、结业或发证，历史记录保留。
            </Warning>
          ) : (
            <p>
              确定要{label}吗？{label === '下架' ? '已有学员仍可结业和发证。' : ''}
            </p>
          )}
        </div>
      </Modal>
    )
  }
  const student = kind === 'student',
    r = (student ? students : courses).find((x) => x.id === data)
  if (!r) return <Modal title="未找到记录" open onCancel={back} onOk={back} />
  const enrolls = <EnrollmentTable scope={student ? { studentId: r.id } : { courseId: r.id }} />
  return (
    <Drawer open width={960} onClose={back} title={student ? '学员详情' : '课程详情'}>
      <div className="col">
        <div className="split">
          <div className="row">
            <Avatar size={44} style={{ background: '#e8f0ff', color: '#205be1' }}>
              {student ? r.name.slice(0, 1) : <ReadOutlined />}
            </Avatar>
            <div>
              <h2 style={{ overflowWrap: 'anywhere' }}>{r.name}</h2>
              <p>{r.code}</p>
            </div>
            <Badge status={student ? (r.active ? 'active' : 'inactive') : r.status} />
          </div>
          <div className="flexline">
            <Button onClick={() => open(student ? 'editStudent' : 'editCourse', r)}>编辑</Button>
            <Button onClick={() => open('toggle', { student, r })}>
              {student ? (r.active ? '停用' : '恢复') : r.status === 'published' ? '下架' : '发布'}
            </Button>
            {!student && (
              <Button loading={busy} onClick={() => download('courses/' + r.id + '/export', '课程名单.xlsx')}>
                导出名单
              </Button>
            )}
            <Button
              type="primary"
              disabled={student ? !r.active : r.status !== 'published'}
              onClick={() => open('enroll', student ? { studentIds: [r.id] } : { courseIds: [r.id] })}
            >
              {student ? '选课' : '添加学员'}
            </Button>
          </div>
        </div>
        <div className="inset">
          <Sheet
            values={
              student
                ? {
                    英文名: r.englishName,
                    邮箱: r.email,
                    电话: r.phone,
                    创建时间: <Moment value={r.createdAt} />,
                  }
                : { 课程分类: r.category, 创建时间: <Moment value={r.createdAt} />, 简介: r.description }
            }
          />
        </div>
        <Tabs
          tabBarExtraContent={!student && <CourseBatchActions courseId={r.id} />}
          items={[
            { key: 'enroll', label: student ? '选课记录' : '学员名单', children: enrolls },
            {
              key: 'cert',
              label: '证书记录',
              children: <CertificateTable scope={student ? { studentId: r.id } : { courseId: r.id }} />,
            },
          ]}
        />
      </div>
    </Drawer>
  )
}
