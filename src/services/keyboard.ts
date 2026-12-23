/** Keyboard support for the custom elements produced by uni-app's H5 renderer. */
export function enableKeyboard() {
  if (document.documentElement.dataset.qxKeyboard) return
  document.documentElement.dataset.qxKeyboard = 'on'
  const buttons = 'uni-button,uni-switch,uni-picker'
  const focusable = '[tabindex="0"],input,textarea,button,a[href]'
  let current: HTMLElement | null = null,
    restore: HTMLElement | null = null
  let oldScroll = ''
  const shown = (el: HTMLElement) =>
    !!el.getClientRects().length && !el.closest('[aria-hidden=true]') && !el.hasAttribute('disabled')
  const first = (sheet: HTMLElement) => sheet.querySelector<HTMLElement>('.sheet-head .circle')
  const refresh = () => {
    document.querySelectorAll<HTMLElement>(buttons).forEach((b) => {
      if (!b.hasAttribute('role')) b.setAttribute('role', b.matches('uni-switch') ? 'switch' : 'button')
      b.tabIndex = b.hasAttribute('disabled') ? -1 : 0
      if (b.matches('uni-switch'))
        b.setAttribute('aria-checked', String(!!b.querySelector('.uni-switch-input-checked')))
    })
    const panel = document.querySelector<HTMLElement>('.sheet')
    if (current === panel) return
    if (panel) {
      if (!current) {
        restore = document.activeElement as HTMLElement
        oldScroll = document.body.style.overflow
        document.body.style.overflow = 'hidden'
      }
      panel.querySelector('.sheet-scroll')?.setAttribute('tabindex', '0')
      first(panel)?.focus({ preventScroll: true })
    } else if (current) {
      document.body.style.overflow = oldScroll
      if (restore?.isConnected) restore.focus({ preventScroll: true })
      restore = null
    }
    current = panel
  }
  const observer = new MutationObserver(refresh)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'checked', 'class'],
  })
  document.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement
    if (!target || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
    if (current && e.key === 'Escape') {
      e.preventDefault()
      first(current)?.click()
      return
    }
    if (current && e.key === 'Tab') {
      const nodes = Array.from(current.querySelectorAll<HTMLElement>(focusable)).filter(shown)
      if (
        nodes.length &&
        (!current.contains(target) || target === nodes[e.shiftKey ? 0 : nodes.length - 1])
      ) {
        e.preventDefault()
        nodes[e.shiftKey ? nodes.length - 1 : 0].focus()
      }
      return
    }
    if ((e.key === 'Enter' || e.key === ' ') && target.matches(buttons) && shown(target)) {
      e.preventDefault()
      if (!e.repeat) target.click()
    }
  })
  refresh()
}
