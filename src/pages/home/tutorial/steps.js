/**
 * @typedef {object} TutorialStep
 * @property {string} target 강조할 항목의 `data-tour` 값
 * @property {string} title
 * @property {string} text 두 문장 이하
 * @property {boolean} [example] 여행이 없어 예시로 보여 주는 항목인지
 *
 * @typedef {object} TutorialContext
 * @property {boolean} hasTrip
 * @property {boolean} canInvite 지금 여행에 사람을 초대할 수 있는지(여행이 없으면 참)
 * @property {boolean} chat 여행 도우미를 지금 쓸 수 있는지
 * @property {boolean} sharing 함께하기를 지금 쓸 수 있는지
 */

/**
 * 앱을 쓰는 순서대로 설명할 항목. 꺼진 기능은 빼므로 단계 수가 그만큼 준다.
 * @param {TutorialContext} context
 * @returns {TutorialStep[]}
 */
export function tutorialSteps({ hasTrip, canInvite, chat, sharing }) {
  const example = !hasTrip
  return [
    hasTrip
      ? { target: 'new-trip', title: '여행 만들기', text: '+ 버튼으로 새 여행을 만들어요. 예산은 나중에 정해도 돼요.' }
      : { target: 'first-trip', title: '여행 만들기', text: '이름과 날짜, 예산을 정하면 여행이 만들어져요. 예산은 나중에 정해도 돼요.' },
    {
      target: 'budget',
      title: '예산과 하루 권장액',
      text: '남은 예산과 하루에 쓸 수 있는 돈을 보여 줘요. 예산은 ‘예산 관리’에서 정하고 바꿔요.',
      example,
    },
    { target: 'explore', title: '장소 담기', text: '가고 싶은 곳을 찾아 여행에 담아요. 장소마다 예상 비용도 정할 수 있어요.', example },
    {
      target: 'record',
      title: '소비 기록과 영수증',
      text: '+ 버튼을 눌러 쓴 돈을 적어요. ‘영수증으로 기록하기’를 누르면 사진에서 금액을 읽어 줘요.',
    },
    { target: 'notifications', title: '알림', text: '예산의 80%를 쓰거나 예산을 넘기면 알려 드려요. 받은 알림은 여기서 봐요.' },
    { target: 'report', title: '리포트', text: '어디에 얼마를 썼는지 그래프로 봐요. 여행이 끝나면 결산도 할 수 있어요.' },
    ...(chat
      ? [{ target: 'chat', title: '여행 도우미', text: '비 올 때 갈 곳이나 축제를 AI에게 물어보세요. 여행을 만들기 전에도 쓸 수 있어요.' }]
      : []),
    ...(sharing
      ? [
          canInvite
            ? { target: 'members', title: '함께하기', text: '아이디나 링크로 친구를 초대해요. 장소와 소비, 예산을 함께 관리할 수 있어요.', example }
            : { target: 'members', title: '함께하는 사람', text: '이 여행을 함께 쓰는 사람을 봐요. 장소와 소비, 예산을 함께 관리할 수 있어요.' },
        ]
      : []),
  ]
}
