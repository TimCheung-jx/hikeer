#!/bin/bash
# 拉各区域 route=hiking 关系清单（只存 HTTP 200 的响应，避免把 502 错误页当缓存）
UA="hikeer/0.1 (personal hiking route library)"
declare -a NAMES=("chuanxi" "yunnan" "xizang" "xinjiang" "huabei" "huadong" "qinling" "shamocao")
declare -a BBOXES=("27.5,98.5,34.0,106.0" "23.0,97.5,29.5,103.0" "27.0,78.0,36.5,99.0" "35.0,73.0,49.5,96.5" "34.5,110.0,41.5,120.0" "27.0,115.0,34.5,123.0" "33.0,105.5,34.8,111.0" "37.0,100.0,45.0,120.0")
mkdir -p .cache/screen
for i in "${!NAMES[@]}"; do
  r="${NAMES[$i]}"; b="${BBOXES[$i]}"
  out=".cache/screen/$r.json"
  if [ -s "$out" ] && head -c 1 "$out" | grep -q '{'; then echo "跳过 $r（已有正常缓存）"; continue; fi
  Q="[out:json][timeout:120];relation[\"route\"=\"hiking\"]($b);out tags;"
  ok=0
  for try in 1 2 3 4 5 6 7 8; do
    code=$(curl -s --max-time 150 -X POST "https://overpass-api.de/api/interpreter" \
      --data-urlencode "data=$Q" -H "User-Agent: $UA" -o "$out.tmp" -w "%{http_code}")
    if [ "$code" = "200" ] && head -c 1 "$out.tmp" | grep -q '{'; then
      mv "$out.tmp" "$out"; echo "✓ $r"; ok=1; break
    fi
    rm -f "$out.tmp"
    echo "  $r 第$try次失败(HTTP $code)，等待重试"
    sleep $((try*15))
  done
  [ "$ok" = "0" ] && echo "✗ $r 放弃"
  sleep 5
done
echo "全部完成"
