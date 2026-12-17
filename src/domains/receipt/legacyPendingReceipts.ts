/**
 * 영수증 목록 API(`GET /trips/{tripId}/receipts`)가 생기기 전에는 확정 전 영수증 ID를
 * `enjoytrip:pending-receipts:v1:{userId}` 키로 이 기기에 남겼다. 이제 서버 목록이 기준이라
 * 남은 키는 읽지 않고 지운다(이미지·OCR 값·토큰은 원래 저장하지 않았고 ID만 있었다).
 */
export const LEGACY_PENDING_RECEIPTS_PREFIX = 'enjoytrip:pending-receipts:v1:'

/** 남은 로컬 영수증 ID 키를 모두 지우고 지운 개수를 돌려준다. 저장소를 쓸 수 없으면 0. */
export function clearLegacyPendingReceipts(storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | null = safeLocalStorage()): number {
  if (!storage) return 0
  try {
    const keys: string[] = []
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (key?.startsWith(LEGACY_PENDING_RECEIPTS_PREFIX)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
    return keys.length
  } catch {
    return 0
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
