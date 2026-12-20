<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'

defineProps<{
  title: string
  subtitle?: string
}>()
const emit = defineEmits<{ close: [] }>()

const sheet = ref<HTMLElement | null>(null)
/** 시트를 연 요소. 닫으면 초점을 여기로 되돌린다. */
let opener: HTMLElement | null = null

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'

/** Tab 초점이 시트 밖으로 나가지 않게 처음과 끝을 잇는다. */
function keepFocusInside(e: KeyboardEvent) {
  const root = sheet.value
  if (!root) return
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const active = document.activeElement
  const inside = root.contains(active)
  const edge = e.shiftKey ? items[0] : items[items.length - 1]
  if (inside && active !== edge && !(e.shiftKey && active === root)) return
  e.preventDefault()
  ;(e.shiftKey ? items[items.length - 1] : items[0])?.focus()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
  else if (e.key === 'Tab') keepFocusInside(e)
}
onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  await nextTick()
  if (sheet.value && !sheet.value.contains(document.activeElement)) sheet.value.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})
</script>

<template>
  <Teleport defer to="#overlay-root">
  <div class="backdrop" @click="emit('close')" />
  <section ref="sheet" class="sheet" tabindex="-1" role="dialog" aria-modal="true" :aria-label="title">
    <header class="head">
      <div class="titles">
        <h2>{{ title }}</h2>
        <p v-if="subtitle" class="subtitle">{{ subtitle }}</p>
      </div>
      <button type="button" class="close" aria-label="닫기" @click="emit('close')">
        <AppIcon name="close" :size="22" :stroke-width="2" />
      </button>
    </header>
    <div class="body no-scrollbar">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="foot">
      <slot name="footer" />
    </footer>
  </section>
  </Teleport>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  z-index: 80;
  background: rgba(10, 20, 17, 0.5);
  animation: etFade 0.2s;
}
.sheet {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: calc(8px + var(--safe-bottom));
  z-index: 81;
  max-height: calc(100% - 40px);
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border-radius: 28px;
  animation: etUp 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
  overflow: hidden;
  outline: none;
}
.head {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 20px 10px 8px 22px;
}
.titles {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
}
h2 {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.6px;
}
.subtitle {
  font-size: 13px;
  color: var(--color-text-muted);
}
.close {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  color: var(--color-text-faint);
}
.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 22px 12px;
}
.foot {
  flex: none;
  padding: 4px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* 200% 확대, 가로 화면: 제목이 차지하는 높이를 줄여 내용을 더 보여 준다 */
@media (max-width: 767px) and (max-height: 479px) {
  .sheet {
    max-height: calc(100% - 16px - var(--safe-bottom));
  }
  .head {
    padding: 8px 8px 4px 18px;
  }
  h2 {
    font-size: 17px;
  }
  .titles {
    gap: 2px;
  }
  .subtitle {
    font-size: 12px;
  }
  .body {
    padding: 0 18px 8px;
  }
  .foot {
    padding: 4px 10px 8px;
  }
}
</style>
