/**
 * 확정 전 영수증 ID를 사용자·여행별로 이 기기에 보관한다.
 * 계약에 영수증 목록 API가 없어, 앱을 나갔다 와도 검토를 이어갈 수 있게 ID만 저장한다
 * (이미지·OCR 값·토큰은 저장하지 않음). 확정·취소·만료되면 지운다. 서버 보관은 업로드 후 7일.
 */
const KEY_PREFIX = 'enjoytrip:pending-receipts:v1:'

type PendingMap = Record<string, string[]>

function storageKey(userId: string) {
  return `${KEY_PREFIX}${encodeURIComponent(userId)}`
}

function read(userId: string): PendingMap {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return parsed && typeof parsed === 'object' ? (parsed as PendingMap) : {}
  } catch {
    return {}
  }
}

function write(userId: string, map: PendingMap) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(map))
  } catch {
    // 저장 실패해도 현재 화면 흐름은 계속된다.
  }
}

export function pendingReceiptIds(userId: string, tripId: string): string[] {
  const ids = read(userId)[tripId]
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
}

export function addPendingReceipt(userId: string, tripId: string, receiptId: string) {
  const map = read(userId)
  const ids = new Set(map[tripId] ?? [])
  ids.add(receiptId)
  map[tripId] = [...ids]
  write(userId, map)
}

export function removePendingReceipt(userId: string, tripId: string, receiptId: string) {
  const map = read(userId)
  map[tripId] = (map[tripId] ?? []).filter((id) => id !== receiptId)
  if (map[tripId].length === 0) delete map[tripId]
  write(userId, map)
}
