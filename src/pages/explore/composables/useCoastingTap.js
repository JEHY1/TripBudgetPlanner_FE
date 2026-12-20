import { onBeforeUnmount, onMounted } from 'vue'

/** 이보다 빠르게 지나가는 목록은 겨누어 누를 수 없으므로, 누름을 목록 멈추기로만 본다(px/초). */
export const MAX_TAP_SPEED = 500
/** 마지막 스크롤 뒤 이만큼 조용하면 멈춘 목록이다. 이때는 브라우저가 click을 보낸다. */
const STILL_MS = 120
/** 속도를 재는 최근 구간 */
const SPEED_WINDOW_MS = 100
/** 이보다 길게 누르거나 멀리 움직이면 누름이 아니다. */
const MAX_PRESS_MS = 500
const MAX_MOVE_PX = 10
/** 손을 뗀 뒤 브라우저의 click을 기다리는 시간. 오면 그대로 두고, 안 오면 대신 누른다. */
export const CLICK_WAIT_MS = 60

/**
 * 관성 스크롤이 남아 있을 때 손가락으로 누르면 Chrome은 스크롤만 멈추고 click을 보내지 않는다.
 * 눈에는 거의 멈춘 목록에서도 버튼이 반응하지 않으므로, 느리게 움직이던 중의 누름은 버튼을 대신 눌러 준다.
 * 마우스, 펜, 키보드, 낭독기와 멈춘 목록의 누름은 브라우저에 맡긴다.
 *
 * @param {import('vue').Ref<HTMLElement | null>} list 버튼이 든 목록. 이 목록을 품은 영역의 스크롤만 본다.
 * @param {string} selector 대신 눌러 줄 버튼
 */
export function useCoastingTap(list, selector) {
  /** @type {Array<{ at: number, top: number }>} */
  let samples = []
  /** @type {{ id: number, button: HTMLElement, x: number, y: number, at: number } | null} */
  let press = null
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer

  /** @param {Event} event */
  function onScroll(event) {
    const area = event.target
    if (!(area instanceof Element) || !list.value || !area.contains(list.value)) return
    const at = performance.now()
    samples = [...samples.filter((item) => at - item.at <= SPEED_WINDOW_MS), { at, top: area.scrollTop }]
  }

  /** 누른 순간의 스크롤 속도(px/초). 멈춰 있으면 0, 방금 움직이기 시작해 잴 수 없으면 Infinity. */
  function speed() {
    const last = samples[samples.length - 1]
    if (!last || performance.now() - last.at > STILL_MS) return 0
    const first = samples[0]
    return last.at > first.at ? (Math.abs(last.top - first.top) / (last.at - first.at)) * 1000 : Infinity
  }

  /** 앞선 누름을 잊는다. 새로 누르거나 다시 스크롤하면 앞의 누름으로 열지 않는다. */
  function forget() {
    clearTimeout(timer)
    press = null
  }

  /** @param {PointerEvent} event */
  function onPointerDown(event) {
    forget()
    if (event.pointerType !== 'touch' || !event.isPrimary || !(event.target instanceof Element)) return
    /** @type {HTMLElement | null} */
    const button = event.target.closest(selector)
    if (!button || !list.value?.contains(button)) return
    const now = speed()
    if (now === 0 || now > MAX_TAP_SPEED) return
    press = { id: event.pointerId, button, x: event.clientX, y: event.clientY, at: performance.now() }
  }

  /** @param {PointerEvent} event */
  function onPointerUp(event) {
    const held = press
    press = null
    if (!held || held.id !== event.pointerId) return
    if (performance.now() - held.at > MAX_PRESS_MS) return
    if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > MAX_MOVE_PX) return
    timer = setTimeout(() => {
      if (!held.button.isConnected) return
      held.button.focus({ preventScroll: true })
      held.button.click()
    }, CLICK_WAIT_MS)
  }

  const passive = { capture: true, passive: true }
  onMounted(() => {
    document.addEventListener('scroll', onScroll, passive)
    document.addEventListener('pointerdown', onPointerDown, passive)
    document.addEventListener('pointerup', onPointerUp, passive)
    document.addEventListener('pointercancel', forget, passive)
    document.addEventListener('click', forget, passive)
  })
  onBeforeUnmount(() => {
    forget()
    document.removeEventListener('scroll', onScroll, passive)
    document.removeEventListener('pointerdown', onPointerDown, passive)
    document.removeEventListener('pointerup', onPointerUp, passive)
    document.removeEventListener('pointercancel', forget, passive)
    document.removeEventListener('click', forget, passive)
  })
}
