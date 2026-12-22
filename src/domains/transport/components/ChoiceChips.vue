<script setup>
/** 하나만 고르는 칩 묶음. 화살표 키와 낭독기로 고를 수 있게 기본 라디오 버튼을 쓴다. */
defineProps({
  /** 낭독기가 읽는 묶음 이름 */
  label: { type: String, required: true },
  /** 같은 화면의 다른 묶음과 겹치지 않는 이름 */
  name: { type: String, required: true },
  modelValue: { type: String, required: true },
  options: { type: /** @type {import('vue').PropType<{ value: string, label: string }[]>} */ (Array), required: true },
})
const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <div class="chips" role="radiogroup" :aria-label="label">
    <label v-for="option in options" :key="option.value" class="chip">
      <input
        type="radio"
        class="sr-only"
        :name="name"
        :value="option.value"
        :checked="option.value === modelValue"
        @change="emit('update:modelValue', option.value)"
      />
      <span>{{ option.label }}</span>
    </label>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  position: relative;
  cursor: pointer;
}
.chip span {
  min-height: 44px;
  display: grid;
  place-items: center;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--color-text-sub);
}
.chip input:checked + span {
  background: var(--color-text);
  color: #fff;
}
.chip input:focus-visible + span {
  outline: 2px solid var(--color-brand);
  outline-offset: 2px;
}
</style>
