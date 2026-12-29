# Relay

Local scheduled notification console. Both providers are simulated. No external messages are sent.

## Start

Use Node 24, MySQL 8+ and Redis 7+. Create an empty MySQL database and configure server/.env using server/.env.example if needed. Keep the existing file on an already configured machine. Use uppercase variable names on Linux. Start Redis on 127.0.0.1:6379 or run `docker compose up -d redis` if Docker is available.

From the repository root run `npm run setup` once to install both packages and apply schema.sql through Knex. On an installed checkout use `npm run migrate` for migrations. Use a fresh database for the legacy prototype.

Start three terminals in this directory.

```sh
npm run dev:api
npm run dev:worker
npm run dev:client
```

Open http://localhost:5173 or the URL printed by Vite. Vite proxies /api to 127.0.0.1:3000. The API binds to loopback. Check /api/health for SQL and queue connectivity.

## Verify

Run `npm run build`, `npm --prefix client run lint` and `npm test`. The integration test starts its own API on port 31487 and separate worker processes. It uses a unique queue and temporary prefixed tables in the configured database. The account needs CREATE and DROP TABLE permissions. Redis must support BullMQ Lua scripts.

## Demo walkthrough

1. Schedule an immediate EMAIL and expand the recipient to inspect latency. Change EMAIL to Slow and run Burst 15 Test Notifications to watch the backlog.
2. Create two delayed notifications. Cancel one and reschedule the other. Filter by status or primary channel.
3. Set EMAIL to Fail 503 and SMS to Healthy. Schedule EMAIL with SMS fallback for 20 seconds later. Stop only the worker. Wait until the due time, restart it and expand the delivered row to show both attempts. Disable fallback on another EMAIL to show a failed job.
4. Restore Healthy modes. Walk through ARCHITECTURE.md, focusing on the SQL commit, job revision, worker claim and the crash window after a provider accepts a message.

## API

POST /api/notifications accepts JSON and returns 202 with id, revision, scheduledAt, status and enqueued. A false enqueued flag means the durable schedule awaits publication. Delay is an integer from 0 to 31,536,000 seconds.

```json
{"recipient":"account-42","message":"Ready for pickup","primaryChannel":"EMAIL","fallbackChannel":"SMS","delaySeconds":30}
```

- GET /api/notifications supports q, channel, status and page (20 per page).
- PATCH /api/notifications/:id/cancel takes revision. PATCH /api/notifications/:id/reschedule also takes delaySeconds relative to now. Use the current revision from the list.
- GET /api/dashboard returns counts and providers. PUT /api/providers/EMAIL or /SMS takes a mode of HEALTHY, SLOW or FAIL_503.
