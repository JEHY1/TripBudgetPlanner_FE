import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ApiError, limitRequest } from '@/shared/api/client'
import type { SavedPlace } from '@/domains/place/types'
import { visitStateOf } from '@/domains/place/visit'
import type { Expense } from '@/domains/expense/types'
import {
  createExpense as createExpenseRequest,
  deleteExpense as deleteExpenseRequest,
  getExpense,
  listExpenses,
  updateExpense as updateExpenseRequest,
  type ExpenseCreateInput,
  type ExpenseUpdateInput,
} from '@/domains/expense/api'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { isUncertainResult, newIdempotencyKey } from '@/shared/api/idempotency'
import {
  addTransportCosts as addTransportCostsRequest,
  getBudget,
  updateBudget as updateBudgetRequest,
  type BudgetSummaryDto,
  type BudgetUpdateInput,
  type TransportAdditionItem,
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
  /** 서버 소비 원장 (`GET /trips/{tripId}/expenses`, 소프트 삭제 제외) */
  expenses: Expense[]
  /** 소비 목록을 불러오지 못한 이유(오류 코드). null이면 `expenses`가 서버 최신 값이다. */
  expensesError: string | null
  /** 소비 API 연동 전 이 기기에만 저장된 소비. 서버로 옮기면 목록에서 빠진다. */
  pendingLocalExpenses: PendingLocalExpense[]
  /** 서버 예산 요약 (`GET /trips/{tripId}/budget`). 아직 못 불러왔으면 null */
  budget: BudgetSummaryDto | null
  /** 예산 요약을 불러오지 못한 이유(오류 코드). 여행 화면 전체를 막지 않는다. */
  budgetError: string | null
}

/**
 * 서버로 옮길 로컬 소비 1건. 키는 처음 읽을 때 한 번 만들고 저장해 두어
 * 몇 번을 다시 보내도 서버에는 한 건만 생긴다. `request`는 처음 보낸 본문을 고정한다.
 */
export interface PendingLocalExpense {
  expense: Expense
  idempotencyKey: string
  request: ExpenseCreateInput | null
  /** 마지막 이전 실패 코드 (null = 아직 시도 전 또는 일시 오류) */
  lastError: string | null
}

interface LocalTripExtra {
  removedPlaces: SavedPlace[]
  pendingExpenses?: PendingLocalExpense[]
  /** v1/v2 로컬 소비(서버 연동 전). 읽을 때 `pendingExpenses`로 바꾸고 다시 쓰지 않는다. */
  expenses?: Array<Expense | LegacyExpense>
}

interface LocalTripData {
  currentId: string
  /** v2 이전 데이터에는 로컬 `commonPlans`가 있을 수 있으나 서버 예산으로 옮긴 뒤로는 읽지 않는다. */
  extras: Record<string, LocalTripExtra>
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
  expensesError: null,
  pendingLocalExpenses: [],
  budget: null,
  budgetError: null,
}

/** 공연 담기의 답을 기다리는 시간. 넘으면 결과를 모르는 것으로 보고 같은 키로 다시 보낸다. */
const ADD_PERFORMANCE_LIMIT_MS = 20_000

const LOCAL_KEY_PREFIX = 'enjoytrip:trip-data:v2:'
const LEGACY_LOCAL_KEY_PREFIX = 'enjoytrip:trip-data:v1:'

function localKey(userId: string, prefix = LOCAL_KEY_PREFIX) {
  return `${prefix}${encodeURIComponent(userId)}`
}

function isLegacyExpense(value: Expense | LegacyExpense): value is LegacyExpense {
  return 'date' in value || 'attractionId' in value
}

function migrateExpense(tripId: string, value: Expense | LegacyExpense): Expense {
  // 이 기기에 저장된 옛 소비에는 `placeName`이 없다. 이름은 화면에서 장소 목록으로 보완한다.
  if (!isLegacyExpense(value)) return { ...value, placeName: value.placeName ?? null, merchantName: value.merchantName ?? null }
  const createdAt = new Date(Number.isFinite(value.createdAt) ? value.createdAt : 0).toISOString()
  return {
    id: value.id,
    tripId,
    tripPlaceId: value.attractionId ? `${LEGACY_PLACE_REF_PREFIX}${value.attractionId}` : null,
    placeName: null,
    merchantName: null,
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
    const legacyRaw = raw ? null : localStorage.getItem(localKey(userId, LEGACY_LOCAL_KEY_PREFIX))
    if (!raw && !legacyRaw) return null
    const data = JSON.parse((raw ?? legacyRaw) as string) as LocalTripData
    for (const [tripId, extra] of Object.entries(data.extras ?? {})) {
      extra.removedPlaces = (extra.removedPlaces ?? []).map((place, index) => ({
        ...place,
        attractionId: place.attractionId ?? null,
        performanceId: place.performanceId ?? null,
        plannedCost: place.plannedCost ?? null,
        sortOrder: Number.isSafeInteger(place.sortOrder) ? place.sortOrder : index,
      }))
      // 서버 연동 전 로컬 소비는 서버로 옮길 대기 목록으로 바꾼다(키는 여기서 한 번만 만든다).
      const pending = extra.pendingExpenses ?? []
      for (const item of extra.expenses ?? []) {
        pending.push({
          expense: migrateExpense(tripId, item),
          idempotencyKey: newIdempotencyKey(),
          request: null,
          lastError: null,
        })
      }
      extra.pendingExpenses = pending
      delete extra.expenses
    }
    return data
  } catch {
    return null
  }
}

/**
 * 로컬 소비를 서버 생성 본문으로 바꾼다. v1 `attractionId` 참조는 담은 장소의 tripPlaceId로 바꾸고,
 * 지금 활성 장소에 없는 참조(빠진 장소·못 찾은 장소)는 서버가 `INVALID_TRIP_PLACE`로 거부하므로
 * 공통 비용(`tripPlaceId: null`, category로 귀속)으로 옮긴다.
 */
function localExpenseRequest(expense: Expense, places: SavedPlace[]): ExpenseCreateInput {
  let tripPlaceId = expense.tripPlaceId
  if (tripPlaceId?.startsWith(LEGACY_PLACE_REF_PREFIX)) {
    const attractionId = tripPlaceId.slice(LEGACY_PLACE_REF_PREFIX.length)
    tripPlaceId = places.find((item) => item.attractionId === attractionId)?.id ?? null
  }
  if (tripPlaceId && !places.some((place) => place.id === tripPlaceId)) tripPlaceId = null
  return {
    tripPlaceId,
    category: expense.category,
    amount: expense.amount,
    spentOn: expense.spentOn,
    memo: expense.memo || null,
  }
}

const EXPENSE_CATEGORY_CODES = ['admission', 'food', 'cafe', 'shopping', 'transport', 'lodging', 'etc']

/** 계약 `Expense` 모양을 확인한다. */
function validateExpense(dto: Expense): Expense {
  // 백엔드 V6 이전 응답에는 `placeName`이 없을 수 있다. 없으면 null로 맞추고 이름은 장소 목록으로 보완한다.
  if (dto && dto.placeName === undefined) dto = { ...dto, placeName: null }
  // `merchantName`을 아직 보내지 않는 백엔드와도 그대로 동작한다.
  if (dto && dto.merchantName === undefined) dto = { ...dto, merchantName: null }
  const valid =
    !!dto &&
    typeof dto.id === 'string' &&
    typeof dto.tripId === 'string' &&
    (dto.tripPlaceId === null || typeof dto.tripPlaceId === 'string') &&
    (dto.placeName === null || typeof dto.placeName === 'string') &&
    (dto.merchantName === null || typeof dto.merchantName === 'string') &&
    (dto.receiptId === null || typeof dto.receiptId === 'string') &&
    EXPENSE_CATEGORY_CODES.includes(dto.category) &&
    Number.isSafeInteger(dto.amount) &&
    dto.amount >= 1 &&
    typeof dto.spentOn === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(dto.spentOn) &&
    typeof dto.memo === 'string' &&
    typeof dto.createdAt === 'string' &&
    typeof dto.updatedAt === 'string' &&
    Number.isSafeInteger(dto.version) &&
    dto.version >= 0
  if (!valid) throw new Error('INVALID_EXPENSE_RESPONSE')
  return dto
}

/** 서버 목록 순서와 같게 `spentOn DESC, createdAt DESC, id DESC`로 정렬한다. */
function compareExpenses(a: Expense, b: Expense) {
  if (a.spentOn !== b.spentOn) return a.spentOn < b.spentOn ? 1 : -1
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
  if (a.id.length !== b.id.length) return b.id.length - a.id.length
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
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

/**
 * 412(버전 충돌)와 409 `TRIP_COMPLETED`는 화면 상태가 낡은 것이므로 최신 데이터를 다시 불러온다.
 * 428/400 `INVALID_IF_MATCH`도 들고 있던 version을 믿을 수 없으므로 다시 불러온 뒤 재시도하게 한다.
 */
function needsRefresh(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 412 || error.status === 428 || error.code === 'INVALID_IF_MATCH' || error.code === 'TRIP_COMPLETED')
  )
}

/** 멤버가 만든 사람 전용 작업을 했다. 화면의 역할이 낡은 것이므로 여행을 다시 읽는다. */
function isPermissionDenied(error: unknown) {
  return error instanceof ApiError && error.code === 'TRIP_PERMISSION_DENIED'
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
  /** 화면의 여행 데이터가 바뀔 때마다 는다. 뒤에서 읽은 답이 그 사이 저장한 내용을 되돌리지 않게 한다. */
  let revision = 0
  let backgroundRefresh: Promise<void> | null = null
  /** 보던 중 지워졌거나 내보내져 볼 수 없게 된 여행. 앱이 알리고 화면을 옮긴 뒤 비운다(`useLostTrip`). */
  const lostTrip = ref<{ id: string; name: string } | null>(null)

  const current = computed(
    () => workspaces.value.find((workspace) => workspace.trip.id === currentId.value) ?? EMPTY_WORKSPACE,
  )
  const trip = computed(() => current.value.trip)
  const trips = computed(() => workspaces.value.map((workspace) => workspace.trip))
  /** 대표 이미지(D3): 첫 저장 장소(`sortOrder ASC, id ASC`)의 imageUrl, 없으면 null(기본 이미지) */
  /** 여행 대표 이미지. 공연처럼 사진이 없는 장소는 건너뛴다. */
  const heroImageUrl = computed(() => current.value.places.find((place) => place.imageUrl)?.imageUrl ?? null)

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
      myRole: dto.myRole === 'EDITOR' ? 'EDITOR' : 'OWNER',
      owner: dto.owner ?? null,
      memberCount: dto.memberCount ?? 1,
    }
  }

  function toSavedPlace(dto: TripPlaceDto): SavedPlace {
    if (
      typeof dto.id !== 'string' ||
      typeof dto.name !== 'string' ||
      (dto.attractionId != null && typeof dto.attractionId !== 'string') ||
      (dto.performanceId != null && typeof dto.performanceId !== 'string') ||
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
      attractionId: dto.attractionId ?? null,
      performanceId: dto.performanceId ?? null,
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
      workspaces.value.map(({ trip: workspaceTrip, pendingLocalExpenses, removedPlaces }) => [
        workspaceTrip.id,
        { removedPlaces, pendingExpenses: pendingLocalExpenses } satisfies LocalTripExtra,
      ]),
    )
    try {
      localStorage.setItem(localKey(ownerId), JSON.stringify({ currentId: currentId.value, extras }))
      persistenceError.value = null
    } catch {
      persistenceError.value = 'LOCAL_STORAGE_UNAVAILABLE'
    }
  }

  /** 탈퇴한 사용자가 이 기기에 남긴 데이터를 지운다. 다른 사용자의 키는 건드리지 않는다. */
  function forgetLocalData(userId: string) {
    // 상태를 먼저 비워야 늦은 응답이나 감시가 지운 키를 다시 쓰지 않는다.
    if (ownerId === userId) resetDemo()
    try {
      localStorage.removeItem(localKey(userId))
      localStorage.removeItem(localKey(userId, LEGACY_LOCAL_KEY_PREFIX))
    } catch {
      // 저장소를 못 쓰는 환경이면 남은 것도 없다.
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

  /** 소비 목록도 실패해도 여행 화면 전체를 막지 않는다. 실패하면 이전 목록을 유지하고 오류만 남긴다. */
  async function fetchExpenses(id: string): Promise<Pick<TripWorkspace, 'expenses' | 'expensesError'>> {
    const previous = workspaces.value.find(({ trip: item }) => item.id === id)?.expenses ?? []
    try {
      const items = (await listExpenses(id)).map(validateExpense)
      return { expenses: items.sort(compareExpenses), expensesError: null }
    } catch (error) {
      return { expenses: previous, expensesError: errorCode(error) }
    }
  }

  async function loadCurrentWorkspace(id: string) {
    const [tripDto, placeDtos, budgetState, expenseState] = await Promise.all([
      getTrip(id),
      listTripPlaces(id),
      fetchBudget(id),
      fetchExpenses(id),
    ])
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
    return {
      trip: withBudgetSummary(toTrip(tripDto), budgetState.budget),
      places,
      removedPlaces: [...removedPlaces.values()],
      ...expenseState,
      ...budgetState,
    }
  }

  /** 예산 요약이 여행 응답보다 새 버전이면 예산 값과 version을 요약 기준으로 맞춘다. */
  function withBudgetSummary(item: Trip, summary: BudgetSummaryDto | null): Trip {
    if (!summary || summary.version < item.version) return item
    return { ...item, budget: summary.budget, initialBudget: summary.initialBudget, version: summary.version }
  }

  /** 여행 목록의 답을 반영한다. 이미 불러온 장소, 예산, 소비는 그대로 둔다. */
  function applyTripList(tripDtos: TripDto[]) {
    revision++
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
            expensesError: null,
            pendingLocalExpenses: [],
            budget: null,
            budgetError: null,
          }
    })
  }

  /** 현재 여행이 목록에서 사라졌으면 알릴 수 있게 남기고 첫 여행을 고른다. */
  async function leaveMissingCurrent(before: Trip) {
    if (workspaces.value.some(({ trip: item }) => item.id === currentId.value)) return
    if (before.id) lostTrip.value = { id: before.id, name: before.name }
    const nextId = workspaces.value[0]?.trip.id ?? ''
    currentId.value = ''
    if (nextId) await selectTrip(nextId)
  }

  /** 앱이 사라진 여행을 알리고 화면을 옮긴 뒤 부른다. */
  function clearLostTrip() {
    lostTrip.value = null
  }

  /** 404를 받은 여행이 아직 있는지 확인한다. 없어졌으면 다른 여행으로 옮긴다. */
  async function checkTripAfterNotFound(error: unknown) {
    if (tripMayBeGone(error)) await refreshTripList().catch(() => undefined)
  }

  /**
   * 화면에 다시 돌아왔을 때 여행 목록과 현재 여행을 뒤에서 다시 읽는다. 로딩이나 오류를 보여 주지 않고,
   * 실패한 부분은 보던 내용을 그대로 둔다. 읽는 사이 저장한 것이 있거나 바뀐 것이 없으면 아무것도 바꾸지 않는다.
   */
  function refreshInBackground(): Promise<void> {
    if (backgroundRefresh) return backgroundRefresh
    const requestOwner = ownerId
    const id = currentId.value
    if (!requestOwner || !id || !initialized.value || loading.value || selectionLoading.value) return Promise.resolve()
    const startedAt = revision
    const run = (async () => {
      const [list, data] = await Promise.allSettled([listTrips(), loadCurrentWorkspace(id)])
      const unchanged = () => ownerId === requestOwner && currentId.value === id && revision === startedAt && !selectionLoading.value
      if (!unchanged() || list.status === 'rejected') return
      const before = trip.value
      const known = new Set(list.value.map((dto) => dto.id))
      const listChanged =
        list.value.length !== workspaces.value.length ||
        workspaces.value.some(({ trip: item }) => {
          const dto = list.value.find((candidate) => candidate.id === item.id)
          return !dto || JSON.stringify(toTrip(dto)) !== JSON.stringify(item)
        })
      if (listChanged) applyTripList(list.value)
      if (!known.has(id)) {
        await leaveMissingCurrent(before)
        return
      }
      if (data.status === 'rejected') return
      const index = workspaceIndex(id)
      const { budget, budgetError, expenses, expensesError, ...rest } = data.value
      const next = {
        ...workspaces.value[index],
        ...rest,
        ...(budgetError ? {} : { budget, budgetError }),
        ...(expensesError ? {} : { expenses, expensesError }),
      }
      if (JSON.stringify(next) === JSON.stringify(workspaces.value[index])) return
      revision++
      workspaces.value[index] = next
    })()
      .catch(() => undefined)
      .finally(() => {
        backgroundRefresh = null
      })
    backgroundRefresh = run
    return run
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
            expenses: [],
            expensesError: null,
            pendingLocalExpenses: extra?.pendingExpenses ?? [],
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
        if (selectedId) startLocalExpenseMigration(selectedId)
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

  /** 초대로 참여한 여행을 목록에 넣고 연다. 실패하면 앱의 다시 시도 화면(`loadError`)이 뜬다. */
  async function enterTrip(tripId: string) {
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    // 처음 불러오는 중이면 참여하기 전의 목록일 수 있어 끝난 뒤 다시 읽는다.
    await initialization?.catch(() => undefined)
    assertOwner(requestOwner)
    currentId.value = tripId
    await initialize(requestOwner, true)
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

  /**
   * 서버가 없는 지역이라고 거절했을 때 지역 목록을 다시 받는다. 지역이 합쳐지면 저장된 여행의 지역도
   * 바뀌므로 여행 목록도 맞춘다. 실패해도 원래 오류 안내를 막지 않는다.
   */
  async function reloadRegions() {
    try {
      await loadRegions(true)
      if (initialized.value) await refreshTripList()
    } catch {
      // 지역 목록의 실패는 `regionsError`로 보여 준다.
    }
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
      startLocalExpenseMigration(id)
    } catch (error) {
      if (requestId === selectionRequestId) {
        const known = currentId.value && currentId.value !== id
        // 고르려던 여행이 그 사이 없어졌으면 보던 여행은 그대로 두고 목록에서만 뺀다.
        if (known && tripMayBeGone(error)) workspaces.value = workspaces.value.filter(({ trip: item }) => item.id !== id)
        else loadError.value = errorCode(error)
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
      startLocalExpenseMigration(id)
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
      expensesError: null,
      pendingLocalExpenses: [],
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
    const before = trip.value
    applyTripList(tripDtos)
    await leaveMissingCurrent(before)
  }

  /** 쓰기 실패 뒤 화면 상태를 맞춘다. 원래 오류는 호출한 쪽에서 다시 던진다. */
  /** 404 뒤 여행 목록 재조회에 실패한(또는 건너뛴) 오류. 화면이 404 원인을 단정하지 않게 한다. */
  const tripListUnverifiedErrors = new WeakSet<object>()

  async function recoverFromWriteError(error: unknown, requestOwner: string) {
    const markUnverified = () => {
      if (tripMayBeGone(error) && typeof error === 'object' && error !== null) tripListUnverifiedErrors.add(error)
    }
    if (ownerId !== requestOwner) {
      markUnverified()
      return
    }
    reportMissingPrecondition(error)
    try {
      if (tripMayBeGone(error)) await refreshTripList()
      else if (isPermissionDenied(error) || needsRefresh(error)) await refreshCurrent()
    } catch {
      // 새로고침 실패는 원래 오류 안내로 충분하다. 다만 404는 원인을 알 수 없다고 표시해 둔다.
      markUnverified()
    }
  }

  /** 쓰기 404 뒤 여행 목록을 다시 불러오지 못했으면 true (여행이 남아 있는지 알 수 없음). */
  function isTripListUnverifiedAfter(error: unknown) {
    return typeof error === 'object' && error !== null && tripListUnverifiedErrors.has(error)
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
        if (!workspaces.value.some(({ trip: item }) => item.id === tripId)) {
          // 지우려던 여행이므로 사라졌다고 따로 알리지 않는다.
          if (lostTrip.value?.id === tripId) clearLostTrip()
          return
        }
      } else if (ownerId === requestOwner && tripId === currentId.value) {
        await recoverFromWriteError(error, requestOwner)
      } else if (ownerId === requestOwner && error instanceof ApiError && (error.status === 412 || isPermissionDenied(error))) {
        await refreshTripList().catch(() => undefined)
      }
      throw error
    }
    await dropTrip(tripId)
  }

  /** 지웠거나 나온 여행을 목록에서 빼고, 보던 여행이었으면 첫 여행을 고른다. */
  async function dropTrip(tripId: string) {
    revision++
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

  /** 멤버 목록에서 센 인원으로 맞춘다. */
  function setMemberCount(tripId: string, memberCount: number) {
    const index = workspaceIndex(tripId)
    if (index < 0 || workspaces.value[index].trip.memberCount === memberCount) return
    revision++
    workspaces.value[index] = { ...workspaces.value[index], trip: { ...workspaces.value[index].trip, memberCount } }
  }

  function updateTripInState(dto: TripDto) {
    revision++
    const index = workspaces.value.findIndex(({ trip: item }) => item.id === dto.id)
    const workspace = index >= 0 ? workspaces.value[index] : null
    if (!workspace) throw new Error('TRIP_NOT_FOUND')
    workspaces.value[index] = { ...workspace, trip: toTrip(dto) }
  }

  /** 장소 쓰기 응답 `ETag`의 trip version을 반영한다. 없으면 여행을 다시 받아 version을 맞춘다. */
  async function applyTripVersion(tripId: string, version: number | null) {
    revision++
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
    revision++
    const isOther = (item: SavedPlace) =>
      item.id !== place.id &&
      (!place.attractionId || item.attractionId !== place.attractionId) &&
      (!place.performanceId || item.performanceId !== place.performanceId)
    const others = current.value.places.filter(isOther)
    current.value.places = [...others, place].sort(comparePlaces)
    current.value.removedPlaces = current.value.removedPlaces.filter(isOther)
  }

  /**
   * 관광지 담기. 서버에는 `attractionId`만 보내고(Idempotency-Key 필수),
   * 예상 비용은 담은 뒤 장소 예산 API로 따로 저장한다.
   */
  function addPlace(attractionId: string, idempotencyKey: string, plannedCost: number | null = null) {
    return addTarget(
      (tripId) => addTripPlaceRequest(tripId, { attractionId }, idempotencyKey),
      plannedCost,
    )
  }

  /** 공연 담기. 예상 비용은 사용자가 확인한 뒤 `setPlaceBudget`으로 따로 저장한다. */
  function addPerformance(performanceId: string, idempotencyKey: string) {
    return addTarget((tripId) =>
      limitRequest(ADD_PERFORMANCE_LIMIT_MS, (signal) =>
        addTripPlaceRequest(tripId, { performanceId }, idempotencyKey, signal),
      ),
    )
  }

  async function addTarget(
    send: (tripId: string) => ReturnType<typeof addTripPlaceRequest>,
    plannedCost: number | null = null,
  ) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    try {
      const added = await send(tripId)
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
      // 앞서 처리된 요청의 저장된 답이면 그 뒤 빠졌거나 바뀌었을 수 있어 다시 읽는다.
      if (added.replayed && currentId.value === tripId) await refreshCurrent().catch(() => undefined)
      else if (currentId.value === tripId) refreshBudgetQuietly()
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

  /** 방문 표시를 켜고 끈다. 방문 예정(`today`보다 뒤)인 장소는 오늘 방문한 것으로 바꾼다. */
  async function toggleVisited(placeId: string, today: string) {
    const place = current.value.places.find((item) => item.id === placeId)
    if (place) await setVisited(place.id, visitStateOf(place.visitedOn, today) === 'visited' ? null : today)
  }

  function workspaceIndex(tripId: string) {
    return workspaces.value.findIndex(({ trip: item }) => item.id === tripId)
  }

  /** 예산 요약을 반영하고, 응답이 더 새 버전이면 trip의 예산·version도 맞춘다. */
  function applyBudgetSummary(tripId: string, summary: BudgetSummaryDto, etagVersion: number | null = null) {
    revision++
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
      if (ownerId === requestOwner) await checkTripAfterNotFound(error)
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
   * `version`에는 사용자가 금액을 보고 고치기 시작한 때의 버전을 준다.
   */
  async function saveBudget(input: BudgetUpdateInput, version = trip.value.version) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    try {
      const { summary, tripVersion } = await updateBudgetRequest(tripId, version, input)
      assertOwner(requestOwner)
      useNotificationStore().scheduleUnreadRefresh()
      applyBudgetSummary(tripId, summary, tripVersion)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  /**
   * 확인한 교통비를 예산에 더한다(`POST /budget/transport-additions`). `version`은 사용자가 전후 금액을 본 예산의 버전이다.
   * 같은 키로 다시 확인하는 요청일 수 있어, 완료한 여행인지는 여기서 막지 않고 서버의 답을 따른다.
   */
  async function addTransportCosts(tripId: string, version: number, items: TransportAdditionItem[], idempotencyKey: string) {
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const { summary, tripVersion, replayed } = await addTransportCostsRequest(tripId, version, items, idempotencyKey)
      assertOwner(requestOwner)
      useNotificationStore().scheduleUnreadRefresh()
      const known = workspaces.value[workspaceIndex(tripId)]?.trip.version ?? 0
      if (summary.version > known) applyBudgetSummary(tripId, summary, tripVersion)
      // 앞서 처리된 요청의 저장된 답이면 지금 예산보다 옛 값일 수 있어 다시 읽는다.
      if (replayed && currentId.value === tripId) await refreshBudget().catch(() => undefined)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
  }

  /**
   * 장소 예상 비용 저장(`PUT /places/{id}/budget`). `null`은 미정이고 0은 무료다.
   * 전후 금액을 확인받았으면 `version`에 그때 본 예산의 버전을 준다.
   */
  async function setPlaceBudget(placeId: string, plannedCost: number | null, version = trip.value.version) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
    const tripId = trip.value.id
    try {
      const updated = await updateTripPlaceBudgetRequest(tripId, place.id, version, plannedCost)
      assertOwner(requestOwner)
      if (currentId.value === tripId) upsertPlace(toSavedPlace(updated.place))
      await applyTripVersion(tripId, updated.tripVersion)
    } catch (error) {
      await recoverFromWriteError(error, requestOwner)
      throw error
    }
    if (currentId.value === tripId) await refreshBudget().catch(() => undefined)
  }

  /* ---------------- 소비 (서버 원장) ---------------- */

  function setExpenses(tripId: string, update: (expenses: Expense[]) => Expense[]) {
    revision++
    const index = workspaceIndex(tripId)
    if (index < 0) return
    const workspace = workspaces.value[index]
    workspaces.value[index] = { ...workspace, expenses: update(workspace.expenses).sort(compareExpenses) }
  }

  function upsertExpense(tripId: string, expense: Expense) {
    setExpenses(tripId, (list) => [...list.filter((item) => item.id !== expense.id), expense])
  }

  /** 현재 여행의 소비 목록을 다시 받는다. */
  async function refreshExpenses() {
    const tripId = currentId.value
    const requestOwner = ownerId
    if (!tripId) throw new Error('TRIP_NOT_SELECTED')
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const state = await fetchExpenses(tripId)
    assertOwner(requestOwner)
    const index = workspaceIndex(tripId)
    if (index >= 0) workspaces.value[index] = { ...workspaces.value[index], ...state }
    if (state.expensesError === 'RESOURCE_NOT_FOUND') await refreshTripList().catch(() => undefined)
    if (state.expensesError) throw new Error(state.expensesError)
    startLocalExpenseMigration(tripId)
  }

  /**
   * 소비 쓰기 실패 뒤 상태를 맞춘다.
   * - 412: 그 소비만 다시 받는다(소비 version은 trip version과 별개).
   * - 404: 소비가 이미 지워졌을 수 있어 목록을 다시 받고, 여행 자체가 없으면 여행 목록을 다시 받는다.
   * - 409 `TRIP_COMPLETED` / 400 `INVALID_TRIP_PLACE`: 여행·장소를 다시 받는다.
   */
  async function recoverFromExpenseError(error: unknown, requestOwner: string, tripId: string, expenseId?: string) {
    if (ownerId !== requestOwner || !(error instanceof ApiError)) return
    reportMissingPrecondition(error)
    try {
      if (error.status === 412 && expenseId) {
        upsertExpense(tripId, validateExpense(await getExpense(tripId, expenseId)))
      } else if (error.status === 404) {
        const state = await fetchExpenses(tripId)
        if (state.expensesError === 'RESOURCE_NOT_FOUND') await refreshTripList()
        else {
          const index = workspaceIndex(tripId)
          if (index >= 0) workspaces.value[index] = { ...workspaces.value[index], ...state }
        }
      } else if (error.code === 'TRIP_COMPLETED' || error.code === 'INVALID_TRIP_PLACE') {
        if (currentId.value === tripId) await refreshCurrent()
      } else if (error.code === 'IDEMPOTENCY_KEY_REUSED') {
        if (currentId.value === tripId) await refreshExpenses()
      }
    } catch {
      // 새로고침 실패는 원래 오류 안내로 충분하다.
    }
  }

  /** 409 `IDEMPOTENCY_RESULT_EXPIRED`: 이미 만들어진 소비를 GET해 결과로 쓴다(POST 재실행 금지). */
  async function expenseFromExpiredResult(tripId: string, error: ApiError): Promise<Expense> {
    const id = error.resourceId ?? error.resourceLocation?.split('/').filter(Boolean).pop() ?? null
    if (!id) throw error
    return validateExpense(await getExpense(tripId, id))
  }

  /**
   * 소비 생성. `idempotencyKey`는 사용자 제출 1건마다 호출자가 만들고, 같은 본문 재시도에만 다시 쓴다.
   * 결과가 불확실한 오류는 같은 키로 자동 재시도한 뒤에도 실패하면 그대로 던진다.
   */
  async function createExpense(input: ExpenseCreateInput, idempotencyKey: string): Promise<Expense> {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    let created: Expense
    try {
      created = validateExpense(await createExpenseRequest(tripId, input, idempotencyKey))
    } catch (error) {
      if (error instanceof ApiError && error.code === 'IDEMPOTENCY_RESULT_EXPIRED') {
        created = await expenseFromExpiredResult(tripId, error)
      } else {
        if (error instanceof ApiError && (error.code === 'IDEMPOTENCY_KEY_REQUIRED' || error.code === 'IDEMPOTENCY_KEY_INVALID')) {
          console.error('Expense create was sent without a valid Idempotency-Key', error)
        }
        await recoverFromExpenseError(error, requestOwner, tripId)
        throw error
      }
    }
    assertOwner(requestOwner)
    useNotificationStore().scheduleUnreadRefresh()
    upsertExpense(tripId, created)
    return created
  }

  /** 소비 수정. 바뀐 필드만 보내고 `If-Match`는 소비 version을 쓴다. */
  async function updateExpense(expenseId: string, input: ExpenseUpdateInput): Promise<Expense> {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    const target = current.value.expenses.find((expense) => expense.id === expenseId)
    if (!target) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
    if (Object.keys(input).length === 0) return target
    try {
      const updated = validateExpense(await updateExpenseRequest(tripId, expenseId, target.version, input))
      assertOwner(requestOwner)
      useNotificationStore().scheduleUnreadRefresh()
      upsertExpense(tripId, updated)
      return updated
    } catch (error) {
      await recoverFromExpenseError(error, requestOwner, tripId, expenseId)
      throw error
    }
  }

  /** 다른 API(영수증 확정 등)가 만든 소비를 원장에 반영한다. 화면을 떠난 사이 세션이 바뀌었으면 아무것도 하지 않는다. */
  function applyExpense(expense: Expense) {
    const valid = validateExpense(expense)
    if (workspaceIndex(valid.tripId) < 0) return
    useNotificationStore().scheduleUnreadRefresh()
    upsertExpense(valid.tripId, valid)
  }

  /** 소비 한 건을 서버에서 다시 받아 반영한다(예: `RECEIPT_ALREADY_CONFIRMED`의 기존 소비). 응답을 못 받은 확정일 수 있어 안 읽은 수도 다시 읽는다. */
  async function loadExpense(tripId: string, expenseId: string): Promise<Expense> {
    const requestOwner = ownerId
    const expense = validateExpense(await getExpense(tripId, expenseId))
    if (ownerId === requestOwner) {
      useNotificationStore().scheduleUnreadRefresh()
      upsertExpense(tripId, expense)
    }
    return expense
  }

  /** 소비 소프트 삭제. 이미 지워진 소비(404)는 삭제 성공과 같게 본다. */
  async function deleteExpense(expenseId: string) {
    if (isTripCompleted(trip.value)) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const tripId = trip.value.id
    const target = current.value.expenses.find((expense) => expense.id === expenseId)
    if (!target) return
    try {
      await deleteExpenseRequest(tripId, expenseId, target.version)
      assertOwner(requestOwner)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && ownerId === requestOwner) {
        await recoverFromExpenseError(error, requestOwner, tripId, expenseId)
        if (!workspaces.value[workspaceIndex(tripId)]?.expenses.some((item) => item.id === expenseId)) return
      } else {
        await recoverFromExpenseError(error, requestOwner, tripId, expenseId)
      }
      throw error
    }
    setExpenses(tripId, (list) => list.filter((item) => item.id !== expenseId))
  }

  /* ---------------- 로컬 소비 → 서버 이전 ---------------- */

  const migratingTrips = new Set<string>()

  function startLocalExpenseMigration(tripId: string) {
    void migrateLocalExpenses(tripId).catch(() => undefined)
  }

  /**
   * 소비 API 연동 전에 이 기기에만 저장된 소비를 서버로 한 건씩 옮긴다.
   * - 각 건은 저장해 둔 Idempotency-Key와 처음 고정한 본문으로만 보내 중복 생성되지 않는다.
   * - 성공(또는 `IDEMPOTENCY_RESULT_EXPIRED`)이면 대기 목록에서 빼고 서버 목록에 넣는다.
   * - 확정 오류(400·409 등)는 `lastError`를 남기고 다음 건으로, 결과가 불확실한 오류는 다음 기회로 미룬다.
   * 소비 목록을 서버에서 정상으로 받은 여행에서만 실행한다.
   */
  async function migrateLocalExpenses(tripId: string, retryFailed = false) {
    const requestOwner = ownerId
    if (!requestOwner || migratingTrips.has(tripId)) return
    const workspaceAt = () => workspaces.value[workspaceIndex(tripId)]
    const initial = workspaceAt()
    if (!initial || initial.expensesError || initial.pendingLocalExpenses.length === 0) return
    migratingTrips.add(tripId)
    try {
      for (const item of [...initial.pendingLocalExpenses]) {
        const workspace = workspaceAt()
        if (ownerId !== requestOwner || !workspace) return
        if (item.lastError && !retryFailed) continue
        let pending: PendingLocalExpense = { ...item, request: item.request ?? localExpenseRequest(item.expense, workspace.places) }
        if (item.lastError) {
          // 확정 오류로 서버에 만들어지지 않은 건: 장소 목록이 바뀌었으면 본문을 다시 만들고 새 키를 쓴다.
          const rebuilt = localExpenseRequest(item.expense, workspace.places)
          if (JSON.stringify(rebuilt) !== JSON.stringify(pending.request)) {
            pending = { ...pending, request: rebuilt, idempotencyKey: newIdempotencyKey() }
          }
        }
        const request = pending.request as ExpenseCreateInput
        replacePending(tripId, pending, item.idempotencyKey)
        saveLocalData() // 키·본문을 먼저 남긴 뒤 보낸다.
        try {
          let created: Expense
          try {
            created = validateExpense(await createExpenseRequest(tripId, request, pending.idempotencyKey))
          } catch (error) {
            if (!(error instanceof ApiError) || error.code !== 'IDEMPOTENCY_RESULT_EXPIRED') throw error
            created = await expenseFromExpiredResult(tripId, error)
          }
          if (ownerId !== requestOwner) return
          useNotificationStore().scheduleUnreadRefresh()
          upsertExpense(tripId, created)
          removePending(tripId, pending.idempotencyKey)
        } catch (error) {
          if (ownerId !== requestOwner) return
          if (isUncertainResult(error) || !(error instanceof ApiError) || error.status === 401 || error.status === 404) {
            // 결과 불확실/서버 미준비: 같은 키로 다음에 다시 보낸다.
            return
          }
          replacePending(tripId, { ...pending, lastError: error.code })
        }
      }
    } finally {
      migratingTrips.delete(tripId)
      saveLocalData()
    }
  }

  function replacePending(tripId: string, next: PendingLocalExpense, previousKey = next.idempotencyKey) {
    const index = workspaceIndex(tripId)
    if (index < 0) return
    const workspace = workspaces.value[index]
    workspaces.value[index] = {
      ...workspace,
      pendingLocalExpenses: workspace.pendingLocalExpenses.map((item) =>
        item.idempotencyKey === previousKey ? next : item,
      ),
    }
  }

  function removePending(tripId: string, key: string) {
    const index = workspaceIndex(tripId)
    if (index < 0) return
    const workspace = workspaces.value[index]
    workspaces.value[index] = {
      ...workspace,
      pendingLocalExpenses: workspace.pendingLocalExpenses.filter((item) => item.idempotencyKey !== key),
    }
  }

  /** 화면의 "다시 시도": 확정 오류로 멈춘 건도 같은 키·같은 본문으로 다시 보낸다. */
  async function retryLocalExpenseMigration() {
    if (currentId.value) await migrateLocalExpenses(currentId.value, true)
  }

  function resetDemo() {
    initializationSequence++
    revision++
    lostTrip.value = null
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
    isTripListUnverifiedAfter,
    lostTrip,
    clearLostTrip,
    checkTripAfterNotFound,
    refreshInBackground,
    dropTrip,
    enterTrip,
    setMemberCount,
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
    reloadRegions,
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
    addPerformance,
    removePlace,
    setVisited,
    toggleVisited,
    refreshBudget,
    saveBudget,
    addTransportCosts,
    setPlaceBudget,
    refreshExpenses,
    createExpense,
    updateExpense,
    deleteExpense,
    retryLocalExpenseMigration,
    applyExpense,
    loadExpense,
    resetDemo,
    forgetLocalData,
  }
})
