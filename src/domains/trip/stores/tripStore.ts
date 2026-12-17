import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/shared/api/client'
import type { SavedPlace } from '@/domains/place/types'
import type { CommonCostKey, Expense } from '@/domains/expense/types'
import {
  addTripPlace as addTripPlaceRequest,
  completeTrip as completeTripRequest,
  createTrip as createTripRequest,
  getRegions,
  getAttractionTypes,
  getTrip,
  listTripPlaces,
  listTrips,
  removeTripPlace as removeTripPlaceRequest,
  reopenTrip as reopenTripRequest,
  updateTrip as updateTripRequest,
  updateTripPlace as updateTripPlaceRequest,
  type RegionDto,
  type AttractionTypeDto,
  type TripDto,
  type TripInput,
  type TripUpdateInput,
} from '../api'
import type { Trip } from '../types'

export interface TripWorkspace {
  trip: Trip
  places: SavedPlace[]
  removedPlaces: SavedPlace[]
  expenses: Expense[]
  commonPlans: Record<CommonCostKey, number>
}

interface LocalTripData {
  currentId: string
  extras: Record<string, Pick<TripWorkspace, 'expenses' | 'commonPlans' | 'removedPlaces'>>
}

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
    completed: false,
    heroImage: null,
  },
  places: [],
  removedPlaces: [],
  expenses: [],
  commonPlans: { lodging: 0, transport: 0, etc: 0 },
}

const LOCAL_KEY_PREFIX = 'enjoytrip:trip-data:v1:'

function localKey(userId: string) {
  return `${LOCAL_KEY_PREFIX}${encodeURIComponent(userId)}`
}

function readLocalData(userId: string): LocalTripData | null {
  try {
    const raw = localStorage.getItem(localKey(userId))
    return raw ? (JSON.parse(raw) as LocalTripData) : null
  } catch {
    return null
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
      completed: dto.status === 'COMPLETED',
      heroImage: dto.heroImage ?? null,
    }
  }

  function toSavedPlace(dto: Awaited<ReturnType<typeof listTripPlaces>>[number]): SavedPlace {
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
      plannedCost: dto.plannedCost ?? 0,
      visitedOn: dto.visitedOn,
    }
  }

  function saveLocalData() {
    if (!initialized.value || !ownerId) return
    const extras = Object.fromEntries(
      workspaces.value.map(({ trip: workspaceTrip, expenses, commonPlans, removedPlaces }) => [
        workspaceTrip.id,
        { expenses, commonPlans, removedPlaces },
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

  async function loadCurrentWorkspace(id: string) {
    const [tripDto, placeDtos] = await Promise.all([getTrip(id), listTripPlaces(id)])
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
    return {
      trip: toTrip(tripDto),
      places: activeDtos.map(toSavedPlace),
      removedPlaces: [...removedPlaces.values()],
    }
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
      heroImage: item.heroImage,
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
            commonPlans: extra?.commonPlans ?? { lodging: 0, transport: 0, etc: 0 },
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
          loadError.value = error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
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
        regionsError.value = error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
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
        error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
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
        loadError.value = error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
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
      commonPlans: { lodging: 0, transport: 0, etc: 0 },
    }
    workspaces.value = [workspace, ...workspaces.value.filter(({ trip: item }) => item.id !== created.id)]
    currentId.value = created.id
    return created.id
  }

  async function updateTrip(input: TripUpdateInput) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const updated = await updateTripRequest(toTripDto(trip.value), input)
      assertOwner(requestOwner)
      updateTripInState(updated)
    } catch (error) {
      if (ownerId === requestOwner && error instanceof ApiError && error.status === 412) await refreshCurrent()
      throw error
    }
  }

  function updateTripInState(dto: TripDto) {
    const index = workspaces.value.findIndex(({ trip: item }) => item.id === dto.id)
    const workspace = index >= 0 ? workspaces.value[index] : null
    if (!workspace) throw new Error('TRIP_NOT_FOUND')
    workspaces.value[index] = { ...workspace, trip: toTrip(dto) }
  }

  async function setTripCompleted(complete: boolean) {
    if (complete && trip.value.status !== 'ONGOING') throw new ApiError(409, 'TRIP_NOT_STARTED')
    if (!complete && !trip.value.completed) throw new ApiError(409, 'TRIP_NOT_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    try {
      const currentTripDto = toTripDto(trip.value)
      const result = complete
        ? await completeTripRequest(currentTripDto)
        : await reopenTripRequest(currentTripDto)
      assertOwner(requestOwner)
      updateTripInState(result)
    } catch (error) {
      if (ownerId === requestOwner && error instanceof ApiError && error.status === 412) await refreshCurrent()
      throw error
    }
  }

  async function addPlace(attractionId: string, plannedCost = 0) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const dto = await addTripPlaceRequest(trip.value.id, {
      attractionId,
      plannedCost: plannedCost > 0 ? plannedCost : null,
      visitedOn: null,
    })
    assertOwner(requestOwner)
    const place = toSavedPlace(dto)
    const existing = current.value.places.findIndex(
      (item) => item.id === place.id || item.attractionId === place.attractionId,
    )
    if (existing >= 0) {
      current.value.places[existing] = place
    } else {
      current.value.places.push(place)
    }
    current.value.removedPlaces = current.value.removedPlaces.filter(
      (item) => item.id !== place.id && item.attractionId !== place.attractionId,
    )
    return place
  }

  async function removePlace(placeId: string) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) return
    try {
      await removeTripPlaceRequest(trip.value.id, place.id)
      assertOwner(requestOwner)
      current.value.places = current.value.places.filter((item) => item.id !== placeId)
      current.value.removedPlaces.push(place)
    } catch (error) {
      if (
        ownerId === requestOwner &&
        error instanceof ApiError &&
        (error.status === 409 || error.status === 412)
      ) {
        await refreshCurrent()
      }
      throw error
    }
  }

  async function setVisited(placeId: string, date: string | null) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
    const requestOwner = ownerId
    if (!requestOwner) throw new Error('AUTHENTICATED_USER_REQUIRED')
    const place = current.value.places.find((item) => item.id === placeId)
    if (!place) throw new ApiError(404, 'TRIP_PLACE_NOT_FOUND')
    if (date && (date < trip.value.startDate || date > trip.value.endDate)) {
      throw new ApiError(400, 'VISIT_DATE_OUTSIDE_TRIP')
    }
    try {
      const updated = await updateTripPlaceRequest(trip.value.id, place.id, { visitedOn: date })
      assertOwner(requestOwner)
      const index = current.value.places.findIndex((item) => item.id === placeId)
      if (index >= 0) current.value.places[index] = toSavedPlace(updated)
    } catch (error) {
      if (
        ownerId === requestOwner &&
        error instanceof ApiError &&
        (error.status === 409 || error.status === 412)
      ) {
        await refreshCurrent()
      }
      throw error
    }
  }

  async function toggleVisited(attractionId: string, date: string) {
    const place = current.value.places.find(
      (item) => item.id === attractionId || item.attractionId === attractionId,
    )
    if (place) await setVisited(place.id, place.visitedOn ? null : date)
  }

  function saveExpense(input: Omit<Expense, 'id' | 'createdAt'> & { id?: string }) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
    const list = current.value.expenses
    if (input.id) {
      const target = list.find((expense) => expense.id === input.id)
      if (target) Object.assign(target, input)
      return input.id
    }
    const id = `e-${Date.now()}`
    list.push({ ...input, id, createdAt: Date.now() })
    return id
  }

  function deleteExpense(id: string) {
    if (trip.value.completed) throw new ApiError(409, 'TRIP_COMPLETED')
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
    updateTrip,
    setTripCompleted,
    addPlace,
    removePlace,
    setVisited,
    toggleVisited,
    saveExpense,
    deleteExpense,
    resetDemo,
  }
})
