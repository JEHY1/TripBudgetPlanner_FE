<script setup>
import { expiryText } from '@/domains/sharing/labels'

defineProps({
  /** @type {import('vue').PropType<import('@/domains/sharing/api').SentInvitation[]>} */
  items: { type: Array, required: true },
  loading: { type: Boolean, default: false },
  loaded: { type: Boolean, default: false },
  failed: { type: Boolean, default: false },
})
const emit = defineEmits(['cancel', 'retry'])

/** @param {import('@/domains/sharing/api').SentInvitation} item */
const nameOf = (item) => (item.invitee ? `${item.invitee.nickname} 님` : '초대 링크')
</script>

<template>
  <section class="card invitations">
    <h2>답을 기다리는 초대</h2>
    <p v-if="failed" class="state" role="alert">
      초대 목록을 불러오지 못했어요.
      <button type="button" class="retry" :disabled="loading" @click="emit('retry')">다시 시도</button>
    </p>
    <p v-else-if="!loaded" class="state" role="status">불러오는 중이에요…</p>
    <p v-else-if="items.length === 0" class="state">답을 기다리는 초대가 없어요.</p>
    <ul v-if="items.length">
      <li v-for="item in items" :key="item.id">
        <span class="text">
          <b>{{ nameOf(item) }}</b>
          <small>{{ item.invitee ? `${item.invitee.loginIdMasked} · ` : '한 명만 쓸 수 있어요 · ' }}{{ expiryText(item.expiresAt) }}</small>
        </span>
        <button type="button" :aria-label="`${nameOf(item)}, ${expiryText(item.expiresAt)}, 초대 취소`" @click="emit('cancel', item)">취소</button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.invitations {
  padding: 18px 8px 10px 20px;
}
h2 {
  font-size: 15px;
}
.state {
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--color-text-muted);
}
ul {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}
li {
  min-height: 56px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.text b {
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.text small {
  font-size: 12px;
  color: var(--color-text-muted);
}
button {
  flex: none;
  min-height: 44px;
  padding: 0 12px;
  color: var(--color-danger);
  font-size: 13px;
  font-weight: 700;
}
.retry {
  color: var(--color-brand);
}
</style>
