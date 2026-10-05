#!/bin/bash
set -u
echo "════ 停止公网分享 ════"
pkill -f "nokey@localhost.run" 2>/dev/null
sleep 2
N=$(pgrep -f "nokey@localhost.run" | wc -l | tr -d ' ')
if [ "$N" = "0" ]; then
  echo "  ✓ 隧道已关闭（本机服务仍在运行，局域网访问不受影响）"
else
  echo "  ✗ 仍有 $N 个隧道进程，可手动执行：pkill -f 'nokey@localhost.run'"
fi
read -n 1 -s -r -p "按任意键关闭…"
