import { Queue } from 'bullmq'
import db from './db'

export const connection = {
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT || 6379),
  password: process.env.REDIS_PASSWORD || undefined,
}
export const queue = new Queue(process.env.QUEUE_NAME || 'multi-channel-noti', {
  connection: {
    ...connection,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  },
})
queue.on('error', (err) => console.warn('Queue:', err.message))
export type Ticket = { id: number; revision: number }
export const key = (t: Ticket) => 'notification-' + t.id + '-' + t.revision

// A committed row doubles as an outbox entry until Redis acknowledges the add.
export async function publish(t: Ticket, when: Date) {
  return withDeadline(enqueue(t, when), 150, false)
}

// Publication can still finish after the HTTP response. The revision key makes replay safe.
export async function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
async function enqueue(t: Ticket, when: Date) {
  try {
    await queue.add('deliver', t, {
      jobId: key(t),
      delay: Math.max(0, when.getTime() - Date.now()),
    })
    const changed = await db('notifications')
      .where({ ...t, status: 'SCHEDULED' })
      .update({ enqueued: true })
    if (!changed) {
      const row = await db('notifications').where(t).first()
      if (!row || row.status === 'CANCELLED') await queue.remove(key(t))
    }
    return true
  } catch (err) {
    console.warn('Publish pending', key(t), (err as Error).message)
    return false
  }
}

export async function reconcile() {
  const rows = await db('notifications')
    .where({ status: 'SCHEDULED', enqueued: false })
    .orderBy('scheduled_at')
    .limit(100)
  await Promise.all(
    rows.map((r) =>
      enqueue({ id: r.id, revision: r.revision }, r.scheduled_at),
    ),
  )
}
