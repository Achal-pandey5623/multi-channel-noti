# Relay delivery architecture

```mermaid
flowchart LR
  UI[React + TanStack Query] -->|Axios| API[Express + Zod]
  API -->|1. commit schedule| SQL[(MySQL)]
  SQL -->|unpublished rows| Sweep[Worker sweep]
  API -->|2. publish revision| Q
  Sweep --> Q
  subgraph Q[Redis and BullMQ]
    D[Delayed] --> W[Waiting] --> A[Active]
  end
  A --> Worker[Node worker]
  Worker -->|conditional claim| SQL
  Worker -->|read mode then simulate| Providers[Mock EMAIL and SMS]
  Providers -->|result| Worker
  Worker -->|attempt + state in one transaction| SQL
  API -->|poll counts| Q
  API -->|update provider modes| SQL
```

SQL owns schedules and outcomes. Redis owns job timing, locks and the queue counters. A job carries only an ID and revision. The worker reads provider settings for each attempt. Changing the mode does not change an already running call. The UI polls every 1.5 seconds. Counters include retained jobs, so a failed EMAIL followed by a successful SMS counts as one completed job.

```mermaid
stateDiagram-v2
  [*] --> SCHEDULED: accepted
  SCHEDULED --> SCHEDULED: reschedule and increment revision
  SCHEDULED --> CANCELLED: cancel and increment revision
  SCHEDULED --> PROCESSING: current revision due
  PROCESSING --> DELIVERED: primary success
  PROCESSING --> FALLBACK: primary 503 and alternate configured
  PROCESSING --> FAILED: primary 503 without alternate
  FALLBACK --> DELIVERED: alternate success
  FALLBACK --> FAILED: alternate 503
  CANCELLED --> [*]
  FAILED --> [*]
  DELIVERED --> [*]
```

## Failure boundaries

1. **API dies after SQL commit.** The new row starts with enqueued=false. Every three seconds the worker republishes up to 100 such rows, preserving the original due time. If Redis accepted the job before SQL was marked, the same job ID deduplicates publication while that job exists. A stale job cannot claim a new revision. A client retry after a lost HTTP response can still create a second row. Add a unique client request key before accepting real traffic.
2. **Cancellation races delivery.** Both edits and claims use a conditional SQL update matching ID, revision and SCHEDULED. Only the first transition wins. A losing edit returns 409. The worker also checks due time. Removing the old Redis job is best effort. Checking status in a separate read would let both callers act on the same stale snapshot.
3. **Provider succeeds and the worker dies before committing.** BullMQ may redeliver a stalled job. A committed DELIVERED status suppresses repeats. A committed FALLBACK resumes on the alternate. An uncommitted success is ambiguous and the mock can run twice. SQL uniqueness protects attempt records only. For real providers, persist a stable key per notification, revision and channel before sending, reuse it on every retry and reconcile ambiguous responses against provider receipts before fallback. Without provider deduplication or lookup, exactly-once delivery cannot be promised.
4. **Infrastructure fails.** A 503 is conclusive here and triggers immediate fallback or a terminal failed job. Unexpected exceptions get up to three executions with exponential backoff. Exhausted retries may leave unfinished SQL rows. Redis data loss can strand rows already marked enqueued. Add a watchdog to compare overdue schedules against live jobs, alert on stale processing leases and reconcile receipts before replay.

## Shipping safely

Five concurrent jobs and five starts per second share one queue. Five slow EMAIL calls can occupy every slot. Split by channel, give each its own worker budget, timeouts and rate limits, open a circuit after sustained errors and probe recovery with limited traffic. Route fallback through the alternate queue using the same durable publish mechanism. Treat timeouts as ambiguous.

Use dedicated Redis with noeviction, AOF persistence, replication, backups and tested restore procedures. Monitor memory before writes start failing. Keep bounded history (currently 1,000 completed and 1,000 failed), export diagnostics before cleanup and define a SQL retention period.

Log notification ID, revision, job ID, attempt, channel, latency, outcome and error category. Omit recipient and message. Measure API p95, publish lag, oldest overdue row, queue depth, worker heartbeat, stalls, fallback rate and provider latency and error rates. Page on missing heartbeat for one minute, jobs overdue by two minutes or sustained high failures. Inspect SQL alongside Redis before retrying.

This demo accepts an opaque recipient and simulates providers. Real use requires verified channel-specific contact details, consent, authentication, access controls for outage switches, abuse limits, encrypted connections and a policy for sensitive data.
