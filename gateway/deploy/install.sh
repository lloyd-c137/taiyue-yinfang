#!/usr/bin/env bash
# 在门店网关电脑（Ubuntu 24.04）上以 root 运行：sudo ./install.sh <网关令牌> <云端地址>
set -euo pipefail
TOKEN="$1"; API="$2"
id taiyue >/dev/null 2>&1 || useradd --system --home /var/lib/taiyue-gateway taiyue
mkdir -p /opt/taiyue-gateway /var/lib/taiyue-gateway /etc/taiyue-gateway
cp -r "$(dirname "$0")/../taiyue_gateway" "$(dirname "$0")/../requirements.txt" /opt/taiyue-gateway/
python3 -m venv /opt/taiyue-gateway/.venv
/opt/taiyue-gateway/.venv/bin/pip install -q -r /opt/taiyue-gateway/requirements.txt
printf '%s' "$TOKEN" > /etc/taiyue-gateway/token; chmod 600 /etc/taiyue-gateway/token; chown taiyue /etc/taiyue-gateway/token
chown -R taiyue:taiyue /var/lib/taiyue-gateway
sed "s#https://yinfang.example.com#$API#" "$(dirname "$0")/taiyue-gateway.service" > /etc/systemd/system/taiyue-gateway.service
systemctl daemon-reload && systemctl enable --now taiyue-gateway
echo "装好了：systemctl status taiyue-gateway"
