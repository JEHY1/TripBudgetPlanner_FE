<script setup>
import { computed } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { formatWon } from '@/shared/utils/format'
import { formatMonthDayWithWeekday } from '@/shared/utils/date'
import { compareFares, sourceOf } from '../fares'
import { LEG_NAMES, MODE_NAMES, departuresText, referenceText, savedText } from '../labels'

/** 한 방향의 운임 비교와 고른 금액. 수단마다 온 결과를 한 목록에 섞어 운임이 적은 순으로 보여 준다. */
const props = defineProps({
  leg: { type: /** @type {import('vue').PropType<import('../labels').Leg>} */ (String), required: true },
  date: { type: String, required: true },
  people: { type: Number, required: true },
  /** 이 방향의 수단별 조회 상태 */
  slots: {
    type: /** @type {import('vue').PropType<import('../composables/useFareLookup').FareSlot[]>} */ (Array),
    required: true,
  },
  pick: {
    type: /** @type {import('vue').PropType<import('../fares').FarePick | null>} */ (Object),
    default: null,
  },
})
const emit = defineEmits({
  /** @param {import('../fares').FareRow} row */
  select: (row) => !!row,
  /** 금액을 직접 넣는다. 목록의 줄에서 열었으면 그 줄도 넘긴다. */
  manual: (/** @type {{ mode?: string, row?: import('../fares').FareRow }} */ from) => !!from,
  edit: () => true,
  remove: () => true,
  /** @param {import('../composables/useFareLookup').FareRequest} request */
  retry: (request) => !!request,
})

const name = computed(() => LEG_NAMES[props.leg])
const rows = computed(() => compareFares(props.slots.flatMap((slot) => (slot.fares ? [slot.fares] : []))))

/** 목록에 담기지 않는 수단별 상태 */
const notices = computed(() =>
  props.slots.flatMap(({ request, state, fares, error }) => {
    const base = { key: request.slot, mode: MODE_NAMES[request.mode], request, error: null }
    if (state === 'loading') return [{ ...base, text: '운임을 조회하고 있어요…' }]
    if (state === 'waiting') return [{ ...base, text: '요청이 많아 잠시 뒤 다시 조회해요…' }]
    if (error) return [{ ...base, text: error.text, error }]
    const texts = []
    if (fares?.state === 'NO_RESULT') {
      texts.push(fares.freshness === 'SAVED' ? `조회된 편이 없어요(${savedText(fares.fetchedAt)}).` : '조회된 편이 없어요.')
    }
    if (fares?.incomplete) texts.push('일부 편이 빠졌을 수 있어요.')
    return texts.length ? [{ ...base, text: texts.join(' ') }] : []
  }),
)

const pickTitle = computed(() => {
  if (!props.pick) return ''
  const { mode, row } = props.pick
  return row ? `${MODE_NAMES[mode]} ${row.gradeName}` : MODE_NAMES[mode]
})
</script>

<template>
  <section class="card leg" :aria-labelledby="`leg-${leg}`">
    <h2 :id="`leg-${leg}`" tabindex="-1">
      {{ name }} <small v-if="date">{{ formatMonthDayWithWeekday(date) }}</small>
    </h2>

    <div v-if="pick" class="pick">
      <p>
        <b>고른 금액</b> {{ pickTitle }}
        <span v-if="sourceOf(pick) === 'MANUAL'" class="badge">직접 입력</span>
      </p>
      <p class="sum">
        {{ formatWon(pick.adultAmount) }} × {{ people }}명 = <b>{{ formatWon(pick.adultAmount * people) }}</b>
      </p>
      <div class="actions">
        <button type="button" :aria-label="`${name} 금액 고치기`" @click="emit('edit')">금액 고치기</button>
        <button type="button" :aria-label="`${name} 금액 빼기`" @click="emit('remove')">빼기</button>
      </div>
    </div>

    <ul class="notices" aria-live="polite">
      <li v-for="notice in notices" :key="notice.key" :class="{ failed: notice.error }">
        <p><b>{{ notice.mode }}</b> {{ notice.text }}</p>
        <button
          v-if="notice.error?.canRetry"
          type="button"
          :aria-label="`${name} ${notice.mode} 다시 시도`"
          @click="emit('retry', notice.request)"
        >
          다시 시도
        </button>
      </li>
    </ul>

    <template v-if="rows.length">
      <p class="order">공식 기준 운임이 적은 순 · 어른 1명, 편도</p>
      <ul class="rows" role="radiogroup" :aria-label="`${name} 운임`">
        <li v-for="row in rows" :key="row.key" role="presentation">
          <component :is="row.adultFare === null ? 'div' : 'label'" class="row">
            <input
              v-if="row.adultFare !== null"
              type="radio"
              class="sr-only"
              :name="`fare-${leg}`"
              :value="row.key"
              :checked="pick?.row?.key === row.key"
              @change="emit('select', row)"
            />
            <span v-if="row.adultFare !== null" class="radio" aria-hidden="true">
              <AppIcon name="check" :size="13" :stroke-width="3.2" />
            </span>
            <span class="text">
              <span class="head">
                <b>{{ MODE_NAMES[row.mode] }} {{ row.gradeName }}</b>
                <b v-if="row.adultFare !== null" class="fare">{{ formatWon(row.adultFare) }}</b>
                <span v-else class="unknown">운임 확인 필요</span>
              </span>
              <small>{{ row.route }}</small>
              <small v-if="row.departures.length">{{ departuresText(row.departures) }}</small>
              <small v-if="row.adultFare !== null && people > 1">
                {{ people }}명 {{ formatWon(row.adultFare * people) }}
              </small>
              <span v-if="row.basisDate" class="badge">{{ referenceText(row.basisDate) }}</span>
              <small v-if="row.savedAt">{{ savedText(row.savedAt) }}</small>
              <button
                v-if="row.adultFare === null"
                type="button"
                class="fill"
                :aria-label="`${name} ${MODE_NAMES[row.mode]} ${row.gradeName} 금액 직접 입력`"
                @click="emit('manual', { mode: row.mode, row })"
              >
                금액 직접 입력
              </button>
            </span>
          </component>
        </li>
      </ul>
    </template>

    <button type="button" class="manual" :aria-label="`${name} 금액 직접 입력`" @click="emit('manual', {})">
      금액 직접 입력
    </button>
  </section>
</template>

<style scoped>
.leg {
  padding: 18px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
h2 {
  font-size: 17px;
  font-weight: 800;
  outline: none;
  /* 조회한 뒤 여기로 스크롤할 때 카드 윗부분까지 보이게 한다 */
  scroll-margin-top: 18px;
}
h2 small {
  margin-left: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.order {
  font-size: 12px;
  color: var(--color-text-muted);
}
.pick {
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--color-brand-soft);
  font-size: 13px;
  line-height: 1.6;
}
.pick p:first-child > b {
  margin-right: 4px;
  color: var(--color-brand-strong);
}
.sum b {
  font-size: 16px;
}
.actions {
  display: flex;
  gap: 16px;
}
.actions button {
  min-height: 44px;
  font-weight: 700;
  color: var(--color-brand-strong);
}
.rows,
.notices {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}
.rows {
  gap: 2px;
}
.row {
  position: relative;
  min-height: 60px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 8px;
  border-radius: 16px;
}
label.row {
  cursor: pointer;
}
.row:has(input:checked) {
  background: var(--color-surface-sub);
}
.row:has(input:focus-visible) {
  outline: 2px solid var(--color-brand);
  outline-offset: -2px;
}
.radio {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid var(--color-dash);
  display: grid;
  place-items: center;
  color: transparent;
}
input:checked + .radio {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: #fff;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
/* 운임을 모르는 줄에는 고르는 동그라미가 없어 글을 같은 자리에서 시작한다 */
div.row {
  padding-left: 40px;
}
.head {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 8px;
  font-size: 15px;
}
.fare {
  white-space: nowrap;
}
.unknown {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-notice-text);
}
.text small {
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-muted);
}
.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 12px;
  font-weight: 600;
}
.fill {
  min-height: 44px;
  font-size: 13px;
  font-weight: 700;
  color: var(--color-brand);
}
.notices {
  gap: 6px;
}
/* 낭독기가 바뀐 상태를 읽도록 늘 두되, 비었을 때 간격은 없앤다 */
.notices:empty {
  margin-bottom: -10px;
}
.notices li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-surface-sub);
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-text-body);
}
.notices li.failed {
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
}
.notices p {
  flex: 1;
  min-width: 0;
}
.notices button {
  flex: none;
  min-height: 44px;
  padding: 0 4px;
  font-weight: 700;
  color: var(--color-brand);
}
.manual {
  min-height: 48px;
  border-radius: 14px;
  background: var(--color-bg);
  font-size: 14px;
  font-weight: 700;
  color: var(--color-text-sub);
}
</style>
