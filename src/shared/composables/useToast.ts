import { ref } from 'vue'

const message = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

/** 화면 하단 토스트 (앱 전역 단일 인스턴스) */
export function useToast() {
  function show(text: string, duration = 2200) {
    message.value = text
    clearTimeout(timer)
    timer = setTimeout(() => (message.value = null), duration)
  }
  return { message, show }
}
