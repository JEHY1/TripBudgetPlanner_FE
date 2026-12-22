import { ApiError } from '@/shared/api/client'

/** 예산 쓰기 오류를 `code` 기준으로 안내 문구로 바꾼다. `detail`은 쓰지 않는다. */
export function budgetErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '예산을 저장하지 못했어요. 다시 시도해 주세요.'
  switch (error.code) {
    case 'VERSION_CONFLICT':
      return '다른 곳에서 여행이 바뀌었어요. 최신 내용을 불러왔으니 확인 후 다시 저장해 주세요.'
    case 'TRIP_COMPLETED':
      return '완료한 여행의 예산은 바꿀 수 없어요. 여행을 다시 시작해야 바꿀 수 있어요.'
    case 'INVALID_BUDGET':
    case 'VALIDATION_ERROR':
      return '금액을 다시 확인해 주세요.'
    case 'RESOURCE_NOT_FOUND':
      return '여행이나 장소를 찾을 수 없어요. 목록을 새로 불러왔어요.'
    case 'NETWORK_ERROR':
      return '네트워크 연결을 확인하고 다시 시도해 주세요.'
    case 'PRECONDITION_REQUIRED':
    case 'INVALID_IF_MATCH':
      console.error('Budget write was sent without a valid If-Match header', error)
      return '저장하지 못했어요. 화면을 새로 고친 뒤 다시 시도해 주세요.'
    default:
      if (error.status === 412) return '다른 곳에서 여행이 바뀌었어요. 최신 내용을 확인 후 다시 저장해 주세요.'
      return '예산을 저장하지 못했어요. 다시 시도해 주세요.'
  }
}

/** 상태를 새로 불러왔거나 입력과 무관한 오류라 편집 시트를 닫는 게 맞는 경우 */
export function shouldCloseEditor(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 412 || error.status === 404 || error.code === 'TRIP_COMPLETED')
}
