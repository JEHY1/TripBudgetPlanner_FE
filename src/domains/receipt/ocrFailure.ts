export interface OcrFailureGuide {
  title: string
  text: string
  /** 권할 행동을 순서대로. 첫 번째를 가장 눈에 띄게 보여 준다. */
  actions: ReadonlyArray<'manual' | 'retry' | 'reupload'>
}

/** 서버 쪽 문제. 모르는 코드도 여기에 넣는다(계약 D26). */
const SERVER_SIDE: OcrFailureGuide = {
  title: '지금은 자동 읽기를 쓸 수 없어요',
  text: '사진 문제가 아니에요. 금액과 날짜를 직접 기록해 주세요.',
  actions: ['manual', 'retry'],
}

const GUIDES = new Map<string, OcrFailureGuide>([
  [
    'OCR_UNREADABLE',
    {
      title: '영수증을 읽지 못했어요',
      text: '사진이 흐리거나 영수증이 잘렸을 수 있어요. 다시 찍어 주세요.',
      actions: ['reupload', 'manual'],
    },
  ],
  [
    'OCR_IMAGE_CONVERSION_FAILED',
    {
      title: '이 사진은 읽을 수 없어요',
      text: '파일이 손상됐거나 너무 커요. 다시 찍거나 다른 사진을 올려 주세요.',
      actions: ['reupload', 'manual'],
    },
  ],
  [
    'OCR_UNSUPPORTED_IMAGE',
    {
      title: '이 사진은 읽을 수 없어요',
      text: '지원하지 않는 형식이에요. 다시 찍거나 JPG·PNG 사진을 올려 주세요.',
      actions: ['reupload', 'manual'],
    },
  ],
  // 운영자가 고칠 때까지 다시 시도해도 풀리지 않는다.
  ['OCR_PROVIDER_AUTH_FAILED', { ...SERVER_SIDE, actions: ['manual'] }],
  // 서버에 원본이 없어 재시도로는 풀리지 않고, 같은 사진이라도 다시 올려야 한다.
  [
    'IMAGE_NOT_AVAILABLE',
    {
      title: '올린 사진을 찾을 수 없어요',
      text: '사진 문제가 아니에요. 같은 사진을 다시 올리거나 직접 기록해 주세요.',
      actions: ['reupload', 'manual'],
    },
  ],
])

/** 계약 `Receipt.ocrErrorCode`(D26)별 안내. `status`가 `FAILED`일 때만 쓴다. */
export function ocrFailureGuide(code: string | null): OcrFailureGuide {
  return (code !== null && GUIDES.get(code)) || SERVER_SIDE
}
