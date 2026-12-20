import { onBeforeUnmount, onMounted, ref } from 'vue'

/** 이보다 많이 가려지면 화면 키보드가 올라온 것으로 본다(주소창이 접히는 정도는 무시). */
const KEYBOARD_MIN_PX = 100
/** 이보다 낮으면 고정 영역을 줄여 대화를 더 보여 준다. */
const COMPACT_HEIGHT_PX = 420

/**
 * 화면 키보드는 레이아웃 높이를 줄이지 않고 화면 아래를 덮는다(iOS, Android 기본값).
 * 실제로 보이는 영역에 화면을 맞추는 스타일과, 보이는 높이가 낮은지를 돌려준다.
 */
export function useKeyboardViewport() {
  const style = ref(/** @type {Record<string, string>} */ ({}))
  const compact = ref(false)

  function update() {
    const viewport = window.visualViewport
    if (!viewport) return
    const covered = document.documentElement.clientHeight - viewport.height
    // 손가락으로 확대한 상태는 키보드가 아니다. 넓은 화면은 휴대폰 틀 안에 그리므로 맞추지 않는다.
    const keyboard = covered > KEYBOARD_MIN_PX && Math.abs(viewport.scale - 1) < 0.05 && window.innerWidth < 768
    style.value = keyboard
      ? { top: `${viewport.pageTop}px`, bottom: 'auto', height: `${viewport.height}px` }
      : {}
    compact.value = viewport.height < COMPACT_HEIGHT_PX
  }

  onMounted(() => {
    update()
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)
  })
  onBeforeUnmount(() => {
    window.visualViewport?.removeEventListener('resize', update)
    window.visualViewport?.removeEventListener('scroll', update)
  })

  return { style, compact }
}
