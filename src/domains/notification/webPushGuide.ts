import { isIosDevice, isStandaloneDisplay } from './webPush'
import type { WebPushResult } from './stores/webPushStore'

/**
 * 안내 문구를 나누는 기기 구분. 설치한 앱(`-app`)은 standalone으로 열린 화면이다.
 * 삼성 인터넷과 Chrome은 알림을 허용하는 자리가 달라 나누고, 그 밖의 Android 브라우저는 `android`로 묶는다.
 */
export type PushDevice =
  | 'samsung-app'
  | 'samsung-browser'
  | 'chrome-app'
  | 'chrome-browser'
  | 'android'
  | 'ios-app'
  | 'ios-safari'
  | 'desktop'
  | 'unknown'

/** UA와 실행 모드로 기기를 구분한다. 확실하지 않으면 `android`나 `unknown`으로 두어 일반 안내를 쓰게 한다. */
export function detectPushDevice(): PushDevice {
  const agent = navigator.userAgent
  const installed = isStandaloneDisplay()
  if (isIosDevice()) return installed ? 'ios-app' : 'ios-safari'
  if (/SamsungBrowser\//.test(agent)) {
    // 'PC 버전으로 보기'에서는 UA에 Android가 없지만 SamsungBrowser 표시는 남는다.
    return installed ? 'samsung-app' : 'samsung-browser'
  }
  if (/Android/.test(agent)) {
    const isChrome = /Chrome\/\d/.test(agent) && !/(EdgA|OPR|Whale|YaBrowser|DuckDuckGo|Firefox)\/|; wv\)/.test(agent)
    if (!isChrome) return 'android'
    return installed ? 'chrome-app' : 'chrome-browser'
  }
  return /Windows NT|Macintosh|X11|CrOS/.test(agent) ? 'desktop' : 'unknown'
}

/** 기기별로 알림을 허용하는 자리. 출처는 이 변경의 PR 본문에 적었다. */
const ALLOW_PATH: Record<PushDevice, string> = {
  'samsung-app':
    '휴대폰 설정 → 애플리케이션 → EnjoyTrip → 알림에서 알림을 허용하고, 삼성 인터넷 설정 → 사이트 및 다운로드 → 사이트 알림에서 이 사이트가 차단돼 있지 않은지 확인해 주세요.',
  'samsung-browser':
    '삼성 인터넷 설정 → 사이트 및 다운로드 → 사이트 알림에서 이 사이트가 차단돼 있지 않은지 확인해 주세요.',
  'chrome-app': '휴대폰 설정 → 알림 → 앱 알림 → EnjoyTrip에서 알림을 허용해 주세요.',
  'chrome-browser': 'Chrome 설정 → 사이트 설정 → 알림에서 이 사이트의 알림을 허용해 주세요.',
  android: '휴대폰 설정의 앱 알림과 브라우저의 사이트 설정에서 알림을 허용해 주세요.',
  'ios-app': '설정 → 알림 → EnjoyTrip에서 알림을 허용해 주세요.',
  'ios-safari': 'Safari에서 공유 버튼 → ‘홈 화면에 추가’를 누른 뒤, 홈 화면의 EnjoyTrip 앱에서 켜 주세요.',
  desktop: '브라우저의 사이트 설정에서 이 사이트의 알림을 허용해 주세요.',
  unknown: '기기나 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.',
}

const isInstalledApp = (device: PushDevice) => device.endsWith('-app')

/** 기다려도 되지 않을 때 해 볼 일 */
function reopenText(device: PushDevice) {
  const reopen = isInstalledApp(device)
    ? '앱을 완전히 닫았다가 다시 열어 시도해 주세요.'
    : '이 화면을 새로고침한 뒤 다시 시도해 주세요.'
  return device === 'samsung-app' ? `${reopen} 계속 안 되면 Chrome에서 이 사이트를 열어 설치해 보세요.` : reopen
}

/** 웹 푸시 결과의 안내 문구. `error`가 false면 실패가 아니라 다음에 할 일을 알려 주는 안내다. */
export function webPushGuide(result: WebPushResult, device: PushDevice): { text: string; error: boolean } | null {
  switch (result) {
    case 'enabled':
      return {
        text:
          device === 'samsung-app'
            ? `웹 푸시를 켰어요.\n알림이 오지 않으면 ${ALLOW_PATH[device]}`
            : '웹 푸시를 켰어요.',
        error: false,
      }
    case 'disabled':
      return { text: '웹 푸시를 껐어요.', error: false }
    case 'permission-pending': {
      const where = device === 'desktop' || device === 'unknown' ? '화면에' : '휴대폰에'
      return {
        text: `${where} 뜬 알림 허용 창을 확인해 주세요. 허용하면 이어서 켤게요.\n창이 없으면 ${ALLOW_PATH[device]}\n${reopenText(device)}`,
        error: false,
      }
    }
    case 'permission-granted':
      return { text: '알림이 허용됐어요. 스위치를 눌러 웹 푸시를 켜 주세요.', error: false }
    case 'dismissed':
      return {
        text: `알림을 아직 허용하지 않았어요. 스위치를 다시 눌러 허용해 주세요.\n창이 뜨지 않으면 ${ALLOW_PATH[device]}`,
        error: false,
      }
    case 'denied':
      return { text: `알림이 차단돼 있어 웹 푸시를 켤 수 없어요.\n${ALLOW_PATH[device]}`, error: true }
    case 'worker-timeout':
      return { text: `알림을 받을 준비가 끝나지 않았어요. ${reopenText(device)}`, error: true }
    case 'subscribe-timeout':
      return {
        text: `이 기기를 알림 서비스에 등록하는 데 오래 걸리고 있어요. 인터넷 연결을 확인하고 조금 더 기다려 주세요. ${reopenText(device)}`,
        error: true,
      }
    case 'server-timeout':
      return { text: '서버 응답이 늦어지고 있어요. 인터넷 연결을 확인하고 조금 더 기다려 주세요.', error: true }
    case 'disable-failed':
      return {
        text: '웹 푸시를 껐는지 서버에서 확인하지 못했어요. 인터넷 연결을 확인하고 앱을 다시 열어 스위치를 확인해 주세요.',
        error: true,
      }
    case 'unsupported':
      return { text: '이 브라우저는 웹 푸시를 지원하지 않아요. 앱 안 알림은 계속 받을 수 있어요.', error: true }
    case 'ios-install-required':
      return { text: 'iPhone·iPad에서는 홈 화면에 추가한 앱에서만 웹 푸시를 켤 수 있어요.', error: true }
    case 'unavailable':
      return { text: '지금은 웹 푸시를 사용할 수 없어요. 앱 안 알림은 계속 받을 수 있어요.', error: true }
    case 'error':
      return { text: '웹 푸시를 켜지 못했어요. 잠시 후 다시 시도해 주세요.', error: true }
    case 'cancelled':
      return null
  }
}
