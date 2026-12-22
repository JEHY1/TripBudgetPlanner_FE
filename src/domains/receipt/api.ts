import { ApiError, apiRequest, apiRequestWithMeta } from '@/shared/api/client'
import { sendWithTransportRetry } from '@/shared/api/idempotency'
import type { Expense, ExpenseCategory } from '@/domains/expense/types'
import type { ActorDto } from '@/domains/trip/api'

export type ReceiptStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'REVIEW_REQUIRED'
  | 'CONFIRMED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'

/** 계약 `ReceiptSummary` (업로드·재시도 202 응답) */
export interface ReceiptSummaryDto {
  id: string
  tripId: string
  status: ReceiptStatus
  uploadedAt: string
  /** 다음 상태 조회까지 기다릴 초 */
  pollAfterSeconds: number
}

/** 계약 `Receipt`. OCR 값은 후보이며 사용자가 확인하기 전에는 소비를 만들지 않는다. */
export interface ReceiptDto {
  id: string
  tripId: string
  expenseId: string | null
  status: ReceiptStatus
  uploadedAt: string
  processedAt: string | null
  confirmedAt: string | null
  imageExpiresAt: string | null
  imageDeletedAt: string | null
  merchantName: string | null
  transactionDate: string | null
  /** ISO 4217. KRW가 아니면 FE가 원화 금액 확인을 안내한다. */
  currency: string | null
  totalAmount: number | null
  ocrErrorCode: string | null
  /** 필드별 신뢰도(0~1). 없으면 생략되거나 null */
  confidence?: Record<string, number> | null
  /** 같은 이미지/비슷한 날짜·금액 후보가 있다는 힌트. 차단하지 않는다. */
  possibleDuplicate: boolean
  /** 올린 사람. 여행 공유 전의 서버에는 없다. */
  uploadedBy?: ActorDto | null
  /** 취소와 사진 삭제를 할 수 있는지. 없으면 지금처럼 할 수 있는 것으로 본다. */
  canDelete?: boolean
}

/** 계약 `ReceiptConfirm`. 사용자가 확인·수정한 값으로 소비 1건을 만든다. */
export interface ReceiptConfirmInput {
  amount: number
  spentOn: string
  category: ExpenseCategory
  tripPlaceId: string | null
  memo?: string | null
  merchantName?: string | null
}

export interface ReceiptUploadResult {
  receipt: ReceiptSummaryDto
  /** `Location` 헤더 (상태 조회 URL) */
  location: string | null
  /** `Retry-After` 초. 없으면 `pollAfterSeconds`를 쓴다. */
  retryAfterSeconds: number | null
}

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024
export const RECEIPT_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

/** 아직 OCR이 끝나지 않아 다시 조회해야 하는 상태 */
export function isReceiptPending(status: ReceiptStatus) {
  return status === 'UPLOADED' || status === 'PROCESSING'
}

/**
 * 업로드 전 검사. 서버와 같은 기준(JPEG/PNG/WebP, 10 MiB)으로 막아 413/415 왕복을 줄인다.
 * 해상도(가로 x 세로 40,000,000화소, 한 변 65,535픽셀 이하)는 여기서 보지 않고 서버가 413 `IMAGE_DIMENSIONS_TOO_LARGE`로 거절한다.
 * HEIC 등은 변환하지 않고 `UNSUPPORTED_MEDIA_TYPE`으로 안내한다. 서버 검사가 최종 기준이다.
 */
export function checkReceiptFile(file: File): ApiError | null {
  if (!(RECEIPT_MEDIA_TYPES as readonly string[]).includes(file.type)) return new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE')
  if (file.size > RECEIPT_MAX_BYTES) return new ApiError(413, 'FILE_TOO_LARGE')
  return null
}

function receiptsPath(tripId: string) {
  return `/trips/${encodeURIComponent(tripId)}/receipts`
}

function receiptPath(tripId: string, receiptId: string) {
  return `${receiptsPath(tripId)}/${encodeURIComponent(receiptId)}`
}

/**
 * 영수증 업로드(202). Idempotency-Key 필수: 같은 파일 bytes 재전송에만 같은 키를 쓴다.
 * 413 `FILE_TOO_LARGE`(용량)·`IMAGE_DIMENSIONS_TOO_LARGE`(해상도), 415 `UNSUPPORTED_MEDIA_TYPE`, 400 `INVALID_IMAGE`는 자동 재시도하지 않는다.
 */
export async function uploadReceipt(tripId: string, file: File, idempotencyKey: string): Promise<ReceiptUploadResult> {
  const invalid = checkReceiptFile(file)
  if (invalid) throw invalid
  const { data, location, retryAfterSeconds } = await sendWithTransportRetry(() => {
    const form = new FormData()
    form.append('file', file, file.name)
    return apiRequestWithMeta<ReceiptSummaryDto>(receiptsPath(tripId), {
      method: 'POST',
      body: form,
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  })
  return { receipt: data, location, retryAfterSeconds }
}

export function getReceipt(tripId: string, receiptId: string): Promise<ReceiptDto> {
  return apiRequest<ReceiptDto>(receiptPath(tripId, receiptId))
}

/** 미확정 영수증 취소(204). 확정된 영수증은 409 `RECEIPT_ALREADY_CONFIRMED` → 이미지 삭제를 쓴다. */
export function cancelReceipt(tripId: string, receiptId: string): Promise<void> {
  return apiRequest<void>(receiptPath(tripId, receiptId), { method: 'DELETE' })
}

/** OCR 재시도(202). `FAILED`만 가능, 그 밖은 409 `RECEIPT_NOT_RETRYABLE`. 재시도 의도마다 새 키 */
export function retryReceipt(tripId: string, receiptId: string, idempotencyKey: string): Promise<ReceiptSummaryDto> {
  return sendWithTransportRetry(() =>
    apiRequest<ReceiptSummaryDto>(`${receiptPath(tripId, receiptId)}/retry`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  )
}

/**
 * 검토 값으로 확정하고 소비 1건 생성(201).
 * 409 `RECEIPT_ALREADY_CONFIRMED`는 `ApiError.expenseId`로 기존 소비를 조회하고 두 번째 소비를 만들지 않는다.
 * 409 `RECEIPT_NOT_READY`는 영수증 상태를 다시 조회한다.
 */
export function confirmReceipt(
  tripId: string,
  receiptId: string,
  input: ReceiptConfirmInput,
  idempotencyKey: string,
): Promise<{ receipt: ReceiptDto; expense: Expense }> {
  return sendWithTransportRetry(() =>
    apiRequest<{ receipt: ReceiptDto; expense: Expense }>(`${receiptPath(tripId, receiptId)}/confirm`, {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  )
}

/**
 * 비공개 이미지(owner 확인 후 스트리밍). 화면에는 `URL.createObjectURL`로만 쓰고 URL을 저장하지 않는다.
 * 원본이 지워졌으면 410 `RECEIPT_IMAGE_EXPIRED` → OCR/소비 요약만 표시한다.
 */
export function getReceiptImage(tripId: string, receiptId: string): Promise<Blob> {
  return apiRequest<Blob>(`${receiptPath(tripId, receiptId)}/image`, { responseType: 'blob' })
}

/** 확정된 소비는 남기고 이미지 원본만 삭제(204, 반복 호출도 204) */
export function deleteReceiptImage(tripId: string, receiptId: string): Promise<void> {
  return apiRequest<void>(`${receiptPath(tripId, receiptId)}/image`, { method: 'DELETE' })
}

/** 계약 `ReceiptPage` (`uploadedAt DESC, id DESC`, opaque cursor) */
export interface ReceiptPageDto {
  items: ReceiptDto[]
  /** 다음 페이지 커서. 마지막이면 null */
  nextCursor: string | null
}

export interface ReceiptListQuery {
  /** 비우면 모든 상태(취소·만료 포함) */
  status?: readonly ReceiptStatus[]
  cursor?: string | null
  /** 1..100, 기본 20 */
  limit?: number
}

/** 사용자가 아직 이어서 처리할 수 있는(확정·취소·만료 전) 상태 */
export const UNSETTLED_RECEIPT_STATUSES: readonly ReceiptStatus[] = ['UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED', 'FAILED']

/** 영수증 목록 한 페이지. `status`는 반복 파라미터로 보내고 `cursor`는 서버 값을 그대로 넘긴다. */
export function listReceipts(tripId: string, query: ReceiptListQuery = {}): Promise<ReceiptPageDto> {
  const params = new URLSearchParams()
  for (const status of query.status ?? []) params.append('status', status)
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.limit !== undefined) params.set('limit', String(Math.min(100, Math.max(1, Math.trunc(query.limit)))))
  const search = params.toString()
  return apiRequest<ReceiptPageDto>(`${receiptsPath(tripId)}${search ? `?${search}` : ''}`)
}

/**
 * 영수증 전체를 `nextCursor`가 null이 될 때까지 이어 받는다.
 * 서버가 같은 커서를 다시 주거나 페이지 수가 비정상적으로 많으면 무한 반복을 막기 위해 멈춘다.
 */
export async function listAllReceipts(
  tripId: string,
  query: Omit<ReceiptListQuery, 'cursor'> = {},
  fetchPage: typeof listReceipts = listReceipts,
): Promise<ReceiptDto[]> {
  const items: ReceiptDto[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  for (let page = 0; page < 1000; page++) {
    const response = await fetchPage(tripId, { ...query, limit: query.limit ?? 100, cursor })
    if (!response || !Array.isArray(response.items) || (response.nextCursor !== null && typeof response.nextCursor !== 'string')) {
      throw new Error('INVALID_API_RESPONSE')
    }
    items.push(...response.items)
    cursor = response.nextCursor
    if (cursor === null) return items
    if (seen.has(cursor)) throw new Error('INVALID_API_RESPONSE')
    seen.add(cursor)
  }
  throw new Error('INVALID_API_RESPONSE')
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * OCR이 끝날 때까지(`UPLOADED`/`PROCESSING`을 벗어날 때까지) 상태를 조회한다.
 * 간격은 서버가 준 `pollAfterSeconds`(또는 `Retry-After`)를 따르고, `signal`로 멈출 수 있다.
 */
export async function pollReceipt(
  tripId: string,
  receiptId: string,
  options: { initialDelaySeconds?: number; maxAttempts?: number; signal?: AbortSignal } = {},
): Promise<ReceiptDto> {
  let delay = Math.max(1, options.initialDelaySeconds ?? 2)
  const maxAttempts = options.maxAttempts ?? 60
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await sleep(delay * 1000)
    if (options.signal?.aborted) throw new ApiError(0, 'POLLING_ABORTED')
    const receipt = await getReceipt(tripId, receiptId)
    if (!isReceiptPending(receipt.status)) return receipt
    delay = Math.min(10, delay + 1)
  }
  throw new ApiError(0, 'RECEIPT_POLLING_TIMEOUT')
}
