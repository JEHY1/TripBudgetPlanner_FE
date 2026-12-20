// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'
import { CLICK_WAIT_MS, useCoastingTap } from './useCoastingTap'

let now = 0
let area
let button
let clicks
let app

/** 스크롤 영역 안의 목록과 담기 버튼을 그린다. */
function mount() {
  area = document.createElement('div')
  document.body.append(area)
  app = createApp({
    setup() {
      const list = ref(null)
      useCoastingTap(list, '.add')
      return () => h('div', { ref: list }, [h('button', { class: 'add', onClick: () => clicks++ }, '담기')])
    },
  })
  app.mount(area)
  button = area.querySelector('.add')
}

/** 스크롤 영역을 top까지 옮기고 scroll 이벤트를 보낸다. */
function scrollTo(top, at) {
  now = at
  area.scrollTop = top
  area.dispatchEvent(new Event('scroll'))
}

/** 손가락(또는 다른 입력)으로 버튼을 눌렀다 뗀다. 브라우저의 click은 보내지 않는다. */
function press(at, { pointerType = 'touch', move = 0 } = {}) {
  const event = (type, x) => Object.assign(new Event(type, { bubbles: true }), { pointerType, isPrimary: true, pointerId: 1, clientX: x, clientY: 10 })
  now = at
  button.dispatchEvent(event('pointerdown', 10))
  now = at + 60
  button.dispatchEvent(event('pointerup', 10 + move))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  clicks = 0
  mount()
})
afterEach(() => {
  app.unmount()
  area.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** 초당 speed px로 움직이던 목록 */
function coast(speed) {
  for (let i = 0; i <= 6; i++) scrollTo((speed * i * 16) / 1000, i * 16)
}

describe('관성 스크롤 중의 누름', () => {
  it('느리게 멈춰 가는 목록에서 누르면 브라우저가 click을 보내지 않아도 한 번 연다', () => {
    coast(200)
    press(100)
    vi.advanceTimersByTime(CLICK_WAIT_MS)
    expect(clicks).toBe(1)
    expect(document.activeElement).toBe(button)
  })

  it('브라우저가 click을 보내면 대신 누르지 않는다', () => {
    coast(200)
    press(100)
    button.click()
    vi.advanceTimersByTime(CLICK_WAIT_MS)
    expect(clicks).toBe(1)
  })

  it('빠르게 지나가는 중의 누름은 목록 멈추기로만 본다', () => {
    coast(3000)
    press(100)
    vi.advanceTimersByTime(CLICK_WAIT_MS)
    expect(clicks).toBe(0)
  })

  it('멈춘 목록, 마우스, 끌기는 브라우저에 맡긴다', () => {
    coast(200)
    press(400)
    coast(200)
    press(100, { pointerType: 'mouse' })
    coast(200)
    press(100, { move: 30 })
    vi.advanceTimersByTime(CLICK_WAIT_MS)
    expect(clicks).toBe(0)
  })
})
