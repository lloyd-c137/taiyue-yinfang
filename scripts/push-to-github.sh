#!/usr/bin/env bash
set -euo pipefail
REPO="lloyd-c137/taiyue-yinfang"
echo "确保 https://github.com/$REPO 是 PRIVATE 仓库。"
if [[ ! -d .git ]]; then
  git init -b main
  git add .
  git commit -m "docs: initial Taiyue Seal Studio product and demo plan"
fi
if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "https://github.com/$REPO.git"
fi
printf '即将推送至 %s (请先在 GitHub 检查可见性是 PRIVATE)\n' "$REPO"
read -r -p "确认仓库已创建且为 Private？输入 yes 继续: " answer
[[ "$answer" == "yes" ]] || exit 1
git push -u origin main
