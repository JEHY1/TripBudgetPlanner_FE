import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { SEARCH_DELAY_MS } from '@/domains/performance/composables/usePerformanceSearch'
import { initialPeriod, lastSearchDate, periodError } from '@/domains/performance/period'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import { todaySeoulISO } from '@/shared/utils/date'
import { getPlaceFees } from '../api'
import { placeFeesError } from '../feeLabels'

/**
 * 사용자가 한 번 확인할 때 저절로 이어 받는 횟수. 한 요청이 외부를 5번까지 부르므로 처음 요청까지
 * 5번이면 한 사람의 하루 몫(15곳)을 넘는다. 그 뒤에는 사용자가 눌러야 이어 받는다.
 */
export const MAX_FOLLOW_UPS = 4
/** 새로 확인된 곳이 없는 응답이 이만큼 이어지면 멈춘다. */
const MAX_STALLS = 2
/** 요청 제한(429)을 저절로 기다리는 횟수와, 서버가 시간을 주지 않았을 때 기다리는 초 */
const MAX_RATE_WAITS = 2
const DEFAULT_RATE_WAIT_SECONDS = 10

/**
 * @typedef {import('../api').PlaceFeeItem} PlaceFeeItem
 * @typedef {{ from: string, to: string }} Period
 */

/**
 * 고른 기간의 담은 장소 요금. 남은 곳은 서버가 알려 준 만큼 기다렸다가 이어 받는다.
 * 탭을 떠나거나 앱이 가려지면 다음 요청을 보내지 않고, 돌아오면 남은 횟수만큼 이어 받는다.
 * @param {{ id: string, startDate: string, endDate: string }} trip
 * @param {object} options
 * @param {() => boolean} options.active 이 탭을 보고 있는지
 * @param {() => boolean} options.holdOrder 확인 시트를 열어 두어 순서를 바꾸면 안 되는지
 * @param {Period | null} options.restored 로그인이 만료되기 전에 보관한 기간
 */
export function usePlaceFees(trip, { active, holdOrder, restored }) {
  const tripStore = useTripStore()
  const today = todaySeoulISO()
  const initial = initialPeriod(trip, today)
  const period = ref(/** @type {Period} */ ({ ...initial, ...restored }))
  const problem = computed(() => periodError(period.value, today))

  const result = shallowRef(/** @type {import('../api').PlaceFees | null} */ (null))
  const error = ref(/** @type {{ text: string, canRetry: boolean } | null} */ (null))
  /** `waiting`은 다음 요청을 보낼 때를 기다리는 중 */
  const phase = ref(/** @type {'idle' | 'waiting' | 'sending'} */ ('idle'))
  const checking = computed(() => phase.value !== 'idle')

  /* ---------- 요청과 이어 받기 ---------- */

  const visible = ref(document.visibilityState !== 'hidden')
  const onVisibility = () => (visible.value = document.visibilityState !== 'hidden')
  document.addEventListener('visibilitychange', onVisibility)
  const running = computed(() => active() && visible.value)

  /** @type {AbortController | null} */
  let controller = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  let dueAt = 0
  let followUps = 0
  let stalls = 0
  let rateWaits = 0
  let settledCount = -1

  /** 요금을 볼 수 있는 담은 장소. 공연 탭에서 담거나 빼면 달라진다. */
  const placeKey = computed(() =>
    tripStore.current.places
      .filter((place) => place.attractionId || place.performanceId)
      .map((place) => place.id)
      .sort()
      .join(),
  )
  let requestedPlaces = ''

  function stop() {
    clearTimeout(timer)
    controller?.abort()
    phase.value = 'idle'
  }

  /** 보고 있을 때만 시간을 잰다. */
  function arm() {
    clearTimeout(timer)
    if (phase.value === 'waiting' && running.value) timer = setTimeout(send, Math.max(0, dueAt - Date.now()))
  }

  /** @param {number} ms */
  function sendAfter(ms) {
    dueAt = Date.now() + ms
    phase.value = 'waiting'
    arm()
  }

  async function send() {
    controller = new AbortController()
    const { signal } = controller
    phase.value = 'sending'
    requestedPlaces = placeKey.value
    try {
      const next = await getPlaceFees(trip.id, period.value, signal)
      if (!signal.aborted) receive(next)
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.code === 'RATE_LIMITED' && rateWaits < MAX_RATE_WAITS) {
        rateWaits += 1
        sendAfter((cause.retryAfterSeconds ?? DEFAULT_RATE_WAIT_SECONDS) * 1000)
        return
      }
      error.value = placeFeesError(cause)
      phase.value = 'idle'
      // 여행이 지워졌을 수 있다. 목록을 다시 받아 남은 여행으로 옮긴다.
      if (cause instanceof ApiError && cause.status === 404) void tripStore.refreshTripList().catch(() => undefined)
    }
  }

  /** @param {import('../api').PlaceFees} next */
  function receive(next) {
    const settled = next.items.filter((item) => item.feeState !== 'PENDING').length
    stalls = settled > settledCount ? 0 : stalls + 1
    settledCount = settled
    result.value = next
    const goOn = settled < next.items.length && stalls < MAX_STALLS && followUps < MAX_FOLLOW_UPS
    if (!goOn || next.retryAfterSeconds === null) {
      phase.value = 'idle'
      return
    }
    followUps += 1
    sendAfter(next.retryAfterSeconds * 1000)
  }

  /** 하던 것을 멈추고 횟수를 처음부터 센다. */
  function reset() {
    stop()
    error.value = null
    followUps = 0
    stalls = 0
    rateWaits = 0
    settledCount = -1
  }

  /** 지금 기간으로 다시 확인한다. 받아 둔 목록은 새 답이 올 때까지 남긴다. */
  function check() {
    reset()
    if (!problem.value) void send()
  }

  watch(running, arm)
  watch(
    () => `${period.value.from}~${period.value.to}`,
    () => {
      // 이전 기간의 결과를 새 기간의 결과처럼 보여 주지 않는다.
      reset()
      result.value = null
      if (!problem.value) sendAfter(SEARCH_DELAY_MS)
    },
  )
  watch([placeKey, running, phase], () => {
    if (!running.value || checking.value || problem.value || placeKey.value === requestedPlaces) return
    const listed = result.value?.items.map((item) => item.tripPlaceId).sort().join()
    if (listed !== placeKey.value) check()
  })
  onScopeDispose(() => {
    stop()
    document.removeEventListener('visibilitychange', onVisibility)
  })
  check()

  /* ---------- 보여 주는 순서 ---------- */

  /**
   * 서버의 순서를 그대로 쓴다. 다만 이어 받는 동안과 확인 시트를 연 동안에는 누르려던 곳이
   * 움직이지 않게 앞의 순서를 지키고, 끝나면 한 번에 바꾼다.
   */
  const order = ref(/** @type {string[]} */ ([]))
  watch([result, checking, holdOrder], () => {
    if (result.value && order.value.length && (checking.value || holdOrder())) return
    order.value = result.value?.items.map((item) => item.tripPlaceId) ?? []
  })
  const items = computed(() => {
    /** @param {PlaceFeeItem} item */
    const position = (item) => {
      const index = order.value.indexOf(item.tripPlaceId)
      return index < 0 ? order.value.length : index
    }
    return [...(result.value?.items ?? [])].sort((a, b) => position(a) - position(b))
  })

  return {
    today,
    lastDate: lastSearchDate(today),
    period,
    problem,
    result,
    items,
    error,
    checking,
    check,
    /** 처음 기간에서 바꿨을 때만 준다. */
    snapshot: () =>
      period.value.from === initial.from && period.value.to === initial.to ? null : { ...period.value },
  }
}
