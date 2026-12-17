import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/shared/api/client'
import type { SavedPlace } from '@/domains/place/types'
import type { Expense } from '@/domains/expense/types'
import {
  getBudget,
  updateBudget as updateBudgetRequest,
  type BudgetSummaryDto,
  type BudgetUpdateInput,
} from '@/domains/budget/api'
import {
  addTripPlace as addTripPlaceRequest,
  completeTrip as completeTripRequest,
  createTrip as createTripRequest,
  deleteTrip as deleteTripRequest,
  getRegions,
  getAttractionTypes,
  getTrip,
  listTripPlaces,
  listTrips,
  removeTripPlace as removeTripPlaceRequest,
  reopenTrip as reopenTripRequest,
  updateTrip as updateTripRequest,
  updateTripPlace as updateTripPlaceRequest,
  updateTripPlaceBudget as updateTripPlaceBudgetRequest,
  type RegionDto,
  type AttractionTypeDto,
  type TripDto,
  type TripPlaceDto,
  type TripInput,
  type TripUpdateInput,
} from '../api'
import { isTripCompleted, type Trip } from '../types'

export interface TripWorkspace {
  trip: Trip
  places: SavedPlace[]
  removedPlaces: SavedPlace[]
  expenses: Expense[]
  /** 서버 예산 요약 (`GET /trips/{tripId}/budget`). 아직 못 불러왔으면 null */
  budget: BudgetSummaryDto | null
  /** 예산 요약을 불러오지 못한 이유(오류 코드). 여행 화면 전체를 막지 않는다. */
  budgetError: string | null
}

interface LocalTripData {
  currentId: string
  /** v2 이전 데이터에는 로컬 `commonPlans`가 있을 수 있으나 서버 예산으로 옮긴 뒤로는 읽지 않는다. */
  extras: Record<string, Pick<TripWorkspace, 'expenses' | 'removedPlaces'>>
}

/** v1 로컬 데이터의 소비 모양 (`attractionId`, `date`, 숫자 `createdAt`) */
interface LegacyExpense {
  id: string
  amount: number
  category: Expense['category']
  attractionId: string | null
  date: string
  memo: string
  createdAt: number
}

/** v1 소비의 장소 참조는 장소 목록을 불러온 뒤 tripPlaceId로 바꾼다. */
const LEGACY_PLACE_REF_PREFIX = 'legacy-attraction:'


const EMPTY_WORKSPACE: TripWorkspace = {
  trip: {
    id: '',
    name: '',
    regionId: null,
    region: null,
    startDate: '1970-01-01',
    endDate: '1970-01-01',
    budget: null,
    initialBudget: null,
    status: 'PLANNING',
    completedAt: null,
    version: 0,
  },
  places: [],
  removedPlaces: [],
  expenses: [],
  budget: null,
  budgetError: null,
}

const LOCAL_KEY_PREFIX = 'enjoytrip:trip-data:v2:'
const LEGACY_LOCAL_KEY_PREFIX = 'enjoytrip:trip-data:v1:'

function localKey(userId: string, prefix = LOCAL_KEY_PREFIX) {
  return `${prefix}${encodeURIComponent(userId)}`
}

function isLegacyExpense(value: Expense | LegacyExpense): value is LegacyExpense {
  return 'date' in value || 'attractionId' in value
}

function migrateExpense(tripId: string, value: Expense | LegacyExpense): Expense {
  if (!isLegacyExpense(value)) return value
  const createdAt = new Date(Number.isFinite(value.createdAt) ? value.createdAt : 0).toISOString()
  return {
    id: value.id,
    tripId,
    tripPlaceId: value.attractionId ? `${LEGACY_PLACE_REF_PREFIX}${value.attractionId}` : null,
    receiptId: null,
    category: value.category,
    amount: value.amount,
    spentOn: value.date,
    memo: value.memo ?? '',
    createdAt,
    updatedAt: createdAt,
    version: 0,
  }
}

function readLocalData(userId: string): LocalTripData | null {
  try {
    const raw = localStorage.getItem(localKey(userId))
    if (raw) return JSON.parse(raw) as LocalTripData
    const legacyRaw = localStorage.getItem(localKey(userId, LEGACY_LOCAL_KEY_PREFIX))
    if (!legacyRaw) return null
    const legacy = JSON.parse(legacyRaw) as LocalTripData
    for (const [tripId, extra] of Object.entries(legacy.extras ?? {})) {
      extra.expenses = (extra.expenses as Array<Expense | LegacyExpense>).map((item) => migrateExpense(tripId, item))
      extra.removedPlaces = extra.removedPlaces.map((place, index) => ({
        ...place,
        plannedCost: place.plannedCost ?? null,
        sortOrder: Number.isSafeInteger(place.sortOrder) ? place.sortOrder : index,
      }))
    }
    return legacy
  } catch {
    return null
  }
}

/** v1 소비의 `attractionId` 참조를 불러온 장소의 tripPlaceId로 바꾼다. */
function resolveLegacyPlaceRefs(expenses: Expense[], places: SavedPlace[]): Expense[] {
  if (!expenses.some((expense) => expense.tripPlaceId?.startsWith(LEGACY_PLACE_REF_PREFIX))) return expenses
  return expenses.map((expense) => {
    if (!expense.tripPlaceId?.startsWith(LEGACY_PLACE_REF_PREFIX)) return expense
    const attractionId = expense.tripPlaceId.slice(LEGACY_PLACE_REF_PREFIX.length)
    const place = places.find((item) => item.attractionId === attractionId)
    return place ? { ...expense, tripPlaceId: place.id } : expense
  })
}

/** 장소 순서: `sortOrder ASC, id ASC` (id는 10진수 문자열) */
function comparePlaces(a: SavedPlace, b: SavedPlace) {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
  if (a.id.length !== b.id.length) return a.id.length - b.id.length
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function errorCode(error: unknown) {
  return error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
}

/** 412(버전 충돌)와 409 `TRIP_COMPLETED`는 화면 상태가 낡은 것이므로 최신 데이터를 다시 불러온다. */
function needsRefresh(error: unknown) {
  return error instanceof ApiError && (error.status === 412 || error.code === 'TRIP_COMPLETED')
}

/** 404는 여행이 삭제됐거나 남의 것일 수 있으므로 여행 목록을 다시 불러온다. */
function tripMayBeGone(error: unknown) {
  return error instanceof ApiError && error.status === 404
}

/** 428은 If-Match를 빠뜨린 구현 오류다. */
function reportMissingPrecondition(error: unknown) {
  if (error instanceof ApiError && error.status === 428) {
    console.error('If-Match header was not sent for a versioned write', error)
  }
}

function statusIsValid(status: string): status is TripDto['status'] {
  return status === 'PLANNING' || status === 'ONGOING' || status === 'COMPLETED'
}

function isISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isAmount(value: unknown, allowNegative = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && (allowNegative || value >= 0)
}

function isNullableAmount(value: unknown, allowNegative = false) {
  return value === null || isAmount(value, allowNegative)
}

const COMMON_COST_TYPES = ['transport', 'lodging', 'etc'] as const

/** 계약 `BudgetSummary` 모양을 확인한다. nullable 필드는 null 그대로 둔다. */
function validateBudgetSummary(dto: BudgetSummaryDto): BudgetSummaryDto {
  const valid =
    !!dto &&
    isNullableAmount(dto.budget) &&
    isNullableAmount(dto.initialBudget) &&
    isAmount(dto.spent) &&
    isNullableAmount(dto.remaining, true) &&
    (dto.spentRate === null || (typeof dto.spentRate === 'number' && dto.spentRate >= 0)) &&
    isAmount(dto.allocated) &&
    isNullableAmount(dto.unallocated, true) &&
    isNullableAmount(dto.initialAllocated) &&
    (dto.initialPlanFrozenAt === null || typeof dto.initialPlanFrozenAt === 'string') &&
    Array.isArray(dto.places) &&
    dto.places.every(
      (row) =>
        typeof row.tripPlaceId === 'string' &&
        typeof row.name === 'string' &&
        isNullableAmount(row.plannedCost) &&
        isNullableAmount(row.initialPlannedCost) &&
        typeof row.includedInInitialPlan === 'boolean' &&
        isAmount(row.spent),
    ) &&
    Array.isArray(dto.commonCosts) &&
    dto.commonCosts.length === COMMON_COST_TYPES.length &&
    dto.commonCosts.every(
      (row, index) =>
        row.costType === COMMON_COST_TYPES[index] &&
        isNullableAmount(row.plannedCost) &&
        isNullableAmount(row.initialPlannedCost) &&
        isAmount(row.spent),
    ) &&
    isAmount(dto.version)
  if (!valid) throw new Error('INVALID_BUDGET_RESPONSE')
  return dto
}

export const useTripStore = defineStore('trip', () => {
  const workspaces = ref<TripWorkspace[]>([])
  const currentId = ref('')
  const regions = ref<RegionDto[]>([])
  const attractionTypes = ref<AttractionTypeDto[]>([])
  const initialized = ref(false)
  const loading = ref(false)
  const loadError = ref<string | null>(null)
  const regionsLoading = ref(false)
  const regionsError = ref<string | null>(null)
  const selectionLoading = ref(false)
  const persistenceError = ref<string | null>(null)
  const attractionTypesError = ref<string | null>(null)

  let ownerId: string | null = null
  let initialization: Promise<void> | null = null
  let initializationSequence = 0
  let regionRequest: Promise<RegionDto[]> | null = null
  let selectionRequestId = 0

  const current = computed(
    () => workspaces.value.find((workspace) => workspace.trip.id === currentId.value) ?? EMPTY_WORKSPACE,
  )
  const trip = computed(() => current.value.trip)
  const trips = computed(() => workspaces.value.map((workspace) => workspace.trip))
  /** 대표 이미지(D3): 첫 저장 장소(`sortOrder ASC, id ASC`)의 imageUrl, 없으면 null(기본 이미지) */
  const heroImageUrl = computed(() => current.value.places[0]?.imageUrl ?? null)

  function toTrip(dto: TripDto): Trip {
    if (
      typeof dto.id !== 'string' ||
      typeof dto.name !== 'string' ||
      !dto.name.trim() ||
      (dto.regionId !== null && typeof dto.regionId !== 'string') ||
      !isISODate(dto.startDate) ||
      !isISODate(dto.endDate) ||
      dto.endDate < dto.startDate ||
      (dto.budget !== null && (!Number.isSafeInteger(dto.budget) || dto.budget < 0)) ||
      (dto.initialBudget !== null && (!Number.isSafeInteger(dto.initialBudget) || dto.initialBudget < 0)) ||
      !statusIsValid(dto.status) ||
      !Number.isSafeInteger(dto.version) ||
      dto.version < 0
    ) {
      throw new Error('INVALID_TRIP_RESPONSE')
    }
    return {
      id: dto.id,
      name: dto.name,
      regionId: dto.regionId,
      region: regions.value.find((region) => region.id === dto.regionId)?.name ?? null,
      startDate: dto.startDate,
      endDate: dto.endDate,
      budget: dto.budget,
      initialBudget: dto.initialBudget,
      status: dto.status,
      completedAt: dto.completedAt,
      version: dto.version,
    }
  }

  function toSavedPlace(dto: TripPlaceDto): SavedPlace {
    if (
      typeof dto.id !== 'string' ||
      typeof dto.name !== 'string' ||
      (dto.attractionId !== null && typeof dto.attractionId !== 'string') ||
      (dto.address !== null && typeof dto.address !== 'string') ||
      (dto.imageUrl !== null && typeof dto.imageUrl !== 'string') ||
      (dto.plannedCost !== null && (!Number.isSafeInteger(dto.plannedCost) || dto.plannedCost < 0)) ||
      (dto.visitedOn !== null && !isISODate(dto.visitedOn)) ||
      !Number.isSafeInteger(dto.sortOrder) ||
      (dto.removedAt !== null && typeof dto.removedAt !== 'string')
    ) {
      throw new Error('INVALID_TRIP_PLACE_RESPONSE')
    }
    return {
      id: dto.id,
      attractionId: dto.attractionId,
      name: dto.name,
      address: dto.address,
      imageUrl: dto.imageUrl,
      plannedCost: dto.plannedCost,
      visitedOn: dto.visitedOn,
      sortOrder: dto.sortOrder,
    }
  }

  function saveLocalData() {
    if (!initialized.value || !ownerId) return
    const extras = Object.fromEntries(
      workspaces.value.map(({ trip: workspaceTrip, expenses, removedPlaces }) => [
        workspaceTrip.id,
        { expenses, removedPlaces },
      ]),
    )
    try {
      localStorage.setItem(localKey(ownerId), JSON.stringify({ currentId: currentId.value, extras }))
      persistenceError.value = null
    } catch {
      persistenceError.value = 'LOCAL_STORAGE_UNAVAILABLE'
    }
  }

  function setOwner(userId: string) {
    if (!userId) throw new Error('AUTHENTICATED_USER_REQUIRED')
    if (ownerId === userId) return
    resetDemo()
    ownerId = userId
  }

  function assertOwner(expectedOwner: string) {
    if (ownerId !== expectedOwner) throw new Error('SESSION_CHANGED')
  }

  watch([workspaces, currentId], saveLocalData, { deep: true })

  /** 예산 요약은 실패해도 여행 화면 전체를 막지 않도록 결과/오류를 따로 돌려준다. */
  async function fetchBudget(id: string): Promise<Pick<TripWorkspace, 'budget' | 'budgetError'>> {
    try {
      const { summary } = await getBudget(id)
      return { budget: validateBudgetSummary(summary), budgetError: null }
    } catch (error) {
      return { budget: null, budgetError: errorCode(error) }
    }
  }

  async function loadCurrentWorkspace(id: string) {
    const [tripDto, placeDtos, budgetState] = await Promise.all([getTrip(id), listTripPlaces(id), fetchBudget(id)])
    if (tripDto.id !== id) throw new Error('TRIP_ID_MISMATCH')
    const activeDtos = placeDtos.filter((place) => place.removedAt === null)
    const previousRemoved =
      workspaces.value.find(({ trip: item }) => item.id === id)?.removedPlaces ?? []
    const restoredIds = new Set(activeDtos.map((place) => place.id))
    const removedPlaces = new Map(
      [
        ...previousRemoved.filter((place) => !restoredIds.has(place.id)),
        ...placeDtos.filter((place) => place.removedAt !== null).map(toSavedPlace),
      ].map((place) => [place.id, place]),
    )
    const places = activeDtos.map(toSavedPlace).sort(comparePlaces)
    const previousExpenses = workspaces.value.find(({ trip: item }) => item.id === id)?.expenses ?? []
    return {
      trip: withBudgetSummary(toTrip(tripDto), budgetState.budget),
      places,
      removedPlaces: [...removedPlaces.values()],
      expenses: resolveLegacyPlaceRefs(previousExpenses, [...places, ...removedPlaces.values()]),
      ...budgetState,
    }
  }

  /** 예산 요약이 여행 응답보다 새 버전이면 예산 값과 version을 요약 기준으로 맞춘다. */
  function withBudgetSummary(item: Trip, summary: BudgetSummaryDto | null): Trip {
    if (!summary || summary.version < item.version) return item
    return { ...item, budget: summary.budget, initialBudget: summary.initialBudget, version: summary.version }
  }

  function toTripDto(item: Trip): TripDto {
    return {
      id: item.id,
      name: item.name,
      regionId: item.regionId,
      startDate: item.startDate,
      endDate: item.endDate,
      budget: item.budget,
      initialBudget: item.initialBudget,
      status: item.status,
      completedAt: item.completedAt,
      version: item.version,
    }
  }

  async function initialize(userId: string, retry = false): Promise<void> {
    if (!userId) throw new Error('AUTHENTICATED_USER_REQUIRED')
    if (initialized.value && ownerId === userId && !retry) return
    if (initialization && ownerId === userId) return initialization

    if (ownerId !== userId) {
      initializationSequence++
      selectionRequestId++
      workspaces.value = []
      currentId.value = ''
      regions.value = []
      regionsError.value = null
      initialized.value = false
    }
    ownerId = userId
    const requestId = ++initializationSequence
    loading.value = true
    loadError.value = null
    initialized.value = false
    const request = (async () => {
      try {
        const saved = readLocalData(userId)
        const [tripDtos] = await Promise.all([listTrips(), loadRegions().catch(() => [])])
        if (requestId !== initializationSequence || ownerId !== userId) return
        const extrasByTrip = saved?.extras ?? {}
        workspaces.value = tripDtos.map((dto) => {
          const extra = extrasByTrip[dto.id]
          return {
            trip: toTrip(dto),
            places: [],
            removedPlaces: extra?.removedPlaces ?? [],
            expenses: extra?.expenses ?? [],
            budget: null,
            budgetError: null,
          }
        })

        const preferredId = workspaces.value.some(({ trip: item }) => item.id === currentId.value)
          ? currentId.value
          : saved?.currentId
        const selectedId =
          preferredId && workspaces.value.some(({ trip: item }) => item.id === preferredId)
            ? preferredId
            : workspaces.value[0]?.trip.id ?? ''
        currentId.value = selectedId
        if (selectedId) {
          const data = await loadCurrentWorkspace(selectedId)
          if (requestId !== initializationSequence || ownerId !== userId) return
          const index = workspaces.value.findIndex(({ trip: item }) => item.id === selectedId)
          if (index >= 0) {
            workspaces.value[index] = { ...workspaces.value[index], ...data }
          }
        }
        initialized.value = true
        saveLocalData()
      } catch (error) {
        if (requestId === initializationSequence && ownerId === userId) {
          loadError.value = errorCode(error)
        }
        throw error
      } finally {
        if (requestId === initializationSequence && ownerId === userId) {
          loading.value = false
          initialization = null
        }
      }
    })()

    initialization = request
    return request
  }

  async function loadRegions(force = false): Promise<RegionDto[]> {
    if (regions.value.length > 0 && !force) return regions.value
    if (regionRequest) return regionRequest

    regionsLoading.value = true
    regionsError.value = null
    regionRequest = (async () => {
      try {
        const result = await getRegions()
        if (
          result.some(
            (region) =>
              typeof region.id !== 'string' ||
              typeof region.code !== 'string' ||
              typeof region.name !== 'string' ||
              (region.parentId !== null && typeof region.parentId !== 'string'),
          )
        ) {
          throw new Error('INVALID_REGION_RESPONSE')
        }
        regions.value = result
        workspaces.value = workspaces.value.map((workspace) => ({
          ...workspace,
          trip: {
            ...workspace.trip,
            region: regions.value.find((region) => region.id === workspace.trip.regionId)?.name ?? null,
          },
        }))
        return result
      } catch (error) {
        regionsError.value = errorCode(error)
        throw error
      } finally {
        regionsLoading.value = false
        regionRequest = null
      }
    })()
    return regionRequest
  }

  async function loadAttractionTypes(force = false): Promise<AttractionTypeDto[]> {
    if (attractionTypes.value.length > 0 && !force) return attractionTypes.value
    try {
      const result = await getAttractionTypes()
      if (result.some((type) => typeof type.id !== 'string' || typeof type.name !== 'string')) {
        throw new Error('INVALID_ATTRACTION_TYPE_RESPONSE')
      }
      attractionTypes.value = result
      attractionTypesError.value = null
      return result
    } catch (error) {
      attractionTypesError.value =
        errorCode(error)
      throw error
    }
  }

  async function selectTrip(id: string) {
    const requestId = ++selectionRequestId
    selectionLoading.value = true
    loadError.value = null
    try {
      const data = await loadCurrentWorkspace(id)
      if (requestId !== selectionRequestId) return
      const existing = workspaces.value.find(({ trip: item }) => item.id === id)
      if (!existing) throw new Error('TRIP_NOT_FOUND')
      workspaces.value = [
        { ...existing, ...data },
        ...workspaces.value.filter(({ trip: item }) => item.id !== id),
      ]
      currentId.value = id
    } catch (error) {
      if (requestId === selectionRequestId) {
        loadError.value = errorCode(error)
      }
      throw error
    } finally {
      if (requestId === selectionRequestId) selectionLoading.value = false
    }
  }

  async function refreshCurrent() {
    if (!currentId.value) throw new Error('TRIP_NOT_SELECTED')
    const id = currentId.value
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const requestId = ++selectionRequestId
    selectionLoading.value = true
    try {
      const data = await loadCurrentWorkspace(id)
      assertOwner(requestOwner)
      if (requestId !== selectionRequestId || currentId.value !== id) return
      const index = workspaces.value.findIndex(({ trip: item }) => item.id === id)
      if (index >= 0) workspaces.value[index] = { ...workspaces.value[index], ...data }
    } finally {
      if (requestId === selectionRequestId) selectionLoading.value = false
    }
  }

  async function createTrip(input: TripInput, idempotencyKey: string): Promise<string> {
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const created = await createTripRequest(input, idempotencyKey)
    assertOwner(requestOwner)
    const workspace: TripWorkspace = {
      trip: toTrip(created),
      places: [],
      removedPlaces: [],
      expenses: [],
      budget: null,
      budgetError: null,
    }
    workspaces.value = [workspace, ...workspaces.value.filter(({ trip: item }) => item.id !== created.id)]
    currentId.value = created.id
    return created.id
  }

  /** 여행 목록을 다시 받아 삭제된 여행을 빼고, 현재 여행이 없어졌으면 첫 여행을 고른다. */
  async function refreshTripList() {
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripDtos = await listTrips()
    assertOwner(requestOwner)
    const previous = new Map(workspaces.value.map((workspace) => [workspace.trip.id, workspace]))
    workspaces.value = tripDtos.map((dto) => {
      const existing = previous.get(dto.id)
      return existing
        ? { ...existing, trip: toTrip(dto) }
        : {
            trip: toTrip(dto),
            places: [],
            removedPlaces: [],
            expenses: [],
            budget: null,
            budgetError: null,
          }
    })
    if (!workspaces.value.some(({ trip: item }) => item.id === currentId.value)) {
      const nextId = workspaces.value[0]?.trip.id ?? ''
      currentId.value = ''
      if (nextId) await selectTrip(nextId)
    }
  }

  /** 쓰기 실패 뒤 화면 상태를 맞춘다. 원래 오류는 호출한 쪽에서 다시 던진다. */
  async function recoverFromWriteError(error: unknown, requestOwner: string) {
    if (ownerId !== requestOwner) return
    reportMissingPrecondition(error)
    try {
      if (tripMayBeGone(error)) await refreshTripList()
      else if (needsRefresh(error)) await refreshCurrent()
    } catch {
      // 새로고침 실패는 원래 오류 안내로 충분하다.
    }
  }

  async function updateTrip(input: TripUpdateInput) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const updated = await updateTripRequest(toTripDto(trip.value), input)
      assertOwner(requestOwner)
      updateTripInState(updated)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  /** 여행 소프트 삭제(D1). 204 뒤 목록·현재 선택에서 빼고, 404면 목록을 새로고침한다. */
  async function deleteTrip(tripId: string) {
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const target = workspaces.value.find(({ trip: item }) => item.id === tripId)?.trip
    if (!target) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
    try {
      await deleteTripRequest(target)
      assertOwner(requestOwner)
    } catch (error) {
      if (ownerId === requestOwner && error instanceof ApiError && error.status === 404) {
        // 이미 삭제된 여행: 목록에서 사라졌다면 삭제 성공과 같게 본다.
        await refreshTripList()
        if (!workspaces.value.some(({ trip: item }) => item.id === tripId)) return
      } else if (ownerId === requestOwner && tripId === currentId.value) {
        await recoverFromWriteError(error, requestOwner)
      } else if (ownerId === requestOwner && error instanceof ApiError && error.status === 412) {
        await refreshTripList().catch(() => undefined)
      }
      throw error
    }
    const wasCurrent = currentId.value === tripId
    workspaces.value = workspaces.value.filter(({ trip: item }) => item.id !== tripId)
    if (wasCurrent) {
      const nextId = workspaces.value[0]?.trip.id ?? ''
      currentId.value = ''
      if (nextId) await selectTrip(nextId).catch(() => {
        currentId.value = nextId
      })
    }
  }

  function updateTripInState(dto: TripDto) {
    const index = workspaces.value.findIndex(({ trip: item }) => item.id === dto.id)
    const workspace = index >= 0 ? workspaces.value[index] : null
    if (!workspace) throw new Error('TRIP_NOT_FOUND')
    workspaces.value[index] = { ...workspace, trip: toTrip(dto) }
  }

  /** 장소 쓰기 응답 `ETag`의 trip version을 반영한다. 없으면 여행을 다시 받아 version을 맞춘다. */
  async function applyTripVersion(tripId: string, version: number | null) {
    const index = workspaces.value.findIndex(({ trip: item }) => item.id === tripId)
    if (index < 0) return
    if (version !== null) {
      workspaces.value[index] = { ...workspaces.value[index], trip: { ...workspaces.value[index].trip, version } }
      return
    }
    updateTripInState(await getTrip(tripId))
  }

  async function setTripCompleted(complete: boolean) {
    if (complete && trip.value.status !== 'ONGOING') throw new ApiError(409, 'TRIP_NOT_STARTED')
    if (!complete && !isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_NOT_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const tripId = trip.value.id
      const result = complete ? await completeTripRequest(tripId) : await reopenTripRequest(tripId)
      assertOwner(requestOwner)
      updateTripInState(result)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  function upsertPlace(place: SavedPlace) {
    const others = current.value.places.filter(
      (item) => item.id !== place.id && (!place.attractionId || item.attractionId !== place.attractionId),
    )
    current.value.places = [...others, place].sort(comparePlaces)
    current.value.removedPlaces = current.value.removedPlaces.filter(
      (item) => item.id !== place.id && (!place.attractionId || item.attractionId !== place.attractionId),
    )
  }

  /**
   * 장소 담기. 서버에는 `attractionId`만 보내고(Idempotency-Key 필수),
   * 예상 비용은 담은 뒤 장소 예산 API로 따로 저장한다.
   */
  async function addPlace(attractionId: string, idempotencyKey: string, plannedCost: number | null = null) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    try {
      const added = await addTripPlaceRequest(tripId, attractionId, idempotencyKey)
      assertOwner(requestOwner)
      let place = toSavedPlace(added.place)
      if (currentId.value === tripId) upsertPlace(place)
      await applyTripVersion(tripId, added.tripVersion)
      assertOwner(requestOwner)

      if (plannedCost !== null && plannedCost > 0 && place.plannedCost === null && currentId.value === tripId) {
        const budgeted = await updateTripPlaceBudgetRequest(tripId, place.id, trip.value.version, plannedCost)
        assertOwner(requestOwner)
        place = toSavedPlace(budgeted.place)
        if (currentId.value === tripId) upsertPlace(place)
        await applyTripVersion(tripId, budgeted.tripVersion)
      }
      if (currentId.value === tripId) refreshBudgetQuietly()
      return place
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  async function removePlace(placeId: string) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) return
    const tripId = trip.value.id
    try {
      const result = await removeTripPlaceRequest(tripId, place.id, trip.value.version)
      assertOwner(requestOwner)
      if (currentId.value === tripId) {
        current.value.places = current.value.places.filter((item) => item.id !== placeId)
        current.value.removedPlaces.push(place)
      }
      await applyTripVersion(tripId, result.tripVersion)
      if (currentId.value === tripId) refreshBudgetQuietly()
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  async function setVisited(placeId: string, date: string | null) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
    if (date && (date < trip.value.startDate || date > trip.value.endDate)) {
      throw new ApiError(400, 'VISIT_DATE_OUTSIDE_TRIP')
    }
    const tripId = trip.value.id
    try {
      const updated = await updateTripPlaceRequest(tripId, place.id, trip.value.version, { visitedOn: date })
      assertOwner(requestOwner)
      if (currentId.value === tripId) upsertPlace(toSavedPlace(updated.place))
      await applyTripVersion(tripId, updated.tripVersion)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  async function toggleVisited(placeId: string, date: string) {
    const place = current.value.places.find((item) => item.id === placeId)
    if (place) await setVisited(place.id, place.visitedOn ? null : date)
  }

  function workspaceIndex(tripId: string) {
    return workspaces.value.findIndex(({ trip: item }) => item.id === tripId)
  }

  /** 예산 요약을 반영하고, 응답이 더 새 버전이면 trip의 예산·version도 맞춘다. */
  function applyBudgetSummary(tripId: string, summary: BudgetSummaryDto, etagVersion: number | null = null) {
    const index = workspaceIndex(tripId)
    if (index < 0) return
    const workspace = workspaces.value[index]
    const valid = validateBudgetSummary(summary)
    const version = Math.max(valid.version, etagVersion ?? 0)
    workspaces.value[index] = {
      ...workspace,
      trip: withBudgetSummary(workspace.trip, { ...valid, version }),
      budget: valid,
      budgetError: null,
    }
  }

  /** 현재 여행의 예산 요약을 다시 받는다. 실패는 `budgetError`에 남기고 다시 던진다. */
  async function refreshBudget() {
    const tripId = currentId.value
    const requestOwner = ownerId
    if (!tripId) throw new Error('TRIP_NOT_SELECTED')
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const { summary, tripVersion } = await getBudget(tripId)
      assertOwner(requestOwner)
      applyBudgetSummary(tripId, summary, tripVersion)
    } catch (error) {
      const index = workspaceIndex(tripId)
      if (ownerId === requestOwner && index >= 0) {
        workspaces.value[index] = { ...workspaces.value[index], budgetError: errorCode(error) }
      }
      throw error
    }
  }

  /** 장소 담기/빼기처럼 배분 행이 바뀐 뒤 예산 요약을 조용히 다시 받는다. */
  function refreshBudgetQuietly() {
    void refreshBudget().catch(() => undefined)
  }

  /**
   * 전체 예산과 공통 비용 3개를 한 번에 대입한다(`PUT /budget`, If-Match = trip version).
   * 장소별 예상 비용은 `setPlaceBudget`으로 따로 저장한다.
   */
  async function saveBudget(input: BudgetUpdateInput) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    try {
      const { summary, tripVersion } = await updateBudgetRequest(tripId, trip.value.version, input)
      assertOwner(requestOwner)
      applyBudgetSummary(tripId, summary, tripVersion)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  /** 장소 예상 비용 저장(`PUT /places/{id}/budget`). `null`은 미정 */
  async function setPlaceBudget(placeId: string, plannedCost: number | null) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
    const tripId = trip.value.id
    try {
      const updated = await updateTripPlaceBudgetRequest(tripId, place.id, trip.value.version, plannedCost)
      assertOwner(requestOwner)
      if (currentId.value === tripId) upsertPlace(toSavedPlace(updated.place))
      await applyTripVersion(tripId, updated.tripVersion)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
    if (currentId.value === tripId) await refreshBudget().catch(() => undefined)
  }

  /**
   * 소비 저장 (소비 API 연동 전까지 로컬 상태).
   * 모양은 계약 `Expense`와 같게 유지한다.
   */
  function saveExpense(
    input: Pick<Expense, 'amount' | 'category' | 'tripPlaceId' | 'spentOn' | 'memo'> & { id?: string },
  ) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const list = current.value.expenses
    const now = new Date().toISOString()
    if (input.id) {
      const target = list.find((expense) => expense.id === input.id)
      if (target) {
        Object.assign(target, {
          amount: input.amount,
          category: input.category,
          tripPlaceId: input.tripPlaceId,
          spentOn: input.spentOn,
          memo: input.memo,
          updatedAt: now,
          version: target.version + 1,
        })
      }
      return input.id
    }
    const id = `e-${Date.now()}`
    list.push({
      id,
      tripId: trip.value.id,
      tripPlaceId: input.tripPlaceId,
      receiptId: null,
      category: input.category,
      amount: input.amount,
      spentOn: input.spentOn,
      memo: input.memo,
      createdAt: now,
      updatedAt: now,
      version: 0,
    })
    return id
  }

  function deleteExpense(id: string) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    current.value.expenses = current.value.expenses.filter((expense) => expense.id !== id)
  }

  function resetDemo() {
    initializationSequence++
    workspaces.value = []
    currentId.value = ''
    regions.value = []
    attractionTypes.value = []
    initialized.value = false
    loading.value = false
    loadError.value = null
    regionsLoading.value = false
    regionsError.value = null
    selectionLoading.value = false
    attractionTypesError.value = null
    persistenceError.value = null
    ownerId = null
    initialization = null
    regionRequest = null
    selectionRequestId++
  }

  return {
    workspaces,
    current,
    trip,
    trips,
    heroImageUrl,
    currentId,
    regions,
    initialized,
    loading,
    loadError,
    regionsLoading,
    regionsError,
    selectionLoading,
    persistenceError,
    initialize,
    setOwner,
    loadRegions,
    loadAttractionTypes,
    attractionTypes,
    attractionTypesError,
    selectTrip,
    refreshCurrent,
    createTrip,
    refreshTripList,
    updateTrip,
    deleteTrip,
    setTripCompleted,
    addPlace,
    removePlace,
    setVisited,
    toggleVisited,
    refreshBudget,
    saveBudget,
    setPlaceBudget,
    saveExpense,
    deleteExpense,
    resetDemo,
  }
})
