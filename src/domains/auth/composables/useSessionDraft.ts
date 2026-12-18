import { onScopeDispose } from 'vue'
import { useRoute } from 'vue-router'
import { useToast } from '@/shared/composables/useToast'
import { useDraftStore } from '../stores/draftStore'

/**
 * 세션이 만료돼도 작성 중 내용을 잃지 않게 한다. `setup`에서 부른다.
 * `snapshot`에는 JSON으로 남겨도 되는 입력값만 담는다(비밀번호·이미지 금지).
 * 돌려주는 `restore`는 같은 사용자가 같은 주소로 돌아왔을 때만 `apply`를 부른다.
 */
export function useSessionDraft<T>(snapshot: () => T | null) {
  const path = useRoute().fullPath
  const drafts = useDraftStore()
  const toast = useToast()
  onScopeDispose(drafts.register(snapshot))

  function restore(apply: (draft: T) => void) {
    const draft = drafts.take(path) as T | null
    if (draft === null) return
    apply(draft)
    toast.show('작성하던 내용을 불러왔어요.')
  }

  return { restore }
}
