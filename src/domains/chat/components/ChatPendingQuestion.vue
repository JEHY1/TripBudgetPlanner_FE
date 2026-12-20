<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'

/** 답을 기다리거나 답을 받지 못한 질문 */
const props = defineProps({
  /** @type {import('vue').PropType<import('../stores/chatStore').PendingQuestion>} */
  question: { type: Object, required: true },
  /** 질문을 보낼 때와 지금 고른 여행이 다르면, 이 질문의 기준을 알리는 문장 */
  askedAbout: { type: String, default: null },
})
const emit = defineEmits(['retry', 'edit'])

const SLOW_AFTER_MS = 15_000
const slow = ref(false)
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer
watch(
  () => props.question.phase,
  (phase) => {
    clearTimeout(timer)
    slow.value = false
    if (phase === 'waiting') timer = setTimeout(() => (slow.value = true), SLOW_AFTER_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="pending">
    <p class="question"><span class="sr-only">내 질문: </span>{{ question.body.message }}</p>
    <p v-if="askedAbout" class="about">{{ askedAbout }}</p>
    <div v-if="question.phase === 'waiting'" class="waiting">
      <span class="dots" aria-hidden="true"><i /><i /><i /></span>
      <span v-if="question.resending">같은 질문의 답을 다시 확인하고 있어요.</span>
      <span v-else-if="slow">조금 더 걸리고 있어요. 길면 1분쯤 걸려요.</span>
      <span v-else>답을 찾고 있어요.</span>
    </div>
    <div v-else class="failed" :class="{ calm: question.deleted }">
      <p :role="question.deleted ? 'status' : 'alert'">{{ question.errorText }}</p>
      <div class="actions">
        <button type="button" class="retry" :disabled="question.retryBlocked" @click="emit('retry')">다시 시도</button>
        <button type="button" @click="emit('edit')">질문 고치기</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pending {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.question {
  align-self: flex-end;
  max-width: 88%;
  padding: 11px 14px;
  border-radius: 18px 18px 6px;
  background: var(--color-brand);
  color: #fff;
  font-size: 15px;
  line-height: 1.6;
  white-space: pre-wrap;
}
.about {
  align-self: flex-end;
  font-size: 12px;
  color: var(--color-text-muted);
}
.waiting {
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  border-radius: 18px 18px 18px 6px;
  background: var(--color-surface);
  font-size: 14px;
  line-height: 1.5;
  color: var(--color-text-body);
}
.dots {
  flex: none;
  display: flex;
  gap: 4px;
}
.dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-brand);
  animation: blink 1.2s infinite;
}
.dots i:nth-child(2) {
  animation-delay: 0.2s;
}
.dots i:nth-child(3) {
  animation-delay: 0.4s;
}
@keyframes blink {
  0%,
  80%,
  100% {
    opacity: 0.25;
  }
  40% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dots i {
    animation: none;
  }
}
.failed {
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.55;
}
.failed.calm {
  background: var(--color-surface);
  color: var(--color-text-body);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.actions button {
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 14px;
  font-weight: 700;
}
.actions .retry {
  background: var(--color-danger);
  color: #fff;
}
.calm .retry {
  background: var(--color-brand);
}
.actions button:disabled {
  opacity: 0.5;
}
</style>
