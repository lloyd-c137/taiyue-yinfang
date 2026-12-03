#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
python3 "$repo_dir/scripts/test-onboarding-migration.py"
python3 "$repo_dir/scripts/test-credit-policy-migration.py"
state_dir="$(mktemp -d "${TMPDIR:-/tmp}/taiyue-v2-course-flow.XXXXXX")"
api_port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
worker_pid=""

cleanup() {
  result=$?
  if [[ -n "$worker_pid" ]]; then
    kill "$worker_pid" 2>/dev/null || true
    wait "$worker_pid" 2>/dev/null || true
  fi
  if [[ "$result" -eq 0 && "${TAIYUE_KEEP_TEST_STATE:-0}" != "1" ]]; then
    rm -rf "$state_dir"
  elif [[ "$result" -eq 0 ]]; then
    echo "Isolated D1 retained at $state_dir"
  else
    echo "Isolated D1 and worker log retained at $state_dir" >&2
  fi
}
trap cleanup EXIT

cd "$repo_dir/apps/api"
pnpm exec wrangler d1 migrations apply DB --local --persist-to "$state_dir" >/dev/null
pnpm exec wrangler d1 execute DB --local --persist-to "$state_dir" --command "INSERT INTO settings(key,value_json,updated_at) VALUES ('modules','{\"onboarding\":true,\"schedule\":true,\"coursePackages\":true,\"followups\":true,\"storeAnalytics\":true,\"teacherQuickInterest\":true,\"classroomExperiment\":true,\"points\":true,\"sealBase\":true,\"wishlist\":true,\"autoPrint\":false}','2026-11-19T00:00:00.000Z') ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at;" >/dev/null
pnpm exec wrangler d1 execute DB --local --persist-to "$state_dir" --command "INSERT OR IGNORE INTO models (id,kind,title,category,status,points,license_note,grade_band,created_by,version,created_at,updated_at) VALUES ('mw-1218053','HANDLE','隔离集成测试模型','动物','NEEDS_FILE',20,'仅限隔离测试','BOTH','system',1,'2026-11-19T00:00:00.000Z','2026-11-19T00:00:00.000Z');" >/dev/null
pnpm exec wrangler d1 execute DB --local --persist-to "$state_dir" --command "UPDATE models SET status='LISTED', handle_stl_key='models/test-fixtures/seal-handle.stl', cover_key='covers/test-fixtures/seal-handle.png', points=20, est_grams=10 WHERE id='mw-1218053';" >/dev/null
pnpm exec wrangler dev --local --port "$api_port" --persist-to "$state_dir" \
  --var DATA_KEY:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= \
  --var SETUP_TOKEN:v2-integration-setup-token >"$state_dir/worker.log" 2>&1 &
worker_pid=$!

ready=0
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$api_port/api/v1/health" >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
if [[ "$ready" -ne 1 ]]; then
  tail -40 "$state_dir/worker.log" >&2
  exit 1
fi

python3 "$repo_dir/scripts/test-v2-course-flow.py" --base-url "http://127.0.0.1:$api_port/api/v1" --d1-persist "$state_dir"
profile_cipher_check="$(pnpm exec wrangler d1 execute DB --local --persist-to "$state_dir" --command "SELECT CASE WHEN guardian_phone_enc LIKE 'v1.%' AND instr(guardian_phone_enc,'13800000000')=0 THEN 'PASS' ELSE 'FAIL' END AS result FROM student_profile_details WHERE guardian_name='集成监护人';")"
if ! grep -q 'PASS' <<<"$profile_cipher_check"; then
  echo "Student guardian phone encryption check failed" >&2
  exit 1
fi
echo "PASS student guardian phone encrypted at rest"
