import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { App, ConfigProvider, Button, Tooltip, Dropdown, Avatar, Form, Input, Select, Upload } from 'antd'
import {
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  TeamOutlined,
  ReadOutlined,
  ProfileOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  GlobalOutlined,
  DownOutlined,
  BankOutlined,
  CheckCircleFilled,
  UploadOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import zhCN from 'antd/locale/zh_CN'
import 'dayjs/locale/zh-cn'
import dayjs from 'dayjs'
import 'antd/dist/reset.css'
import {
  Context,
  labels,
  zoneOf,
  request,
  useLoad,
  useWork,
  useAction,
  Blank,
  fromFile,
  type Tenant,
  type Page,
  type Overlay,
  type Row,
} from './shared'
import { Directory, RecordOverlay } from './directory'
import { EnrollmentTable, EnrollmentOverlay } from './enroll'
import { CertificateTable, CertificateOverlay } from './cert'
import './style.css'

dayjs.locale('zh-cn')
const menu = {
  students: TeamOutlined,
  courses: ReadOutlined,
  enrollments: ProfileOutlined,
  certificates: SafetyCertificateOutlined,
  settings: SettingOutlined,
}

const cities: Record<string, string> = {
  Shanghai: '上海',
  'New York': '纽约',
  London: '伦敦',
  Kathmandu: '加德满都',
  Tokyo: '东京',
  Paris: '巴黎',
  Sydney: '悉尼',
  Perth: '珀斯',
  'Los Angeles': '洛杉矶',
  Vancouver: '温哥华',
  Toronto: '多伦多',
  Chicago: '芝加哥',
  'Hong Kong': '香港',
  Singapore: '新加坡',
  Taipei: '台北',
  Berlin: '柏林',
  Seoul: '首尔',
  Dubai: '迪拜',
  Bangkok: '曼谷',
  Moscow: '莫斯科',
  Melbourne: '墨尔本',
}
function timeZones(t: Tenant) {
  const zones = Array.from(
    new Set([
      'Asia/Shanghai',
      'America/New_York',
      'Asia/Kathmandu',
      'Europe/London',
      'UTC',
      t.zone,
      t.userZone,
      ...Intl.supportedValuesOf('timeZone'),
    ]),
  ).filter(Boolean)
  return zones.map((value) => {
    const city = value.split('/').at(-1)!.replaceAll('_', ' ')
    const name = new Intl.DateTimeFormat('zh-CN', { timeZone: value, timeZoneName: 'longGeneric' })
      .formatToParts()
      .find((p) => p.type === 'timeZoneName')?.value
    return { value, city, label: [value, name, cities[city]].filter(Boolean).join(' · ') }
  })
}
function Settings() {
  const { t, api, setTenant, dirty } = useWork()
  const [logo, L] = useState(t.logo)
  const { run, busy, message } = useAction()
  const zoneOptions = React.useMemo(() => timeZones(t), [t])
  const [form] = Form.useForm()
  return (
    <>
      <div className="title">
        <h1>系统设置</h1>
      </div>
      <Form
        form={form}
        className="col"
        style={{ maxWidth: 850 }}
        initialValues={t}
        onValuesChange={() => dirty(true)}
        layout="vertical"
        onFinish={(v) =>
          run(async () => {
            const signature = v.signature === t.name && t.signature === t.name ? v.name.trim() : v.signature
            const next = await api(
              'settings',
              { ...v, name: v.name.trim(), signature, logo, updatedAt: t.updatedAt },
              'PATCH',
            )
            form.setFieldsValue(next)
            dirty(false)
            setTenant(next)
            message.success('设置已保存')
          })
        }
      >
        <div className="card pad">
          <h2>机构信息</h2>
          <p style={{ margin: '8px 0 18px' }}>机构标志和落款用于之后颁发的证书，不影响历史原件。</p>
          <div className="twin">
            <Form.Item name="name" label="机构名称" rules={[{ required: true, whitespace: true }]}>
              <Input maxLength={80} />
            </Form.Item>
            <Form.Item name="signature" label="证书落款">
              <Input placeholder="默认使用机构名称" maxLength={80} />
            </Form.Item>
          </div>
          <Form.Item name="zone" label="机构时区" extra="用于确定结业、颁发和到期日期。">
            <Select showSearch optionFilterProp="label" options={zoneOptions} />
          </Form.Item>
          <div className="flexline">
            {logo && <img style={{ maxWidth: 100, maxHeight: 66 }} src={logo} alt="机构标志" />}
            <Upload
              showUploadList={false}
              accept="image/png,image/jpeg"
              beforeUpload={(f) => {
                if (f.size > 600000 || !['image/jpeg', 'image/png'].includes(f.type)) {
                  message.error('请选择 600 KB 以内的 PNG 或 JPG 图片')
                  return false
                }
                run(async () => {
                  L(await fromFile(f))
                  dirty(true)
                })
                return false
              }}
            >
              <Button icon={<UploadOutlined />}>上传机构 Logo</Button>
            </Upload>
            {logo ? (
              <Button
                type="link"
                danger
                onClick={() => {
                  L('')
                  dirty(true)
                }}
              >
                移除
              </Button>
            ) : (
              <p>PNG 或 JPG，不超过 600 KB</p>
            )}
          </div>
        </div>
        <div className="card pad">
          <h2>个人设置</h2>
          <p style={{ margin: '8px 0 18px' }}>
            {t.admin} · 当前显示时区 {zoneOf(t)}
          </p>
          <Form.Item
            name="userZone"
            label="显示时区"
            extra="影响后台时间显示和选课日期筛选，不改变证书上印制的日期。"
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={[{ value: '', label: '跟随设备' }, ...zoneOptions]}
            />
          </Form.Item>
        </div>
        <div>
          <Button type="primary" htmlType="submit" loading={busy}>
            保存设置
          </Button>
        </div>
      </Form>
    </>
  )
}
function Site({ t, tenants, change }: { t: Tenant; tenants: Tenant[]; change: (t: Tenant) => void }) {
  const [page, P] = useState<Page>('students'),
    [fold, F] = useState(false)
  const [revision, refresh] = React.useReducer((n) => n + 1, 0)
  const [stack, stackSet] = useState<Overlay[]>([])
  const { modal } = App.useApp()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const unsaved = useRef(false)
  const api = (url: string, body?: any, method?: string, binary?: boolean) =>
    request(t, url, body, method, binary)
  // The certificate list is already paginated. Do not load the whole training history with it.
  const needsHistory =
    page === 'enrollments' ||
    stack.some(({ kind }) =>
      ['student', 'course', 'toggle', 'enroll', 'enrollment', 'issue', 'certificate'].includes(kind),
    )
  const list = useLoad<[Row[], Row[], Row[]]>(
    () => Promise.all([api('students'), api('courses'), needsHistory ? api('enrollments') : []]),
    [revision, needsHistory],
  )
  const [students, courses, enrollments] = list.data || [[], [], []]
  const close = () => {
    stackSet([])
    unsaved.current = false
  }
  const check = (go: () => void) => {
    const yes = () => {
      close()
      go()
    }
    if (unsaved.current)
      modal.confirm({
        title: '放弃未保存的更改？',
        content: '继续后当前表单内容将丢失。',
        onOk: yes,
        okText: '放弃更改',
        cancelText: '取消',
        zIndex: 1500,
      })
    else yes()
  }
  const navigate = (dest: Page) => {
    if (dest !== page) check(() => P(dest))
  }
  useEffect(() => {
    document.title = labels[page] + ' · 学程'
  }, [page])
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const open = (kind: string, data?: any) => stackSet((s) => [...s, { kind, data }])
  const back = () => {
    stackSet((s) => s.slice(0, -1))
    unsaved.current = false
  }
  const ch = stack.at(-1)
  return (
    <Context.Provider
      value={{
        t,
        students,
        courses,
        enrollments,
        revision,
        api,
        refresh,
        navigate,
        setTenant: (next) => {
          if (mounted.current) change(next)
        },
        dirty: (b) => (unsaved.current = b),
        open,
        back,
        close,
      }}
    >
      <div className={'shell ' + (fold ? 'folded' : '')}>
        <aside>
          <div className="brand">
            <img src="/brand.svg" alt="学程" />
            <span className="hide-sm">
              学程<small>TrainSaaS</small>
            </span>
          </div>
          <nav>
            <div className="navgroup">教务工作台</div>
            {(Object.keys(menu) as Page[]).map((k) => {
              const Icon = menu[k]
              return (
                <React.Fragment key={k}>
                  {k === 'settings' && <hr />}
                  <button
                    title={labels[k]}
                    className={'navitem ' + (page === k ? 'on' : '')}
                    onClick={() => navigate(k)}
                  >
                    <Icon />
                    <span className="hide-sm">{labels[k]}</span>
                  </button>
                </React.Fragment>
              )
            })}
          </nav>
          <div className="agency">
            <BankOutlined />
            <div className="hide-sm fill">
              <b className="ellipsis" style={{ display: 'block' }}>
                {t.name}
              </b>
              <p className="small">{t.zone}</p>
            </div>
          </div>
        </aside>
        <header id="bar">
          <div className="breadcrumb">
            <Button
              className="hide-sm"
              type="text"
              icon={fold ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              aria-label="折叠菜单"
              onClick={() => F(!fold)}
            />
            <span className="ellipsis" title={t.name}>
              {t.name}
            </span>
            <span>/</span>
            <span style={{ color: '#364155', whiteSpace: 'nowrap' }}>{labels[page]}</span>
          </div>
          <div className="row">
            <Tooltip title="前往时区设置">
              <button className="account clock" onClick={() => navigate('settings')}>
                <GlobalOutlined />
                {zoneOf(t)}
              </button>
            </Tooltip>
            <Tooltip title="刷新列表">
              <Button
                type="text"
                icon={<ReloadOutlined spin={list.loading} />}
                onClick={refresh}
                aria-label="刷新列表"
              />
            </Tooltip>
            <span className="divider" />
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                selectable: true,
                selectedKeys: [String(t.id)],
                onClick: ({ key }) => {
                  const next = tenants.find((a) => String(a.id) === key)
                  if (next && next.id !== t.id) check(() => change(next))
                },
                items: [
                  {
                    type: 'group',
                    label: '切换管理员',
                    children: tenants.map((a) => ({
                      key: String(a.id),
                      label: (
                        <div className="admin-option">
                          <Avatar style={{ background: a.id === 1 ? '#315fd8' : '#0d8b86' }}>
                            {a.name.slice(0, 1)}
                          </Avatar>
                          <div className="fill ellipsis">
                            <strong>{a.admin}</strong>
                            <p className="small ellipsis">
                              {a.name} · {a.zone}
                            </p>
                          </div>
                          {a.id === t.id && <CheckCircleFilled />}
                        </div>
                      ),
                    })),
                  },
                ],
              }}
            >
              <button
                type="button"
                className="account admin-trigger"
                aria-label={'切换管理员，当前为 ' + t.admin}
                aria-haspopup="menu"
              >
                <Avatar style={{ background: t.id === 1 ? '#315fd8' : '#0d8b86' }}>
                  {t.name.slice(0, 1)}
                </Avatar>
                <span className="hide-xs">{t.admin}</span>
                <DownOutlined />
              </button>
            </Dropdown>
          </div>
        </header>
        <main className="panel" key={page}>
          {page === 'settings' ? (
            <Settings />
          ) : !list.data ? (
            <Blank large name="工作台" loading={list.loading} error={list.error} retry={list.retry} />
          ) : page === 'students' || page === 'courses' ? (
            <Directory student={page === 'students'} />
          ) : page === 'enrollments' ? (
            <EnrollmentTable />
          ) : (
            <CertificateTable />
          )}
        </main>
        {ch && (
          <React.Fragment key={stack.length + ch.kind}>
            {['student', 'course', 'editStudent', 'editCourse', 'import', 'toggle'].includes(ch.kind) ? (
              <RecordOverlay {...ch} />
            ) : ['enroll', 'complete', 'undo', 'withdraw', 'enrollment'].includes(ch.kind) ? (
              <EnrollmentOverlay {...ch} />
            ) : (
              <CertificateOverlay {...ch} />
            )}
          </React.Fragment>
        )}
      </div>
    </Context.Provider>
  )
}
function Root() {
  const list = useLoad<Tenant[]>(() => request(null, 'tenants'), [])
  const [current, C] = useState(Number(localStorage.getItem('train-tenant')) || 1)
  const [updates, U] = useState<Record<number, Tenant>>({})
  if (!list.data?.length)
    return <Blank name="机构" large loading={list.loading} error={list.error} retry={list.retry} />
  const tenants = list.data.map((a) => updates[a.id] || a)
  const t = tenants.find((a) => a.id === current) || tenants[0]
  return (
    <Site
      key={t.id}
      {...{ t, tenants }}
      change={(next) => {
        C(next.id)
        U({ ...updates, [next.id]: next })
        localStorage.setItem('train-tenant', String(next.id))
      }}
    />
  )
}
createRoot(document.getElementById('root')!).render(
  <ConfigProvider
    locale={zhCN}
    theme={{
      token: {
        colorPrimary: '#275fe3',
        fontFamily: 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        colorText: '#1b263b',
        colorTextSecondary: '#69778e',
        colorBorder: '#dce2ec',
        colorBorderSecondary: '#e9edf4',
        borderRadius: 8,
        controlHeight: 36,
      },
      components: {
        Table: {
          headerBg: '#f8fafd',
          headerColor: '#5d6a82',
          cellPaddingBlockMD: 14,
          cellPaddingInlineMD: 18,
          headerBorderRadius: 0,
        },
        Button: { defaultShadow: 'none' },
      },
    }}
  >
    <App message={{ maxCount: 1, duration: 2 }}>
      <Root />
    </App>
  </ConfigProvider>,
)
