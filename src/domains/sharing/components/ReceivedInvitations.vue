<script setup>
import { onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useReceivedInvitationStore } from '../stores/receivedInvitationStore'
import { periodText } from '../labels'

/** 답을 기다리는 받은 초대. 없으면 아무것도 그리지 않는다. */
const store = useReceivedInvitationStore()
const { items, loading, failed } = storeToRefs(store)
onMounted(() => void store.load())
</script>

<template>
  <section v-if="items.length || failed" class="received" aria-label="받은 초대">
    <p v-if="failed" class="failed" role="alert">
      받은 초대를 불러오지 못했어요.
      <button type="button" :disabled="loading" @click="store.load()">다시 시도</button>
    </p>
    <RouterLink v-for="item in items" :key="item.id" :to="{ name: 'invitation', params: { invitationId: item.id } }">
      <span class="icon"><AppIcon name="people" :size="20" /></span>
      <span class="text">
        <small class="ellipsis">{{ item.inviter?.nickname ? `${item.inviter.nickname} 님의 초대` : '받은 초대' }}</small>
        <b class="ellipsis">{{ item.trip.name }}</b>
        <small>{{ periodText(item.trip) }}</small>
      </span>
      <span class="open">보기</span>
    </RouterLink>
  </section>
</template>

<style scoped>
.received {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.failed {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 4px 16px;
  border-radius: 16px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 13px;
}
.failed button {
  flex: none;
  min-height: 44px;
  padding: 0 8px;
  color: var(--color-brand);
  font-weight: 700;
}
a {
  min-height: 72px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-item);
  background: var(--color-brand-soft);
  color: var(--color-text);
  text-decoration: none;
}
.icon {
  flex: none;
  color: var(--color-brand);
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.text b {
  font-size: 15px;
}
.text small {
  font-size: 12px;
  color: var(--color-text-sub);
}
.open {
  flex: none;
  color: var(--color-brand-strong);
  font-size: 13px;
  font-weight: 700;
}
</style>
