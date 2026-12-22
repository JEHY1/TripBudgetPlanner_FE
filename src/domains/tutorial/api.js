import { apiRequest } from '@/shared/api/client'

/**
 * 튜토리얼을 끝까지 봤거나 건너뛰었다고 남긴다(204). 여러 번 불러도 같다.
 * @param {AbortSignal} signal 끊으면 토큰 갱신 뒤에도 다시 보내지 않는다
 * @returns {Promise<void>}
 */
export function completeTutorial(signal) {
  return apiRequest('/users/me/tutorial-completion', { method: 'PUT', signal })
}
