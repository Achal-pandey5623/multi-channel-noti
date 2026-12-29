import express, { type ErrorRequestHandler } from 'express'
import { z } from 'zod'
import db from './db'
import { queue, publish, key, withDeadline } from './queue'

const app = express()
app.use(express.json({ limit: '16kb' }))
const channel = z.enum(['EMAIL', 'SMS'])
const mode = z.enum(['HEALTHY', 'SLOW', 'FAIL_503'])
const seconds = z.number().int().min(0).max(31536000)
const revision = z.number().int().positive()
const empty = z.strictObject({})
const payload = z
  .strictObject({
    recipient: z.string().trim().min(1).max(200),
    message: z.string().trim().min(1).max(1000),
    primaryChannel: channel,
    fallbackChannel: channel.nullish(),
    delaySeconds: seconds.default(0),
  })
  .refine(
    (p) => p.primaryChannel !== p.fallbackChannel,
    'Fallback must use a different channel',
  )
const filters = z.strictObject({
  status: z
    .enum([
      'SCHEDULED',
      'PROCESSING',
      'FALLBACK',
      'CANCELLED',
      'DELIVERED',
      'FAILED',
    ])
    .optional(),
  channel: channel.optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().positive().max(1000000).default(1),
})

app.get('/api/health', async (_req, res) => {
  await db.raw('select 1')
  if ((await withDeadline(queue.getWaitingCount(), 600, null)) === null)
    throw Error('Queue unavailable')
  res.json({ status: 'ok' })
})
app.post('/api/notifications', async (req, res) => {
  const p = payload.parse(req.body)
  const when = new Date(Date.now() + p.delaySeconds * 1000)
  const [id] = await db('notifications').insert({
    recipient: p.recipient,
    message: p.message,
    primary_channel: p.primaryChannel,
    fallback_channel: p.fallbackChannel ?? null,
    scheduled_at: when,
  })
  const ticket = { id, revision: 1 }
  const enqueued = await publish(ticket, when)
  res
    .status(202)
    .json({ ...ticket, scheduledAt: when, status: 'SCHEDULED', enqueued })
})
for (const action of ['cancel', 'reschedule']) {
  app.patch('/api/notifications/:id/' + action, async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id)
    const cancel = action === 'cancel'
    const p = cancel
      ? z.strictObject({ revision }).parse(req.body)
      : z.strictObject({ revision, delaySeconds: seconds }).parse(req.body)
    const previous = { id, revision: p.revision }
    const ticket = { id, revision: p.revision + 1 }
    const when = new Date(
      Date.now() + ('delaySeconds' in p ? Number(p.delaySeconds) * 1000 : 0),
    )
    const changed = await db('notifications')
      .where({ ...previous, status: 'SCHEDULED' })
      .update({
        revision: ticket.revision,
        enqueued: false,
        ...(cancel ? { status: 'CANCELLED' } : { scheduled_at: when }),
      })
    if (!changed)
      return res
        .status(409)
        .json({
          error:
            'Schedule already changed or delivery started. Refresh and retry.',
        })
    void queue
      .remove(key(previous))
      .catch((err) => console.warn('Obsolete job', err.message))
    res.json(
      cancel
        ? { ...ticket, status: 'CANCELLED' }
        : {
            ...ticket,
            status: 'SCHEDULED',
            scheduledAt: when,
            enqueued: await publish(ticket, when),
          },
    )
  })
}

app.get('/api/notifications', async (req, res) => {
  const { status, channel, q, page } = filters.parse(req.query)
  const query = db('notifications')
  if (status) query.where({ status })
  if (channel) query.where({ primary_channel: channel })
  if (q)
    query.where((b) =>
      b
        .whereLike('recipient', '%' + q + '%')
        .orWhereLike('message', '%' + q + '%'),
    )
  const [rows, [count]] = await Promise.all([
    query
      .clone()
      .orderBy('id', 'desc')
      .limit(20)
      .offset((page - 1) * 20),
    query.clone().count('* as total'),
  ])
  const attempts = await db('delivery_attempts')
    .whereIn(
      'notification_id',
      rows.map((r) => r.id),
    )
    .orderBy('attempt_no')
  res.json({
    total: Number(count.total),
    rows: rows.map((r) => ({
      ...r,
      attempts: attempts.filter((a) => a.notification_id === r.id),
    })),
  })
})
app.get('/api/dashboard', async (req, res) => {
  empty.parse(req.query)
  const providers = await db('providers').orderBy('channel')
  const counts = await withDeadline(
    queue
      .getJobCounts('waiting', 'delayed', 'active', 'completed', 'failed')
      .catch(() => null),
    600,
    null,
  )
  res.json({ providers, counts })
})
app.put('/api/providers/:channel', async (req, res) => {
  const target = channel.parse(req.params.channel)
  const update = z.strictObject({ mode }).parse(req.body)
  await db('providers').where({ channel: target }).update(update)
  res.json({ channel: target, ...update })
})
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof z.ZodError)
    return res
      .status(400)
      .json({
        error: err.issues
          .map((i) => [i.path.join('.'), i.message].join(' '))
          .join(', '),
      })
  if (err.status === 400 || err.status === 413)
    return res
      .status(err.status)
      .json({ error: 'Invalid JSON or request size' })
  console.error(err.code || err.name)
  res.status(503).json({ error: 'Service unavailable. Check MySQL and Redis.' })
}
app.use(errors)
const port = Number(process.env.PORT || 3000)
app.listen(port, '127.0.0.1', () => console.log('API listening on ' + port))
