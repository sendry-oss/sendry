# Sendry

Open-source, self-hostable cold email outreach. An AI-native alternative to Instantly, Smartlead and lemlist that you can run on your own server for free.

> **Status: early development.** Phase 0 (foundation) is done: accounts, workspaces, teams, the app shell, background workers and Docker. Sending arrives in Phase 1. See the [roadmap](docs/ROADMAP.md).

## What it will do

- Multiple mailboxes (Gmail, Outlook, SMTP/IMAP) with rotation and warmup
- Multi-step campaigns with follow-ups and A/B testing
- Lead management, segmentation and CSV import
- Unified inbox, analytics and deliverability monitoring
- REST API, webhooks and a native MCP server for Claude, Codex and other agents
- AI research, personalization and reply drafting with your own API keys (any provider, including local models)

Read the [architecture](docs/ARCHITECTURE.md) and the [competitive research](docs/RESEARCH.md) behind it.

## Self-hosting with Docker

```bash
git clone https://github.com/sendry-oss/sendry.git && cd sendry
cp .env.example .env
# Fill in AUTH_SECRET (openssl rand -base64 48) and ENCRYPTION_KEY (openssl rand -base64 32)
docker compose up -d
```

Open http://localhost:3000 and create the first account. The stack runs `web`, `worker`, a one-shot `migrate`, Postgres and Redis. Set `ALLOW_SIGNUP=false` after creating your account to make the instance invite-only.

Keep `ENCRYPTION_KEY` safe and backed up: it encrypts mailbox passwords and API keys, and losing it means reconnecting every mailbox.

## Development

Requirements: Node 22.12+, pnpm 10, PostgreSQL 16+, Redis 7.

```bash
pnpm install
cp .env.example .env   # set DATABASE_URL, AUTH_SECRET, ENCRYPTION_KEY, TEST_DATABASE_URL
docker compose -f docker-compose.dev.yml up -d   # or use local Postgres and Redis
pnpm db:migrate
pnpm db:seed           # demo users, see scripts/seed.ts
pnpm dev               # web on :3000, worker on :3001
```

| Command                        | What it does                                               |
| ------------------------------ | ---------------------------------------------------------- |
| `pnpm dev`                     | Run the web app and worker with reload                     |
| `pnpm test`                    | Unit and integration tests (needs `TEST_DATABASE_URL`)     |
| `pnpm lint` / `pnpm typecheck` | Static checks                                              |
| `pnpm db:generate`             | Create a migration after changing `packages/db/src/schema` |
| `pnpm db:migrate`              | Apply migrations                                           |
| `bash scripts/smoke-test.sh`   | End-to-end check against a running stack                   |

The queue dashboard is at http://localhost:3001/admin/queues for emails listed in `ADMIN_EMAILS`. Without `SYSTEM_SMTP_URL`, invitation and password-reset emails are printed to the worker log.

### Layout

```
apps/web         Next.js app: UI, auth, API routes
apps/worker      BullMQ workers, health endpoint, queue dashboard
packages/core    Domain services shared by the UI, API and MCP server
packages/db      Drizzle schema and migrations
packages/queue   Queue names, payload types and producers
packages/config  Env validation, encryption, logging
```

## License

[AGPL-3.0](LICENSE). You can self-host, modify and use Sendry commercially; if you offer a modified version as a hosted service, you must publish your changes.
