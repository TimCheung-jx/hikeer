#!/usr/bin/env bash
#
# hikeer 发布脚本（在本机执行）
# ==========================
#
# 一条命令完成：同步代码 → 服务器装依赖 → 重建索引 → 构建 → 安装 Caddy/systemd → 重启 → 自检
#
# 用法：
#   bash deploy/publish.sh root@1.2.3.4          # 首次发布 / 日常更新
#   bash deploy/publish.sh root@1.2.3.4 --dns-only   # 只重装 Caddy 配置
#
# 前置：
#   · 已跑过 deploy/bootstrap.sh（Node / pnpm / Caddy / 用户 / 目录都就绪）
#   · 服务器安全组放行 22/80/443；域名 A 记录已指向该 IP
#
set -euo pipefail

TARGET="${1:-}"
MODE="${2:-full}"
[[ -n "$TARGET" ]] || { echo "用法：bash deploy/publish.sh root@<IP> [--dns-only]"; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY="$ROOT/.deploy/keys/hikeer_deploy"
REMOTE_DIR="/srv/hikeer"

[[ -f "$KEY" ]] || { echo "找不到部署私钥：$KEY"; exit 1; }
chmod 600 "$KEY"

SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$ROOT/.deploy/known_hosts" -o ConnectTimeout=15)

log(){ printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
ok(){  printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
die(){ printf '\033[1;31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

log "检查 SSH 连通性：$TARGET"
"${SSH[@]}" "$TARGET" 'echo ok' >/dev/null || die "SSH 连不上。确认 IP、密钥，以及安全组 22 端口"
ok "SSH 正常"

if [[ "$MODE" != "--dns-only" ]]; then
  log "同步代码（排除 node_modules / .next / 视频 / 过程截图 / 调研原始文件）"
  # macOS 自带 rsync 2.6.9 不认 --chown，改为同步后在服务器上 chown
  rsync -az --delete \
    --exclude-from="$ROOT/deploy/rsync-exclude.txt" \
    -e "ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$ROOT/.deploy/known_hosts" \
    "$ROOT/" "$TARGET:$REMOTE_DIR/"
  "${SSH[@]}" "$TARGET" 'chown -R hikeer:hikeer /srv/hikeer'
  ok "代码已同步"

  log "安装依赖 / 重建索引 / 构建（服务器上执行，约 1–3 分钟）"
  "${SSH[@]}" "$TARGET" bash -s <<'REMOTE'
set -euo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin"
cd /srv/hikeer
export NEXT_TELEMETRY_DISABLED=1
sudo -u hikeer -H env PATH="$PATH" bash -lc '
  set -euo pipefail
  cd /srv/hikeer
  export NEXT_TELEMETRY_DISABLED=1
  pnpm install --frozen-lockfile
  pnpm ingest
  pnpm build
'
REMOTE
  ok "构建完成"
fi

# 运行时环境变量（邀请码等）：本机 .deploy/hikeer.env 存在才推送
if [[ -f "$ROOT/.deploy/hikeer.env" ]]; then
  log "写入运行时环境变量 /etc/hikeer/hikeer.env"
  "${SSH[@]}" "$TARGET" 'install -m 640 -o root -g hikeer /dev/stdin /etc/hikeer/hikeer.env' < "$ROOT/.deploy/hikeer.env"
  ok "已写入（含社区邀请码）"
else
  echo "  · 没有 .deploy/hikeer.env，跳过环境变量（社区功能保持关闭）"
fi

log "安装 Caddy 配置与 systemd 服务"
"${SSH[@]}" "$TARGET" bash -s <<'REMOTE'
set -euo pipefail
install -m 0644 /srv/hikeer/deploy/Caddyfile /etc/caddy/Caddyfile
install -m 0644 /srv/hikeer/deploy/hikeer.service /etc/systemd/system/hikeer.service
chown -R hikeer:hikeer /srv/hikeer/data /srv/hikeer/.next 2>/dev/null || true
chown -R caddy:caddy /var/log/caddy 2>/dev/null || true
systemctl daemon-reload
systemctl enable hikeer >/dev/null 2>&1 || true
systemctl restart hikeer
systemctl restart caddy
sleep 2
systemctl is-active --quiet hikeer || { journalctl -u hikeer -n 25 --no-pager; exit 1; }
REMOTE
ok "服务已重启"

log "自检"
"${SSH[@]}" "$TARGET" bash -s <<'REMOTE'
set -euo pipefail
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 http://127.0.0.1:4321/)
echo "  本机 127.0.0.1:4321 → HTTP $code"
[[ "$code" == "200" ]] || { journalctl -u hikeer -n 30 --no-pager; exit 1; }
echo "  进程：$(systemctl show -p MainPID --value hikeer)  $(systemctl show -p ActiveState --value hikeer)"
echo "  内存：$(systemctl show -p MemoryCurrent --value hikeer | awk '{printf "%d MB", $1/1024/1024}')"
echo "  数据：$(du -sh /srv/hikeer/data | cut -f1)  routes=$(ls /srv/hikeer/data/routes/*.json 2>/dev/null | wc -l | tr -d ' ') 条"
REMOTE
ok "应用 200"

log "检查 HTTPS（首次签发证书可能等 5–30 秒）"
for i in 1 2 3 4 5 6; do
  https_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 https://hikeer.vip/ || true)
  [[ "$https_code" == "200" ]] && break
  sleep 5
done
if [[ "${https_code:-}" == "200" ]]; then
  ok "https://hikeer.vip → 200"
else
  echo "  ! HTTPS 还没通（HTTP ${https_code}）：多半是 DNS 未生效或安全组未开 443"
  echo "    在服务器上看：journalctl -u caddy -n 40 --no-pager"
  echo "    DNS 检查：dig +short hikeer.vip"
fi

cat <<DONE

══════════════════════════════════════════════════════
✅ 发布完成
   站点：https://hikeer.vip
   日志：ssh $TARGET 'journalctl -u hikeer -f'
   重启：ssh $TARGET 'systemctl restart hikeer'
══════════════════════════════════════════════════════
DONE
