import { computed, ref, watch } from 'vue'
import { TRANSPORT_MODES } from '../labels'
import { diffDays, parseISODate, toISODate, todaySeoulISO } from '@/shared/utils/date'

/** 서버가 조회해 주는 가장 먼 날(오늘부터 365일) */
const MAX_DAYS_AHEAD = 365
export const MAX_PEOPLE = 20

/**
 * @typedef {import('../labels').Leg} Leg
 * @typedef {import('../labels').TransportMode} TransportMode
 * @typedef {import('../api').TransportNode} TransportNode
 * @typedef {import('../fares').FarePick} FarePick
 * @typedef {{ origin: TransportNode | null, destination: TransportNode | null }} Route
 */

/** @param {string} iso @param {number} days */
function addDays(iso, days) {
  const date = parseISODate(iso)
  date.setDate(date.getDate() + days)
  return toISODate(date)
}

/**
 * 처음 고르는 날짜. 여행 날짜를 쓰되 지난 날은 조회할 수 없어 오늘부터로 바꾼다.
 * @param {{ startDate: string, endDate: string }} trip
 * @param {string} today
 */
export function initialDates(trip, today) {
  if (trip.endDate < today) {
    return { outbound: today, inbound: addDays(today, diffDays(trip.startDate, trip.endDate)) }
  }
  return { outbound: trip.startDate < today ? today : trip.startDate, inbound: trip.endDate }
}

/**
 * 비교할 조건(편도·왕복, 날짜, 인원, 수단별 출발지와 도착지)과 방향마다 고른 금액.
 * 인원과 조건은 여행에 저장하지 않는다.
 * @param {{ startDate: string, endDate: string }} trip
 * @param {import('vue').Ref<TransportMode[]>} modes 조회할 수 있는 수단
 */
export function useTransportPlan(trip, modes) {
  const today = todaySeoulISO()
  const lastDate = addDays(today, MAX_DAYS_AHEAD)
  const roundTrip = ref(true)
  const dates = ref(initialDates(trip, today))
  const people = ref(1)
  const routes = ref(/** @type {Partial<Record<TransportMode, Route>>} */ ({}))
  const picks = ref(/** @type {Partial<Record<Leg, FarePick>>} */ ({}))

  const legs = computed(() => /** @type {Leg[]} */ (roundTrip.value ? ['outbound', 'inbound'] : ['outbound']))

  /** 날짜를 고칠 이유. 없으면 빈 글이다. */
  const dateError = computed(() => {
    for (const leg of legs.value) {
      const date = dates.value[leg]
      if (!date) return '날짜를 골라 주세요.'
      if (date < today) return '지난 날짜는 조회할 수 없어요. 오늘부터 골라 주세요.'
      if (date > lastDate) return '오늘부터 365일 안의 날짜만 조회할 수 있어요.'
    }
    if (roundTrip.value && dates.value.inbound < dates.value.outbound) return '오는 날을 가는 날 이후로 골라 주세요.'
    return ''
  })

  /** @param {Leg} leg */
  const outsideTrip = (leg) =>
    !!dates.value[leg] && (dates.value[leg] < trip.startDate || dates.value[leg] > trip.endDate)

  /** 고른 지점과 날짜로 할 수 있는 조회. 오는 편은 가는 편의 출발지와 도착지를 바꾼 것이다. */
  const routeRequests = computed(() => {
    if (dateError.value) return []
    return legs.value.flatMap((leg) =>
      TRANSPORT_MODES.flatMap((mode) => {
        const { origin, destination } = routes.value[mode] ?? {}
        if (!origin || !destination || origin.id === destination.id) return []
        const [from, to] = leg === 'outbound' ? [origin, destination] : [destination, origin]
        const date = dates.value[leg]
        const slot = `${leg}:${mode}`
        return [{ slot, key: `${slot}:${from.id}:${to.id}:${date}`, leg, mode, originId: from.id, destinationId: to.id, date }]
      }),
    )
  })
  const requests = computed(() => routeRequests.value.filter((request) => modes.value.includes(request.mode)))

  /** 조건이 바뀌면 이전 조건의 목록에서 고른 금액을 뺀다. 조건 없이 직접 넣은 금액은 남긴다. */
  watch(routeRequests, (current) => {
    for (const leg of legs.value) {
      const key = picks.value[leg]?.requestKey
      if (key && !current.some((request) => request.key === key)) delete picks.value[leg]
    }
  })

  const chosen = computed(() =>
    legs.value.flatMap((leg) => {
      const pick = picks.value[leg]
      return pick ? [{ leg, date: dates.value[leg], outsideTrip: outsideTrip(leg), pick }] : []
    }),
  )

  /** @param {TransportMode} mode @param {'origin' | 'destination'} end @param {TransportNode} node */
  function setNode(mode, end, node) {
    routes.value[mode] = { origin: null, destination: null, ...routes.value[mode], [end]: node }
  }

  /** 편도로 바꾸면 오는 편에서 고른 금액이 합계에 남지 않게 뺀다. */
  watch(roundTrip, (value) => {
    if (!value) delete picks.value.inbound
  })

  const snapshot = () => ({
    roundTrip: roundTrip.value,
    dates: { ...dates.value },
    people: people.value,
    routes: routes.value,
    picks: picks.value,
  })
  const untouched = JSON.stringify(snapshot())
  const isDirty = () => JSON.stringify(snapshot()) !== untouched

  /** 로그인이 만료돼 보관했던 내용을 되돌린다. @param {ReturnType<typeof snapshot>} saved */
  function restore(saved) {
    roundTrip.value = saved.roundTrip
    dates.value = saved.dates
    people.value = saved.people
    routes.value = saved.routes
    picks.value = saved.picks
  }

  return {
    today,
    lastDate,
    roundTrip,
    dates,
    people,
    routes,
    picks,
    legs,
    dateError,
    outsideTrip,
    requests,
    chosen,
    setNode,
    snapshot,
    isDirty,
    restore,
  }
}
