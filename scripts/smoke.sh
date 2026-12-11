#!/usr/bin/env bash
set -euo pipefail
frontend="${1:?frontend origin required}"
api="${2:?API origin required}"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT

curl -fsS --retry 5 --retry-all-errors -o "$scratch/index" "$frontend/"
grep -Fq '<title>Multi-Cloud Photo Gallery</title>' "$scratch/index"
asset="$(sed -nE 's/.*src="(\/assets\/[^"]+\.js)".*/\1/p' "$scratch/index" | head -n1)"
test -n "$asset"
curl -fsS -o "$scratch/gallery.js" "$frontend$asset"
grep -Fq "$api" "$scratch/gallery.js"
curl -fsS -o "$scratch/redirect" "$frontend/redirect.html"
grep -Fq '<title>Microsoft sign-in</title>' "$scratch/redirect"

curl -fsS --retry 5 "$api/api/health" | jq -e '.status == "ok"'
code="$(curl -sS -o "$scratch/denied" -w '%{http_code}' "$api/api/photos")"
test "$code" = 401
jq -e '.error | length > 0' "$scratch/denied"

curl -fsS -D "$scratch/cors" -o /dev/null -X OPTIONS "$api/api/photos" \
  -H "Origin: $frontend" -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: Authorization, Content-Type'
grep -Fiq "access-control-allow-origin: $frontend" "$scratch/cors"
curl -sS -D "$scratch/disallowed" -o /dev/null -X OPTIONS "$api/api/photos" \
  -H 'Origin: https://example.invalid' -H 'Access-Control-Request-Method: POST'
if grep -Fiq 'access-control-allow-origin:' "$scratch/disallowed"; then
  exit 1
fi

echo "Passed deployed frontend, API URL, redirect bridge, health, anonymous denial, and CORS checks."
