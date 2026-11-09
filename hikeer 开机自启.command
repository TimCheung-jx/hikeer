#!/bin/bash
#
# 让 hikeer 常驻：登录即启动，崩了自动拉起。
# 装完之后就不用再管了 —— 局域网里任何设备随时能打开。
#
set -u
PROJECT="$(cd "$(dirname "$0")" && pwd)"
PLIST="vip.hikeer.server.plist"
DEST="$HOME/Library/LaunchAgents/$PLIST"

echo "════ 安装 hikeer 常驻服务 ════"
echo

if [ ! -f ".next/BUILD_ID" ]; then
  echo "还没构建过，先构建一次…"
  export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
  pnpm install && pnpm build || { echo "构建失败"; read -n 1 -s -r; exit 1; }
fi

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$DEST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>             <string>vip.hikeer.server</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/pnpm</string>
    <string>serve:watch</string>
  </array>
  <key>WorkingDirectory</key>  <string>$PROJECT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>         <true/>
  <key>KeepAlive</key>         <true/>
  <key>StandardOutPath</key>   <string>/tmp/hikeer.log</string>
  <key>StandardErrorPath</key> <string>/tmp/hikeer.err</string>
</dict>
</plist>
PLISTEOF

# ⚠ 必须**验证可观测的结果**，不能只信退出码。
#
# 实测：plist 写入被拒（Operation not permitted）时，`cat >` 失败但脚本继续，
# `launchctl load` 也返回 0 —— 于是打印"✓ 已安装"，而实际什么都没装。
# 这种"报成功但失败"的脚本最坑：用户以为装好了，重启后发现服务不在。
fail() {
  echo
  echo "  ✗ $1"
  echo
  echo "    没有做任何改动，可以放心重试。"
  echo "    路径：$DEST"
  read -n 1 -s -r -p "按任意键关闭…"
  exit 1
}

[ -s "$DEST" ] || fail "plist 写入失败（目录不可写？）"

launchctl unload "$DEST" 2>/dev/null
launchctl load "$DEST" >/dev/null 2>&1 || true   # 退出码不可信，下面做真检查

sleep 3
launchctl list 2>/dev/null | grep -q "vip.hikeer.server" || fail "任务没有出现在 launchctl 里，安装未生效"

# 再确认服务真的起来了
UP=""
for _ in $(seq 1 20); do
  if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:4321/"; then UP=1; break; fi
  sleep 1
done
[ -n "$UP" ] || fail "任务已加载，但服务在 20 秒内没起来（看 /tmp/hikeer.err）"

IP="$(ipconfig getifaddr en1 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || true)"
echo
echo "  ✓ 已安装并验证：hikeer 现在会随登录自动启动"
echo
echo "    本机      http://127.0.0.1:4321"
[ -n "$IP" ] && echo "    局域网    http://$IP:4321"
echo
echo "    日志      /tmp/hikeer.log"
echo "    取消      双击「hikeer 关闭自启.command」"
echo
read -n 1 -s -r -p "按任意键关闭…"
