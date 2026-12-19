/** 지금 화면과 메모리를 버리고 앱을 새로 연다. 지금 기록은 새 주소로 바뀐다. */
export function replaceDocument(url: string) {
  window.location.replace(url)
}
