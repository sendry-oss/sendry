# Sendry architecture

Sendry is an open-source, self-hostable cold email platform: mailboxes, sequences, leads, a unified inbox, warmup, analytics, a REST API, webhooks, and AI features that work through the UI or through any MCP-capable agent.

This document records the decisions the codebase is built on. Competitor findings are in [RESEARCH.md](./RESEARCH.md); the build order is in [ROADMAP.md](./ROADMAP.md).

## Principles

1. **The send loop is the product.** Every other feature is worthless if an email goes out twice, goes out after a reply, or goes out from a burned mailbox. Correctness of sending beats feature count.
2. **One service layer, three surfaces.** The web UI (server actions), the REST API and the MCP server all call the same functions in `packages/core`. None of them talk to the database directly. That keeps validation, permissions, limits and audit logging identical everywhere.
3. **AI drafts, humans send.** AI output is a draft or a suggestion until a person (or an explicit, opt-in autopilot rule) approves it. Every AI feature also has a manual path.
4. **Self-host is the real product, not a demo.** The free version has every core feature. Cloud adds hosting, credits and services, not locks.
5. **Boring infrastructure.** Postgres, Redis and Node. Nothing a self-hoster can't run on a $10 VPS.

## Stack

| Concern         | Choice                                                                     | Why                                                                                                 |
| --------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Web app         | Next.js 16 (App Router, `cacheComponents`), React 19, TypeScript           | Requested. Server actions for UI mutations.                                                         |
| UI              | Tailwind CSS 4, shadcn/ui, TanStack Table, cmdk                            | Linear/Vercel feel: dense tables, command palette, keyboard first.                                  |
| Database        | PostgreSQL 16+ with Drizzle ORM and drizzle-kit migrations                 | Requested. Postgres is also the scheduling source of truth.                                         |
| Jobs            | Redis 7 + BullMQ in a separate worker process                              | Requested. Retries, rate limits, repeatable jobs, Bull Board for visibility.                        |
| Auth            | Better Auth (Drizzle adapter, organization and API key plugins)            | Self-hosted, no external service, supports email/password, OAuth login, 2FA.                        |
| Mail            | Nodemailer (SMTP), ImapFlow (IMAP), mailparser, Gmail API, Microsoft Graph | Battle-tested Node libraries.                                                                       |
| AI              | Vercel AI SDK (`ai`) provider adapters                                     | One interface for Anthropic, OpenAI, Google, OpenRouter, Ollama and any OpenAI-compatible endpoint. |
| MCP             | `@modelcontextprotocol/sdk`, Streamable HTTP                               | Works with Claude, Codex, Cursor and others.                                                        |
| Validation      | Zod                                                                        | Shared by forms, API, MCP tool schemas and OpenAPI generation.                                      |
| Tests           | Vitest (unit + integration), Playwright (e2e)                              |                                                                                                     |
| Package manager | pnpm workspaces                                                            | The scaffold's `package-lock.json` is removed in Phase 0.                                           |
| License         | AGPL-3.0 (proposed, see open decisions)                                    | Keeps hosted forks open, standard for open-core SaaS.                                               |

## Repository layout

A pnpm monorepo. The existing Next.js scaffold moves to `apps/web`.

```
apps/
  web/          Next.js: UI, server actions, REST API (/api/v1), MCP endpoint (/api/mcp), tracking routes
  worker/       BullMQ workers: scheduler, sender, inbox sync, warmup, webhooks, AI jobs, rollups
packages/
  db/           Drizzle schema, migrations, typed query helpers, seed
  core/         Domain services: workspaces, mailboxes, leads, campaigns, inbox, analytics, webhooks
  mail/         Provider adapters (smtp, imap, gmail, outlook), rendering, spintax, reply/bounce parsing
  ai/           Provider registry, prompts, structured outputs, usage metering
  queue/        Queue names, job payload types, producers (shared by web and worker)
  config/       Env parsing (zod), crypto helpers, logger
  ui/           (later) shared components if a second app needs them
docker/         Dockerfile (one image, two entrypoints), compose files
docs/           This folder
```

`apps/web` and `apps/worker` are the only deployables. Both import `packages/core`; only `core` imports `db`.

## System diagram

```
                ┌──────────────────────────── apps/web (stateless, N replicas) ───────────────────────────┐
 Browser ─────▶ │ UI (RSC + server actions) │ REST /api/v1 │ MCP /api/mcp │ Tracking /t/* /u/* │ OAuth cb │
 AI agents ───▶ └───────────────┬──────────────────────────────────────────────────────────────────────────┘
 API clients                    │ calls
                                ▼
                        packages/core (services, permissions, audit, enqueue)
                          │                          │
                          ▼                          ▼
                     PostgreSQL  ◀──────────────  Redis (BullMQ queues, rate limits, cache)
                          ▲                          │
                          │                          ▼
                ┌─────────┴────────── apps/worker (N replicas) ───────────────────────┐
                │ scheduler tick │ send │ inbox-sync │ warmup │ webhooks │ ai │ rollups │
                └───────┬──────────────────┬──────────────────────────────┬──────────┘
                        ▼                  ▼                              ▼
                 SMTP / Gmail API    IMAP / Gmail / Graph           Customer webhook URLs,
                 / Graph sendMail    (replies, bounces)             AI providers, enrichment
```

## Multi-tenancy and permissions

- A **user** belongs to one or more **workspaces** through `workspace_members` with a role: `owner`, `admin`, `member`, `viewer`.
- Every tenant table has a non-null `workspace_id`. Services take a `Ctx` object (`{ workspaceId, actor, role }`) as their first argument and every query filters by it. There is no code path that reads tenant data without a `Ctx`.
- Authorization lives in `core`, not in route handlers. `proxy.ts` only does an optimistic redirect for signed-out users; the authoritative check is in the data access layer, per the Next.js authentication guide.
- API keys and MCP tokens are workspace-scoped, stored as SHA-256 hashes, shown once, and carry scopes (`read`, `write`, `send`).
- An `audit_log` records who did what for every mutation, including actions taken by API keys and AI agents.

## Data model (core tables)

Names are indicative; the Drizzle schema is authoritative once written.

**Identity:** `users`, `sessions`, `auth_accounts`, `workspaces`, `workspace_members`, `invitations`, `api_keys`, `audit_log`.

**Mailboxes**

- `mailboxes`: provider (`smtp_imap`, `gmail`, `outlook`), from name/address, encrypted credentials, daily send limit, min/max gap seconds, status (`active`, `paused`, `error`, `disconnected`), health score, timezone, `next_send_allowed_at`, warmup settings, IMAP sync cursor (UIDVALIDITY + last UID, or Gmail historyId / Graph delta token).
- `mailbox_daily_stats`: sent, bounced, replied, warmup sent/received, per mailbox per day. Drives caps and health.
- `domains`: sending domains with last SPF/DKIM/DMARC/MX check results; custom tracking domains with CNAME verification status.

**Leads**

- `leads`: email (unique per workspace, lowercased), verification result (`valid`, `risky`, `invalid`, `unknown`; syntax + MX built in, Reacher optional), first/last name, company, title, website, LinkedIn, phone, timezone, `custom_fields` jsonb, `enrichment` jsonb, global status (`active`, `bounced`, `unsubscribed`, `do_not_contact`).
- `lead_lists`, `lead_list_members`, `tags`, `lead_tags`. Segments are saved filters (jsonb filter AST), evaluated in SQL.
- `blocklist`: email or domain entries, per workspace plus an instance-wide list.
- `imports`: CSV import jobs with column mapping, counts and per-row errors.

**Campaigns**

- `campaigns`: status (`draft`, `scheduled`, `active`, `paused`, `completed`, `archived`), timezone, sending days and window, daily limit with optional slow ramp, daily new-lead limit, follow-ups-first vs new-leads-first, per-company daily cap, stop on reply / company reply / auto-reply, provider matching (Gmail to Gmail), tracking options, text-only (all steps or first step), unsubscribe footer settings.
- `campaign_mailboxes`: which mailboxes the campaign rotates across, with optional weights.
- `sequence_steps`: order, wait (days/hours) after the previous step, type (`email`, later `manual_task`), thread mode (`same thread` vs `new thread`).
- `step_variants`: subject, body (stored as an editor document plus rendered HTML/text), weight, active flag. A/B/n per step.
- `campaign_leads`: the per-lead state machine (`pending`, `scheduled`, `in_progress`, `waiting`, `completed`, `replied`, `bounced`, `unsubscribed`, `paused`, `failed`), current step, `next_send_at`, sticky assigned mailbox, assigned variant per step.

**Messages and inbox**

- `messages`: every email sent or received. Outbound rows carry `idempotency_key` (unique: `campaign_lead_id + step_id`), RFC `Message-ID`, `In-Reply-To`, `References`, variant, status (`queued`, `sending`, `sent`, `cancelled`, `failed`, `bounced`), attempt count. Inbound rows carry the parsed body and classification.
- `threads`: groups messages per lead per mailbox; holds read/unread, label (`interested`, `meeting booked`, `not interested`, `out of office`, `wrong person`, ...), assignee.
- `events`: append-only (`sent`, `open`, `click`, `reply`, `bounce`, `unsubscribe`, `auto_reply`). Partitioned by month once volume needs it; analytics reads rollups, not raw events.
- `campaign_daily_stats`, `step_variant_stats`: rollups maintained by the worker.

**Platform:** `ai_credentials` (encrypted BYOK keys per workspace and provider), `ai_runs` (feature, model, tokens, cost, latency), `webhook_endpoints`, `webhook_deliveries`, `warmup_messages`.

## The send engine

This is the part that must never be wrong. Postgres holds the schedule; Redis only carries work that is already decided.

**1. Scheduler tick (every 60 s, one BullMQ repeatable job, protected by a Redis lock).** For each active mailbox:

- compute remaining capacity: the mailbox daily limit minus today's `queued + sending + sent` messages, where "today" is the **mailbox's own timezone** (a mailbox shared by campaigns in different timezones has one day boundary). Campaign windows and sending days are checked per campaign in the campaign's timezone;
- the random gap is not re-rolled each tick (that would bias gaps toward the minimum). After each send the worker stores `mailboxes.next_send_allowed_at = sent_at + random(min_gap, max_gap)`; the tick only considers mailboxes whose time has come;
- if there is capacity, pick due leads with `SELECT ... WHERE next_send_at <= now() AND state IN ('pending','waiting') FOR UPDATE SKIP LOCKED LIMIT n`, preferring follow-ups over new leads unless the campaign says otherwise;
- **in one transaction:** insert a `messages` row (`status = 'queued'`, idempotency key `campaign_lead_id + step_id`) **and** move the campaign lead to `in_progress`, so the next tick cannot pick it again. A unique violation means the step already has a message; the lead is skipped;
- after commit, enqueue a `send` job with `jobId = message.id`.

A **sweeper** (every 5 min) re-enqueues `queued` messages older than a few minutes with no live BullMQ job, covering a crash between the commit and the enqueue.

Rotation: a lead keeps the same mailbox for the whole sequence (so follow-ups thread correctly); new leads are spread across the campaign's mailboxes by remaining capacity and weight.

**2. Send job.** BullMQ is at-least-once: a stalled job can run again on another worker. So the job starts with an **atomic claim**: `UPDATE messages SET status = 'sending', attempt = attempt + 1 WHERE id = $1 AND status = 'queued'`. If no row changed, the message is already being sent or done, and the job exits. A message found in `sending` is never sent again by a retry; only the reconciler (below) may resolve it.

After the claim it re-checks, in one transaction:

- lead and campaign-lead state (replied, bounced, unsubscribed, paused, campaign paused);
- blocklist and global do-not-contact;
- mailbox status and daily cap (a mailbox can be paused between tick and send).

If a check says **stop** (lead replied, unsubscribed, blocklisted), the message becomes `cancelled` and the lead state is updated. If it says **defer** (mailbox or campaign paused, cap reached, outside window), the message row is **deleted** inside the same transaction and the campaign lead goes back to `waiting` with its `next_send_at` unchanged, so a later tick creates a fresh message under the same idempotency key. Deleting a never-sent row is safe; the key only protects against two _sent_ emails.

Then it renders the template (variables with fallbacks, spintax, per-lead AI snippets if precomputed), sets `List-Unsubscribe` and `List-Unsubscribe-Post` headers, threading headers for follow-ups, optional tracking pixel and link rewriting on the custom tracking domain, sends through the provider adapter, and in one transaction stores the returned `Message-ID`, marks the message `sent`, writes a `sent` event, updates `next_send_allowed_at`, and advances the campaign lead (`waiting` with `next_send_at = now + next step wait`, or `completed`).

**3. Failure handling.**

- Transient SMTP errors (4xx, timeouts before the server accepted the message): set the message back to `queued` and let BullMQ retry with exponential backoff, capped. After the last attempt the message is `failed` and the lead is rescheduled for the next tick.
- Permanent errors (5xx on RCPT): mark the message and lead bounced (`bounce_type = hard`), stop the lead.
- Auth/connection errors: mark the mailbox `error` and pause it, delete the unsent message row, return the lead to `waiting`, notify the workspace.
- A crash after the provider accepted the email but before the DB update leaves the message in `sending`. A **reconciler** finds `sending` rows older than N minutes and looks the `Message-ID` up in the mailbox's Sent folder (IMAP) or sent items (Gmail/Graph). Found: mark `sent`. Not found after a grace period: mark `failed` and reschedule. Never resend blindly.

**4. Protection rules** evaluated by the worker after every bounce and once a day: pause a mailbox when its bounce rate over the last N sends (minimum sample 100) crosses a threshold (default 3%; Instantly uses 5% after 200, Smartlead ~3%), pause a campaign when its bounce rate crosses a threshold, and surface both in the UI with the reason.

## Inbox sync, replies and bounces

- **IMAP:** a repeatable `inbox-sync` job per mailbox (every 1–2 min, staggered) fetches new UIDs from INBOX (and spam, for warmup), using UIDVALIDITY + last UID as the cursor. No long-lived IDLE connections in v1; that keeps worker memory predictable at thousands of mailboxes. IDLE can be added later for low latency.
- **Gmail / Outlook:** history API and Graph delta queries, same job shape. Push notifications (Pub/Sub, Graph subscriptions) are a later optimisation.
- **Reply matching:** `In-Reply-To` / `References` against outbound `Message-ID`s first; fall back to sender address + normalized subject within the lead's thread.
- **Classification:** bounces (DSN `multipart/report`, mailer-daemon senders, known bounce phrasing), auto-replies (`Auto-Submitted`, `X-Autoreply`, `Precedence`, OOO heuristics), unsubscribe requests, and real replies. Rule-based first; an optional AI classifier labels intent (`interested`, `not interested`, `meeting request`, ...).
- A real reply sets the campaign lead to `replied` (and, if configured, every lead at the same company domain), creates or updates the thread, emits `reply` events and webhooks.

## Tracking and unsubscribe

- Routes: `/t/o/:token` (open pixel), `/t/c/:token` (click redirect), `/u/:token` (one-click unsubscribe page and `POST` handler for RFC 8058).
- Tokens are HMAC-signed payloads (`message id`, kind, link index), never sequential IDs, so they cannot be enumerated.
- Open tracking is **off by default** (it hurts deliverability and is unreliable since Apple Mail Privacy Protection). Click tracking is opt-in. Both use a workspace custom tracking domain when configured.
- Bot filtering: clicks within seconds of delivery and known security-scanner user agents are recorded but excluded from human metrics.

## Warmup

A single self-hosted instance has no peer network, so warmup works in two modes:

1. **Private pool (free, self-host).** Mailboxes inside the instance warm each other: send low-volume, natural-looking emails, open them, reply to a share, and move them out of spam via IMAP. Needs at least two mailboxes on different domains; effective but a small pool.
2. **Sendry warmup network (opt-in, cloud-operated).** Self-hosted and cloud instances can join a shared pool run by the Sendry cloud, which brokers pairings. Membership requires passing health checks and a bounded volume. This is a cloud revenue stream and a reason to keep self-hosters connected.

Warmup emails carry a per-network tag so participating mailboxes filter them out of the unified inbox and analytics. A ramp schedule (start ~2–5/day, grow daily to a target, reply rate ~30%) is configurable per mailbox.

## Deliverability monitoring

- DNS checks for each sending domain: SPF includes the sending provider, DKIM selector present, DMARC policy, MX, and custom tracking domain CNAME. Run on connect and daily.
- DNSBL lookups for the domain and, for SMTP mailboxes, the sending IP.
- Mailbox health score from bounce rate, spam-placement rate of warmup emails, reply rate and connection errors.
- Inbox placement tests (send to seed accounts at Gmail/Outlook/Yahoo and read where they land) come later; seeds are a cloud service.

## REST API and webhooks

- `/api/v1/*`, JSON, Bearer API key. Resources: workspaces (read), mailboxes, leads, lists, imports, campaigns, steps, variants, campaign leads, threads, messages, analytics, webhooks, blocklist.
- Zod schemas generate the OpenAPI 3.1 spec served at `/api/v1/openapi.json`; docs render from it.
- Cursor pagination, `Idempotency-Key` header on POST, Redis token-bucket rate limits per key, consistent error shape `{ error: { code, message, details } }`.
- **Webhooks:** events `email.sent`, `email.opened`, `email.clicked`, `email.replied`, `email.auto_replied`, `email.bounced` (with `bounce_type`: hard, soft, unknown), `lead.unsubscribed`, `lead.status_changed`, `campaign.completed`, `mailbox.error`, `mailbox.paused`. Deliveries are BullMQ jobs with exponential retry for ~24 h, signed with `HMAC-SHA256` over `timestamp.body` (`Sendry-Signature` header), logged in `webhook_deliveries` with replay from the UI.
- Outbound webhook and AI research fetches go through an SSRF guard (block private, loopback and link-local ranges; re-check after DNS resolution and redirects).

## MCP server

- Streamable HTTP endpoint at `/api/mcp` inside `apps/web`, authenticated with a workspace API key (OAuth 2.1 for MCP clients later). A tiny `@sendry/mcp` npm package can proxy stdio to it for clients that only speak stdio.
- Tools are thin wrappers over `core` services with the same Zod schemas: `list_campaigns`, `get_campaign_stats`, `create_campaign_draft`, `add_sequence_step`, `import_leads`, `search_leads`, `list_threads`, `get_thread`, `draft_reply`, `send_reply`, `pause_campaign`, `resume_campaign`, `list_mailboxes`, `get_mailbox_health`.
- Destructive or outward-facing tools (`send_reply`, `launch_campaign`, deletes) require the `send` scope and are annotated as destructive so clients prompt the user.
- Resources expose campaign summaries and analytics snapshots for read-only context.

## AI

- **Providers:** a registry over the AI SDK. Workspaces bring their own keys (Anthropic, OpenAI, Google, OpenRouter, Mistral, Groq, any OpenAI-compatible base URL, Ollama for fully local). Cloud adds Sendry-managed credits metered through `ai_runs`.
- **Per-feature model choice:** a cheap model for classification, a stronger one for writing; defaults set per workspace.
- **Features**
  - _Prospect research and enrichment:_ fetch the lead's company site (through the SSRF guard), summarize it, extract facts into `leads.enrichment`. Paid data providers plug in behind an `EnrichmentProvider` interface (cloud resells them).
  - _Personalized generation:_ `{{ai.first_line}}`-style variables generated per lead in a background job before the lead's first send, stored and reviewable, never generated at send time.
  - _Reply assistant:_ intent classification plus suggested replies in the unified inbox; one click to edit and send.
  - _Natural language campaigns:_ a prompt produces a structured campaign draft (steps, waits, variants, targeting suggestions) via structured output, shown in the normal editor for review.
- All AI jobs run in the worker queue with per-workspace concurrency limits and are fully logged (prompt version, model, tokens, cost).

## Security

- **Secrets at rest:** SMTP/IMAP passwords, OAuth refresh tokens, AI keys and webhook secrets are encrypted with AES-256-GCM using `ENCRYPTION_KEY` from env, with a key id prefix so keys can be rotated.
- Server actions and API routes validate input with Zod; RBAC enforced in `core`.
- Rate limits on auth, API and tracking endpoints.
- 2FA and SSO-ready auth via Better Auth.
- Compliance helpers: unsubscribe link and footer with physical address (CAN-SPAM), global suppression, data export and lead deletion (GDPR).

## Scalability

- `apps/web` is stateless. `apps/worker` scales horizontally. BullMQ delivers at least once, so correctness comes from Postgres: the scheduler tick uses a lock plus `SKIP LOCKED`, and every send job starts with an atomic status claim.
- Separate queues (`scheduler`, `send`, `inbox-sync`, `warmup`, `webhooks`, `ai`, `rollups`, `imports`) so a slow AI batch never delays sends. Queue concurrency is configured per worker, so large installs can run dedicated send workers.
- Hot indexes: `campaign_leads (campaign_id, state, next_send_at)`, `messages (message_id_header)`, `messages (mailbox_id, created_at)`, `leads (workspace_id, email)`.
- Analytics read daily rollups, so dashboards stay fast at millions of events.
- Target for v1: 1 instance (2 vCPU, 4 GB) handling 100 mailboxes and ~5k sends/day comfortably.

## Next.js 16 specifics

This project uses Next.js 16.5 with `cacheComponents` and `partialPrefetching` enabled, and `proxy.ts` replaces `middleware.ts`. Before Phase 1 UI work, read the bundled guides in `node_modules/next/dist/docs/` on cache components, authentication, multi-tenant apps and self-hosting. Practical rules:

- App pages are per-user and dynamic; static shells plus Suspense boundaries for data.
- Mutations use server actions that call `core`, then revalidate.
- Background work never runs inside a request. Next only enqueues BullMQ jobs; `after()` is used only for best-effort logging.

## Self-hosting

- One Docker image with two commands (`web`, `worker`) plus a one-shot `migrate` service.
- `docker-compose.yml`: `web`, `worker`, `migrate`, `postgres`, `redis`. `docker-compose.dev.yml` adds Mailpit (SMTP capture) and GreenMail (SMTP+IMAP test server).
- Required env: `APP_URL`, `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`. Optional: tracking domain, Google/Microsoft OAuth app credentials, SMTP for system emails, S3 for attachments.
- Health endpoints (`/api/health`), structured JSON logs, OpenTelemetry hooks, Bull Board behind admin auth.

## Testing strategy

- **Unit (Vitest):** template rendering and spintax, scheduler capacity math across timezones and windows, rotation, reply/bounce/auto-reply parsing against `.eml` fixtures, token signing, encryption, CSV mapping.
- **Integration (Vitest + real Postgres and Redis):** services against a throwaway database per run; the full send loop against a local SMTP/IMAP server (a sequence sends, a simulated reply stops it, a bounce stops it, a restart never double-sends).
- **E2E (Playwright):** sign up, connect mailbox, import CSV, build campaign, launch, see reply in inbox.
- **CI:** GitHub Actions with Postgres, Redis and GreenMail service containers.
- **Local mail test server is an open blocker.** Docker and Java are not installed on the current dev machine, so GreenMail (Java) and Mailpit (SMTP only, no IMAP) can't provide SMTP+IMAP here yet. Options: install OpenJDK via Homebrew and run the GreenMail standalone jar; install Dovecot + Postfix via Homebrew; or install Docker Desktop/OrbStack. Until then, SMTP is tested with Nodemailer's `smtp-server` package and IMAP parsing with `.eml` fixtures; the full loop runs in CI. Postgres 17 and Redis are already installed via Homebrew and are used for local integration tests. Compose files are validated in CI.

## Open decisions (defaults chosen, change any time)

| Decision       | Default                                    | Alternative                                           |
| -------------- | ------------------------------------------ | ----------------------------------------------------- |
| License        | AGPL-3.0                                   | MIT (more adoption, no protection from hosted clones) |
| Auth library   | Better Auth                                | Auth.js, Lucia-style hand-rolled sessions             |
| Repo shape     | pnpm monorepo                              | Single Next app with a worker entry file              |
| Product name   | Sendry                                     |                                                       |
| Email editor   | Tiptap-based rich text with variable chips | Plain textarea + Markdown                             |
| Warmup network | Opt-in cloud-brokered pool                 | Private pool only                                     |
