#!/bin/bash
# تست دود سرور تولیدی — بیلد واقعی بالا می‌آید و مسیرها بررسی می‌شوند
set -u
cd "$(dirname "$0")/.." || exit 1
PORT=3311
LOG=/tmp/barghino-server.log

echo "── بالا آوردن سرور تولیدی روی پورت $PORT"
PORT=$PORT nohup npx next start -p $PORT > "$LOG" 2>&1 &
SERVER_PID=$!

cleanup() { kill "$SERVER_PID" 2>/dev/null; }
trap cleanup EXIT

# انتظار برای آماده شدن
READY=0
for _ in $(seq 1 30); do
  if curl -sf -o /dev/null "http://localhost:$PORT/api/health"; then READY=1; break; fi
  sleep 1
done

if [ "$READY" != "1" ]; then
  echo "✗ سرور آماده نشد — لاگ:"
  tail -20 "$LOG"
  exit 1
fi
echo "✓ سرور آماده شد"

fail=0
check() { # name, url, expected_pattern
  local name="$1" url="$2" pattern="$3"
  local body status
  body=$(curl -s -m 15 -w "\n%{http_code}" "$url")
  status=$(echo "$body" | tail -1)
  content=$(echo "$body" | head -n -1)
  if echo "$content" | grep -q "$pattern"; then
    echo "  OK  $name (HTTP $status)"
  else
    echo "  FAIL  $name (HTTP $status) — الگو پیدا نشد: $pattern"
    echo "    پاسخ: $(echo "$content" | head -c 300)"
    fail=1
  fi
}

check "GET /api/health"      "http://localhost:$PORT/api/health"  '"ok"[[:space:]]*:[[:space:]]*true'
check "GET /api/config"      "http://localhost:$PORT/api/config"  'providerMode'
check "GET / صفحهٔ اصلی"     "http://localhost:$PORT/"            'برقینو\|برق\|<html'
check "GET /help"            "http://localhost:$PORT/help"        '<html'
check "GET /meters/1"        "http://localhost:$PORT/meters/1"    '<html'

# استعلام POST — باید پاسخ JSON خطای مناسب بدهد (سرور خارج از ایران است؛ فیلتر جغرافیایی کنترل‌شده)
echo "── POST /api/lookup (انتظار: JSON با پیام خطای کنترل‌شده، نه کرش)"
RESP=$(curl -s -m 30 -X POST "http://localhost:$PORT/api/lookup" \
  -H "content-type: application/json" \
  -d '{"identifier":"2100000000001","identifierType":"bill"}')
if echo "$RESP" | python3 -c "import json,sys; d=json.load(sys.stdin); assert 'error' in d or 'snapshot' in d, d" 2>/dev/null; then
  echo "  OK  پاسخ JSON معتبر: $(echo "$RESP" | head -c 180)"
else
  echo "  FAIL  پاسخ JSON نبود: $(echo "$RESP" | head -c 300)"
  fail=1
fi

echo "── GET /api/lookup (مسیر جایگزین)"
RESP2=$(curl -s -m 30 "http://localhost:$PORT/api/lookup?identifier=2100000000001&type=bill")
if echo "$RESP2" | python3 -c "import json,sys; d=json.load(sys.stdin); assert 'error' in d or 'snapshot' in d, d" 2>/dev/null; then
  echo "  OK  پاسخ JSON معتبر: $(echo "$RESP2" | head -c 180)"
else
  echo "  FAIL  پاسخ JSON نبود: $(echo "$RESP2" | head -c 300)"
  fail=1
fi

if [ "$fail" = "0" ]; then
  echo "✓ تست دود کامل شد — همهٔ مسیرها سالم‌اند"
else
  echo "✗ تست دود خطا داشت"
  exit 1
fi
