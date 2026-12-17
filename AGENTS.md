# Sendry agent notes

- Monorepo (pnpm). The Next.js app is in `apps/web`; its own `AGENTS.md` (maintained by `next dev`) points to the bundled Next.js docs at `apps/web/node_modules/next/dist/docs/`. Read them before writing Next.js code: this version has breaking changes.
- Design and build order: `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`.
- Tenant data is only read or written through `packages/core` services that take a `Ctx`. Never query tenant tables from routes or components.
- Schema changes: edit `packages/db/src/schema`, then `pnpm db:generate`; commit the migration.
- Before finishing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
