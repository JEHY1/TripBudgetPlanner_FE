<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import type { WithdrawalPhase } from '@/domains/auth/stores/withdrawalStore'

/** 탈퇴 안내와 비밀번호 입력, 마지막 확인 시트. 요청과 결과 판단은 `useWithdrawal`이 한다. */
const props = defineProps<{
  /** 마지막 확인 시트를 열지 */
  confirming: boolean
  phase: WithdrawalPhase
  fieldError: string | null
  formError: string | null
  outcome: 'active' | 'unknown' | null
}>()
const emit = defineEmits<{ back: []; request: []; cancel: []; confirm: []; recheck: [] }>()
const password = defineModel<string>('password', { required: true })

const headingElement = ref<HTMLElement | null>(null)
const inputElement = ref<HTMLInputElement | null>(null)
const submitElement = ref<HTMLButtonElement | null>(null)
const formErrorElement = ref<HTMLElement | null>(null)
const outcomeElement = ref<HTMLElement | null>(null)
const sheetTextElement = ref<HTMLElement | null>(null)

const busy = computed(() => props.phase !== 'idle')
const PROGRESS: Record<Exclude<WithdrawalPhase, 'idle'>, string> = {
  sending: '탈퇴하고 있어요. 30초 정도 걸릴 수 있으니 화면을 닫지 말고 기다려 주세요.',
  checking: '응답을 받지 못했어요. 탈퇴가 됐는지 확인하고 있어요.',
  cleaning: '탈퇴했어요. 이 기기에 남은 기록을 정리하고 있어요.',
}
const progress = computed(() => (props.phase === 'idle' ? '' : PROGRESS[props.phase]))
const outcomeText = computed(() =>
  props.outcome === 'active'
    ? '아직 탈퇴되지 않았어요. 서버가 처리하고 있을 수 있으니 잠시 뒤 다시 확인해 주세요.'
    : '탈퇴가 됐는지 확인하지 못했어요. 인터넷 연결을 확인하고 다시 확인해 주세요.',
)

onMounted(() => {
  if (!props.confirming) headingElement.value?.focus()
})

/** 시트를 열고 닫을 때와 결과가 나왔을 때, 다음에 읽거나 고칠 곳으로 포커스를 옮긴다. */
watch(
  () => [props.confirming, props.phase, props.fieldError, props.formError] as const,
  async () => {
    await nextTick()
    if (props.confirming) sheetTextElement.value?.focus()
    else if (props.outcome) outcomeElement.value?.focus()
    else if (props.fieldError) inputElement.value?.focus()
    else if (props.formError) formErrorElement.value?.focus()
    // 입력을 고쳐 오류만 사라진 경우에는 포커스를 빼앗지 않는다.
    else if (document.activeElement === document.body) submitElement.value?.focus()
  },
)
</script>

<template>
  <div class="withdrawal" :inert="confirming">
    <SubPageHeader title="회원 탈퇴" back-label="계정으로 돌아가기" @back="emit('back')" />
    <main class="content">
      <section class="panel">
        <h2 ref="headingElement" tabindex="-1">탈퇴하면 되돌릴 수 없어요</h2>
        <h3>바로 지워져요</h3>
        <ul>
          <li>계정</li>
          <li>나만 쓰는 여행의 장소, 예산, 소비, 리포트</li>
          <li>내가 올린 영수증과 사진(함께하는 여행에 올린 것도 지워져요)</li>
          <li>알림과 알림 설정</li>
          <li>이 기기에 저장된 기록과 작성 중인 내용</li>
        </ul>
        <h3>함께하는 여행은 남아요</h3>
        <ul>
          <li>내가 만든 여행에 함께하는 사람이 있으면, 가장 먼저 참여한 사람이 여행을 넘겨받아요.</li>
          <li>함께하는 여행에 내가 기록한 지출은 남고, 기록한 사람은 ‘탈퇴한 사용자’로 보여요.</li>
        </ul>
        <h3>알아 두세요</h3>
        <ul>
          <li>모든 기기에서 로그아웃돼요.</li>
          <li>같은 아이디로 다시 가입해도 기록은 돌아오지 않아요.</li>
          <li>서버 백업에는 최대 14일 동안 남았다가 지워져요.</li>
        </ul>
      </section>

      <section v-if="outcome" class="panel">
        <p ref="outcomeElement" class="outcome" role="status" tabindex="-1">{{ busy ? progress : outcomeText }}</p>
        <button type="button" class="recheck" :disabled="busy" @click="emit('recheck')">다시 확인하기</button>
      </section>
      <form v-else class="panel" novalidate @submit.prevent="emit('request')">
        <label for="withdrawal-password">현재 비밀번호</label>
        <input
          id="withdrawal-password"
          ref="inputElement"
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
          :disabled="busy"
          :aria-invalid="!!fieldError"
          :aria-describedby="fieldError ? 'withdrawal-password-error' : undefined"
        />
        <p v-if="fieldError" id="withdrawal-password-error" class="field-error" role="alert">{{ fieldError }}</p>
        <p v-if="formError" ref="formErrorElement" class="form-error" role="alert" tabindex="-1">{{ formError }}</p>
        <button ref="submitElement" type="submit" class="submit" :disabled="busy">탈퇴하기</button>
      </form>
    </main>
  </div>

  <ConfirmSheet
    v-if="confirming"
    title="정말 탈퇴할까요?"
    :confirm-label="busy ? '처리하고 있어요…' : '탈퇴하기'"
    :pending="busy"
    @confirm="emit('confirm')"
    @close="emit('cancel')"
  >
    <p ref="sheetTextElement" class="sheet-text" role="status" tabindex="-1">
      {{ progress || '계정과 내 기록이 바로 지워지고 되돌릴 수 없어요.' }}
    </p>
  </ConfirmSheet>
</template>

<style scoped>
.withdrawal {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.content {
  display: grid;
  align-content: start;
  gap: 16px;
  overflow-y: auto;
  padding: 16px;
}
.panel {
  display: grid;
  gap: 11px;
  padding: 20px;
  border-radius: var(--radius-card);
  background: var(--color-surface);
}
h2 {
  font-size: 18px;
}
h3 {
  margin-top: 4px;
  font-size: 14px;
}
h2:focus,
.outcome:focus,
.form-error:focus,
.sheet-text:focus {
  outline: none;
}
ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  color: var(--color-text-sub);
  font-size: 14px;
  line-height: 1.55;
}
label {
  color: var(--color-text-sub);
  font-size: 13px;
}
input {
  height: 46px;
  padding: 0 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-btn);
  background: var(--color-surface);
}
input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.field-error {
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
.form-error {
  padding: 12px;
  border-radius: var(--radius-btn);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.55;
}
.outcome {
  font-size: 14px;
  line-height: 1.6;
}
.submit,
.recheck {
  min-height: 48px;
  margin-top: 4px;
  border-radius: var(--radius-btn);
  font-size: 15px;
  font-weight: 700;
}
.submit {
  background: var(--color-danger-soft);
  color: var(--color-danger);
}
.recheck {
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
button:disabled {
  opacity: 0.58;
}
</style>
