import { useChatStore } from '@/domains/chat/stores/chatStore'
import { getVapidPublicKey } from '@/domains/notification/api'
import { detectWebPushSupport } from '@/domains/notification/webPush'
import { detectPushDevice } from '@/domains/notification/webPushGuide'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { getPriceSources } from '@/domains/transport/api'

/**
 * 튜토리얼에서 설명해도 되는 기능. 서버가 켜졌다고 답한 것만 켜진 것으로 본다.
 * @typedef {object} TutorialFeatures
 * @property {boolean} chat 여행 도우미
 * @property {boolean} weather 여행 도우미가 날씨 예보도 답하는지
 * @property {boolean} sharing 함께하기
 * @property {{ transport: boolean, performance: boolean, placeFee: boolean }} costs 비용 찾기의 세 가지
 * @property {'ready' | 'install-first' | 'off'} push 웹 푸시. `install-first`는 홈 화면에 추가해야 켤 수 있는 iPhone과 iPad
 * @property {'safari' | 'menu' | 'desktop' | 'installed'} install 이 기기에서 앱을 설치하는 방법
 */

/** @returns {TutorialFeatures['install']} */
function installWay() {
  const device = detectPushDevice()
  if (window.matchMedia?.('(display-mode: standalone)').matches || device.endsWith('-app')) return 'installed'
  if (device === 'ios-safari') return 'safari'
  return device === 'desktop' || device === 'unknown' ? 'desktop' : 'menu'
}

/**
 * 켜진 기능을 한꺼번에 확인한다. 모두 서버 설정만 읽는 요청이고 외부 API를 부르지 않는다.
 * 실패했거나 `waitMs` 안에 답하지 않은 것은 꺼진 것으로 보고, 나머지는 받은 답을 쓴다. 던지지 않는다.
 * @param {number} waitMs
 * @returns {Promise<TutorialFeatures>}
 */
export async function loadTutorialFeatures(waitMs) {
  const chat = useChatStore()
  const sharing = useSharingStore()
  const support = detectWebPushSupport()
  let costs = { transport: false, performance: false, placeFee: false }
  let pushReady = false

  const closing = new AbortController()
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  await Promise.race([
    Promise.allSettled([
      sharing.ensure(),
      chat.loadStatus(),
      getPriceSources(closing.signal).then((sources) => {
        costs = {
          transport: sources.transport.some(({ status }) => status === 'AVAILABLE'),
          performance: sources.performanceAvailable,
          placeFee: sources.placeFeeAvailable,
        }
      }),
      // 이 브라우저가 웹 푸시를 지원하지 않으면 물을 필요가 없다. 꺼진 서버는 503으로 답한다.
      support !== 'unsupported' && getVapidPublicKey().then(() => (pushReady = true)),
    ]),
    new Promise((resolve) => (timer = setTimeout(resolve, waitMs))),
  ])
  clearTimeout(timer)
  closing.abort()

  const chatReady = chat.statusState === 'ready' && chat.status?.available === true
  return {
    chat: chatReady,
    weather: chatReady && chat.status?.weatherAvailable === true,
    sharing: sharing.available,
    costs,
    push: !pushReady ? 'off' : support === 'supported' ? 'ready' : 'install-first',
    install: installWay(),
  }
}
