import { onScopeDispose, ref } from 'vue'
import { onBeforeRouteLeave, useRouter, type RouteLocationNormalized } from 'vue-router'

let forced = false

/** 작성 중이던 여행이 사라졌을 때처럼, 남길 수 없는 내용이라 묻지 않고 떠난다. */
export async function leaveWithoutAsking(navigate: () => Promise<unknown>) {
  forced = true
  try {
    await navigate()
  } finally {
    forced = false
  }
}

/**
 * 작성 중에 화면을 떠나려 하면 이동을 멈추고 확인 시트를 띄우게 한다. `setup`에서 부른다.
 * 세션이 끝나 로그인 화면으로 가는 이동은 막지 않는다(작성 내용은 `useSessionDraft`가 보관한다).
 */
export function useLeaveConfirm(shouldAsk: (to: RouteLocationNormalized) => boolean) {
  const router = useRouter()
  const asking = ref(false)
  let allowed = false
  let resuming = false
  let resume: (() => unknown) | null = null

  /** 지금 화면의 기록 위치. 뒤로·앞으로 가기는 가드가 불릴 때 이미 옮겨 가 있어 따로 기억한다. */
  const currentPosition = (): number => window.history.state?.position ?? 0
  let position = currentPosition()
  onScopeDispose(
    router.afterEach((_to, _from, failure) => {
      if (!failure) position = currentPosition()
      // 확인하고 나갔는데 이동이 실패해 이 화면에 남았으면 다음에 다시 묻는다.
      if (resuming) allowed = resuming = false
    }),
  )

  onBeforeRouteLeave((to) => {
    if (allowed || forced || to.name === 'login' || !shouldAsk(to)) return true
    const delta = currentPosition() - position
    // 버린 입력 화면은 기록에 남기지 않는다. 뒤로·앞으로 가기였으면 같은 만큼 다시 옮긴다.
    resume =
      delta !== 0
        ? () => router.go(delta)
        : () => router.replace({ path: to.path, query: to.query, hash: to.hash, state: { stepDepth: 0 } })
    asking.value = true
    return false
  })

  function confirmLeave() {
    asking.value = false
    allowed = resuming = true
    void resume?.()
  }

  function stay() {
    asking.value = false
  }

  /** 저장·삭제를 마쳤을 때처럼 묻지 않고 떠난다. */
  function allow() {
    allowed = true
  }

  return { asking, confirmLeave, stay, allow }
}
