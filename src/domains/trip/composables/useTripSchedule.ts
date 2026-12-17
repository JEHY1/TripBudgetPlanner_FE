import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '../stores/tripStore'
import type { TripStatus } from '../types'
import { diffDays, formatMonthDayWithWeekday, parseISODate, toISODate, todaySeoulISO } from '@/shared/utils/date'

/** 여행 일정(기간·진행 상태) 파생 값 */
export function useTripSchedule() {
  const { trip } = storeToRefs(useTripStore())
  const today = todaySeoulISO()

  const totalDays = computed(() => diffDays(trip.value.startDate, trip.value.endDate) + 1)
  const nights = computed(() => totalDays.value - 1)

  /** 여행 시작일 기준 오늘이 몇 번째 날인지 (1부터) */
  const dayIndex = computed(() => diffDays(trip.value.startDate, today) + 1)

  const status = computed<TripStatus>(() => {
    if (trip.value.status === 'COMPLETED') return 'completed'
    if (trip.value.status === 'PLANNING') return 'planning'
    return 'ongoing'
  })
  const periodEndedPending = computed(() => status.value === 'ongoing' && today > trip.value.endDate)

  /** 오늘 포함 남은 여행 일수 */
  const remainingDays = computed(() => {
    if (status.value === 'planning') return totalDays.value
    if (status.value === 'completed' || periodEndedPending.value) return 0
    return Math.max(0, totalDays.value - dayIndex.value + 1)
  })

  const nightsLabel = computed(() => (nights.value <= 0 ? '당일치기' : `${nights.value}박 ${totalDays.value}일`))

  const datesLabel = computed(
    () => `${formatMonthDayWithWeekday(trip.value.startDate)} – ${formatMonthDayWithWeekday(trip.value.endDate)}`,
  )

  const dayChip = computed(() => {
    if (status.value === 'completed') return '여행 완료'
    if (status.value === 'planning') return `D-${1 - dayIndex.value}`
    if (periodEndedPending.value) return '기간 종료 · 결산 대기'
    return `여행 ${dayIndex.value}일차`
  })

  /** 여행 기간에 포함된 날짜 목록 */
  const tripDates = computed(() => {
    const list: string[] = []
    const start = parseISODate(trip.value.startDate)
    for (let i = 0; i < totalDays.value; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      list.push(toISODate(d))
    }
    return list
  })

  return { today, totalDays, nights, dayIndex, status, periodEndedPending, remainingDays, nightsLabel, datesLabel, dayChip, tripDates }
}
