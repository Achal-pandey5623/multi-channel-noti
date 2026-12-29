const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const knex = require('knex')
const config = require('../knexfile.cjs').development
const { Queue } = require('bullmq')
const name = 'relay_test_' + process.pid + '_' + Date.now()

process.env.QUEUE_NAME = name
process.env.PORT = '31487'
const base = 'http://127.0.0.1:31487/api'
const sample = {
  recipient: 'demo@example.com',
  message: 'Hello',
  primaryChannel: 'EMAIL',
}
async function api(path, method = 'GET', body, expected = 200) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await r.json()
  assert.equal(r.status, expected, JSON.stringify(data))
  return data
}
const send = (extra) =>
  api('/notifications', 'POST', { ...sample, ...extra }, 202)
async function until(check, label) {
  for (let i = 0; i < 100; i++) {
    const result = await check()
    if (result) return result
    await wait(150)
  }
  assert.fail('Timed out: ' + label)
}
function start(file) {
  return spawn(
    process.execPath,
    [
      '--require',
      './test/prefix.cjs',
      '--import',
      'tsx',
      'src/' + file + '.ts',
    ],
    { stdio: 'inherit', windowsHide: true },
  )
}
async function stop(child) {
  if (child && child.exitCode === null && !child.killed) {
    const exit = once(child, 'exit')
    child.kill()
    await exit
  }
}
test('delivery, queue recovery, schedule races and provider modes', async (t) => {
  require('./prefix.cjs')
  const db = knex(config)
  const queue = new Queue(name, {
    connection: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: Number(process.env.REDIS_PORT || 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: 1,
    },
  })
  let server,
    worker,
    created = false,
    ready = false
  t.after(async () => {
    await stop(worker)
    await stop(server)
    if (ready) await queue.obliterate({ force: true })
    await queue.close()
    if (created)
      for (const table of ['delivery_attempts', 'notifications', 'providers'])
        await db.raw('DROP TABLE IF EXISTS ??', [name + table])
    await db.destroy()
  })
  const ddl = require('node:fs')
    .readFileSync('../schema.sql', 'utf8')
    .replace(/\b(notifications|delivery_attempts|providers)\b/g, name + '$&')
  for (const sql of ddl.split(';').filter((s) => s.trim())) await db.raw(sql)
  created = true

  server = start('index')
  await until(() => api('/dashboard').catch(() => false), 'API startup')
  await api(
    '/notifications',
    'POST',
    { ...sample, fallbackChannel: 'EMAIL' },
    400,
  )
  await api('/notifications', 'POST', { ...sample, delaySeconds: -1 }, 400)
  await api('/providers/EMAIL', 'PUT', { mode: 'FAIL_503' })
  const a = await send({ delaySeconds: 60 })
  await api('/notifications/' + a.id + '/cancel', 'PATCH', { revision: 1 })
  await api(
    '/notifications/' + a.id + '/reschedule',
    'PATCH',
    { revision: 1, delaySeconds: 5 },
    409,
  )
  assert.equal(
    (await db('notifications').where({ id: a.id }).first()).status,
    'CANCELLED',
  )
  t.diagnostic('Validation, cancellation and revision conflict passed')
  ready = !!(await api('/dashboard')).counts
  assert.ok(ready, 'Redis required')
  worker = start('worker')
  const row = (id, status) =>
    until(
      async () =>
        (await api('/notifications')).rows.find(
          (r) => r.id === id && r.status === status,
        ),
      status,
    )
  const first = await send({})
  await row(first.id, 'FAILED')
  const delayed = await send({ fallbackChannel: 'SMS', delaySeconds: 60 })
  await api('/notifications/' + delayed.id + '/reschedule', 'PATCH', {
    revision: 1,
    delaySeconds: 2,
  })
  assert.ok((await api('/dashboard')).counts.delayed >= 1)
  await stop(worker)
  await wait(2200)
  await row(delayed.id, 'SCHEDULED')
  worker = start('worker')
  const delivered = await row(delayed.id, 'DELIVERED')
  assert.deepEqual(
    delivered.attempts.map((a) => [a.channel, a.status]),
    [
      ['EMAIL', 'FAILED'],
      ['SMS', 'DELIVERED'],
    ],
  )
  await api(
    '/notifications/' + delayed.id + '/cancel',
    'PATCH',
    { revision: 2 },
    409,
  )
  t.diagnostic('Failed job, worker restart and fallback passed')
  await api('/providers/EMAIL', 'PUT', { mode: 'SLOW' })
  const begin = performance.now()
  const slow = await send({})
  const elapsed = performance.now() - begin
  t.diagnostic('POST with slow provider: ' + Math.round(elapsed) + 'ms')
  assert.ok(elapsed < 300)
  assert.ok((await row(slow.id, 'DELIVERED')).attempts[0].latency_ms >= 2400)
  await api('/providers/EMAIL', 'PUT', { mode: 'HEALTHY' })
  const burst = await Promise.all(Array.from({ length: 15 }, () => send({})))
  await until(
    async () =>
      Number(
        (
          await db('notifications')
            .whereIn(
              'id',
              burst.map((b) => b.id),
            )
            .where({ status: 'DELIVERED' })
            .count('* as n')
            .first()
        ).n,
      ) === 15,
    'burst',
  )
  const [id] = await db('notifications').insert({
    recipient: 'outbox',
    message: 'missing job',
    primary_channel: 'SMS',
    scheduled_at: new Date(),
  })
  await row(id, 'DELIVERED')
  assert.equal(
    (await api('/notifications?channel=SMS&status=DELIVERED')).total,
    1,
  )
  assert.equal((await api('/dashboard')).counts.failed, 1)
})
