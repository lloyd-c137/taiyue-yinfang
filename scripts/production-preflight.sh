#!/usr/bin/env bash
set -euo pipefail
# Static guardrail only. It cannot audit a deployed Cloudflare project or database.
cd "$(dirname "$0")/.."
if [[ ! -d apps && ! -d src && ! -d functions && ! -d public && ! -f package.json ]]; then
  echo "BLOCKED: repository contains no deployable application code. Locate the live Cloudflare Pages source first." >&2
  exit 2
fi
echo "Checking deployable files for obsolete production demo features..."
paths=()
for path in apps src functions public; do
  [[ -d "$path" ]] && paths+=("$path")
done
if (( ${#paths[@]} > 0 )); then
  # This heuristic may flag harmless words; inspect every hit before release.
  if grep -rniE --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.html' --exclude='*.test.*' --exclude='*.spec.*' --exclude-dir=__tests__ --exclude-dir=node_modules --exclude-dir=dist '(MockPrinter|mock[ -]?printer|demo[-_/ ]?seed|/demo|/mock|reset[ -_]?demo|fault[ -_]?inject|time[ -_]?travel|fake[ -_]?progress)' "${paths[@]}"; then
    echo "BLOCKED: possible demo/mock code remains in deployable sources. Inspect and remove." >&2
    exit 1
  fi
fi
echo "Static preflight passed. Still run all production and actual hardware acceptance gates."
