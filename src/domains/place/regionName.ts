/** 지역 탭에 쓰는 짧은 이름. `/regions`의 최상위 시·도 이름만 줄이고, 그 밖의 이름은 그대로 쓴다. */
const SHORT_REGION_NAMES: Readonly<Record<string, string>> = {
  서울특별시: '서울',
  인천광역시: '인천',
  대전광역시: '대전',
  대구광역시: '대구',
  광주광역시: '광주',
  부산광역시: '부산',
  울산광역시: '울산',
  세종특별자치시: '세종',
  경기도: '경기',
  강원특별자치도: '강원',
  충청북도: '충북',
  충청남도: '충남',
  경상북도: '경북',
  경상남도: '경남',
  전북특별자치도: '전북',
  전라남도: '전남',
  제주특별자치도: '제주',
}

export function shortRegionName(name: string): string {
  return SHORT_REGION_NAMES[name] ?? name
}
