#!/usr/bin/env bash
#
# hikeer 服务器初始化（阿里云 ECS / Ubuntu 22.04 或 24.04，root 执行一次）
# =====================================================================
#
# 做这些事：
#   ① 基础包：git / curl / rsync / ufw / caddy
#   ② Node 24（NodeSource）+ pnpm 10
#   ③ 时区 Asia/Shanghai；内存 < 3.5G 时加 2G swap（Next 构建很吃内存）
#   ④ 建系统用户 hikeer、目录 /srv/hikeer 与 /etc/hikeer
#   ⑤ 防火墙只放行 22 / 80 / 443；caddy 开机自启
#
# 幂等：重复执行不会坏。约 2–4 分钟（取决于 apt 源）。
#
# 用法：
#   scp -i <key> deploy/bootstrap.sh root@<IP>:/root/
#   ssh -i <key> root@<IP> 'bash /root/bootstrap.sh'
#
set -euo pipefail

log() { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
ok()  { printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
warn(){ printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

[[ ${EUID} -eq 0 ]] || die "请用 root 执行（sudo bash bootstrap.sh）"

. /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ok "系统：${PRETTY_NAME:-$ID}" ;;
  *) die "这个脚本只针对 Ubuntu / Debian；当前是 ${ID:-unknown}" ;;
esac

ARCH="$(dpkg --print-architecture)"
[[ "$ARCH" == "amd64" || "$ARCH" == "arm64" ]] || die "不支持的架构：$ARCH"

# ── ① 基础包 ────────────────────────────────────────────────
log "安装基础包"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  ca-certificates curl gnupg git rsync ufw unzip jq htop \
  lsb-release apt-transport-https
ok "基础包完成"

# ── ② Node 24 ───────────────────────────────────────────────
need_node=1
if command -v node >/dev/null 2>&1; then
  cur="$(node -p 'process.versions.node' 2>/dev/null || echo 0)"
  if [[ "${cur%%.*}" -ge 24 ]]; then need_node=0; ok "已有 Node ${cur}"; fi
fi
if [[ $need_node -eq 1 ]]; then
  log "安装 Node 24（NodeSource）"
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
    | gpg --dearmor -o /usr/share/keyrings/nodesource.gpg
  echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y -qq nodejs
  ok "Node $(node -v)"
fi

log "安装 pnpm 11（pnpm-workspace.yaml 的 allowBuilds 需要 11）"
npm install -g pnpm@11 >/dev/null 2>&1 || npm install -g pnpm >/dev/null
ok "pnpm $(pnpm -v)"

# ── ③ 时区与 swap ───────────────────────────────────────────
log "设置时区 Asia/Shanghai"
timedatectl set-timezone Asia/Shanghai 2>/dev/null || ln -sf /usr/share/zoneinfo/Asia/Shanghai /etc/localtime
ok "时间：$(date '+%F %T %Z')"

mem_mb=$(awk '/MemTotal/{printf "%d", $2/1024}' /proc/meminfo)
if [[ "$mem_mb" -lt 3584 ]] && ! swapon --show | grep -q .; then
  log "内存 ${mem_mb}MB，补 2G swap（Next 构建用）"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "swap 2G 已启用"
else
  ok "内存 ${mem_mb}MB，swap：$(swapon --show=NAME --noheadings | tr '\n' ' ' || echo 无)"
fi

# ── ④ 系统用户与目录 ────────────────────────────────────────
log "准备运行用户与目录"
if ! id hikeer >/dev/null 2>&1; then
  useradd --system --create-home --home-dir /home/hikeer --shell /bin/bash hikeer
  ok "已创建用户 hikeer"
else
  ok "用户 hikeer 已存在"
fi
install -d -o hikeer -g hikeer -m 0755 /srv/hikeer
install -d -o root -g hikeer -m 0750 /etc/hikeer
install -d -o caddy -g caddy -m 0755 /var/log/caddy 2>/dev/null || install -d -m 0755 /var/log/caddy
install -d -o hikeer -g hikeer -m 0755 /srv/hikeer/data /srv/hikeer/data/uploads

# 环境变量文件：只在不存在时创建，避免覆盖已有的邀请码
if [[ ! -f /etc/hikeer/hikeer.env ]]; then
  cat > /etc/hikeer/hikeer.env <<'ENV'
# hikeer 运行时环境变量（参考 deploy/hikeer.env.example）
# 留空 = 社区实测功能关闭
HIKEER_INVITE_CODE=
ENV
  chown root:hikeer /etc/hikeer/hikeer.env
  chmod 640 /etc/hikeer/hikeer.env
  ok "已生成 /etc/hikeer/hikeer.env（邀请码留空 = 社区关闭）"
else
  ok "/etc/hikeer/hikeer.env 已存在，未改动"
fi

# 允许 hikeer 用户自己重启服务（发布时不必每次都 sudo 输密码）
cat > /etc/sudoers.d/hikeer-restart <<'SUDO'
hikeer ALL=NOPASSWD: /usr/bin/systemctl restart hikeer.service, /usr/bin/systemctl status hikeer.service, /usr/bin/systemctl is-active hikeer.service
SUDO
chmod 440 /etc/sudoers.d/hikeer-restart

# ── ⑤ Caddy 与防火墙 ────────────────────────────────────────
need_caddy=1
if command -v caddy >/dev/null 2>&1; then need_caddy=0; ok "已有 Caddy $(caddy version | head -1)"; fi
if [[ $need_caddy -eq 1 ]]; then
  log "安装 Caddy（官方 apt 源）"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
  ok "Caddy $(caddy version | head -1)"
fi

log "配置防火墙（ufw）"
ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null
ufw allow 80/tcp  >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ok "ufw：$(ufw status | tr '\n' ' ')"

systemctl enable --now caddy >/dev/null 2>&1 || true
ok "caddy 已设为开机自启"

cat <<'DONE'

══════════════════════════════════════════════════════
✅ 服务器初始化完成

接下来在本机执行（把 <IP> 换成公网 IP）：
  bash deploy/publish.sh root@<IP>

发布脚本会做：rsync 代码 → pnpm install → ingest → build
→ 安装 Caddyfile / systemd → 重启服务 → 自检 http 200

前提：阿里云安全组已放行 22 / 80 / 443；
      hikeer.vip 的 A 记录（@ 与 www）已指向 <IP>。
══════════════════════════════════════════════════════
DONE
