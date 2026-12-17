#!/usr/bin/env bash
# End-to-end smoke test against a running stack: health checks, sign-up, session, home page.
set -euo pipefail
WEB=${1:-http://localhost:3000}
WORKER=${2:-http://localhost:3001}
JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT

echo "→ health"
curl -fsS "$WEB/api/health" | grep -q '"status":"ok"'
curl -fsS "$WORKER/health" | grep -q '"status":"ok"'

echo "→ sign-up"
EMAIL="smoke-$(date +%s)@example.test"
curl -fsS -c "$JAR" -H 'content-type: application/json' -H "origin: $WEB" \
  -d "{\"name\":\"Smoke Test\",\"email\":\"$EMAIL\",\"password\":\"smoke-test-password\"}" \
  "$WEB/api/auth/sign-up/email" >/dev/null

echo "→ session has an active workspace"
curl -fsS -b "$JAR" "$WEB/api/auth/get-session" | grep -q '"activeOrganizationId":"[0-9a-f-]\{36\}"'

echo "→ authenticated home page renders"
curl -fsS -b "$JAR" "$WEB/home" | grep -q "Everything you need to send your first campaign"

echo "→ signed-out users are redirected"
test "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/home")" = "307"

echo "Smoke test passed"
