<script setup lang="ts">
/**
 * 금액 입력 화면의 배치: 안내와 금액(기본 슬롯) · 숫자판 · 하단 버튼(`footer` 슬롯).
 * 기본 슬롯의 `.amount`는 내용이 넘쳐 스크롤돼도 늘 보인다.
 * 낮은 화면에서는 여백을 줄이고, 낮고 넓은 화면(가로)에서는 숫자판을 금액 옆에 둔다.
 */
import NumberKeypad, { type KeypadKey } from './NumberKeypad.vue'

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{ press: [key: KeypadKey] }>()
</script>

<template>
  <div class="entry">
    <div class="content no-scrollbar">
      <slot />
    </div>
    <NumberKeypad class="keypad" :disabled="disabled" @press="emit('press', $event)" />
    <div class="footer">
      <slot name="footer" />
    </div>
  </div>
</template>

<style scoped>
.entry {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.content {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding: 0 24px;
}
/* 위 여백을 padding으로 두면 붙어 있는 금액 위로 글자가 비친다 */
.content::before {
  content: '';
  flex: none;
  height: var(--entry-top, 12px);
}
/* 자리가 모자라면 글자를 줄이지 않고 스크롤한다 */
.content > :slotted(*) {
  flex-shrink: 0;
}
.content > :slotted(.amount) {
  position: sticky;
  top: 0;
  bottom: 0;
  z-index: 1;
  background: var(--color-surface);
}
.keypad {
  flex: none;
  padding: 0 8px;
}
.footer {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 낮은 휴대폰 (데스크톱 휴대폰 틀은 높이가 고정이라 제외) */
@media (max-width: 767px) and (max-height: 639px) {
  .content::before {
    height: 4px;
  }
  .content > :slotted(.amount) {
    margin-top: 8px;
  }
}
/* 200% 확대, 가로 화면 */
@media (max-width: 767px) and (max-height: 479px) {
  .footer {
    flex-direction: row;
    flex-wrap: wrap;
    padding-bottom: calc(8px + var(--safe-bottom));
  }
  .footer > :slotted(button) {
    flex: 1 1 35%;
    min-width: 0;
    height: 48px;
    font-size: 15px;
  }
  .footer > :slotted([role='alert']) {
    flex: 1 0 100%;
  }
}
@media (min-width: 480px) and (max-width: 767px) and (max-height: 479px) {
  .entry {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(0, 1fr) auto auto;
  }
  .content {
    grid-row: 1 / -1;
  }
  .keypad {
    grid-area: 2 / 2;
  }
  .footer {
    grid-area: 3 / 2;
  }
}
</style>
