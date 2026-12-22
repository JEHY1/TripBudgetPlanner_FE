<script setup>
import { computed, nextTick, ref } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import { sharingErrorText } from '@/domains/sharing/errors'
import { inviteLink } from '@/domains/sharing/inviteToken'
import { useSentInvitationStore } from '@/domains/sharing/stores/sentInvitationStore'
import { copyText } from '@/shared/utils/copyText'

/** 초대 링크를 만들어 공유하거나 복사한다. 링크는 이 시트에만 두고 화면에 글자로 보여 주지 않는다. */
const props = defineProps({
  tripId: { type: String, required: true },
  tripName: { type: String, required: true },
  validDays: { type: Number, required: true },
})
const emit = defineEmits(['close'])

const store = useSentInvitationStore()
const link = ref('')
const pending = ref(false)
const error = ref(/** @type {string | null} */ (null))
const done = ref('')
/** 보내지 않은 링크를 두고 닫으려 해 한 번 더 묻는 중 */
const leaving = ref(false)
const body = ref(/** @type {HTMLElement | null} */ (null))
const canShare = typeof navigator.share === 'function'
const title = computed(() => (leaving.value ? '링크를 아직 보내지 않았어요' : link.value ? '초대 링크를 만들었어요' : '초대 링크 만들기'))

/** 단계가 바뀌어 누른 버튼이 사라지면 새 내용으로 초점을 옮긴다. */
async function focusBody() {
  await nextTick()
  body.value?.focus()
}

async function create() {
  if (pending.value) return
  pending.value = true
  error.value = null
  try {
    link.value = inviteLink(await store.createLink(props.tripId))
    await focusBody()
  } catch (failure) {
    error.value = sharingErrorText(failure, '링크를 만들었는지 확인하지 못했어요. 다시 누르면 한 개만 만들어요.')
  } finally {
    pending.value = false
  }
}

async function share() {
  error.value = null
  try {
    await navigator.share({
      title: '여행 초대',
      text: `‘${props.tripName}’ 여행에 초대해요. ${props.validDays}일 안에 한 명만 참여할 수 있어요.`,
      url: link.value,
    })
    done.value = '공유했어요.'
  } catch (failure) {
    // 공유 창을 그냥 닫은 것은 실패가 아니다.
    if (failure?.name !== 'AbortError') error.value = '공유 창을 열지 못했어요. 링크 복사를 눌러 직접 보내 주세요.'
  }
}

async function copy() {
  error.value = null
  done.value = ''
  if (await copyText(link.value)) done.value = '링크를 복사했어요. 초대할 사람에게 붙여 넣어 보내 주세요.'
  else error.value = '링크를 복사하지 못했어요. 브라우저에서 복사를 허용한 뒤 다시 눌러 주세요.'
}

function close() {
  if (pending.value) return
  if (link.value && !done.value && !leaving.value) {
    leaving.value = true
    void focusBody()
  } else emit('close')
}

function stay() {
  leaving.value = false
  void focusBody()
}
</script>

<template>
  <BottomSheet :title="title" @close="close">
    <div ref="body" class="body" tabindex="-1">
      <p v-if="leaving">
        닫으면 이 링크는 다시 볼 수 없어요. 보내지 않을 링크는 ‘답을 기다리는 초대’에서 취소할 수 있어요.
      </p>
      <template v-else>
        <ul>
          <li>링크 하나로 <b>한 명만</b> 참여할 수 있어요.</li>
          <li><b>{{ validDays }}일</b> 뒤에는 쓸 수 없어요.</li>
          <li>이 화면을 떠나면 링크를 <b>다시 볼 수 없어요</b>. 바로 보내 주세요.</li>
          <li>링크를 받은 사람은 누구나 참여할 수 있으니 초대할 사람에게만 보내 주세요.</li>
          <li>참여한 사람은 이 여행의 지출과 <b>영수증 사진</b>을 모두 볼 수 있어요.</li>
        </ul>
        <p class="done" role="status">{{ done }}</p>
      </template>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <template v-if="leaving">
        <button type="button" class="primary" @click="stay">링크 보내러 돌아가기</button>
        <button type="button" class="secondary" @click="emit('close')">그냥 닫기</button>
      </template>
      <button v-else-if="!link" type="button" class="primary" :disabled="pending" @click="create">
        {{ pending ? '만들고 있어요…' : '링크 만들기' }}
      </button>
      <template v-else>
        <button v-if="canShare" type="button" class="primary" @click="share">공유하기</button>
        <button type="button" :class="canShare ? 'secondary' : 'primary'" @click="copy">링크 복사</button>
      </template>
    </template>
  </BottomSheet>
</template>

<style scoped>
.body {
  outline: none;
  font-size: 14px;
  line-height: 1.6;
}
ul {
  display: grid;
  gap: 6px;
  margin: 0;
  padding-left: 18px;
  color: var(--color-text-sub);
}
.done:not(:empty) {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 13px;
}
.error {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
button {
  width: 100%;
  min-height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
button:disabled {
  opacity: 0.5;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.secondary {
  background: var(--color-bg);
}
</style>
