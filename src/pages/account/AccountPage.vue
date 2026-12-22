<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import { useStepRoute } from '@/shared/composables/useStepRoute'
import { ApiError } from '@/shared/api/client'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { useWebPushStore } from '@/domains/notification/stores/webPushStore'
import { watchNotificationPermission } from '@/domains/notification/webPush'
import { detectPushDevice, webPushGuide } from '@/domains/notification/webPushGuide'
import type { NotificationPreferencesInput } from '@/domains/notification/api'
import WithdrawalPanel from './components/WithdrawalPanel.vue'
import { useWithdrawal } from './composables/useWithdrawal'

const router = useRouter()
const auth = useAuthStore()
const nickname = ref(auth.user?.nickname ?? '')
const currentPassword = ref('')
const newPassword = ref('')
const pending = ref(false)
const message = ref('')
const messageIsError = ref(false)

function errorText(error: unknown) {
  if (!(error instanceof ApiError)) return '요청을 완료하지 못했어요. 다시 시도해 주세요.'
  if (error.code === 'INVALID_CURRENT_PASSWORD') return '현재 비밀번호를 확인해 주세요.'
  if (error.code === 'NETWORK_ERROR') return '서버에 연결할 수 없습니다.'
  if (error.code === 'CSRF_VALIDATION_FAILED') return '요청을 검증할 수 없습니다. 다시 로그인해 주세요.'
  return '요청을 완료하지 못했어요. 입력한 정보를 확인해 주세요.'
}

async function saveNickname() {
  const value = nickname.value.trim()
  message.value = ''
  if (!value || value.length > 50) {
    message.value = '닉네임을 1~50자로 입력해 주세요.'
    messageIsError.value = true
    return
  }

  pending.value = true
  try {
    await auth.updateNickname(value)
    message.value = '닉네임을 변경했어요.'
    messageIsError.value = false
  } catch (error) {
    message.value = errorText(error)
    messageIsError.value = true
  } finally {
    pending.value = false
  }
}

async function savePassword() {
  message.value = ''
  if (newPassword.value.length < 8 || new TextEncoder().encode(newPassword.value).length > 72) {
    message.value = '새 비밀번호는 8자 이상, UTF-8 기준 72바이트 이하로 입력해 주세요.'
    messageIsError.value = true
    return
  }

  pending.value = true
  try {
    await auth.changePassword(currentPassword.value, newPassword.value)
    await router.replace({ name: 'login', query: { message: 'password-updated' } })
  } catch (error) {
    message.value = errorText(error)
    messageIsError.value = true
  } finally {
    pending.value = false
  }
}

async function logout() {
  pending.value = true
  try {
    await auth.logout()
    // 화면과 메모리에 남은 이전 사용자의 내용까지 비우도록 앱을 새로 연다.
    window.location.replace(router.resolve({ name: 'login' }).href)
  } catch {
    // 서버 세션이 남아 있을 수 있다. 새로 열면 다시 로그인된 상태가 되므로 앱 안에서 이동한다.
    await router.replace({ name: 'login', query: { message: 'logout-unconfirmed' } })
  } finally {
    pending.value = false
  }
}

/* 알림 설정: 켜고 끌 때마다 전체 값을 PUT (webPushEnabled 포함 불리언 5개 필수, timeZone은 읽기 전용이라 보내지 않음) */
const notificationStore = useNotificationStore()
const { preferences } = storeToRefs(notificationStore)
const preferencesError = ref(false)
const preferencesSaving = ref(false)
type TypePreferenceKey = Exclude<keyof NotificationPreferencesInput, 'webPushEnabled'>
const PREFERENCE_ITEMS: Array<{ key: TypePreferenceKey; label: string; sub: string }> = [
  { key: 'dailyReportInAppEnabled', label: '일일 소비 리포트', sub: '여행 중 매일 23시에 그날의 소비를 정리해 드려요.' },
  { key: 'budget80Enabled', label: '예산 80% 사용', sub: '전체 예산의 80%를 쓰면 알려 드려요.' },
  { key: 'budgetExceededEnabled', label: '예산 초과', sub: '전체 예산을 넘기면 알려 드려요.' },
  { key: 'dailyTargetExceededEnabled', label: '하루 권장액 초과', sub: '그날 쓴 돈이 지출 전 하루 권장액을 넘기면 알려 드려요.' },
]

async function loadPreferences() {
  preferencesError.value = false
  try {
    await notificationStore.loadPreferences()
  } catch {
    preferencesError.value = true
  }
}

let stopWatchingPermission: () => void = () => undefined

onMounted(async () => {
  webPush.openScreen()
  // 설정 앱에서 허용하고 돌아오면 권한과 구독을 다시 읽는다(권한 창은 띄우지 않는다).
  stopWatchingPermission = watchNotificationPermission(() => void webPush.refreshDevice())
  await loadPreferences()
  await webPush.refreshDevice()
})

onBeforeUnmount(() => {
  stopWatchingPermission()
  webPush.closeScreen()
})

async function togglePreference(key: TypePreferenceKey) {
  const current = preferences.value
  if (!current || preferencesSaving.value) return
  preferencesSaving.value = true
  message.value = ''
  try {
    await notificationStore.savePreferences({
      dailyReportInAppEnabled: current.dailyReportInAppEnabled,
      budget80Enabled: current.budget80Enabled,
      budgetExceededEnabled: current.budgetExceededEnabled,
      dailyTargetExceededEnabled: current.dailyTargetExceededEnabled,
      webPushEnabled: current.webPushEnabled,
      [key]: !current[key],
    })
  } catch (error) {
    message.value = errorText(error)
    messageIsError.value = true
  } finally {
    preferencesSaving.value = false
  }
}

/* 웹 푸시: 이 기기 구독(webPushStore) + 사용자 설정 webPushEnabled */
const webPush = useWebPushStore()
const {
  support: webPushSupport,
  permission: webPushPermission,
  unavailable: webPushUnavailable,
  busy: webPushBusy,
  enabling: webPushEnabling,
  step: webPushStep,
  result: webPushResult,
  subscribed: webPushSubscribed,
} = storeToRefs(webPush)

/** 서버 설정이 켜져 있고 이 기기가 등록돼 받을 수 있을 때만 켜진 것으로 보여 준다. */
const webPushChecked = computed(
  () =>
    !!preferences.value?.webPushEnabled &&
    webPushSubscribed.value &&
    !webPushEnabling.value &&
    webPushSupport.value === 'supported' &&
    webPushPermission.value === 'granted' &&
    !webPushUnavailable.value,
)

const pushDevice = detectPushDevice()

/** 스위치 아래 안내. 진행 중이면 지금 단계를, 끝났거나 오래 걸리면 결과와 다음에 할 일을 보여 준다. */
const webPushNotice = computed(() => {
  if (webPushResult.value) return webPushGuide(webPushResult.value, pushDevice)
  if (webPushBusy.value && webPushEnabling.value) {
    const text =
      webPushStep.value === 'permission' ? '알림 허용 창이 뜨면 허용을 눌러 주세요.' : '이 기기를 등록하고 있어요…'
    return { text, error: false }
  }
  if (webPushSupport.value === 'supported' && webPushPermission.value === 'denied') {
    return { text: webPushGuide('denied', pushDevice)?.text, error: false }
  }
  return null
})

/**
 * 웹 푸시 토글. 켤 때는 이 클릭 안에서 바로 권한을 요청한다(사용자 동작 필요).
 * 결과와 늦게 끝난 결과는 `webPushNotice`로 보여 주고, 켜지지 않았으면 토글을 끈 상태로 되돌린다.
 */
async function toggleWebPush(event: Event) {
  const input = event.target as HTMLInputElement
  if (!preferences.value || preferencesSaving.value || webPushBusy.value) {
    input.checked = webPushChecked.value
    return
  }
  message.value = ''
  try {
    if (!webPushChecked.value) await webPush.enable()
    else await webPush.disable()
  } catch {
    // 끄기 실패는 `disable-failed` 안내로 보여 준다.
  } finally {
    input.checked = webPushChecked.value
  }
}

/* 회원 탈퇴: 계정(1) → 안내와 비밀번호(2) → 마지막 확인 시트(3). 뒤로 가기는 한 단계씩 돌아간다. */
const {
  phase: withdrawalPhase,
  busy: withdrawalBusy,
  password: withdrawalPassword,
  fieldError: withdrawalFieldError,
  formError: withdrawalFormError,
  outcome: withdrawalOutcome,
  ...withdrawal
} = useWithdrawal(() => {
  if (step.value === 3) steps.goTo(2)
})
// 처리 중에는 뒤로 가기나 알림 클릭으로 화면이 바뀌지 않게 한다.
onBeforeRouteUpdate(() => !withdrawalBusy.value)
onBeforeRouteLeave(() => !withdrawalBusy.value)
const steps = useStepRoute({
  base: 1,
  last: () => 3,
  canEnter: (target) => target < 3 || !!withdrawalPassword.value,
})
const { step } = steps
onMounted(steps.ensureEnterable)

const withdrawalEntry = ref<HTMLButtonElement | null>(null)
watch(step, async (now) => {
  if (now !== 1) return
  withdrawal.leave()
  await nextTick()
  withdrawalEntry.value?.focus()
})

function requestWithdrawal() {
  if (withdrawal.validate()) steps.goTo(3)
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <WithdrawalPanel
      v-if="step > 1"
      v-model:password="withdrawalPassword"
      :confirming="step === 3"
      :phase="withdrawalPhase"
      :field-error="withdrawalFieldError"
      :form-error="withdrawalFormError"
      :outcome="withdrawalOutcome"
      @back="steps.goTo(1)"
      @request="requestWithdrawal"
      @cancel="steps.goTo(2)"
      @confirm="withdrawal.submit"
      @recheck="withdrawal.recheck"
    />
    <SubPageHeader v-if="step === 1" title="내 계정" @back="goBack" />
    <main v-if="step === 1" class="account-content">
      <section class="profile-card">
        <span class="avatar" aria-hidden="true">{{ (auth.user?.nickname ?? '나').slice(0, 1) }}</span>
        <div class="profile-copy">
          <h1>{{ auth.user?.nickname }}</h1>
          <p>{{ auth.user?.loginId }}</p>
        </div>
      </section>

      <form class="form-card" @submit.prevent="saveNickname">
        <h2>닉네임 변경</h2>
        <label for="nickname">닉네임</label>
        <input id="nickname" v-model="nickname" maxlength="50" autocomplete="nickname" :disabled="pending" />
        <button type="submit" :disabled="pending">저장</button>
      </form>

      <form class="form-card" @submit.prevent="savePassword">
        <h2>비밀번호 변경</h2>
        <label for="current-password">현재 비밀번호</label>
        <input
          id="current-password"
          v-model="currentPassword"
          type="password"
          autocomplete="current-password"
          required
          :disabled="pending"
        />
        <label for="new-password">새 비밀번호</label>
        <input
          id="new-password"
          v-model="newPassword"
          type="password"
          autocomplete="new-password"
          minlength="8"
          required
          :disabled="pending"
        />
        <button type="submit" :disabled="pending">변경하고 다시 로그인</button>
      </form>

      <section class="form-card">
        <h2>알림 설정</h2>
        <p v-if="preferencesError" class="pref-state" role="alert">
          알림 설정을 불러오지 못했어요.
          <button type="button" class="pref-retry" @click="loadPreferences">다시 시도</button>
        </p>
        <p v-else-if="!preferences" class="pref-state">불러오는 중이에요…</p>
        <template v-else>
          <label v-for="item in PREFERENCE_ITEMS" :key="item.key" class="pref-row">
            <span class="pref-text">
              <b>{{ item.label }}</b>
              <small>{{ item.sub }}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              :checked="preferences[item.key]"
              :disabled="preferencesSaving || webPushBusy"
              @change="togglePreference(item.key)"
            />
          </label>
          <div class="pref-push">
            <label v-if="webPushSupport === 'supported' && !webPushUnavailable" class="pref-row">
              <span class="pref-text">
                <b>웹 푸시</b>
                <small>앱을 닫아도 이 기기로 알림을 보내 드려요.</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                :checked="webPushChecked"
                :disabled="preferencesSaving || webPushBusy"
                @change="toggleWebPush"
              />
            </label>
            <div v-else class="pref-row">
              <span class="pref-text">
                <b>웹 푸시</b>
                <small v-if="webPushSupport === 'ios-install-required'">
                  Safari에서 공유 버튼 → ‘홈 화면에 추가’를 누른 뒤, 홈 화면의 EnjoyTrip 앱에서 켜 주세요.
                </small>
                <small v-else-if="webPushUnavailable">지금은 웹 푸시를 사용할 수 없어요. 앱 안 알림은 계속 받아요.</small>
                <small v-else>이 브라우저는 웹 푸시를 지원하지 않아요. 앱 안 알림은 계속 받아요.</small>
              </span>
            </div>
            <div class="push-notice" role="status">
              <p v-if="webPushNotice" :class="{ error: webPushNotice.error }">{{ webPushNotice.text }}</p>
            </div>
            <button
              v-if="webPushEnabling && !webPushBusy"
              type="button"
              class="pref-retry push-cancel"
              @click="webPush.cancelEnable()"
            >
              켜기 취소
            </button>
            <small class="pref-note">
              iPhone·iPad는 iOS/iPadOS 16.4 이상에서 홈 화면에 추가한 앱으로 열었을 때만 웹 푸시를 받을 수 있어요.
            </small>
          </div>
          <small class="pref-note">알림 시간 기준: 한국 시간(Asia/Seoul). 끈 알림은 새로 만들어지지 않고, 이미 받은 알림은 남아요.</small>
        </template>
      </section>

      <section class="form-card">
        <h2>앱 사용법</h2>
        <p class="tour-note">앱에서 쓸 수 있는 기능을 2분 안팎으로 안내해 드려요.</p>
        <!-- 뒤로 가기가 이 화면이 아니라 홈으로 가도록 기록을 바꾼다 -->
        <button type="button" :disabled="pending" @click="router.replace({ name: 'home', query: { tour: '1' } })">튜토리얼 다시 보기</button>
      </section>

      <p v-if="message" class="message" :class="{ error: messageIsError }" role="status">{{ message }}</p>
      <button class="logout" type="button" :disabled="pending" @click="logout">로그아웃</button>
      <div class="withdrawal-entry">
        <button ref="withdrawalEntry" type="button" :disabled="pending" @click="steps.goTo(2)">회원 탈퇴</button>
      </div>
    </main>
  </FullScreenLayout>
</template>

<style scoped>
.pref-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  color: var(--color-text-muted);
}
.pref-retry {
  min-height: 44px;
  padding: 0 8px;
  font-weight: 700;
  color: var(--color-brand);
}
.pref-row {
  color: var(--color-text);
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
}
.pref-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pref-text b {
  font-size: 15px;
}
.pref-text small,
.pref-note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-faint);
}
.tour-note {
  font-size: 13px;
  color: var(--color-text-muted);
}
.push-notice p {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-brand-soft);
  color: var(--color-text);
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-line;
  word-break: keep-all;
}
.push-notice p.error {
  background: var(--color-danger-soft);
  color: var(--color-danger);
}
.push-cancel {
  justify-self: start;
}
.pref-push {
  display: grid;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--color-line);
}
.pref-row input {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  accent-color: var(--color-brand);
}
.account-content {
  display: grid;
  gap: 16px;
  overflow-y: auto;
  padding: 16px;
}
.profile-card,
.form-card {
  padding: 20px;
  border-radius: var(--radius-card);
  background: var(--color-surface);
}
.profile-card {
  display: flex;
  align-items: center;
  gap: 14px;
}
.avatar {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 20px;
  font-weight: 700;
}
.profile-copy h1 {
  font-size: 17px;
}
.profile-copy p {
  margin-top: 5px;
  color: var(--color-text-muted);
  font-size: 13px;
}
.form-card {
  display: grid;
  gap: 11px;
}
.form-card h2 {
  margin-bottom: 3px;
  font-size: 15px;
}
label {
  color: var(--color-text-muted);
  font-size: 12px;
}
input {
  height: 46px;
  padding: 0 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-btn);
  background: var(--color-surface);
}
.form-card button,
.logout {
  min-height: 44px;
  border-radius: var(--radius-btn);
  font-size: 14px;
  font-weight: 700;
}
.form-card button {
  margin-top: 4px;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.message {
  padding: 12px;
  color: var(--color-brand-strong);
  font-size: 13px;
}
.message.error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
  border-radius: var(--radius-btn);
}
.logout {
  border: 1px solid var(--color-line);
  background: var(--color-surface);
  color: var(--color-danger);
}
/* 로그아웃을 누르려다 잘못 누르지 않게 떨어뜨린다 */
.withdrawal-entry {
  margin-top: 24px;
  padding-top: 12px;
  border-top: 1px solid var(--color-line);
  text-align: center;
}
.withdrawal-entry button {
  min-height: 44px;
  padding: 0 16px;
  color: var(--color-text-muted);
  font-size: 13px;
  text-decoration: underline;
}
button:disabled {
  opacity: 0.58;
}
</style>
