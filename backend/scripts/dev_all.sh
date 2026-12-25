#!/usr/bin/env bash
# Start BOTH the API and the Celery worker + outbox relay against the local
# docker stack, as background processes, with shared cleanup on Ctrl-C.
#
# Why this exists: the resume parse flow needs two processes.
#   - API (uvicorn)        — serves the upload + status endpoints
#   - Renderer (node)      — draws the resume builder's PDFs and previews
#                            (../resume-renderer, :8300). Skipped with a
#                            warning when its packages are not installed.
#   - Worker (celery)      — picks up `resume.parse` / `scoring.score_resume` /
#                            `integrity.detect` tasks published by the outbox
#                            relay (also runs here, see dev_workers.sh)
#
# If only the API is running, uploads succeed but parsing never starts and the
# mobile app times out after 60s with "parsing has not started. The resume
# parser worker may not be running." This script makes that impossible to
# forget: one command starts everything local dev needs.
#
# Usage:
#   bash scripts/dev_all.sh              # both, API on :8099
#   bash scripts/dev_all.sh --reload     # pass --reload to the API only
#   PORT=8080 bash scripts/dev_all.sh    # custom API port
#
# Logs: /tmp/bp_api.log and /tmp/bp_workers.log (overwritten each run).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8099}"
API_LOG="/tmp/bp_api.log"
WORKER_LOG="/tmp/bp_workers.log"
RENDERER_LOG="/tmp/bp_renderer.log"

# Resolve a python binary the same way dev_api.sh / dev_workers.sh do.
if [ -n "${PYTHON:-}" ]; then
  PYTHON_BIN="$PYTHON"
elif [ -x .venv/bin/python ]; then
  PYTHON_BIN=.venv/bin/python
else
  PYTHON_BIN=python
fi

# Load .env once so both children share it.
set -a; [ -f .env ] && . ./.env; set +a
"$PYTHON_BIN" -m scripts.upgrade_local

API_PID=""
WORKER_PID=""
RENDERER_PID=""

cleanup() {
  echo ""
  echo "→ shutting down (api=$API_PID worker=$WORKER_PID renderer=$RENDERER_PID)"
  [ -n "$RENDERER_PID" ] && pkill -P "$RENDERER_PID" 2>/dev/null || true
  [ -n "$RENDERER_PID" ] && kill "$RENDERER_PID" 2>/dev/null || true
  [ -n "$WORKER_PID" ] && pkill -P "$WORKER_PID" 2>/dev/null || true
  [ -n "$WORKER_PID" ] && kill "$WORKER_PID" 2>/dev/null || true
  [ -n "$API_PID" ]    && pkill -P "$API_PID" 2>/dev/null || true
  [ -n "$API_PID" ]    && kill "$API_PID"    2>/dev/null || true
  sleep 1
  [ -n "$WORKER_PID" ] && kill -9 "$WORKER_PID" 2>/dev/null || true
  [ -n "$API_PID" ]    && kill -9 "$API_PID"    2>/dev/null || true
}
trap cleanup EXIT INT TERM

# --- Kill anything already on the API port (same reason as dev_api.sh) -----
if command -v lsof >/dev/null 2>&1; then
  for pid in $(lsof -t -i ":${PORT}" 2>/dev/null || true); do
    kill -9 "$pid" 2>/dev/null || true
  done
fi

# --- Start the resume renderer -----------------------------------------------
# The builder's previews, downloads and pushes all go through it. Install once
# with `cd ../resume-renderer && npm ci`.
if [ -d ../resume-renderer/node_modules ]; then
  (cd ../resume-renderer && exec npx tsx src/server.ts) > "$RENDERER_LOG" 2>&1 &
  RENDERER_PID=$!
else
  echo "! resume-renderer is not installed (cd ../resume-renderer && npm ci);"
  echo "  the resume builder will answer 503 until it runs."
fi

# --- Start the worker + outbox relay ----------------------------------------
# dev_workers.sh runs the celery worker and loops the outbox relay every 2s.
bash scripts/dev_workers.sh > "$WORKER_LOG" 2>&1 &
WORKER_PID=$!

# --- Start the API ----------------------------------------------------------
# Pass through any args (e.g. --reload) to uvicorn only.
"$PYTHON_BIN" -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" "$@" \
  > "$API_LOG" 2>&1 &
API_PID=$!

echo "BharatPath local dev started"
echo "  API    : http://localhost:${PORT}  (pid ${API_PID}, log ${API_LOG})"
echo "  Worker : celery solo + outbox relay (pid ${WORKER_PID}, log ${WORKER_LOG})"
[ -n "$RENDERER_PID" ] && echo "  Render : http://127.0.0.1:8300 (pid ${RENDERER_PID}, log ${RENDERER_LOG})"
echo ""
echo "Ctrl-C stops both. Tail logs with:"
echo "  tail -f ${API_LOG} ${WORKER_LOG}"
echo ""

# Wait for either child to exit. Portable loop for macOS (Bash 3.2+).
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WORKER_PID" 2>/dev/null; do
  sleep 1
done
echo "→ a child exited (api or worker); shutting down" >&2
exit 1
