import { onScopeDispose, ref } from 'vue'
import { getTransportFares } from '../api'
import { lookupError, waitOutRateLimit } from '../errors'

/**
 * @typedef {object} FareRequest 한 수단, 한 방향의 조회 조건
 * @property {string} slot 결과를 두는 자리(방향과 수단)
 * @property {string} key 조건까지 합친 이름. 달라지면 다른 조회다
 * @property {import('../labels').Leg} leg
 * @property {import('../labels').TransportMode} mode
 * @property {string} originId
 * @property {string} destinationId
 * @property {string} date
 *
 * @typedef {object} FareSlot
 * @property {FareRequest} request
 * @property {'loading' | 'waiting' | 'done' | 'error'} state `waiting`은 요청 제한이 풀리기를 기다리는 중
 * @property {import('../api').TransportFares | null} fares
 * @property {{ text: string, canRetry: boolean } | null} error
 */

/** 수단과 방향마다 따로 조회해 먼저 온 결과부터 보여 준다. 하나가 실패해도 나머지는 그대로 둔다. */
export function useFareLookup() {
  const slots = ref(/** @type {Record<string, FareSlot>} */ ({}))
  /** @type {Map<string, AbortController>} */
  const controllers = new Map()

  /** @param {FareRequest} request */
  async function load(request) {
    controllers.get(request.slot)?.abort()
    const controller = new AbortController()
    const { signal } = controller
    controllers.set(request.slot, controller)
    /** 조건이 바뀌어 끊은 조회의 늦은 응답은 버린다. @param {Partial<FareSlot>} next */
    const update = (next) => {
      if (!signal.aborted) slots.value[request.slot] = { request, state: 'loading', fares: null, error: null, ...next }
    }
    update({})
    try {
      const fares = await waitOutRateLimit(
        () => {
          update({})
          return getTransportFares(request, signal)
        },
        signal,
        () => update({ state: 'waiting' }),
      )
      update({ state: 'done', fares })
    } catch (error) {
      update({ state: 'error', error: lookupError(error) })
    }
  }

  /** 아직 조회하지 않은 조건만 조회한다. @param {FareRequest[]} requests */
  function lookUp(requests) {
    for (const request of requests) {
      if (slots.value[request.slot]?.request.key !== request.key) void load(request)
    }
  }

  /** 지금 조건과 다른 조회는 끊고 결과도 지운다. @param {FareRequest[]} requests */
  function keepOnly(requests) {
    const current = new Set(requests.map((request) => request.key))
    for (const [slot, { request }] of Object.entries(slots.value)) {
      if (current.has(request.key)) continue
      controllers.get(slot)?.abort()
      controllers.delete(slot)
      delete slots.value[slot]
    }
  }

  onScopeDispose(() => controllers.forEach((controller) => controller.abort()))

  return { slots, lookUp, keepOnly, retry: load }
}
