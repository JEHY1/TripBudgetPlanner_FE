<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useNodeSearch } from '../composables/useNodeSearch'
import { MODE_NAMES } from '../labels'

/** 한 수단의 출발지나 도착지를 찾아 고른다. */
const props = defineProps({
  mode: { type: /** @type {import('vue').PropType<import('../labels').TransportMode>} */ (String), required: true },
  end: { type: /** @type {import('vue').PropType<'origin' | 'destination'>} */ (String), required: true },
  /** 다른 수단에서 고를 때 쓴 검색어 */
  initialKeyword: { type: String, default: '' },
})
const emit = defineEmits(['close', 'select', 'manual'])

const { keyword, nodes, state, error, search } = useNodeSearch(props.mode, props.initialKeyword)
const input = ref(/** @type {HTMLInputElement | null} */ (null))
onMounted(async () => {
  await nextTick()
  input.value?.focus()
})

const endName = computed(() => (props.end === 'origin' ? '출발지' : '도착지'))
const place = computed(() => (props.mode === 'TRAIN' ? '역' : '터미널'))
const status = computed(() => {
  switch (state.value) {
    case 'idle':
      return `${place.value}이나 지역 이름을 넣어 주세요.`
    case 'loading':
      return '찾는 중이에요…'
    case 'waiting':
      return '요청이 많아 잠시 뒤 다시 찾아요…'
    case 'done':
      return nodes.value.length ? `${nodes.value.length}곳을 찾았어요.` : `찾는 ${place.value}이 없어요.`
    default:
      return ''
  }
})
const empty = computed(() => state.value === 'done' && !nodes.value.length)

/** 한글은 조합이 끝나기 전에도 값을 받는다. @param {Event} event */
function onInput(event) {
  keyword.value = /** @type {HTMLInputElement} */ (event.target).value
}

/** @param {import('../api').TransportNode} node */
function select(node) {
  emit('select', { node, keyword: keyword.value.trim() })
}
</script>

<template>
  <BottomSheet :title="`${MODE_NAMES[mode]} ${endName}`" @close="emit('close')">
    <div class="finder">
      <label class="search">
        <AppIcon name="search" :size="20" />
        <input
          ref="input"
          type="search"
          maxlength="50"
          autocomplete="off"
          :value="keyword"
          :placeholder="mode === 'TRAIN' ? '예: 서울, 부산' : '예: 서울경부, 부산'"
          :aria-label="`${endName} 검색`"
          @input="onInput"
          @keydown.enter.prevent="search"
        />
      </label>
      <p class="status" role="status">{{ status }}</p>
      <ul v-if="nodes.length" class="nodes">
        <li v-for="node in nodes" :key="node.id">
          <button type="button" @click="select(node)">
            <b>{{ node.name }}</b>
            <small v-if="node.cityName">{{ node.cityName }}</small>
          </button>
        </li>
      </ul>
      <div v-if="empty || error" class="fallback" :role="error ? 'alert' : undefined">
        <p v-if="error">{{ error.text }}</p>
        <p v-else-if="mode === 'INTERCITY_BUS'">
          시외버스 목록에는 서울과 속초가 없어요. 다른 이름으로 찾거나 예매처에서 확인한 금액을 직접 넣어 주세요.
        </p>
        <p v-else>다른 이름으로 찾거나 예매처에서 확인한 금액을 직접 넣어 주세요.</p>
        <div class="actions">
          <button v-if="error?.canRetry" type="button" @click="search">다시 시도</button>
          <button type="button" @click="emit('manual')">금액 직접 입력</button>
        </div>
      </div>
    </div>
  </BottomSheet>
</template>

<style scoped>
/* 결과 수가 바뀌어도 입력칸이 움직이지 않고, 휴대폰 자판에 가리지 않게 높이를 고정한다 */
.finder {
  height: min(480px, 62vh);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.search {
  flex: none;
  height: 52px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  border-radius: 16px;
  background: var(--color-bg);
  color: var(--color-text-faint);
}
.search:focus-within {
  outline: 2px solid var(--color-brand-focus);
}
.search input {
  flex: 1;
  height: 100%;
  border: 0;
  background: none;
  outline: none;
  font-size: 16px;
  color: var(--color-text);
}
.status {
  flex: none;
  font-size: 13px;
  color: var(--color-text-muted);
}
.nodes {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0;
}
.nodes button {
  width: 100%;
  min-height: 52px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 6px 4px;
  text-align: left;
  border-bottom: 1px solid var(--color-line-soft);
}
.nodes b {
  font-size: 15px;
}
.nodes small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.fallback {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-sub);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.actions button {
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-btn);
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 14px;
  font-weight: 700;
}
</style>
