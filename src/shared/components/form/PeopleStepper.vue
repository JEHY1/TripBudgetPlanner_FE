<script setup>
/** 비용을 볼 인원. 여행에 저장하지 않고 볼 때마다 정한다. */
const props = defineProps({
  max: { type: Number, required: true },
  disabled: { type: Boolean, default: false },
})
const people = defineModel({ type: Number, required: true })

/** @param {number} delta */
function change(delta) {
  people.value = Math.min(props.max, Math.max(1, people.value + delta))
}
</script>

<template>
  <div class="people" role="group" aria-label="인원">
    <span>인원</span>
    <button type="button" aria-label="인원 줄이기" :disabled="disabled || people <= 1" @click="change(-1)">−</button>
    <output aria-live="polite">{{ people }}명</output>
    <button type="button" aria-label="인원 늘리기" :disabled="disabled || people >= max" @click="change(1)">+</button>
  </div>
</template>

<style scoped>
.people {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
}
.people span {
  margin-right: auto;
}
.people output {
  min-width: 48px;
  text-align: center;
}
.people button {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--color-bg);
  font-size: 20px;
}
.people button:disabled {
  opacity: 0.4;
}
</style>
