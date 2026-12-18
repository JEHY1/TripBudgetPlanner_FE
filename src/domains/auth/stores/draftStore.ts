import { ref } from 'vue'
import { defineStore } from 'pinia'

/** 세션 만료 때 작성 중 내용을 잠시 두는 키. 탭을 닫으면 함께 사라지도록 sessionStorage에만 둔다. */
export const DRAFT_STORAGE_KEY = 'enjoytrip:session-draft:v1'

interface SessionDraft {
  userId: string
  /** 작성하던 화면 주소. 같은 주소로 돌아왔을 때만 복원한다. */
  path: string
  data: unknown
}

function readStored(): SessionDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(DRAFT_STORAGE_KEY) ?? 'null') as SessionDraft | null
    return value && typeof value.userId === 'string' && typeof value.path === 'string' ? value : null
  } catch {
    return null
  }
}

/**
 * 세션 만료로 로그인 화면에 갈 때 작성 중 내용을 보관했다가 같은 사용자가 돌아오면 돌려준다.
 * 비밀번호나 이미지가 섞이지 않게, 화면이 직접 고른 값만 등록(`register`)한 함수로 받는다.
 */
export const useDraftStore = defineStore('sessionDraft', () => {
  const draft = ref<SessionDraft | null>(readStored())
  let source: (() => unknown) | null = null

  function write(next: SessionDraft | null) {
    draft.value = next
    try {
      if (next) sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next))
      else sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      // 저장소를 못 쓰면 새로고침 전까지 메모리에만 남는다.
    }
  }

  /** 지금 화면의 작성 내용을 만드는 함수를 등록한다. 보관할 것이 없으면 null을 돌려주면 된다. */
  function register(snapshot: () => unknown): () => void {
    source = snapshot
    return () => {
      if (source === snapshot) source = null
    }
  }

  /** 세션이 만료된 순간, 화면 상태를 비우기 전에 부른다. */
  function capture(userId: string, path: string) {
    const data = source?.() ?? null
    if (data !== null) write({ userId, path, data })
  }

  /** 같은 주소의 작성 내용을 한 번만 꺼낸다. */
  function take(path: string): unknown {
    if (draft.value?.path !== path) return null
    const { data } = draft.value
    write(null)
    return data
  }

  /** 로그인한 사용자가 정해지면 부른다. 다른 사용자의 작성 내용은 지운다. */
  function keepOnlyFor(userId: string) {
    if (draft.value && draft.value.userId !== userId) write(null)
  }

  function clear() {
    write(null)
  }

  return { draft, register, capture, take, keepOnlyFor, clear }
})
