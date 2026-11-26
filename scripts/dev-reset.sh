#!/usr/bin/env bash
# 本地开发：清空本地 D1/R2/DO，重新迁移并在后台启动 Worker（端口 8787）
set -euo pipefail
cd "$(dirname "$0")/../apps/api"
for p in $(ps aux | grep -E "wrangler|workerd" | grep -v grep | awk '{print $2}'); do kill -9 "$p" 2>/dev/null || true; done
sleep 1
rm -rf .wrangler/state ../../.e2e-admin-totp ../../.e2e-tech-totp ../../gateway/var
[ -f .dev.vars ] || printf "DATA_KEY=%s\nSETUP_TOKEN=dev-setup-token\n" "$(head -c 32 /dev/urandom | base64)" > .dev.vars
npx wrangler d1 migrations apply DB --local >/dev/null
nohup npx wrangler dev --local --port 8787 > /tmp/wrangler.log 2>&1 &
for i in $(seq 1 60); do curl -sf localhost:8787/api/v1/health >/dev/null && echo "worker ready" && exit 0; sleep 1; done
echo "worker failed to start"; tail -20 /tmp/wrangler.log; exit 1
