import { apiRequest } from '@/shared/api/client'

export type TripApiStatus = 'PLANNING' | 'ONGOING' | 'COMPLETED'

export interface RegionDto {
  id: string
  code: string
  name: string
  parentId: string | null
}

export interface TripDto {
  id: string
  name: string
  regionId: string | null
  startDate: string
  endDate: string
  budget: number | null
  initialBudget: number | null
  status: TripApiStatus
  completedAt: string | null
  version: number
  heroImage?: string | null
}

export interface TripPlaceDto {
  id: string
  attractionId: string | null
  name: string
  address: string | null
  imageUrl: string | null
  plannedCost: number | null
  visitedOn: string | null
  sortOrder: number
  removedAt: string | null
}

export interface AttractionDto {
  id: string
  regionId: string
  typeId?: string | null
  type?: string | null
  name: string
  description?: string | null
  imageUrl: string | null
  address: string | null
}

export interface AttractionTypeDto {
  id: string
  code: string
  name: string
}

interface PageResponse<T> {
  items: T[]
  totalPages?: number
}

export interface TripInput {
  name: string
  regionId: string | null
  startDate: string
  endDate: string
  budget: number | null
}

export interface TripUpdateInput {
  name: string
  regionId: string | null
  startDate: string
  endDate: string
}

function itemsOf<T>(response: T[] | PageResponse<T>): T[] {
  if (Array.isArray(response)) return response
  if (response && Array.isArray(response.items)) return response.items
  throw new Error('INVALID_API_RESPONSE')
}

async function allItems<T>(
  loadPage: (page: number) => Promise<T[] | PageResponse<T>>,
): Promise<T[]> {
  const items: T[] = []
  for (let page = 0; ; page++) {
    const response = await loadPage(page)
    if (Array.isArray(response)) return [...items, ...response]
    items.push(...response.items)
    if (!Number.isInteger(response.totalPages) || page + 1 >= response.totalPages!) return items
  }
}

function versionHeaders(version: number): HeadersInit {
  return { 'If-Match': `"${version}"` }
}

export async function getRegions(): Promise<RegionDto[]> {
  return itemsOf(await apiRequest<RegionDto[] | PageResponse<RegionDto>>('/regions', { authenticated: false }))
}

export async function listTrips(): Promise<TripDto[]> {
  return allItems((page) =>
    apiRequest<TripDto[] | PageResponse<TripDto>>(`/trips?page=${page}&size=100`),
  )
}

export function getTrip(tripId: string): Promise<TripDto> {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}`)
}

export function createTrip(input: TripInput, idempotencyKey: string): Promise<TripDto> {
  return apiRequest('/trips', {
    method: 'POST',
    body: input,
    headers: { 'Idempotency-Key': idempotencyKey },
  })
}

export async function updateTrip(trip: TripDto, input: TripUpdateInput): Promise<TripDto> {
  const updated = await apiRequest<TripDto | undefined>(`/trips/${encodeURIComponent(trip.id)}`, {
    method: 'PATCH',
    body: input,
    headers: versionHeaders(trip.version),
  })
  return updated ?? getTrip(trip.id)
}

export async function completeTrip(trip: TripDto): Promise<TripDto> {
  const updated = await apiRequest<TripDto | undefined>(`/trips/${encodeURIComponent(trip.id)}/complete`, {
    method: 'POST',
    headers: versionHeaders(trip.version),
  })
  return updated ?? getTrip(trip.id)
}

export async function reopenTrip(trip: TripDto): Promise<TripDto> {
  const updated = await apiRequest<TripDto | undefined>(`/trips/${encodeURIComponent(trip.id)}/reopen`, {
    method: 'POST',
    headers: versionHeaders(trip.version),
  })
  return updated ?? getTrip(trip.id)
}

export async function listTripPlaces(tripId: string): Promise<TripPlaceDto[]> {
  return allItems((page) =>
    apiRequest<TripPlaceDto[] | PageResponse<TripPlaceDto>>(
      `/trips/${encodeURIComponent(tripId)}/places?page=${page}&size=100`,
    ),
  )
}

export function addTripPlace(
  tripId: string,
  input: { attractionId: string; plannedCost: number | null; visitedOn: string | null },
): Promise<TripPlaceDto> {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/places`, {
    method: 'POST',
    body: input,
  })
}

export function updateTripPlace(
  tripId: string,
  placeId: string,
  input: { visitedOn: string | null },
): Promise<TripPlaceDto> {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}`, {
    method: 'PATCH',
    body: input,
  })
}

export function removeTripPlace(tripId: string, placeId: string): Promise<void> {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}`, {
    method: 'DELETE',
  })
}

export async function searchAttractions(input: {
  regionId: string
  typeId?: string
  keyword?: string
}): Promise<AttractionDto[]> {
  const query = new URLSearchParams({ regionId: input.regionId, page: '0', size: '100' })
  if (input.typeId) query.set('typeId', input.typeId)
  if (input.keyword) query.set('keyword', input.keyword)
  return itemsOf(
    await apiRequest<AttractionDto[] | PageResponse<AttractionDto>>(`/attractions?${query.toString()}`, {
      authenticated: false,
    }),
  )
}

export function getAttraction(attractionId: string): Promise<AttractionDto> {
  return apiRequest(`/attractions/${encodeURIComponent(attractionId)}`, { authenticated: false })
}

export async function getAttractionTypes(): Promise<AttractionTypeDto[]> {
  return itemsOf(
    await apiRequest<AttractionTypeDto[] | PageResponse<AttractionTypeDto>>('/attraction-types', {
      authenticated: false,
    }),
  )
}
