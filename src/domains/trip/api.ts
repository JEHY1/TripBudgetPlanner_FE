import { apiRequest, apiRequestWithMeta } from '@/shared/api/client'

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
  /** 여행 공유 전의 서버에는 아래 셋이 없다. `myRole`이 없으면 만든 사람으로 본다. */
  myRole?: TripRole
  owner?: TripPersonDto | null
  memberCount?: number
}

/** `OWNER`는 여행을 만든 사람(한 명), `EDITOR`는 초대받아 참여한 사람 */
export type TripRole = 'OWNER' | 'EDITOR'

export interface TripPersonDto {
  userId: string
  nickname: string
  /** 같은 닉네임을 구분하는 가려진 아이디(예: `mi***`) */
  loginIdMasked: string
}

/** 지출을 기록하거나 영수증을 올린 사람. `WITHDRAWN`과 `UNKNOWN`이면 나머지는 null이다. */
export interface ActorDto {
  state: 'USER' | 'WITHDRAWN' | 'UNKNOWN'
  userId: string | null
  nickname: string | null
  loginIdMasked: string | null
}

export interface TripPlaceDto {
  id: string
  attractionId: string | null
  /** 공연 기능 전의 서버와 저장된 멱등 응답에는 없다 */
  performanceId?: string | null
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
  externalContentId: string
  name: string
  /** TourAPI 개요. 없으면 null (자리표시 문구를 넣지 않음) */
  description: string | null
  regionId: string
  typeId: string | null
  address: string | null
  imageUrl: string | null
}

/** 계약 `AttractionPage` */
export interface AttractionPageDto {
  items: AttractionDto[]
  /** 조건에 맞는 전체 수 */
  totalElements: number
  totalPages: number
}

/** 장소 쓰기 결과. `tripVersion`은 응답 `ETag`의 trip version(없으면 null) */
export interface TripPlaceWriteResult<T> {
  place: T
  tripVersion: number | null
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
  /** 없으면 보내지 않는다. 서버는 저장된 지역을 그대로 둔다. */
  regionId?: string | null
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

export function versionHeaders(version: number): HeadersInit {
  if (!Number.isSafeInteger(version) || version < 0) throw new Error('INVALID_TRIP_VERSION')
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

/** 여행 소프트 삭제(D1). `If-Match`는 trip version, 성공은 204 */
export function deleteTrip(trip: Pick<TripDto, 'id' | 'version'>): Promise<void> {
  return apiRequest(`/trips/${encodeURIComponent(trip.id)}`, {
    method: 'DELETE',
    headers: versionHeaders(trip.version),
  })
}

/** 완료 처리. 계약상 `If-Match`를 받지 않는다. */
export async function completeTrip(tripId: string): Promise<TripDto> {
  const updated = await apiRequest<TripDto | undefined>(`/trips/${encodeURIComponent(tripId)}/complete`, {
    method: 'POST',
  })
  return updated ?? getTrip(tripId)
}

/** 재개. 계약상 `If-Match`를 받지 않는다. */
export async function reopenTrip(tripId: string): Promise<TripDto> {
  const updated = await apiRequest<TripDto | undefined>(`/trips/${encodeURIComponent(tripId)}/reopen`, {
    method: 'POST',
  })
  return updated ?? getTrip(tripId)
}

/** 활성 장소 목록 (`sortOrder ASC, id ASC`, 페이지네이션 없음) */
export async function listTripPlaces(tripId: string): Promise<TripPlaceDto[]> {
  const response = await apiRequest<TripPlaceDto[]>(`/trips/${encodeURIComponent(tripId)}/places`)
  if (!Array.isArray(response)) throw new Error('INVALID_API_RESPONSE')
  return response
}

function placePath(tripId: string, placeId: string) {
  return `/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}`
}

/** 담을 것 하나. 관광지와 공연은 번호 체계가 달라 둘 중 하나만 보낸다. */
export type TripPlaceTarget = { attractionId: string } | { performanceId: string }

/**
 * 장소 담기. 이미 담긴/빠진 장소는 200으로 돌아온다. `replayed`면 앞서 보낸 요청의 저장된 답이라
 * 그 뒤 바뀐 내용은 들어 있지 않다.
 */
export async function addTripPlace(
  tripId: string,
  target: TripPlaceTarget,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<TripPlaceWriteResult<TripPlaceDto> & { replayed: boolean }> {
  const { data, version, replayed } = await apiRequestWithMeta<TripPlaceDto>(
    `/trips/${encodeURIComponent(tripId)}/places`,
    {
      method: 'POST',
      body: target,
      headers: { 'Idempotency-Key': idempotencyKey },
      signal,
    },
  )
  return { place: data, tripVersion: version, replayed }
}

export async function updateTripPlace(
  tripId: string,
  placeId: string,
  tripVersion: number,
  input: { visitedOn: string | null },
): Promise<TripPlaceWriteResult<TripPlaceDto>> {
  const { data, version } = await apiRequestWithMeta<TripPlaceDto>(placePath(tripId, placeId), {
    method: 'PATCH',
    body: input,
    headers: versionHeaders(tripVersion),
  })
  return { place: data, tripVersion: version }
}

/** 장소 예상 비용 저장. `plannedCost: null`은 미정 */
export async function updateTripPlaceBudget(
  tripId: string,
  placeId: string,
  tripVersion: number,
  plannedCost: number | null,
): Promise<TripPlaceWriteResult<TripPlaceDto>> {
  const { data, version } = await apiRequestWithMeta<TripPlaceDto>(`${placePath(tripId, placeId)}/budget`, {
    method: 'PUT',
    body: { plannedCost },
    headers: versionHeaders(tripVersion),
  })
  return { place: data, tripVersion: version }
}

/**
 * 장소 소프트 삭제(204). `If-Match`(trip version)는 필수다:
 * 누락 428 `PRECONDITION_REQUIRED`, 형식 오류 400 `INVALID_IF_MATCH`, 버전 불일치 412 `VERSION_CONFLICT`.
 * 이미 빠진 장소에 다시 보내도 204와 현재 trip `ETag`를 돌려준다.
 */
export async function removeTripPlace(
  tripId: string,
  placeId: string,
  tripVersion: number,
): Promise<{ tripVersion: number | null }> {
  const { version } = await apiRequestWithMeta<void>(placePath(tripId, placeId), {
    method: 'DELETE',
    headers: versionHeaders(tripVersion),
  })
  return { tripVersion: version }
}

/** 관광지 목록 한 페이지(`name ASC, id ASC`). 한 번에 100곳까지 준다. */
export async function searchAttractions(input: {
  regionId: string
  typeId?: string
  keyword?: string
  /** 0부터 */
  page?: number
}): Promise<AttractionPageDto> {
  const query = new URLSearchParams({ regionId: input.regionId, page: String(input.page ?? 0), size: '100' })
  if (input.typeId) query.set('typeId', input.typeId)
  if (input.keyword) query.set('keyword', input.keyword)
  const response = await apiRequest<AttractionPageDto>(`/attractions?${query.toString()}`)
  if (
    !response ||
    !Array.isArray(response.items) ||
    !Number.isSafeInteger(response.totalElements) ||
    !Number.isSafeInteger(response.totalPages)
  ) {
    throw new Error('INVALID_API_RESPONSE')
  }
  return response
}

/** 관광지 API는 인증 필수(D2): Bearer와 401 refresh 흐름을 그대로 쓴다. */
export function getAttraction(attractionId: string): Promise<AttractionDto> {
  return apiRequest(`/attractions/${encodeURIComponent(attractionId)}`)
}

export async function getAttractionTypes(): Promise<AttractionTypeDto[]> {
  return itemsOf(
    await apiRequest<AttractionTypeDto[] | PageResponse<AttractionTypeDto>>('/attraction-types', {
      authenticated: false,
    }),
  )
}
