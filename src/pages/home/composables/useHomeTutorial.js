import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useChatStore } from '@/domains/chat/stores/chatStore'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner } from '@/domains/trip/types'
import { useTutorialStore } from '@/domains/tutorial/stores/tutorialStore'
import { OPEN_FAILED_MESSAGE } from '@/app/staleBuildReload'
import { useToast } from '@/shared/composables/useToast'

/** 켜진 기능인지 확인하느라 시작을 늦추는 최대 시간. 그때까지 모르면 설명하지 않는다. */
export const FEATURE_WAIT_MS = 2000

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 홈에서 튜토리얼을 띄우고 닫는다. 처음 쓰는 사용자에게는 스스로 시작하고, `/?tour=1`이면 누구에게나 보여 준다.
 * 주소에 남기므로 휴대폰의 뒤로 가기는 앱을 나가지 않고 튜토리얼만 닫는다(건너뛰기).
 * 튜토리얼 파일은 시작할 때만 읽는다.
 */
export function useHomeTutorial() {
  const route = useRoute()
  const router = useRouter()
  const trips = useTripStore()
  const tutorial = useTutorialStore()
  const sharing = useSharingStore()
  const chat = useChatStore()
  const toast = useToast()

  /** 띄울 때 읽은 컴포넌트와 단계 */
  const view = shallowRef(/** @type {{ Overlay: any, Example: any, steps: import('../tutorial/steps').TutorialStep[], hasTrip: boolean, sharing: boolean } | null} */ (null))
  let starting = false
  let left = false

  const requested = computed(() => route.query.tour === '1')
  /** 다른 시트나 안내가 떠 있지 않은 홈인지 */
  const settled = computed(
    () => route.name === 'home' && !route.query.sheet && trips.initialized && !trips.loading && !trips.lostTrip && !toast.message.value,
  )
  const wanted = computed(() => settled.value && (requested.value || tutorial.shouldAutoStart))

  async function loadView() {
    const [overlay, example, { tutorialSteps }] = await Promise.all([
      import('../tutorial/TutorialOverlay.vue'),
      import('../tutorial/TutorialExample.vue'),
      import('../tutorial/steps'),
      Promise.race([Promise.all([sharing.ensure(), chat.loadStatus()]), sleep(FEATURE_WAIT_MS)]),
    ])
    const hasTrip = trips.trips.length > 0
    return {
      Overlay: overlay.default,
      Example: example.default,
      hasTrip,
      sharing: sharing.available,
      steps: tutorialSteps({
        hasTrip,
        canInvite: !hasTrip || isTripOwner(trips.trip),
        chat: chat.statusState === 'ready' && chat.status?.available === true,
        sharing: sharing.available,
      }),
    }
  }

  async function start() {
    if (starting || tutorial.running) return
    starting = true
    try {
      const loaded = await loadView()
      if (left || !wanted.value) return
      if (!requested.value) await router.push({ name: 'home', query: { tour: '1' } })
      if (left || !wanted.value || !requested.value) return
      view.value = loaded
      tutorial.running = true
    } catch {
      // 파일을 읽지 못했다. 스스로 시작한 것이면 다음에 홈에 올 때 다시 시도하고, 직접 누른 것이면 알린다.
      if (left || !requested.value) return
      leaveAddress()
      toast.show(OPEN_FAILED_MESSAGE, 3500)
    } finally {
      starting = false
    }
  }

  /** 주소에서 `tour`를 없앤다. 바로 앞이 홈이면 되돌아가 기록을 남기지 않는다. */
  function leaveAddress() {
    if (window.history.state?.back === '/') router.back()
    else void router.replace({ name: 'home' })
  }

  function close() {
    tutorial.running = false
    view.value = null
  }

  /**
   * 튜토리얼을 마친다. 설명할 항목이 하나도 없어 닫힌 것(`none`)은 본 것으로 치지 않는다.
   * @param {'create' | 'explore' | 'skip' | 'none'} action
   */
  function finish(action) {
    if (!tutorial.running) return
    close()
    if (action !== 'none') void tutorial.complete()
    if (action === 'create') void router.replace({ name: 'new-trip' })
    else leaveAddress()
  }

  watch(wanted, (now) => now && void start(), { immediate: true })
  // 뒤로 가기로 닫았다. 다른 화면으로 옮겨 간 것은 건너뛴 것이 아니므로 다음에 홈에 오면 다시 보여 준다.
  watch(requested, (now) => {
    if (now || !tutorial.running || route.name !== 'home') return
    close()
    void tutorial.complete()
  })
  void tutorial.retryCompletion()
  onBeforeUnmount(() => {
    left = true
    close()
  })

  return { view, finish }
}
