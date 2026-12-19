import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectPushDevice, webPushGuide, type PushDevice } from './webPushGuide'

const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36'
const SAMSUNG =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/143.0.0.0 Mobile Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'

function stubDevice(userAgent: string, standalone: boolean, platform = 'Linux armv81', maxTouchPoints = 5) {
  vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }) })
}

afterEach(() => vi.unstubAllGlobals())

describe('기기 구분', () => {
  it.each<[string, string, boolean, PushDevice]>([
    ['삼성 인터넷 설치 앱', SAMSUNG, true, 'samsung-app'],
    ['삼성 인터넷', SAMSUNG, false, 'samsung-browser'],
    ['Chrome 설치 앱', CHROME, true, 'chrome-app'],
    ['Chrome', CHROME, false, 'chrome-browser'],
    ['Edge 설치 앱', `${CHROME} EdgA/150.0`, true, 'android'],
    ['Android Firefox', 'Mozilla/5.0 (Android 15; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0', false, 'android'],
    ['iPhone 홈 화면 앱', IPHONE, true, 'ios-app'],
    ['iPhone Safari', IPHONE, false, 'ios-safari'],
    ['컴퓨터', WINDOWS, false, 'desktop'],
    ['모르는 기기', 'Something/1.0', false, 'unknown'],
  ])('%s', (_name, userAgent, standalone, expected) => {
    stubDevice(userAgent, standalone)
    expect(detectPushDevice()).toBe(expected)
  })

  it('데스크톱 UA를 쓰는 iPad도 iOS로 본다', () => {
    stubDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15', true, 'MacIntel')
    expect(detectPushDevice()).toBe('ios-app')
  })
})

describe('기기별 안내', () => {
  const text = (device: PushDevice) => webPushGuide('permission-pending', device)!.text

  it('권한 답을 기다리는 안내는 오류가 아니며 기기에 맞는 허용 자리를 알려 준다', () => {
    expect(webPushGuide('permission-pending', 'samsung-app')!.error).toBe(false)
    expect(text('samsung-app')).toContain('애플리케이션 → EnjoyTrip → 알림')
    expect(text('samsung-app')).toContain('삼성 인터넷 설정 → 사이트 및 다운로드 → 사이트 알림')
    expect(text('samsung-app')).toContain('Chrome에서 이 사이트를 열어 설치')
    expect(text('samsung-browser')).not.toContain('EnjoyTrip')
    expect(text('chrome-app')).toContain('설정 → 알림 → 앱 알림 → EnjoyTrip')
    expect(text('chrome-browser')).toContain('Chrome 설정 → 사이트 설정 → 알림')
    expect(text('ios-app')).toContain('설정 → 알림 → EnjoyTrip')
    expect(text('ios-safari')).toContain('홈 화면에 추가')
    expect(text('desktop')).toContain('화면에 뜬')
  })

  it('구분하지 못한 기기에는 특정 브라우저 이름을 쓰지 않는다', () => {
    for (const device of ['android', 'unknown'] as const) expect(text(device)).not.toMatch(/삼성|Chrome|Safari/)
  })
})
