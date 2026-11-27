#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
state_dir="$(mktemp -d "${TMPDIR:-/tmp}/taiyue-tech-slicing-e2e.XXXXXX")"
connector_home="$(mktemp -d "${TMPDIR:-/tmp}/taiyue-tech-connector.XXXXXX")"
api_port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
connector_port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
worker_pid=""

cleanup() {
  result=$?
  if [[ -n "$worker_pid" ]]; then
    kill "$worker_pid" 2>/dev/null || true
    wait "$worker_pid" 2>/dev/null || true
  fi
  rm -rf "$connector_home"
  if [[ "$result" -eq 0 ]]; then rm -rf "$state_dir"; else echo "Isolated D1 and Worker log retained at $state_dir" >&2; fi
}
trap cleanup EXIT

cd "$repo_dir/apps/api"
pnpm exec wrangler d1 migrations apply DB --local --persist-to "$state_dir" >/dev/null
python3 - "$state_dir/seed-tech.sql" <<'PY'
import base64, hashlib, os, sys
password = b'Local-Only-Slice-Tech-2026'
salt = os.urandom(16)
digest = hashlib.pbkdf2_hmac('sha256', password, salt, 210_000)
encode = lambda value: base64.b64encode(value).decode('ascii')
with open(sys.argv[1], 'w', encoding='utf-8') as sql:
    sql.write("INSERT INTO users (id,store_id,login,display_name,pinyin_initials,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at) "
              f"VALUES ('tech-e2e-slicer','main','slice-e2e-tech','本地切片验收技术员','bendiqiepianyanshoujishuyuan','TECH','ACTIVE','{encode(digest)}','{encode(salt)}',210000,0,datetime('now'),datetime('now'));\n")
PY
pnpm exec wrangler d1 execute DB --local --persist-to "$state_dir" --file "$state_dir/seed-tech.sql" >/dev/null
pnpm exec wrangler dev --local --port "$api_port" --persist-to "$state_dir" \
  --var DATA_KEY:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= \
  --var SETUP_TOKEN:local-slicing-e2e-setup-token >"$state_dir/worker.log" 2>&1 &
worker_pid=$!
ready=0
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$api_port/api/v1/health" >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
if [[ "$ready" -ne 1 ]]; then tail -40 "$state_dir/worker.log" >&2; exit 1; fi

cd "$repo_dir"
TAIYUE_API_URL="http://127.0.0.1:$api_port" \
TAIYUE_CONNECTOR_HOME="$connector_home" \
TAIYUE_LOCAL_CONNECTOR_PORT="$connector_port" \
TAIYUE_LOCAL_STATE_DIR="$state_dir" \
TAIYUE_REPO_DIR="$repo_dir" \
node scripts/test-tech-local-slicing-e2e.mjs
