import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { completeTutorial } from '../api'

/** 이 탭에서 이미 닫았다는 표시. 완료를 서버에 남기지 못해도 새로고침 뒤 다시 뜨지 않게 한다. @param {string} userId */
const closedKey = (userId) => `enjoytrip:tutorial-closed:v1:${encodeURIComponent(userId)}`

/** 처음 쓰는 사용자의 튜토리얼을 띄울지와 완료 기록 */
export const useTutorialStore = defineStore('tutorial', () => {
  const auth = useAuthStore()
  /** 튜토리얼이 화면을 덮고 있는지. 그동안 뒤의 화면은 누르거나 초점을 옮길 수 없다. */
  const running = ref(false)
  /** 저장소를 쓸 수 없을 때를 위해 메모리에도 둔다. */
  const closedUsers = ref(/** @type {ReadonlySet<string>} */ (new Set()))
  let session = new AbortController()

  // 앞 사용자의 완료 요청이 다음 사용자의 토큰으로 다시 나가지 않게 끊는다.
  watch(
    () => auth.user?.id,
    () => {
      session.abort()
      session = new AbortController()
      running.value = false
    },
    { flush: 'sync' },
  )

  /** @param {string} userId */
  function closedInTab(userId) {
    if (closedUsers.value.has(userId)) return true
    try {
      return sessionStorage.getItem(closedKey(userId)) !== null
    } catch {
      return false
    }
  }

  /** 서버가 아직 안 봤다고 분명히 답한 사용자만 참이다. 필드가 없는 이전 서버에서는 띄우지 않는다. */
  const unseen = computed(() => auth.user?.tutorialCompleted === false)
  const shouldAutoStart = computed(() => !!auth.user && unseen.value && !closedInTab(auth.user.id))

  /** 끝까지 봤거나 건너뛰었다. 서버에 남기지 못해도 사용자를 막지 않고, 이 탭에서는 다시 띄우지 않는다. */
  async function complete() {
    const user = auth.user
    if (!user || !unseen.value) return
    closedUsers.value = new Set([...closedUsers.value, user.id])
    try {
      sessionStorage.setItem(closedKey(user.id), '1')
    } catch {
      // 새로고침 전까지는 메모리의 표시로 충분하다.
    }
    const { signal } = session
    try {
      await completeTutorial(signal)
      if (!signal.aborted && auth.user?.id === user.id) auth.user.tutorialCompleted = true
    } catch {
      // 다음에 홈을 열 때 `retryCompletion`이 다시 보낸다.
    }
  }

  /** 이 탭에서 닫았는데 서버에는 남지 않았으면 한 번 더 보낸다. */
  async function retryCompletion() {
    if (auth.user && unseen.value && closedInTab(auth.user.id)) await complete()
  }

  return { running, shouldAutoStart, complete, retryCompletion }
})
