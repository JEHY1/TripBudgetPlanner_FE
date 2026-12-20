<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'

const props = defineProps({
  modelValue: { type: String, required: true },
  maxLength: { type: Number, default: 500 },
  /** 쓸 수 없는 상태라 입력부터 막는다 */
  blocked: { type: Boolean, default: false },
  /** 답을 기다리는 중. 다음 질문을 미리 쓸 수는 있지만 보내지는 못한다 */
  waiting: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'send'])

const input = ref(/** @type {HTMLTextAreaElement | null} */ (null))

/** 내용에 맞춰 키를 키운다(최대 높이는 CSS가 정한다). */
function fit() {
  const element = input.value
  if (!element) return
  element.style.height = 'auto'
  element.style.height = `${element.scrollHeight + 2}px`
}
watch(
  () => props.modelValue,
  () => void nextTick(fit),
)
onMounted(fit)

function send() {
  if (props.blocked || props.waiting || !props.modelValue.trim()) return
  emit('send')
  input.value?.focus({ preventScroll: true })
}

/**
 * Enter로 보내고 Shift+Enter로 줄을 바꾼다. 한글을 조합하는 중의 Enter는 글자를 확정하는 것이고
 * (Safari는 조합이 끝난 뒤 keyCode 229로 온다), 누르고 있어 반복된 Enter는 새 질문이 아니다.
 * @param {KeyboardEvent} event
 */
function onEnter(event) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!event.repeat) send()
}

defineExpose({ focus: () => input.value?.focus({ preventScroll: true }) })
</script>

<template>
  <form class="composer" @submit.prevent="send">
    <textarea
      ref="input"
      rows="1"
      enterkeyhint="send"
      aria-label="여행 도우미에게 보낼 질문"
      :placeholder="blocked ? '지금은 질문할 수 없어요' : '궁금한 것을 물어보세요'"
      :value="modelValue"
      :maxlength="maxLength"
      :disabled="blocked"
      @input="emit('update:modelValue', /** @type {HTMLTextAreaElement} */ ($event.target).value)"
      @keydown.enter="onEnter"
    />
    <button
      type="submit"
      :aria-label="waiting ? '답을 기다리는 중이에요' : '보내기'"
      :aria-disabled="waiting || blocked || !modelValue.trim()"
    >
      <AppIcon name="send" :size="20" :stroke-width="2.4" />
    </button>
  </form>
</template>

<style scoped>
.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
textarea {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  max-height: 116px;
  padding: 10px 14px;
  border: 1px solid var(--color-line);
  border-radius: 22px;
  background: var(--color-surface);
  color: inherit;
  /* 16px보다 작으면 iOS가 입력할 때 화면을 확대한다 */
  font: inherit;
  font-size: 16px;
  line-height: 22px;
  resize: none;
}
textarea:focus {
  outline: 2px solid var(--color-brand-focus);
  outline-offset: 1px;
}
textarea:disabled {
  background: var(--color-track);
}
button {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand);
  color: #fff;
}
button[aria-disabled='true'] {
  background: var(--color-track);
  color: var(--color-text-muted);
  cursor: default;
}
</style>
