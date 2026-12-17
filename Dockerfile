# syntax=docker/dockerfile:1.7
# One image, three commands: `web`, `worker`, `migrate` (see docker/entrypoint.sh).

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/config/package.json packages/config/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/queue/package.json packages/queue/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @sendry/web build \
 && pnpm --filter @sendry/worker build \
 && pnpm --filter @sendry/worker deploy --legacy --prod /out/worker \
 && cp -r packages/db/drizzle /out/worker/drizzle

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
RUN addgroup -S sendry && adduser -S sendry -G sendry
COPY --from=build --chown=sendry:sendry /repo/apps/web/.next/standalone ./web
COPY --from=build --chown=sendry:sendry /repo/apps/web/.next/static ./web/apps/web/.next/static
COPY --from=build --chown=sendry:sendry /repo/apps/web/public ./web/apps/web/public
COPY --from=build --chown=sendry:sendry /out/worker ./worker
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/sendry
USER sendry
EXPOSE 3000 3001
ENTRYPOINT ["sendry"]
CMD ["web"]
