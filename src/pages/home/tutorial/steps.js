/**
 * @typedef {object} TutorialStep
 * @property {string} target 강조할 항목의 `data-tour` 값
 * @property {string} title
 * @property {string} text 두 문장 이하
 * @property {boolean} [example] 여행이 없어 예시로 보여 주는 항목인지
 *
 * @typedef {import('./features').TutorialFeatures} TutorialFeatures
 *
 * @typedef {TutorialFeatures & {
 *   hasTrip: boolean,
 *   owner: boolean,
 *   shared: boolean,
 * }} TutorialContext `owner`는 지금 여행을 만든 사람인지(여행이 없으면 참), `shared`는 여럿이 쓰는 여행인지
 */

/**
 * 낱말을 "가와 나를", "가, 나, 다를"처럼 잇는다. 받침에 맞는 조사를 붙인다.
 * @param {string[]} names 한글로 끝나는 낱말 하나 이상
 */
export function joinAsObject(names) {
  /** @param {string} word */
  const hasFinal = (word) => (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 0
  const joined = names.length === 2 ? `${names[0]}${hasFinal(names[0]) ? '과' : '와'} ${names[1]}` : names.join(', ')
  return joined + (hasFinal(joined) ? '을' : '를')
}

/**
 * 비용 찾기에서 켜진 것만 설명한다. 셋 다 꺼졌으면 단계를 만들지 않는다.
 * @param {TutorialFeatures['costs']} costs
 * @param {boolean} example
 * @returns {TutorialStep[]}
 */
function costSteps({ transport, performance, placeFee }, example) {
  const names = [...(transport ? ['교통 운임'] : []), ...(performance ? ['공연'] : []), ...(placeFee ? ['입장료'] : [])]
  if (!names.length) return []
  const festival = placeFee ? ' 담은 축제 기간도 입장료에서 봐요.' : ' 고른 금액은 예산에 넣을 수 있어요.'
  return [{ target: 'costs', title: '비용 찾기', text: `${joinAsObject(names)} 비용이 적은 순서로 봐요.${festival}`, example }]
}

/** @type {Record<TutorialFeatures['push'], string>} */
const PUSH_TEXT = {
  ready: ' ‘웹 푸시’를 켜면 앱을 닫아도 알림이 와요.',
  'install-first': ' ‘웹 푸시’는 홈 화면에 추가한 앱에서 켜요.',
  off: '',
}

/** @type {Record<TutorialFeatures['install'], string>} */
const INSTALL_TEXT = {
  safari: ' Safari 공유 버튼으로 홈 화면에 추가해 앱처럼 써요.',
  menu: ' 브라우저 메뉴로 홈 화면에 추가해 앱처럼 써요.',
  desktop: ' 휴대폰에서는 홈 화면에 추가해 앱처럼 써요.',
  installed: '',
}

/**
 * 앱을 쓰는 순서대로 설명할 항목. 같은 곳에서 쓰는 기능은 한 단계에 묶는다.
 * 꺼진 기능은 빼므로 단계 수가 그만큼 준다.
 * @param {TutorialContext} context
 * @returns {TutorialStep[]}
 */
export function tutorialSteps({ hasTrip, owner, shared, chat, weather, sharing, costs, push, install }) {
  const example = !hasTrip
  return [
    hasTrip
      ? { target: 'new-trip', title: '여행 만들기', text: '새 여행을 만들어요. 예산은 나중에 정해도 돼요.' }
      : { target: 'first-trip', title: '여행 만들기', text: '이름과 날짜를 정해 만들어요. 예산은 나중에 정해도 돼요.' },
    {
      target: 'trips',
      title: '여행 관리',
      text: '눌러서 여행을 바꿔요. 내가 만든 여행은 삭제하고, 결산 전이면 편집도 해요.',
    },
    {
      target: 'budget',
      title: '예산과 하루 권장액',
      text: '하루에 쓸 수 있는 돈을 알려 줘요. ‘예산 관리’에서 전체 예산, 장소별 비용, 공통 비용을 정해요.',
      example,
    },
    { target: 'explore', title: '장소 찾기와 담기', text: '지역, 유형, 이름으로 찾아요. 예상 비용을 정해 담아요.', example },
    {
      target: 'places',
      title: '담은 장소',
      text: '여행 중에 체크하면 방문 완료예요. 장소를 눌러 방문일을 정하거나 빼요.',
      example,
    },
    ...costSteps(costs, example),
    {
      target: 'record',
      title: '소비 기록과 영수증',
      text: '쓴 돈을 직접 적어요. ‘영수증으로 기록하기’는 사진에서 금액을 읽어 줘요.',
    },
    {
      target: 'history',
      title: '소비 내역',
      text: `기록을 검색하고 고치거나 지워요.${sharing || shared ? ' 함께 쓰는 여행은 기록한 사람도 보여요.' : ''}`,
    },
    {
      target: 'notifications',
      title: '알림',
      text: '예산의 80%를 쓰거나 예산, 하루 권장액을 넘기면 알려요. 여행 중 밤 11시에는 소비 리포트가 와요.',
    },
    { target: 'account', title: '알림 설정', text: `알림을 종류별로 켜고 꺼요.${PUSH_TEXT[push]}` },
    {
      target: 'report',
      title: '리포트와 결산',
      text: `유형별, 장소별, 일자별로 중간 점검해요. ${
        owner ? '여행을 마치면 결산하고, 다시 시작할 수도 있어요.' : '결산은 여행을 만든 사람만 할 수 있어요.'
      }`,
    },
    ...(chat
      ? [
          {
            target: 'chat',
            title: '여행 도우미',
            text: `갈 곳, 축제${weather ? ', 날씨' : ''}, 앱 사용법을 AI에게 물어봐요. 대화는 여행마다 이어지고, 여행 없이도 돼요.`,
          },
        ]
      : []),
    ...(sharing
      ? [
          owner
            ? {
                target: 'members',
                title: '함께하기',
                text: '아이디나 링크로 초대해 장소, 소비, 예산을 함께 관리해요. 멤버도 관리하고, 받은 초대는 ‘알림’에 있어요.',
                example,
              }
            : {
                target: 'members',
                title: '함께하는 사람',
                text: '장소, 소비, 예산을 함께 관리해요. 초대와 내보내기는 만든 사람만 하고, 나는 나갈 수 있어요.',
              },
        ]
      : []),
    {
      target: 'account',
      title: install === 'installed' ? '계정' : '계정과 앱 설치',
      text: `닉네임, 비밀번호, 로그아웃, 탈퇴, 튜토리얼 다시 보기가 있어요.${INSTALL_TEXT[install]}`,
    },
  ]
}
