# Competitive research (December 2026)

Sources are mostly vendor help centers, API docs and pricing pages. Items marked **[unverified]** could not be confirmed from a primary source. Prices change often; treat them as indicative.

## What the leaders do

### Instantly

- **Mailboxes:** Gmail and Microsoft via OAuth, plus SMTP/IMAP. Unlimited accounts reported on the Growth plan.
- **Campaign options** ([help](https://help.instantly.ai/en/articles/9214908-campaign-options)): automatic account rotation; schedules (24/7, office hours, custom, multiple, with timezone); campaign daily limit on top of per-account limits (~30/account/day advised); gap of 9 min + up to 5 random min; max new leads per day and "prioritize new leads"; stop on reply, stop company on reply, stop on auto-reply ("AI Smart Pause"); text-only for all steps or just the first; provider matching (Gmail to Gmail) and ESP routing; one-click unsubscribe header; per-company daily cap; risky-email toggle.
- **Slow ramp:** campaign limit grows by 2/day ([help](https://help.instantly.ai/en/articles/10056946-slow-ramp-system)).
- **Sequences:** steps with delays, A/Z variants auto-optimized on reply/click/open, subsequences, per-step and per-variant analytics.
- **Lead labels:** neutral, interested, not interested, meeting booked, meeting completed, closed, out of office, wrong person, plus custom. "Opportunities" carry deal value.
- **Warmup:** peer pool of Instantly users; defaults 10/day, +1/day, 30% reply; read emulation, spam-rescue %, mark-important %, warmup filter tag; pool tiers (basic to private); warmup health score.
- **Deliverability:** auto-pause above 5% bounce after 200 sends (on by default); BounceShield skips risky leads; inbox placement tests; a "Deliverability Agent". "Delivery optimization" means text-only, no open tracking, no images, which confirms that the vendors treat the pixel as a risk.
- **API v2:** scoped bearer keys; accounts, campaigns, leads, lists, webhooks, analytics, sub-workspaces. Webhooks: `email_sent`, `email_opened`, `reply_received`, `auto_reply_received`, `link_clicked`, `email_bounced` (with `bounce_type`), `lead_unsubscribed`, `account_error`, `campaign_completed`, and one event per lead label. Payloads include step, variant, `is_first`, inbox URL.
- **AI:** Reply Agent (autopilot or approval, credit-metered), Copilot (campaign creation, copy, spam-word checks), Web Researcher, SuperSearch lead database.
- **Pricing:** Growth $47/mo (5k emails, 1k contacts), Hypergrowth $107 (125k emails, 25k contacts), Light Speed $358 (500k). The pricing page contradicts itself in places.

### Smartlead

- Unlimited mailboxes with rotation; spintax, variables and Liquid conditionals; subsequences triggered by lead category; Master Inbox with tagging, OOO handling and an AI assistant (rebuilt in 2026). Rotation configuration details **[unverified]**.
- Warmup API: `total_warmup_per_day` (20–40), `daily_rampup` (2–3), `reply_rate_percentage` (30–40); wait 14 days before campaigns (21–30 for new domains); warmup volume drops as campaign volume rises.
- Bounce auto-protection per campaign (e.g. 3%). Inbox placement sold separately (SmartDelivery, $49–$599/mo).
- API key passed as a query parameter (weak). Webhook event names are inconsistent across its own docs.
- Pricing: Base $39 (6k sends), Pro $94 (90k), Unlimited $174 / $379. Whitelabel $29/client.

### lemlist

- Multichannel sequences (email, LinkedIn, calls, SMS, WhatsApp); Liquid conditionals; condition steps on opened/clicked/replied **[partly verified]**.
- lemwarm included; lemwarm Smart ~$49/mo adds content personalization and industry clusters.
- lemAgent builds campaigns conversationally into the normal editable builder, on a usage budget.
- Pricing: Email $69/mo, Multichannel $109/user, enrichment and intent signals as add-ons.

### MCP is table stakes

Instantly, Smartlead (180+ tools) and lemlist (**[secondary source]**) all ship hosted MCP servers. Sendry's MCP server is necessary, not a differentiator by itself. The differentiators are that it is self-hostable, scope-gated and backed by the same service layer as the UI.

## Open-source landscape

| Project                                                        | Stack, license                        | Status                   | Gap vs Instantly                                                                                              |
| -------------------------------------------------------------- | ------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [Warmbly](https://github.com/warmbly/warmbly)                  | Go, Postgres, Redis; Apache-2.0       | ~1.3k stars, very active | Strongest OSS competitor: sequences, warmup, inbox, CRM, webhooks, AI. Hosted only for enterprise.            |
| [Quickly](https://github.com/AbdelftahZowail/Quickly)          | FastAPI, React; MIT                   | ~130 stars               | Rotation, A/B, Unibox, webhooks, MCP. No warmup network; telemetry on by default.                             |
| [open-cold-email](https://github.com/darkzOGx/open-cold-email) | Next.js, Prisma, BullMQ; MIT          | Very early               | Closest stack. Single admin, no workspaces, private-pool warmup only.                                         |
| [Sellbird](https://github.com/ethanplusai/sellbird)            | Python inside Claude Code/Codex; AGPL | ~11.6k stars             | AI SDR with approval outbox; no warmup, rotation, A/B or teams.                                               |
| listmonk, Mautic, Mailtrain                                    | Go / PHP / Node                       | Mature                   | Newsletter and marketing automation, not cold outreach.                                                       |
| [Reacher](https://github.com/reacherhq/check-if-email-exists)  | Rust; MIT core                        | ~10.6k stars             | Email verifier, not outreach. Good component; needs outbound port 25 (blocked on most clouds, needs a proxy). |

## Pain points to exploit

These come from review aggregators and vendor or affiliate blogs, which are biased; no first-hand user threads were found. Treat them as hypotheses to validate with users.

1. **Pricing complexity.** Credits, contact caps and add-ons stack up and get repriced. Sendry: no caps when self-hosted; cloud priced by volume with everything included.
2. **UX and API quality.** Reviews describe Smartlead's UI as clunky, and its API naming is inconsistent in its own docs. Sendry: Linear-grade UI, a versioned and documented API, stable webhook names.
3. **Reliability complaints** about Instantly (sync issues, buggy reports, support delays). Sendry: a send engine with tested no-duplicate and stop-on-reply guarantees, and transparent queue visibility.
4. **AI is credit-metered everywhere.** Sendry: BYOK with any provider, including local Ollama, no markup; credits optional on cloud.
5. **Deliverability is the self-host risk.** Sendry: bounce auto-pause, DNS health, verification and an opt-in warmup network from early on.

## Decisions taken from this research

These are reflected in [ARCHITECTURE.md](./ARCHITECTURE.md) and [ROADMAP.md](./ROADMAP.md):

- Campaign options adopt the established set: stop on reply / company reply / auto-reply, text-only first step, per-company daily cap, provider matching, prioritize follow-ups vs new leads, slow ramp.
- Lead labels match the industry set (interested, meeting booked, OOO, wrong person, ...) so users migrating from Instantly keep their mental model and webhooks map cleanly.
- Bounce auto-pause on by default (3% over a minimum sample of 100 sends, configurable).
- Webhook events include `bounce_type` and a separate `email.auto_replied` event.
- Email verification ships as a pluggable verifier: syntax + MX built in, Reacher as an optional self-hosted backend.
- An import path from Instantly/Smartlead CSV exports lowers switching cost.
