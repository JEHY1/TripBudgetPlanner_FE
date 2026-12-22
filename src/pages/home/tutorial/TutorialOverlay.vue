<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { keepFocusInside } from '@/shared/utils/focusTrap'

/**
 * 화면의 항목 하나만 밝게 두고 설명하는 튜토리얼. 뒤의 화면은 누를 수 없어 실제 동작이나 저장이 일어나지 않는다.
 * 어두운 막은 `clip-path`로 구멍을 낸 한 겹뿐이다(흐림이나 큰 그림자를 쓰지 않는다).
 */
const props = defineProps({
  steps: { type: Array, required: true },
  hasTrip: { type: Boolean, required: true },
})
const emit = defineEmits({
  /** @param {'create' | 'explore' | 'skip' | 'none'} action */
  finish: (action) => ['create', 'explore', 'skip', 'none'].includes(action),
})

/** 늦게 뜨는 항목을 기다리는 시간. 넘으면 그 단계는 뺀다. */
const TARGET_WAIT_MS = 800
/** 단계가 바뀐 직후 두 번 눌린 것이 마침 버튼을 누르지 않게 하는 시간 */
const DOUBLE_TAP_MS = 400
const GAP = 12
const RING = 6
/** 이보다 넓으면 설명 카드를 대상 옆에 둘 수 있다. */
const SIDE_MIN_WIDTH = 480

const root = ref(/** @type {HTMLElement | null} */ (null))
const card = ref(/** @type {HTMLElement | null} */ (null))
/** 화면에 실제로 있는 단계만 남긴 목록. 진행 표시도 이 수를 따른다. */
const shown = ref(/** @type {import('./steps').TutorialStep[]} */ ([]))
const index = ref(0)
const hole = ref(/** @type {{ top: number, left: number, width: number, height: number } | null} */ (null))
const cardTop = ref(0)
const step = computed(() => shown.value[index.value])
const isLast = computed(() => index.value === shown.value.length - 1)
let changedAt = 0
let disposed = false
/** @type {HTMLElement | null} */
const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
/** @type {ResizeObserver | null} */
let observer = null

/** @param {string} name @returns {HTMLElement | null} */
const find = (name) => document.querySelector(`[data-tour="${name}"]`)

/** 구멍 뚫린 어두운 막. 모서리를 둥글게 판다. */
const shade = computed(() => {
  if (!hole.value) return undefined
  const { top, left, width, height } = hole.value
  const r = Math.min(18, width / 2, height / 2)
  const [right, bottom] = [left + width, top + height]
  return {
    clipPath: `path(evenodd, "M-9 -9H9999V9999H-9Z M${left + r} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z")`,
  }
})
const ring = computed(
  () => hole.value && { top: `${hole.value.top}px`, left: `${hole.value.left}px`, width: `${hole.value.width}px`, height: `${hole.value.height}px` },
)

/** 대상을 보이게 스크롤하고, 밝게 둘 자리와 설명 카드의 자리를 잡는다. 화면을 돌리거나 배치가 바뀔 때도 부른다. */
function place() {
  if (disposed || !root.value || !card.value || !step.value) return
  const target = find(step.value.target)
  if (!target) return void dropCurrent()
  const frame = root.value.getBoundingClientRect()
  const scroller = target.closest('[data-tour-scroll]')
  const fixed = !scroller || !!target.closest('[data-tour-fixed]')
  const header = fixed ? 0 : (scroller.querySelector('[data-tour-fixed]')?.getBoundingClientRect().height ?? 0)
  // 설명이 들어갈 자리가 남도록 대상을 위쪽에 둔다.
  if (!fixed) scroller.scrollTop += target.getBoundingClientRect().top - frame.top - header - GAP
  const box = target.getBoundingClientRect()
  const top = Math.max(box.top - frame.top - RING, header)
  const bottom = Math.min(box.bottom - frame.top + RING, frame.height)
  const left = Math.max(box.left - frame.left - RING, 2)
  const right = Math.min(box.right - frame.left + RING, frame.width - 2)
  hole.value = { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }

  // 좁힌 카드의 높이로 다시 판단하면 자리가 오락가락하므로 늘 넓은 카드로 먼저 잰다.
  card.value.classList.remove('side', 'left')
  const height = card.value.offsetHeight
  // 아래에 놓고, 자리가 없으면 위에 놓는다.
  if (bottom + GAP + height <= frame.height - GAP) cardTop.value = bottom + GAP
  else if (top - GAP - height >= GAP) cardTop.value = top - GAP - height
  else {
    // 가로 화면처럼 둘 다 모자라면 오른쪽 절반에 두어 대상의 앞부분이 보이게 한다. 대상이 오른쪽에 있으면 왼쪽 절반에 둔다.
    // 폭도 좁으면 넓은 쪽 끝에 붙인다.
    const wide = frame.width >= SIDE_MIN_WIDTH
    if (wide && left >= frame.width / 2) card.value.classList.add('side', 'left')
    else if (wide) {
      card.value.classList.add('side')
      // 카드 밑으로 이어지는 넓은 대상은 카드에 가리지 않는 부분만 밝게 둔다.
      hole.value = { ...hole.value, width: Math.min(right, frame.width / 2 - GAP / 2) - left }
    }
    const lowest = Math.max(GAP, frame.height - card.value.offsetHeight - GAP)
    cardTop.value = wide ? Math.min(top, lowest) : frame.height - bottom >= top ? lowest : GAP
  }
}

/** 크기가 바뀌면 다시 자리를 잡도록 화면, 카드, 대상, 대상이 든 목록을 지켜본다. */
function observe() {
  observer?.disconnect()
  const target = step.value && find(step.value.target)
  for (const element of [root.value, card.value, target, target?.closest('[data-tour-content]')]) {
    if (element) observer?.observe(element)
  }
}

/** @param {number} next */
async function show(next) {
  index.value = next
  changedAt = Date.now()
  await nextTick()
  if (disposed) return
  place()
  observe()
  // 누르던 버튼이 사라졌으면 설명으로 초점을 옮긴다. 남아 있으면 이어서 누를 수 있게 둔다.
  if (!card.value?.contains(document.activeElement)) card.value?.focus({ preventScroll: true })
}

/** 대상이 사라진 단계를 빼고 이어 간다. 남은 단계가 없으면 끝낸다. */
function dropCurrent() {
  const rest = shown.value.filter((_, at) => at !== index.value)
  if (!rest.length) return emit('finish', 'none')
  shown.value = rest
  void show(Math.min(index.value, rest.length - 1))
}

/** @param {'create' | 'explore'} action */
function finish(action) {
  if (Date.now() - changedAt >= DOUBLE_TAP_MS) emit('finish', action)
}

/** @param {KeyboardEvent} event */
function onKeydown(event) {
  if (event.key === 'Escape') emit('finish', 'skip')
  else if (event.key === 'Tab') keepFocusInside(card.value, event)
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', place)
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(place)
  const deadline = Date.now() + TARGET_WAIT_MS
  while (!disposed && Date.now() < deadline && props.steps.some((item) => !find(item.target))) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (disposed) return
  shown.value = props.steps.filter((item) => find(item.target))
  if (shown.value.length) await show(0)
  else emit('finish', 'none')
})
onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', place)
  observer?.disconnect()
  // 뒤의 화면이 다시 눌리게 된 다음에 초점을 되돌린다. 연 버튼이 없어졌으면 홈의 첫 버튼으로 간다.
  void nextTick(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    const back = opener?.isConnected ? opener : (find('first-trip') ?? find('new-trip'))
    back?.focus({ preventScroll: true })
  })
})
</script>

<template>
  <Teleport defer to="#overlay-root">
    <div ref="root" class="tour">
      <div class="shade" :style="shade" />
      <div v-if="ring" class="ring" :style="ring" />
      <section
        v-if="step"
        ref="card"
        class="card"
        role="dialog"
        aria-modal="true"
        aria-label="튜토리얼"
        aria-describedby="tour-text"
        tabindex="-1"
        :style="{ top: `${cardTop}px` }"
      >
        <header>
          <span class="progress" :aria-label="`${shown.length}단계 중 ${index + 1}단계`" role="img">{{ index + 1 }}/{{ shown.length }}</span>
          <button v-if="isLast && index > 0" type="button" class="quiet" @click="show(index - 1)">이전</button>
          <button v-else type="button" class="quiet" @click="emit('finish', 'skip')">건너뛰기</button>
        </header>
        <div id="tour-text" class="text" aria-live="polite" aria-atomic="true">
          <h2>{{ step.title }} <small v-if="step.example">예시</small></h2>
          <p>{{ step.text }}</p>
        </div>
        <footer v-if="isLast" key="last">
          <button type="button" class="secondary" @click="finish('explore')">둘러보기</button>
          <button type="button" class="primary" @click="finish('create')">{{ hasTrip ? '새 여행 만들기' : '첫 여행 만들기' }}</button>
        </footer>
        <footer v-else key="steps">
          <button v-if="index > 0" type="button" class="secondary" @click="show(index - 1)">이전</button>
          <button type="button" class="primary" @click="show(index + 1)">다음</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.tour {
  position: absolute;
  inset: 0;
  z-index: 80;
  overflow: hidden;
}
.shade {
  position: absolute;
  inset: 0;
  background: rgba(10, 20, 17, 0.68);
}
.ring {
  position: absolute;
  border: 2px solid #fff;
  border-radius: 18px;
}
.card {
  position: absolute;
  left: 12px;
  right: 12px;
  max-width: 440px;
  max-height: calc(100% - 24px);
  margin: 0 auto;
  padding: 6px 16px 16px;
  overflow-y: auto;
  border-radius: 20px;
  outline: none;
}
.card.side {
  left: 50%;
}
.card.side.left {
  left: 12px;
  right: 50%;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.progress {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-brand);
}
.quiet {
  min-height: 44px;
  margin-right: -8px;
  padding: 0 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text-muted);
}
h2 {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: -0.4px;
}
small {
  margin-left: 2px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 12px;
  font-weight: 700;
  vertical-align: 2px;
}
.text p {
  margin-top: 4px;
  font-size: 15px;
  line-height: 1.55;
  color: var(--color-text-sub);
}
footer {
  margin-top: 14px;
  display: flex;
  gap: 8px;
}
footer button {
  flex: 1;
  min-height: 48px;
  border-radius: 14px;
  font-size: 15px;
  font-weight: 700;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.secondary {
  background: var(--color-bg);
}
/* 가로 화면: 설명 카드가 대상을 덜 가리게 높이를 줄인다 */
@media (max-width: 767px) and (max-height: 479px) {
  .card {
    padding: 0 14px 10px;
  }
  .text p {
    font-size: 14px;
    line-height: 1.45;
  }
  footer {
    margin-top: 8px;
  }
  footer button {
    min-height: 44px;
  }
}
</style>
