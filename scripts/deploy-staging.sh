#!/usr/bin/env bash
set -euo pipefail

echo "拒绝部署 staging：现存 taiyue-staging 的迁移历史来自旧分支，不能运行主线 migrations apply。先新建从 0001 开始的 staging D1 并配置新绑定，再启用 staging 发布。" >&2
exit 1
