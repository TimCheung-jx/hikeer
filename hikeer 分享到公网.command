#!/bin/bash
#
# 把本机的 hikeer 临时开到公网，方便发给朋友内测。
#
# 原理：SSH 反向隧道到 localhost.run（免费、不用注册、自动 HTTPS）。
# 他们那边把 https://<随机串>.lhr.life 的流量转发到本机 4321。
#
# ⚠ 三点必须知道：
#   ① 网址是**临时的**，这个窗口关掉就失效，每次启动的网址都不一样
#   ② **没有任何访问控制** —— 拿到链接的人都能看，别发到公开场合
#   ③ 流量经过 localhost.run 的服务器（第三方）
#
set -u
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
cd "$(dirname "$0")" || exit 1
PORT=4321
LOG=/tmp/hikeer-tunnel.log

echo "════ 把 hikeer 开到公网 ════"
echo

# ① 本地服务必须先在跑
if ! curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/"; then
  echo "本地服务没在跑，先启动它…"
  if [ -f "Hikeer.app/Contents/MacOS/hikeer" ]; then
    nohup "./Hikeer.app/Contents/MacOS/hikeer" > /tmp/hikeer-run.log 2>&1 &
  else
    echo "找不到 Hikeer.app，请先双击它启动服务。"; read -n 1 -s -r; exit 1
  fi
  for _ in $(seq 1 60); do
    curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" && break
    sleep 1
  done
  curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/" || {
    echo "本地服务启动失败，看 /tmp/hikeer-run.log"; read -n 1 -s -r; exit 1; }
fi
echo "  ✓ 本地服务正常"

# ② 已有隧道就先清掉，避免重复
pkill -f "nokey@localhost.run" 2>/dev/null
sleep 1
rm -f "$LOG"

# ③ 建隧道
echo "  正在建立隧道…"
nohup ssh -o StrictHostKeyChecking=accept-new \
          -o UserKnownHostsFile=/tmp/hikeer-known-hosts \
          -o ServerAliveInterval=30 \
          -o ExitOnForwardFailure=yes \
          -R 80:localhost:$PORT \
          nokey@localhost.run > "$LOG" 2>&1 &

URL=""
for _ in $(seq 1 30); do
  URL=$(grep -oE "https://[a-z0-9]+\.lhr\.life" "$LOG" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  sleep 2
done

if [ -z "$URL" ]; then
  echo
  echo "  ✗ 没能建立隧道。日志："
  tail -20 "$LOG" | sed 's/^/    /'
  read -n 1 -s -r -p "按任意键关闭…"
  exit 1
fi

# ④ 验证真的能从公网打开（不是只看有没有拿到字符串）
echo "  正在验证公网可达…"
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$URL/")
if [ "$CODE" != "200" ]; then
  echo
  echo "  ✗ 拿到地址了但返回 HTTP $CODE，隧道可能没通。"
  read -n 1 -s -r -p "按任意键关闭…"
  exit 1
fi

echo
echo "  ┌──────────────────────────────────────────────────────┐"
echo "  │  公网地址（已验证 HTTP 200）                          │"
echo "  └──────────────────────────────────────────────────────┘"
echo
echo "     $URL"
echo
echo "     $URL/?browse=1          路线列表"
echo "     $URL/route/yubeng       雨崩工作台"
echo "     $URL/plan               全年规划"
echo
echo "  ⚠ 临时地址：这个窗口关掉就失效。没有访问控制，别公开传播。"
echo
echo "  按 Ctrl-C 停止分享。"
echo
open "$URL" 2>/dev/null

# 保持前台，Ctrl-C 即断开
wait
