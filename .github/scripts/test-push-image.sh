#!/usr/bin/env bash
# push-image.sh를 가짜 docker와 sleep으로 시험한다. 실제로 올리거나 기다리지 않는다.
# 사용: test-push-image.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/push-image.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export FAKE_DIR=$work
mkdir "$work/bin"

# N번째 호출은 results의 N번째 줄을 따른다: ok 또는 표준 오류로 낼 오류 문구
cat > "$work/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/docker-calls"
result=$(sed -n "$(wc -l < "$FAKE_DIR/docker-calls")p" "$FAKE_DIR/results")
echo '604ee0d9877f: Preparing'
if [ "$result" != ok ]; then echo "$result" >&2; exit 7; fi
FAKE
cat > "$work/bin/sleep" <<'FAKE'
#!/usr/bin/env bash
echo "$1" >> "$FAKE_DIR/sleep-calls"
FAKE
chmod +x "$work/bin/docker" "$work/bin/sleep"

failed=0
# check <이름> <기대 종료 코드> <기대 push 횟수> <기대 대기(초)> <출력에 있어야 할 문구> <시도별 결과...>
check() {
  local name=$1 want="종료 코드 $2, push $3번, 대기 [$4]" text=$5 status=0 got
  shift 5
  printf '%s\n' "$@" > "$work/results"
  : > "$work/docker-calls"
  : > "$work/sleep-calls"
  PATH="$work/bin:$PATH" bash "$script" example.test/app:tag > "$work/output" 2>&1 || status=$?
  got="종료 코드 $status, push $(grep -cx 'push example.test/app:tag' "$work/docker-calls" || true)번"
  got+=", 대기 [$(paste -sd ' ' "$work/sleep-calls")]"
  if [ "$got" = "$want" ] && grep -qF -- "$text" "$work/output"; then
    echo "OK   $name: $got"
  else
    echo "FAIL $name: $got (기대: $want, 문구 '$text')"
    # 가짜 실행의 ::error:: 등이 실제 주석으로 처리되지 않게 들여 쓰고 ::를 바꾼다.
    sed 's/::/: :/g; s/^/     /' "$work/output"
    failed=1
  fi
}

check '첫 시도 성공' 0 1 '' '1번째 시도에서 올림' ok
check '첫 시도 실패 뒤 성공' 0 2 '10' '시도 1/3, 종료 코드 7), 10초 뒤 다시 시도합니다: unknown blob' 'unknown blob' ok
check '두 번 실패 뒤 성공' 0 3 '10 30' '3번째 시도에서 올림' 'unknown blob' 'unexpected EOF' ok
check '세 번 모두 실패' 7 3 '10 30' '3번 모두 실패했습니다(종료 코드 7): unknown blob' 'unknown blob' 'unknown blob' 'unknown blob' ok
for error in 'denied: permission_denied: write_package' 'unauthorized: authentication required'; do
  check "권한 오류(${error%%:*})" 7 1 '' "$error" "$error" ok
done

exit "$failed"
