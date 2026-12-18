import { nextTick, ref } from 'vue'

/**
 * 저장 오류와 문제 항목. 오류 문구는 하단 버튼 바로 위에 두고,
 * 문제 항목(`data-field="이름"`)으로 스크롤과 포커스를 옮긴다.
 */
export function useFieldError<Field extends string>() {
  const message = ref<string | null>(null)
  const field = ref<string | null>(null)

  function set(text: string, target: Field | null = null) {
    message.value = text
    field.value = target
  }

  function clear() {
    message.value = null
    field.value = null
  }

  /** 문제 항목을 고치면 안내를 지운다. 다른 항목의 안내는 남긴다. */
  function resolve(target: Field) {
    if (field.value === target) clear()
  }

  /** 화면이 갱신된 뒤 문제 항목으로 옮긴다. 항목을 특정할 수 없으면 그대로 둔다. */
  async function reveal(root: HTMLElement | null) {
    await nextTick()
    const target = field.value ? root?.querySelector<HTMLElement>(`[data-field="${field.value}"]`) : null
    if (!target) return
    target.scrollIntoView({ block: 'start' })
    const focusable = target.matches('input, button') ? target : target.querySelector<HTMLElement>('input, button')
    focusable?.focus({ preventScroll: true })
  }

  return { message, field, set, clear, resolve, reveal }
}
