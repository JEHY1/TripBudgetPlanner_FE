<script setup>
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'

defineProps({
  /** 마지막 메시지 뒤 대화를 보관하는 날 수 */
  retentionDays: { type: Number, default: 30 },
})
const emit = defineEmits(['close'])
</script>

<template>
  <BottomSheet title="여행 도우미를 쓰기 전에" subtitle="질문에는 AI가 답해요." @close="emit('close')">
    <ul class="guide">
      <li>
        <b>답이 틀릴 수 있어요</b>
        <p>운영 시간, 요금, 축제 날짜처럼 중요한 내용은 가기 전에 꼭 다시 확인해 주세요.</p>
      </li>
      <li>
        <b>AI 서비스에 이 정보가 전달돼요</b>
        <p>질문과 이전 대화, 고른 여행의 지역·기간·담은 장소·예산과 남은 금액이에요. 지출 내역과 메모는 보내지 않아요.</p>
      </li>
      <li>
        <b>개인정보는 적지 마세요</b>
        <p>이름, 전화번호, 주소, 카드 번호처럼 나를 알 수 있는 내용은 질문에 쓰지 말아 주세요.</p>
      </li>
      <li>
        <b>대화는 {{ retentionDays }}일 동안 보관해요</b>
        <p>마지막 메시지 뒤 {{ retentionDays }}일이 지나면 지워지고, 화면 위 휴지통 버튼으로 언제든 지울 수 있어요. 여행을 삭제하면 그 여행의 대화도 함께 지워져요.</p>
      </li>
    </ul>
    <template #footer>
      <button type="button" class="confirm" @click="emit('close')">확인했어요</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.guide {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.guide b {
  font-size: 15px;
  font-weight: 700;
}
.guide p {
  margin-top: 3px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--color-text-body);
}
.confirm {
  width: 100%;
  min-height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
</style>
