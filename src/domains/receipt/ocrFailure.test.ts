import { describe, expect, it } from 'vitest'
import { ocrFailureGuide } from './ocrFailure'

describe('영수증 읽기 실패 안내(ocrErrorCode, 계약 D26)', () => {
  it.each(['OCR_UNREADABLE', 'OCR_IMAGE_CONVERSION_FAILED', 'OCR_UNSUPPORTED_IMAGE'])(
    '사진 문제(%s)는 다시 찍기를 안내한다',
    (code) => {
      const guide = ocrFailureGuide(code)
      expect(guide.text).toContain('다시 찍')
      expect(guide.actions).toEqual(['reupload', 'manual'])
    },
  )

  it.each(['OCR_RATE_LIMITED', 'OCR_PROVIDER_ERROR', 'OCR_TIMEOUT', 'OCR_INTERNAL_ERROR', 'OCR_NEW_CODE', null])(
    '서버 문제와 모르는 코드(%s)는 사진 탓을 하지 않고 직접 기록을 먼저 안내한다',
    (code) => {
      const guide = ocrFailureGuide(code)
      expect(guide.title).toBe('지금은 자동 읽기를 쓸 수 없어요')
      expect(guide.text).toContain('직접 기록')
      expect(guide.text).not.toContain('다시 찍')
      expect(guide.actions).toEqual(['manual', 'retry'])
    },
  )

  it('공급자 인증 실패는 다시 시도해도 소용없으므로 직접 기록만 권한다', () => {
    expect(ocrFailureGuide('OCR_PROVIDER_AUTH_FAILED')).toMatchObject({
      title: '지금은 자동 읽기를 쓸 수 없어요',
      actions: ['manual'],
    })
  })

  it('서버에 사진이 없으면 재시도가 아니라 다시 올리기를 권한다', () => {
    expect(ocrFailureGuide('IMAGE_NOT_AVAILABLE').actions).toEqual(['reupload', 'manual'])
  })
})
