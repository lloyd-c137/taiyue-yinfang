#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -z "${CLOUDFLARE_ACCOUNT_ID:-}" || -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
  echo "需要先设置 CLOUDFLARE_ACCOUNT_ID 和 CLOUDFLARE_API_TOKEN。" >&2
  exit 1
fi

wrangler() { pnpm --filter @taiyue/api exec wrangler "$@"; }

wrangler whoami

mkdir -p "$ROOT/backups"
backup="$ROOT/backups/prod-$(date -u +%Y%m%dT%H%M%SZ).sql"
if [[ -e "$backup" ]]; then
  echo "备份文件已存在，停止以免覆盖：$backup" >&2
  exit 1
fi
wrangler d1 export taiyue-prod --remote --env production --output "$backup"
if [[ ! -s "$backup" ]]; then
  echo "D1 导出没有生成有效备份，停止部署。" >&2
  exit 1
fi
echo "D1 备份已写入 $backup"

remote_migrations="$(wrangler d1 execute taiyue-prod --remote --env production --command 'SELECT name FROM d1_migrations ORDER BY name' --json)"
ROOT="$ROOT" REMOTE_MIGRATIONS_JSON="$remote_migrations" node --input-type=module <<'NODE'
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const local = new Set(readdirSync(join(process.env.ROOT, 'db/migrations')).filter((name) => name.endsWith('.sql')));
const data = JSON.parse(process.env.REMOTE_MIGRATIONS_JSON);
const remote = new Set();
const visit = (value) => {
  if (Array.isArray(value)) return value.forEach(visit);
  if (!value || typeof value !== 'object') return;
  if (typeof value.name === 'string' && value.name.endsWith('.sql')) remote.add(value.name);
  Object.values(value).forEach(visit);
};
visit(data);
const unknown = [...remote].filter((name) => !local.has(name)).sort();
if (unknown.length) {
  console.error('远端包含本地不存在的迁移，拒绝修改数据库：');
  unknown.forEach((name) => console.error(`  ${name}`));
  process.exit(1);
}
console.log(`迁移历史检查通过：远端 ${remote.size} 个迁移名均存在于本地。`);
NODE

wrangler d1 migrations apply taiyue-prod --remote --env production
pnpm build
wrangler deploy --env production

health_url="https://taiyue.lloydev.site/api/v1/health"
for attempt in {1..30}; do
  if HEALTH_URL="$health_url" node --input-type=module -e '
    try {
      const response = await fetch(process.env.HEALTH_URL, { signal: AbortSignal.timeout(8000) });
      const body = await response.json();
      if (response.ok && body.env === "production") process.exit(0);
    } catch {}
    process.exit(1);
  '; then
    echo "生产健康检查通过：$health_url 返回 env=production。"
    exit 0
  fi
  sleep 2
done

echo "生产部署后的健康检查超时：$health_url 未返回 env=production。" >&2
exit 1
