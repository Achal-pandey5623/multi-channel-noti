import { Fragment, useRef, useState } from 'react'
import axios from 'axios'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlarmClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleX,
  Clock3,
  Layers,
  Mail,
  MessageSquare,
  Plus,
  Radio,
  Search,
  Send,
  X,
  Zap,
} from 'lucide-react'
import './App.css'

type Channel = 'EMAIL' | 'SMS'
type Mode = 'HEALTHY' | 'SLOW' | 'FAIL_503'
type Provider = { channel: Channel; mode: Mode }
type Dashboard = {
  providers: Provider[]
  counts: Record<string, number> | null
}
type Attempt = {
  attempt_no: number
  channel: Channel
  status: string
  latency_ms: number
  error: string | null
}
type Row = {
  id: number
  revision: number
  recipient: string
  message: string
  primary_channel: Channel
  fallback_channel: Channel | null
  status: string
  scheduled_at: string
  attempts: Attempt[]
  enqueued: number
}
const api = axios.create({ baseURL: '/api', timeout: 7000 })
const metrics = [
  ['waiting', Layers],
  ['delayed', Clock3],
  ['active', Activity],
  ['completed', CheckCircle2],
  ['failed', CircleX],
] as const
const modes = { HEALTHY: 'Healthy', SLOW: 'Slow', FAIL_503: 'Fail 503' }
const statuses = [
  'SCHEDULED',
  'PROCESSING',
  'FALLBACK',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
]
const format = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()
const errorText = (e: unknown) =>
  axios.isAxiosError(e)
    ? e.response?.data?.error || e.message
    : 'Something went wrong'
const channelIcon = (c: Channel) =>
  c === 'EMAIL' ? <Mail /> : <MessageSquare />

export default function App() {
  const cache = useQueryClient()
  const [filters, setFilters] = useState({
    q: '',
    channel: '',
    status: '',
    page: 1,
  })
  const [expanded, expand] = useState<number>()
  const [editing, edit] = useState<Row>()
  const [primary, choose] = useState<Channel>('EMAIL')
  const [delay, delayBy] = useState(false)
  const [notice, notify] = useState('')
  const [show, setShow] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await api.get<Dashboard>('/dashboard')).data,
  })
  const list = useQuery({
    queryKey: ['notifications', filters],
    queryFn: async ({ signal }) =>
      (
        await api.get<{ rows: Row[]; total: number }>('/notifications', {
          params: {
            ...filters,
            status: filters.status || undefined,
            channel: filters.channel || undefined,
          },
          signal,
        })
      ).data,
  })
  const action = useMutation({
    mutationFn: async (run: () => Promise<string>) => run(),
    onMutate: () => notify(''),
    onSuccess: (msg) => {
      dialog.current?.close()
      notify(msg)
    },
    onSettled: () => cache.invalidateQueries(),
  })
  const busy = action.isPending
  function open(row?: Row) {
    action.reset()
    edit(row)
    delayBy(!!row)
    choose('EMAIL')
    setShow(true)
    dialog.current?.showModal()
  }
  function filter(change: Partial<typeof filters>) {
    setFilters({ ...filters, page: 1, ...change })
  }
  function burst() {
    action.mutate(async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 15 }, (_, i) =>
          api.post('/notifications', {
            recipient: 'tester' + (i + 1) + '@example.com',
            message: 'Queue test ' + (i + 1) + ' of 15',
            primaryChannel: 'EMAIL',
            fallbackChannel: 'SMS',
          }),
        ),
      )
      const n = results.filter((r) => r.status === 'fulfilled').length
      setFilters({ q: '', status: '', channel: '', page: 1 })
      return (
        n +
        ' of 15 test notifications accepted.' +
        (n < 15 ? ' Check the API before retrying.' : '')
      )
    })
  }
  const counts = dashboard.data?.counts
  const rows = list.data?.rows
  const offline = dashboard.isError || list.isError
  return (
    <>
      <header>
        <div className="wrap bar">
          <strong>
            <i>
              <Send />
            </i>
            Relay
          </strong>
          <span className="env">
            <Radio /> Mock environment
          </span>
        </div>
      </header>
      <main className="wrap">
        <div className="bar title">
          <div>
            <h1>Delivery &amp; queue</h1>
            <span className="sub">
              Monitor notifications and simulate provider outages.
            </span>
          </div>
          <div className="actions">
            <button disabled={busy} onClick={burst}>
              <Zap /> Burst 15 Test Notifications
            </button>
            <button className="primary" disabled={busy} onClick={() => open()}>
              <Plus /> Schedule notification
            </button>
          </div>
        </div>
        {offline && (
          <p role="alert" className="alert alert-danger">
            Unable to refresh. Check the API and MySQL connection.
          </p>
        )}
        {counts === null && (
          <p role="alert" className="alert alert-warning">
            Redis offline. Saved schedules will be queued when the worker
            reconnects.
          </p>
        )}
        {notice && (
          <div className="feedback bar" role="status">
            {notice}
            <button aria-label="Dismiss" onClick={() => notify('')}>
              <X />
            </button>
          </div>
        )}
        {action.error && !show && (
          <p role="alert" className="alert alert-danger">
            {errorText(action.error)}
          </p>
        )}
        <section className="metrics" aria-label="BullMQ queue metrics">
          {metrics.map(([key, Icon]) => (
            <div key={key} className={key}>
              <span>
                <Icon />
                {label(key)}
              </span>
              <b>{counts?.[key] ?? '—'}</b>
            </div>
          ))}
        </section>
        <section className="panel providers">
          <div>
            <h2>Mock providers</h2>
            <small>Shared with the delivery worker</small>
          </div>
          {dashboard.isLoading
            ? 'Connecting…'
            : dashboard.data?.providers.map((p) => (
                <div key={p.channel} className="provider">
                  <div className="bar">
                    <strong>
                      {channelIcon(p.channel)} {p.channel}
                    </strong>
                    <small>
                      {p.mode === 'SLOW'
                        ? '~2.5 s'
                        : p.mode === 'HEALTHY'
                          ? '~300 ms'
                          : 'HTTP 503'}
                    </small>
                  </div>
                  <div
                    className="segments"
                    role="group"
                    aria-label={p.channel + ' mode'}
                  >
                    {(Object.keys(modes) as Mode[]).map((m) => (
                      <button
                        disabled={busy}
                        className={m}
                        aria-pressed={p.mode === m}
                        key={m}
                        onClick={() =>
                          action.mutate(async () => {
                            await api.put('/providers/' + p.channel, {
                              mode: m,
                            })
                            return p.channel + ' set to ' + modes[m]
                          })
                        }
                      >
                        {modes[m]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
        </section>
        <section className="panel history">
          <div className="bar tools">
            <h2>
              Notifications <small>{list.data?.total ?? '…'}</small>
            </h2>
            <div className="actions">
              <label className="search">
                <Search />
                <input
                  aria-label="Search notifications"
                  maxLength={200}
                  value={filters.q}
                  onChange={(e) => filter({ q: e.target.value })}
                  placeholder="Search recipient or message"
                />
              </label>
              <select
                aria-label="Primary channel"
                value={filters.channel}
                onChange={(e) => filter({ channel: e.target.value })}
              >
                <option value="">All channels</option>
                <option>EMAIL</option>
                <option>SMS</option>
              </select>
              <select
                aria-label="Filter status"
                value={filters.status}
                onChange={(e) => filter({ status: e.target.value })}
              >
                <option value="">All statuses</option>
                {statuses.map((s) => (
                  <option value={s} key={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  {[
                    'Recipient & message',
                    'Route',
                    'Scheduled time',
                    'Status',
                    'Actions',
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows?.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>
                        <button
                          className="recipient"
                          aria-expanded={expanded === r.id}
                          onClick={() =>
                            expand(expanded === r.id ? undefined : r.id)
                          }
                        >
                          {expanded === r.id ? (
                            <ChevronDown />
                          ) : (
                            <ChevronRight />
                          )}
                          <span>
                            {r.recipient}
                            <small>{r.message}</small>
                          </span>
                        </button>
                      </td>
                      <td>
                        {r.primary_channel}
                        {r.fallback_channel && ' → ' + r.fallback_channel}
                      </td>
                      <td>{format.format(new Date(r.scheduled_at))}</td>
                      <td>
                        <span className={'pill ' + r.status}>
                          {label(r.status)}
                        </span>
                        {r.status === 'SCHEDULED' &&
                          !r.enqueued &&
                          ' • awaiting queue'}
                      </td>
                      <td>
                        {r.status === 'SCHEDULED' ? (
                          <div className="actions">
                            <button
                              disabled={busy}
                              title="Reschedule"
                              aria-label="Reschedule"
                              onClick={() => open(r)}
                            >
                              <AlarmClock />
                            </button>
                            <button
                              disabled={busy}
                              title="Cancel"
                              aria-label="Cancel notification"
                              onClick={() =>
                                action.mutate(async () => {
                                  await api.patch(
                                    '/notifications/' + r.id + '/cancel',
                                    { revision: r.revision },
                                  )
                                  return 'Notification #' + r.id + ' cancelled.'
                                })
                              }
                            >
                              <X />
                            </button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                    {expanded === r.id && (
                      <tr>
                        <td className="logs" colSpan={5}>
                          <strong>
                            #{r.id} · {r.recipient}
                          </strong>
                          <p>{r.message}</p>
                          {r.attempts.length
                            ? r.attempts.map((a) => (
                                <div key={a.attempt_no}>
                                  Attempt {a.attempt_no} · {a.channel} ·{' '}
                                  {a.status} · {a.latency_ms} ms{' '}
                                  {a.error && ' · ' + a.error}
                                </div>
                              ))
                            : 'No attempts recorded.'}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {!rows?.length && (
            <div className="empty">
              <Layers />
              <h2>
                {list.isLoading
                  ? 'Loading notifications…'
                  : list.isError
                    ? 'History unavailable'
                    : list.data?.total === 0 &&
                        !filters.q &&
                        !filters.channel &&
                        !filters.status
                      ? 'No notifications yet'
                      : 'No matching notifications'}
              </h2>
              {!list.isError && !list.isLoading && (
                <small>
                  Schedule a notification or run a test burst to see deliveries
                  here.
                </small>
              )}
            </div>
          )}
          <footer className="bar">
            <small>
              {offline || counts === null
                ? 'Reconnecting…'
                : 'Auto-refresh every 1.5s'}
            </small>
            <div className="actions">
              <button
                disabled={filters.page === 1}
                onClick={() => filter({ page: filters.page - 1 })}
              >
                Previous
              </button>
              {filters.page}
              <button
                disabled={filters.page * 20 >= (list.data?.total ?? 0)}
                onClick={() => filter({ page: filters.page + 1 })}
              >
                Next
              </button>
            </div>
          </footer>
        </section>
      </main>
      <dialog
        ref={dialog}
        aria-labelledby="compose"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        onClose={() => {
          setShow(false)
          action.reset()
        }}
      >
        <form
          key={String(editing?.id) + String(show)}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const delaySeconds = Number(f.get('seconds') || 0)
            action.mutate(async () => {
              const result = editing
                ? await api.patch(
                    '/notifications/' + editing.id + '/reschedule',
                    { revision: editing.revision, delaySeconds },
                  )
                : await api.post('/notifications', {
                    recipient: f.get('recipient'),
                    message: f.get('message'),
                    primaryChannel: primary,
                    fallbackChannel: f.get('fallback') || null,
                    delaySeconds,
                  })
              setFilters({ q: '', channel: '', status: '', page: 1 })
              return (
                'Notification #' +
                result.data.id +
                (result.data.enqueued
                  ? ' scheduled.'
                  : ' saved, awaiting queue recovery.')
              )
            })
          }}
        >
          <div className="bar">
            <h2 id="compose">
              {editing ? 'Reschedule #' + editing.id : 'Schedule notification'}
            </h2>
            <button
              type="button"
              disabled={busy}
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          {!editing && (
            <>
              <label>
                Recipient
                <input
                  required
                  name="recipient"
                  maxLength={200}
                  placeholder="Email, phone or mock recipient ID"
                />
              </label>
              <label>
                Message
                <textarea
                  name="message"
                  rows={4}
                  required
                  maxLength={1000}
                  placeholder="Write your message…"
                />
              </label>
              <div className="pair">
                <label>
                  Primary channel
                  <select
                    value={primary}
                    onChange={(e) => choose(e.target.value as Channel)}
                  >
                    <option>EMAIL</option>
                    <option>SMS</option>
                  </select>
                </label>
                <label>
                  Fallback channel
                  <select name="fallback">
                    <option value="">None</option>
                    <option>{primary === 'EMAIL' ? 'SMS' : 'EMAIL'}</option>
                  </select>
                </label>
              </div>
            </>
          )}
          <label>
            Delivery timing
            <select
              value={delay ? 'delay' : 'now'}
              onChange={(e) => delayBy(e.target.value === 'delay')}
            >
              <option value="now">Immediate</option>
              <option value="delay">Delay by seconds</option>
            </select>
          </label>
          {delay && (
            <label>
              Seconds from now
              <input
                type="number"
                name="seconds"
                min={1}
                max={31536000}
                defaultValue={60}
                required
              />
            </label>
          )}
          {action.error && (
            <span role="alert" className="text-danger">
              {errorText(action.error)}
            </span>
          )}
          <button className="primary" disabled={busy}>
            <Send />
            {busy
              ? 'Saving…'
              : editing
                ? 'Save schedule'
                : 'Schedule notification'}
          </button>
        </form>
      </dialog>
    </>
  )
}
