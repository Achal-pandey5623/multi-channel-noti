import { Worker, UnrecoverableError } from 'bullmq'
import { setTimeout as wait } from 'node:timers/promises'
import db from './db'
import { queue, connection, reconcile, type Ticket } from './queue'

async function mockSend(channel: string) {
  const { mode } = await db('providers').where({ channel }).first()
  const start = Date.now()
  await wait(mode === 'SLOW' ? 2500 : mode === 'HEALTHY' ? 300 : 50)
  const error =
    mode === 'FAIL_503' ? channel + ' provider returned HTTP 503' : null
  return {
    channel,
    latency_ms: Date.now() - start,
    error,
    status: error ? 'FAILED' : 'DELIVERED',
  }
}

async function deliver(ticket: Ticket) {
  await db('notifications')
    .where({ ...ticket, status: 'SCHEDULED' })
    .where('scheduled_at', '<=', new Date())
    .update({ status: 'PROCESSING' })
  // Resume a stalled job at its last committed channel.
  for (;;) {
    const row = await db('notifications').where(ticket).first()
    if (!row || ['CANCELLED', 'DELIVERED'].includes(row.status)) return
    if (row.status === 'SCHEDULED') throw new Error('Not yet due')
    if (row.status === 'FAILED')
      throw new UnrecoverableError('Provider failure')
    const fallback = row.status === 'FALLBACK'
    const attempt = await mockSend(
      fallback ? row.fallback_channel : row.primary_channel,
    )
    const status =
      attempt.error && !fallback && row.fallback_channel
        ? 'FALLBACK'
        : attempt.status
    const saved = await db.transaction(async (trx) => {
      const changed = await trx('notifications')
        .where({ ...ticket, status: row.status })
        .update({ status })
      if (changed)
        await trx('delivery_attempts').insert({
          ...attempt,
          notification_id: ticket.id,
          attempt_no: fallback ? 2 : 1,
        })
      return changed
    })
    if (!saved || status === 'DELIVERED') return
    if (status === 'FAILED') throw new UnrecoverableError(attempt.error!)
  }
}
const worker = new Worker<Ticket>(queue.name, (job) => deliver(job.data), {
  connection,
  concurrency: 5,
  limiter: { max: 5, duration: 1000 },
})
worker.on('ready', () => console.log('Delivery worker ready'))
worker.on('error', (err) => console.error(err.message))
worker.on('failed', (job, err) =>
  console.warn('Job failed', job?.id, err.message),
)
let stopping = false
let timer: NodeJS.Timeout
async function sweep() {
  try {
    await reconcile()
  } catch (err) {
    console.warn('Outbox retry', (err as Error).message)
  }
  if (!stopping) timer = setTimeout(sweep, 3000)
}
void sweep()
async function stop() {
  stopping = true
  clearTimeout(timer)
  await worker.close()
  await queue.close()
  await db.destroy()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
