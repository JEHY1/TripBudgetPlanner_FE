import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { Trip } from '../types'
import type { SavedPlace } from '@/domains/place/types'
import type { CommonCostKey, Expense } from '@/domains/expense/types'
import { createSeedWorkspaces } from '../mocks'

/** 여행 하나에 딸린 모든 데이터 (장소·소비·공통 비용 계획) */
export interface TripWorkspace {
  trip: Trip
  places: SavedPlace[]
  expenses: Expense[]
  commonPlans: Record<CommonCostKey, number>
}

const STORAGE_KEY = 'enjoytrip:v2'

function load(): { workspaces: TripWorkspace[]; currentId: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export const useTripStore = defineStore('trip', () => {
  const saved = load()
  const workspaces = ref<TripWorkspace[]>(saved?.workspaces ?? createSeedWorkspaces())
  const currentId = ref<string>(saved?.currentId ?? workspaces.value[0].trip.id)

  watch(
    [workspaces, currentId],
    () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ workspaces: workspaces.value, currentId: currentId.value }))
      } catch {
        /* 저장 불가 환경(프라이빗 모드 등)은 무시 */
      }
    },
    { deep: true },
  )

  const current = computed<TripWorkspace>(
    () => workspaces.value.find((w) => w.trip.id === currentId.value) ?? workspaces.value[0],
  )
  const trip = computed(() => current.value.trip)
  const trips = computed(() => workspaces.value.map((w) => w.trip))

  function selectTrip(id: string) {
    currentId.value = id
  }

  function createTrip(input: Pick<Trip, 'name' | 'region' | 'startDate' | 'endDate' | 'budget'>) {
    const id = `trip-${Date.now()}`
    workspaces.value.unshift({
      trip: { ...input, id, initialBudget: input.budget, completed: false, heroImage: null },
      places: [],
      expenses: [],
      commonPlans: { lodging: 0, transport: 0, etc: 0 },
    })
    currentId.value = id
    return id
  }

  /* ---------- 예산 ---------- */
  function setBudget(amount: number | null) {
    current.value.trip.budget = amount
    if (current.value.trip.initialBudget == null) current.value.trip.initialBudget = amount
  }
  function setPlaceBudget(attractionId: string, amount: number) {
    const place = current.value.places.find((p) => p.attractionId === attractionId)
    if (place) place.plannedCost = amount
  }
  function setCommonBudget(key: CommonCostKey, amount: number) {
    current.value.commonPlans[key] = amount
  }

  /* ---------- 장소 ---------- */
  function addPlace(attractionId: string, plannedCost = 0) {
    if (current.value.places.some((p) => p.attractionId === attractionId)) return
    current.value.places.push({ attractionId, plannedCost, visitedAt: null })
  }
  function removePlace(attractionId: string) {
    current.value.places = current.value.places.filter((p) => p.attractionId !== attractionId)
  }
  function toggleVisited(attractionId: string, date: string) {
    const place = current.value.places.find((p) => p.attractionId === attractionId)
    if (place) place.visitedAt = place.visitedAt ? null : date
  }

  /* ---------- 소비 ---------- */
  function saveExpense(input: Omit<Expense, 'id' | 'createdAt'> & { id?: string }) {
    const list = current.value.expenses
    if (input.id) {
      const target = list.find((e) => e.id === input.id)
      if (target) Object.assign(target, input)
      return input.id
    }
    const id = `e-${Date.now()}`
    list.push({ ...input, id, createdAt: Date.now() })
    return id
  }
  function deleteExpense(id: string) {
    current.value.expenses = current.value.expenses.filter((e) => e.id !== id)
  }

  /* ---------- 상태 ---------- */
  function completeTrip() {
    current.value.trip.completed = true
  }
  function reopenTrip() {
    current.value.trip.completed = false
  }

  function resetDemo() {
    workspaces.value = createSeedWorkspaces()
    currentId.value = workspaces.value[0].trip.id
  }

  return {
    workspaces,
    current,
    trip,
    trips,
    selectTrip,
    createTrip,
    setBudget,
    setPlaceBudget,
    setCommonBudget,
    addPlace,
    removePlace,
    toggleVisited,
    saveExpense,
    deleteExpense,
    completeTrip,
    reopenTrip,
    resetDemo,
  }
})
