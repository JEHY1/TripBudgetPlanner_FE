const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'

/**
 * Tab 초점이 `root` 밖으로 나가지 않게 처음과 끝을 잇는다. Tab을 누른 `keydown`에서 부른다.
 * @param {HTMLElement | null} root
 * @param {KeyboardEvent} event
 */
export function keepFocusInside(root, event) {
  if (!root) return
  const items = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(FOCUSABLE)])
  const active = document.activeElement
  const edge = event.shiftKey ? items[0] : items[items.length - 1]
  if (root.contains(active) && active !== edge && !(event.shiftKey && active === root)) return
  event.preventDefault()
  ;(event.shiftKey ? items[items.length - 1] : items[0])?.focus()
}
