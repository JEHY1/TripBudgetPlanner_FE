#!/usr/bin/env bash
# 이미지를 레지스트리에 올린다. GHCR의 "unknown blob" 같은 일시적인 실패는 최대 3번까지 시도한다.
# 사용: push-image.sh <이미지:태그>
set -euo pipefail

image=$1
delays=(10 30) # 다음 시도 전에 기다리는 초
attempts=$((${#delays[@]} + 1))
log=$(mktemp)
trap 'rm -f "$log"' EXIT

for ((attempt = 1; attempt <= attempts; attempt++)); do
  echo "== docker push 시도 $attempt/$attempts"
  # docker의 출력은 그대로 보여 준다. pipefail이라 status는 docker push의 종료 코드다.
  status=0
  docker push "$image" 2>&1 | tee "$log" || status=$?
  if [ "$status" -eq 0 ]; then
    echo "OK   $attempt번째 시도에서 올림"
    exit 0
  fi

  reason=$(grep -v '^[[:space:]]*$' "$log" | tail -n 1 || true)
  # 권한 오류는 다시 해도 풀리지 않으므로 바로 실패한다.
  if grep -qiE 'denied|unauthorized|forbidden|authentication required|no basic auth credentials' "$log"; then
    echo "::error::docker push 권한 오류라 다시 시도하지 않습니다(시도 $attempt/$attempts, 종료 코드 $status): $reason"
    exit "$status"
  fi
  if [ "$attempt" -lt "$attempts" ]; then
    delay=${delays[attempt - 1]}
    echo "::warning::docker push 실패(시도 $attempt/$attempts, 종료 코드 $status), ${delay}초 뒤 다시 시도합니다: $reason"
    sleep "$delay"
  fi
done

echo "::error::docker push가 $attempts번 모두 실패했습니다(종료 코드 $status): $reason"
exit "$status"
