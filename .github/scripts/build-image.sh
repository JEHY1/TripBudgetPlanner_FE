#!/usr/bin/env bash
# linux/arm64 이미지를 빌드해 로컬 Docker에 올리고 검사한다. push하지 않으며 컨테이너도 실행하지 않는다.
# 사용: build-image.sh <이미지:태그> [docker buildx build에 더할 인자...]
set -euo pipefail

image=$1
shift
cd "$(dirname "$0")/../.."
scripts=.github/scripts

for file in .env .env.local; do
  if [ -e "$file" ]; then
    echo "$file 파일이 이미 있어 중단합니다(검사용 가짜 파일로 덮어쓰지 않음)." >&2
    exit 1
  fi
done

work=$(mktemp -d)
container=
cleanup() {
  rm -rf .env .env.local "$work"
  if [ -n "$container" ]; then docker rm "$container" > /dev/null; fi
}
trap cleanup EXIT

# 비밀이 아닌 표시 문자열. 빌드 컨텍스트나 이미지로 새면 아래 검사가 찾는다.
marker="ci-fake-env-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
echo "VITE_CI_ENV_MARKER=$marker" | tee .env > .env.local

echo '== 빌드 컨텍스트(.dockerignore) 검사'
printf 'FROM scratch\nCOPY . /\n' |
  docker buildx build --quiet --file - --output "type=tar,dest=$work/context.tar" .
tar -tf "$work/context.tar" > "$work/context.txt"
grep -qE '^(\./)?package\.json$' "$work/context.txt" || { echo 'FAIL 빌드 컨텍스트를 읽지 못함'; exit 1; }
if grep -E '(^|/)\.env(\.[^/]*)?$' "$work/context.txt" || grep -qaF -- "$marker" "$work/context.tar"; then
  echo 'FAIL 가짜 .env가 빌드 컨텍스트에 들어감'
  exit 1
fi
echo 'OK   가짜 .env, .env.local이 빌드 컨텍스트에 없음'

echo '== 이미지 빌드'
docker buildx build --platform linux/arm64 --provenance=false --load \
  --build-arg VITE_API_BASE_URL=/api/v1 --tag "$image" "$@" .

echo '== 이미지 검사'
platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")
[ "$platform" = linux/arm64 ] || { echo "FAIL 플랫폼이 $platform"; exit 1; }
echo "OK   플랫폼 $platform"
container=$(docker create --platform linux/arm64 "$image")
docker export --output "$work/rootfs.tar" "$container"
bash "$scripts/check-image-files.sh" "$work/rootfs.tar" "$marker"
