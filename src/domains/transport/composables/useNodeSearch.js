import { onScopeDispose, ref, watch } from 'vue'
import { searchTransportNodes } from '../api'
import { lookupError, waitOutRateLimit } from '../errors'

/** 입력을 멈춘 뒤 검색하기까지 기다리는 시간 */
export const SEARCH_DELAY_MS = 300

/**
 * 터미널과 역 검색. 입력을 멈추면 한 번만 부르고, 늦게 온 이전 응답은 버린다.
 * @param {import('../labels').TransportMode} mode
 * @param {string} initialKeyword
 */
export function useNodeSearch(mode, initialKeyword) {
  const keyword = ref(initialKeyword)
  const nodes = ref(/** @type {import('../api').TransportNode[]} */ ([]))
  const state = ref(/** @type {'idle' | 'loading' | 'waiting' | 'done' | 'error'} */ ('idle'))
  const error = ref(/** @type {{ text: string, canRetry: boolean } | null} */ (null))
  /** @type {AbortController | null} */
  let controller = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer

  async function search() {
    clearTimeout(timer)
    controller?.abort()
    const text = keyword.value.trim()
    nodes.value = []
    error.value = null
    if (!text) {
      state.value = 'idle'
      return
    }
    controller = new AbortController()
    const { signal } = controller
    state.value = 'loading'
    try {
      const found = await waitOutRateLimit(
        () => searchTransportNodes(mode, text, signal),
        signal,
        () => (state.value = 'waiting'),
      )
      if (signal.aborted) return
      nodes.value = found
      state.value = 'done'
    } catch (cause) {
      if (signal.aborted) return
      error.value = lookupError(cause)
      state.value = 'error'
    }
  }

  watch(
    () => keyword.value.trim(),
    () => {
      // 이전 검색어의 결과를 새 검색어의 결과처럼 보여 주지 않는다.
      controller?.abort()
      nodes.value = []
      error.value = null
      state.value = keyword.value.trim() ? 'loading' : 'idle'
      clearTimeout(timer)
      timer = setTimeout(search, SEARCH_DELAY_MS)
    },
  )
  onScopeDispose(() => {
    clearTimeout(timer)
    controller?.abort()
  })
  if (initialKeyword) void search()

  return { keyword, nodes, state, error, search }
}
