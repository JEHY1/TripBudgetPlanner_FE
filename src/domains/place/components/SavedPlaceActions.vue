<script setup>
/** 담은 장소에서 할 수 있는 일(소비 기록, 방문일, 빼기). 관광지 상세와 공연 상세의 아래쪽에 둔다. */
defineProps({
  /** 방문일이 아직 오지 않았는지 */
  planned: { type: Boolean, required: true },
  minDate: { type: String, required: true },
  maxDate: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})
const visitedOn = defineModel('visitedOn', { type: String, required: true })
const emit = defineEmits(['record', 'save-visit', 'remove'])
</script>

<template>
  <button type="button" class="btn primary" @click="emit('record')">이곳에서 쓴 돈 기록</button>
  <label class="visit-date">
    <span>방문일<em v-if="planned"> · 방문 예정</em></span>
    <input v-model="visitedOn" type="date" :min="minDate" :max="maxDate" :disabled="disabled" />
  </label>
  <button type="button" class="btn secondary" :disabled="disabled" @click="emit('save-visit')">방문일 저장</button>
  <button type="button" class="btn text" :disabled="disabled" @click="emit('remove')">내 여행에서 빼기</button>
</template>

<style scoped>
.visit-date {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 4px 8px;
  color: var(--color-text-muted);
  font-size: 13px;
}
.visit-date em {
  font-style: normal;
  font-weight: 700;
  color: var(--color-brand);
}
.visit-date input {
  height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: var(--color-bg);
  color: var(--color-text);
  font-size: 15px;
}
.btn {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
.btn:disabled {
  opacity: 0.5;
}
.btn.primary {
  background: var(--color-brand);
  color: #fff;
}
.btn.secondary {
  background: var(--color-bg);
  color: var(--color-text);
}
.btn.text {
  height: 40px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-muted);
}
</style>
