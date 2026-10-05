#!/bin/bash
set -u
DEST="$HOME/Library/LaunchAgents/vip.hikeer.server.plist"
echo "════ 停止 hikeer 常驻服务 ════"
launchctl unload "$DEST" 2>/dev/null
rm -f "$DEST"
pkill -f "next start" 2>/dev/null
sleep 2

# 同样验证结果，而不是假设成功
REMAIN=$(launchctl list 2>/dev/null | grep -c "vip.hikeer.server" || true)
if [ -f "$DEST" ] || [ "$REMAIN" != "0" ]; then
  echo
  echo "  ✗ 没能完全卸载（任务仍存在 $REMAIN 个，文件 $([ -f "$DEST" ] && echo 还在 || echo 已删)）"
  echo "    可以手动执行：launchctl bootout gui/$(id -u)/vip.hikeer.server"
  read -n 1 -s -r -p "按任意键关闭…"
  exit 1
fi

echo
echo "  ✓ 已取消开机自启，服务已停止（已验证 launchctl 中无残留）"
echo "    （项目文件没有动，随时可以再双击「hikeer 开机自启.command」恢复）"
echo
read -n 1 -s -r -p "按任意键关闭…"
