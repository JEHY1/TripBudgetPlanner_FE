#!/usr/bin/env bash
# 이미지 파일 시스템(docker export로 만든 tar)을 실행 없이 검사한다.
# 사용: check-image-files.sh <rootfs.tar> <이미지에 없어야 하는 표시 문자열>
set -euo pipefail

tar_file=$1
marker=$2
failed=0
list=$(mktemp)
index=$(mktemp)
trap 'rm -f "$list" "$index"' EXIT

# 경로를 "/srv/index.html" 모양으로 맞춘다.
tar -tf "$tar_file" | sed -E 's#^(\./|/)?#/#; s#/$##' > "$list"

ok() { echo "OK   $1"; }
fail() { echo "FAIL $1"; failed=1; }
require() { if grep -qE "$2" "$list"; then ok "$1"; else fail "$1 없음"; fi; }
forbid() {
  local found
  found=$(grep -E "$2" "$list" | sed -n '1,10p' || true)
  if [ -z "$found" ]; then ok "$1 없음"; else fail "$1 발견:"; echo "$found"; fi
}

require '/srv/index.html' '^/srv/index\.html$'
require '/srv/sw.js' '^/srv/sw\.js$'
require '/srv/manifest.webmanifest' '^/srv/manifest\.webmanifest$'
require '/srv/assets/*.js' '^/srv/assets/[^/]+\.js$'
require '/srv/assets/*.css' '^/srv/assets/[^/]+\.css$'

if entry=$(tar -tf "$tar_file" | grep -E '^(\./|/)?srv/index\.html$'); then
  tar -xOf "$tar_file" "$entry" > "$index"
fi
refs=$(grep -oE '(src|href)="/assets/[^"]+"' "$index" | sed -E 's/^[a-z]+="([^"]+)"$/\1/' || true)
[ -n "$refs" ] || fail 'index.html에 /assets 참조 없음'
while IFS= read -r ref; do
  [ -n "$ref" ] || continue
  if grep -qxF "/srv$ref" "$list"; then ok "index.html → $ref"; else fail "index.html이 가리키는 $ref 없음"; fi
done <<< "$refs"

forbid '이미지 전체의 .env, .env.*' '/\.env(\.[^/]*)?(/|$)'
forbid '/srv, /app의 소스 파일' '^/(srv|app)/(.*/)?(src|node_modules|\.git|package\.json|[^/]+\.ts|[^/]+\.vue)(/|$)'

# tar는 압축되지 않아 모든 파일 내용(빌드된 JS 포함)을 한 번에 찾을 수 있다.
if grep -qaF -- "$marker" "$tar_file"; then fail '가짜 .env의 표시 문자열이 이미지에 있음'; else ok '가짜 .env의 표시 문자열 없음'; fi

echo "파일 $(wc -l < "$list")개, /srv 아래 $(grep -c '^/srv/' "$list" || true)개 검사"
exit "$failed"
