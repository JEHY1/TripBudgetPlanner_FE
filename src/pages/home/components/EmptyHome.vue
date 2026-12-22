<script setup>
import ChatEntryCard from '@/domains/chat/components/ChatEntryCard.vue'
import ReceivedInvitations from '@/domains/sharing/components/ReceivedInvitations.vue'

/** 여행이 하나도 없을 때의 홈. 기본 슬롯에는 튜토리얼의 예시 화면이 들어온다. */
const emit = defineEmits(['create'])
</script>

<template>
  <section class="card empty">
    <h2>아직 여행이 없어요</h2>
    <p>여행을 만들면 예산과 담은 장소, 쓴 돈을 여기서 볼 수 있어요.</p>
    <button type="button" data-tour="first-trip" @click="emit('create')">첫 여행 만들기</button>
  </section>
  <ReceivedInvitations />
  <slot />
  <ChatEntryCard data-tour="chat" />
</template>

<style scoped>
.empty {
  padding: 28px 20px 20px;
  display: grid;
  gap: 8px;
  text-align: center;
}
h2 {
  font-size: 18px;
  font-weight: 700;
}
p {
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-body);
}
button {
  margin-top: 10px;
  min-height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
</style>
