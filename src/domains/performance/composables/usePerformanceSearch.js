import { computed, onScopeDispose, ref, watch } from 'vue'
import { waitOutRateLimit } from '@/domains/transport/errors'
import { todaySeoulISO } from '@/shared/utils/date'
import { searchPerformances } from '../api'
import { performanceError } from '../errors'
import { initialPeriod, lastSearchDate, periodError } from '../period'

/** 조건을 바꾼 뒤 찾기까지 기다리는 시간 */
export const SEARCH_DELAY_MS = 300

/**
 * @typedef {{ from: string, to: string, regionId: string, keyword: string }} PerformanceConditions
 * @typedef {{ text: string, canRetry: boolean }} LookupError
 */

/**
 * 기간과 지역으로 공연을 찾는다. 조건을 바꾸면 처음부터 다시 찾고, 늦게 온 이전 응답은 버린다.
 * 조건은 여행에 저장하지 않는다.
 * @param {{ startDate: string, endDate: string, regionId: string | null }} trip
 * @param {PerformanceConditions | null} restored 로그인이 만료되기 전에 보관한 조건
 */
export function usePerformanceSearch(trip, restored) {
  const today = todaySeoulISO()
  const initial = { ...initialPeriod(trip, today), regionId: trip.regionId ?? '', keyword: '' }
  const conditions = ref(/** @type {PerformanceConditions} */ ({ ...initial, ...restored }))
  const problem = computed(() => periodError(conditions.value, today))

  const items = ref(/** @type {import('../api').Performance[]} */ ([]))
  /** 마지막으로 받은 쪽. 전체 수와 모은 기간을 여기서 읽는다. */
  const lastPage = ref(/** @type {import('../api').PerformancePage | null} */ (null))
  /** 받은 쪽의 수. 다음에 받을 쪽의 번호와 같다. */
  const pageCount = ref(0)
  const hasMore = computed(() => !!lastPage.value && pageCount.value < lastPage.value.totalPages)
  const state = ref(/** @type {'idle' | 'loading' | 'done' | 'error'} */ ('idle'))
  const error = ref(/** @type {LookupError | null} */ (null))
  const moreState = ref(/** @type {'idle' | 'loading' | 'error'} */ ('idle'))
  const moreError = ref(/** @type {LookupError | null} */ (null))
  /** @type {AbortController | null} */
  let controller = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer


  function stop() {
    clearTimeout(timer)
    controller?.abort()
  }

  /** @param {number} page @param {AbortSignal} signal */
  const load = (page, signal) =>
    waitOutRateLimit(
      () => searchPerformances({ ...conditions.value, keyword: conditions.value.keyword.trim(), page }, signal),
      signal,
      () => undefined,
    )

  function reset() {
    stop()
    items.value = []
    lastPage.value = null
    pageCount.value = 0
    error.value = null
    moreState.value = 'idle'
    moreError.value = null
    state.value = problem.value ? 'idle' : 'loading'
  }

  /** 지금 조건으로 처음부터 찾는다. */
  async function search() {
    reset()
    if (problem.value) return
    controller = new AbortController()
    const { signal } = controller
    try {
      const page = await load(0, signal)
      if (signal.aborted) return
      items.value = page.items
      lastPage.value = page
      pageCount.value = 1
      state.value = 'done'
    } catch (cause) {
      if (signal.aborted) return
      error.value = performanceError(cause)
      state.value = 'error'
    }
  }

  /** 다음 쪽을 이어 붙인다. 실패해도 받은 목록은 남긴다. */
  async function loadMore() {
    if (state.value !== 'done' || moreState.value === 'loading') return
    controller = new AbortController()
    const { signal } = controller
    moreState.value = 'loading'
    moreError.value = null
    try {
      const page = await load(pageCount.value, signal)
      if (signal.aborted) return
      // 그사이 목록이 바뀌어 쪽이 밀리면 같은 공연이 또 올 수 있다. 서버의 순서는 바꾸지 않는다.
      const known = new Set(items.value.map((item) => item.id))
      items.value = [...items.value, ...page.items.filter((item) => !known.has(item.id))]
      lastPage.value = page
      pageCount.value += 1
      moreState.value = 'idle'
    } catch (cause) {
      if (signal.aborted) return
      moreError.value = performanceError(cause)
      moreState.value = 'error'
    }
  }

  watch(
    () => JSON.stringify({ ...conditions.value, keyword: conditions.value.keyword.trim() }),
    () => {
      // 이전 조건의 결과를 새 조건의 결과처럼 보여 주지 않는다.
      reset()
      if (!problem.value) timer = setTimeout(search, SEARCH_DELAY_MS)
    },
  )
  onScopeDispose(stop)
  void search()

  return {
    today,
    lastDate: lastSearchDate(today),
    conditions,
    problem,
    items,
    lastPage,
    state,
    error,
    hasMore,
    moreState,
    moreError,
    search,
    loadMore,
    /** 처음 조건에서 바뀐 것이 있을 때만 준다. */
    snapshot: () => (JSON.stringify(conditions.value) === JSON.stringify(initial) ? null : { ...conditions.value }),
  }
}
