// Apply before the first paint, including on the standalone privacy pages.
(() => {
  const key = 'data-gazer.theme'
  const prefersDark = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  let choice = 'auto'
  function apply() {
    root.dataset.theme = choice === 'auto' ? (prefersDark.matches ? 'dark' : 'light') : choice
    for (const button of document.querySelectorAll('[data-choice]'))
      button.setAttribute('aria-pressed', button.dataset.choice === choice)
  }
  function restore() {
    try {
      const value = localStorage.getItem(key)
      choice = ['dark','light'].includes(value) ? value : 'auto'
    } catch {}
    apply()
  }
  restore()
  prefersDark.addEventListener('change', apply)
  addEventListener('storage', e => { if (!e.key || e.key === key) restore() })
  addEventListener('pageshow', e => { if (e.persisted) restore() })
  document.addEventListener('DOMContentLoaded', () => {
    apply()
    for (const button of document.querySelectorAll('[data-choice]')) {
      button.onclick = () => {
        choice = button.dataset.choice
        try {
          if (choice === 'auto') localStorage.removeItem(key)
          else localStorage.setItem(key, choice)
        } catch {}
        apply()
      }
    }
  })
})()
