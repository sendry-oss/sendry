# Sendry roadmap

Built in thin, tested slices. A phase is done only when its exit criteria pass in CI, not when its screens exist. Core sending reliability comes before AI, MCP and warmup, because those all sit on top of it.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the design and [RESEARCH.md](./RESEARCH.md) for the competitive analysis.

## Phase 0: Foundation

Goal: a signed-in user in a workspace, on infrastructure every later phase reuses.

- pnpm monorepo (`apps/web`, `apps/worker`, `packages/db|core|mail|queue|config|ai`), move the scaffold into `apps/web`, remove `package-lock.json`.
- Tooling: TypeScript project references, ESLint, Prettier, Vitest, Playwright, Husky + lint-staged, GitHub Actions (lint, typecheck, test with Postgres + Redis services).
- `packages/config`: Zod-validated env, AES-256-GCM encryption helpers with key ids, structured logger.
- `packages/db`: Drizzle setup, migrations, identity and workspace tables, seed script.
- Better Auth: email/password, sessions, organization plugin mapped to workspaces, invitations, roles.
- App shell: shadcn/ui theme (light and dark), sidebar, workspace switcher, Cmd+K palette, settings pages (profile, workspace, members).
- **Compatibility spike first:** confirm shadcn/ui, Better Auth, Drizzle and the monorepo move all work with Next 16.5, `cacheComponents`, `partialPrefetching` and the `@tailwindcss/turbopack` setup, after reading the bundled Next.js guides (cache components, authentication, multi-tenant, self-hosting). Swap any piece that doesn't.
- Local SMTP+IMAP test server chosen and running (see the open blocker in the architecture testing section).
- `apps/worker` skeleton: BullMQ connection, queue registry, graceful shutdown, Bull Board behind admin auth.
- Docker: single image, `docker-compose.yml` (web, worker, migrate, postgres, redis), `docker-compose.dev.yml` (Mailpit, GreenMail).

**Exit criteria:** a new user signs up, creates a second workspace, invites a member, switches workspaces; tenant isolation tests prove a member of workspace A cannot read workspace B through any service; CI is green; `docker compose up` boots the stack (verified in CI).

**Status (2026-12-17): built.** Verified locally: sign-up, second workspace, invite and accept, switching, role-gated settings (browser); tenant isolation and invite-only sign-up (integration tests); production web build and worker bundle; smoke test script. Pending: first green CI run, including the Docker image build and `docker compose up` smoke test, which cannot run on the current dev machine. Deviations from the plan: roles are owner/admin/member (viewer deferred); Husky and Playwright are deferred to Phase 1, where the first e2e flow lands; the queue dashboard lives in the worker at `:3001/admin/queues`.

**Known gaps to close before public launch (tracked for Phase 1):** email addresses are not verified yet. Until they are, (1) `ADMIN_EMAILS` trusts whoever registered a listed address first, and queued system emails visible on the dashboard include password-reset links; (2) the invite-only sign-up gate accepts any pending invitation for the email, including expired ones. Invitations themselves are only accepted through the invite link id (listing invitations by email is disabled).

## Phase 1: Core send loop (MVP)

Goal: a real multi-step campaign sends from real mailboxes and stops correctly.

- **Mailboxes (SMTP/IMAP):** connect form with live connection test, provider presets (Google Workspace app password, Microsoft 365, Zoho, Fastmail, custom), encrypted credentials, daily limit and gap settings, pause/resume, error state.
- **Leads:** CSV import with column mapping (with presets for Instantly/Smartlead exports), dedup on email, validation (syntax, MX), custom fields, lists, blocklist, single lead editing, fast virtualized table with filters.
- **Campaigns:** create, pick mailboxes, schedule (timezone, days, window), sequence editor with multi-step follow-ups and waits, variables with fallbacks, spintax, live preview against a real lead, send test email.
- **Send engine** exactly as specified in the architecture: scheduler tick, `SKIP LOCKED` selection, idempotency keys, pre-send re-checks, rotation, threading headers, `List-Unsubscribe`, retry and error policies.
- **Inbox sync:** IMAP polling, reply matching, bounce and auto-reply detection, stop-on-reply.
- **Bounce auto-pause:** mailbox and campaign pause on bounce rate (default 3% over at least 100 sends), on from day one since real mailboxes send from Phase 1.
- **Unsubscribe:** signed links, one-click endpoint, footer, global suppression.
- **Campaign overview:** per-campaign counts (sent, replied, bounced, unsubscribed) and the per-lead status table.

**Progress (updated on every push):**

- [x] Schema for every Phase 1 table, one migration
- [x] Send window, timezone and template logic (variables, fallbacks, seeded spintax)
- [x] Mailboxes: SMTP/IMAP adapter, live connection check, presets, encrypted credentials, page
- [x] Leads: CSV import with auto-mapping and chunking, dedup, lists, blocklist, page
- [x] Campaigns: list, sequence editor with live preview and variables, schedule, mailboxes, leads, launch and pause, test send
- [x] Send engine: scheduler tick, send job with claim, sweeper, reconciler, failure policy
- [x] Inbox sync: IMAP polling, reply, bounce and auto-reply detection, stop-on-reply
- [x] Unsubscribe: signed links, List-Unsubscribe one-click, confirmation page
- [x] Bounce auto-pause (3% of at least 100 sends) for mailboxes and campaigns; campaign overview
- [x] Exit-criteria tests (`engine/send.int.test.ts`, `engine/inbox.int.test.ts`), plus the real SMTP/IMAP adapter against GreenMail in CI (`engine/imap.int.test.ts`)

Deferred inside Phase 1 (tracked, not dropped): MX lookup during import, a virtualized leads
table (the table pages 50 at a time with a keyset cursor), and import presets beyond header
auto-mapping.

**Exit criteria (integration tests against local SMTP/IMAP):**

- a 3-step campaign to 50 leads sends exactly one email per lead per step, within windows and daily caps, with correct threading;
- a reply to step 1 stops steps 2 and 3 for that lead;
- a hard bounce marks the lead bounced and stops it;
- killing the worker mid-run and restarting never produces a duplicate send, and a stalled job re-run by a second worker exits on the claim;
- a lead deferred by a paused mailbox sends normally after the mailbox resumes;
- pausing a mailbox or campaign stops new sends within one tick.

## Phase 2: Unified inbox, A/B testing, analytics

- **Unified inbox:** all replies across mailboxes and campaigns, keyboard navigation (j/k, e, r), labels and lead status, assign to teammate, reply from the original mailbox in-thread, filters, unread counts.
- **A/B/n testing:** variants per step with weights, sticky assignment, per-variant stats, optional auto-pick winner after N sends on reply rate.
- **Tracking:** opt-in open and click tracking with bot filtering, custom tracking domain with CNAME verification.
- **Analytics:** rollup tables, workspace dashboard and campaign reports (sent, delivered, reply rate, positive reply rate, bounce rate, per step, per variant, per mailbox, over time), CSV export.
- **Lead segmentation:** saved filters (status, tags, custom fields, campaign activity) usable as campaign audiences.

**Exit criteria:** analytics numbers match raw event counts in tests; inbox handles 10k threads with sub-200 ms navigation; A/B assignment distribution matches weights within tolerance.

## Phase 3: Deliverability and providers

- **Email verification:** pluggable verifier with an optional self-hosted Reacher backend (needs outbound port 25 or a proxy); skip risky leads per campaign.
- **Deliverability monitoring:** SPF, DKIM, DMARC, MX and tracking CNAME checks with fix-it guidance, DNSBL checks, mailbox health score.
- **Warmup (private pool):** warmup scheduler with ramp-up, natural content generation, open, reply, move-out-of-spam over IMAP, warmup tagging and filtering, warmup stats per mailbox.
- **Gmail and Outlook OAuth:** Gmail API and Microsoft Graph send and sync. Self-hosters bring their own OAuth app (documented step by step); SMTP/IMAP with app passwords remains the zero-setup path.
- **Bulk mailbox setup:** CSV import of mailboxes.

**Exit criteria:** DNS checks pass and fail correctly against fixture zones; warmup runs between two local mailboxes for a simulated week with the ramp respected; OAuth mailboxes pass the Phase 1 send-loop suite.

**Risk:** the managed cloud's Gmail integration needs Google OAuth verification for restricted scopes (security assessment, weeks of lead time). Start that process early; ship cloud with SMTP/IMAP + Outlook first if needed.

## Phase 4: REST API, webhooks, MCP server

- API keys with scopes; `/api/v1` resources over `core` services; OpenAPI spec and a docs page; idempotency and rate limits.
- Webhooks: endpoints, event selection, signed deliveries, retries, delivery log with replay.
- MCP server at `/api/mcp` with the tool set from the architecture, scope-gated outward-facing tools, plus the `@sendry/mcp` stdio proxy package and setup docs for Claude, Codex and Cursor.

**Exit criteria:** contract tests generated from the OpenAPI spec; webhook signatures verified by a sample consumer; an MCP client test creates a campaign draft, adds leads and reads stats end to end.

## Phase 5: AI features

- AI settings: BYOK per provider, model per feature, Ollama support, usage log with token and cost totals.
- Personalized generation: AI variables (`{{ai.first_line}}`, custom prompts per step) generated before send, reviewable and editable per lead.
- Reply assistant: intent classification in the inbox, suggested replies, tone and length controls.
- Natural language campaign creation: prompt to structured campaign draft opened in the editor.
- Prospect research and enrichment: website research through the SSRF guard, structured facts into lead enrichment, pluggable `EnrichmentProvider`.
- Email quality checks: spam-word and length lint, personalization coverage.

**Exit criteria:** every AI feature has a mocked-provider test suite and an eval set of fixture leads/replies; AI never sends without an explicit user action or an opt-in rule; cost per run is recorded.

## Phase 6: Cloud and business

- Billing (Stripe) with plans by sending volume and mailboxes, not seats; AI credits; usage metering.
- Sendry warmup network (opt-in pool for cloud and self-hosted instances).
- Paid enrichment and email verification add-ons.
- Inbox placement tests with seed accounts.
- Onboarding flow, docs site, public changelog, status page, sponsorship page (GitHub Sponsors, Open Collective).

## Later

- Autopilot rules (auto-reply to OOO, auto-follow-up on interested replies) with guardrails.
- LinkedIn and manual task steps, conditional branching in sequences.
- CRM sync (HubSpot, Pipedrive, Attio), Zapier/Make integrations.
- IMAP IDLE and provider push notifications for real-time inbox.
- SSO/SAML, granular permissions, client workspaces for agencies with white-label.

## Working agreement

- Each feature ships with unit tests, integration tests where it touches the DB, mail or queues, and an e2e test for its main flow.
- Every service function is reachable from the UI, the API and MCP once Phase 4 lands; new features add all three.
- Schema changes go through drizzle-kit migrations only; no `push` against shared databases.
- Performance budgets: app pages interactive under 1 s on a warm cache, tables virtualized past 100 rows.
