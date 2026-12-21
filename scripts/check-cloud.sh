#!/usr/bin/env bash
# 클라우드 연결 확인 (Supabase Auth·Google, R2 쓰기/읽기/삭제·CORS). 비밀 값은 출력하지 않는다.
# 사용: bash scripts/check-cloud.sh [허용할 Origin, 기본 http://localhost:3417]
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env.local; set +a
ORIGIN="${1:-http://localhost:3417}"
fail=0
check() { if [ "$2" = "$3" ]; then echo "OK   $1 ($2)"; else echo "FAIL $1 (got $2, want $3)"; fail=1; fi; }

[ -n "${ALLOWED_EMAILS:-${ALLOWED_EMAIL:-}}" ] || { echo "FAIL ALLOWED_EMAILS 비어 있음"; fail=1; }
for k in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET; do
  [ -n "${!k:-}" ] || { echo "FAIL $k 비어 있음"; fail=1; }
done

check "Supabase auth health" "$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/health")" 200
google=$(curl -s -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/settings" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("external",{}).get("google"))')
check "Supabase Google provider" "$google" True

E="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}"
KEY="_healthcheck/$(date +%s)-$$.txt"
S="aws:amz:auto:s3"; U="${R2_ACCESS_KEY_ID}:${R2_SECRET_ACCESS_KEY}"
TMP=$(mktemp); printf 'filmstrip' > "$TMP"; trap 'rm -f "$TMP"' EXIT
check "R2 PUT" "$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "$S" --user "$U" -T "$TMP" "$E/$KEY")" 200
check "R2 GET" "$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "$S" --user "$U" "$E/$KEY")" 200
check "R2 DELETE" "$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "$S" --user "$U" -X DELETE "$E/$KEY")" 204
allow=$(curl -s -D - -o /dev/null -X OPTIONS -H "Origin: $ORIGIN" -H "Access-Control-Request-Method: PUT" -H "Access-Control-Request-Headers: content-type" "$E/$KEY" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')
check "R2 CORS ($ORIGIN)" "$allow" "$ORIGIN"
check "R2 비서명 접근 차단" "$(curl -s -o /dev/null -w '%{http_code}' "$E/$KEY")" 400

exit $fail
