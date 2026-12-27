import { positionDropdownMenu } from './dropdown-menu.js'
import { createDesignIcon } from './toolbar-icons.js'

let sequence = 0

/** Use the same folded glyph for the trigger and the panel header. */
export function createUsageNotesIcon(doc = document) {
  const icon = createDesignIcon('StickyNote', doc)
  icon.classList.add('agentic-usage-notes-icon')
  return icon
}

function normalize(options) {
  const { name, content } = options
  if (Object.keys(options).some(key => !['name', 'content'].includes(key)))
    throw new TypeError('UsageNotes accepts only name and content')
  const parts = Array.isArray(content) ? content : [content]
  if (typeof name !== 'string' || !name.trim() || !parts.length)
    throw new TypeError('UsageNotes requires a name and content')
  return parts.map(part => {
    if (typeof part === 'string' && part.trim()) return part
    if (part && typeof part.code === 'string' && part.code.trim() && Object.keys(part).length === 1)
      return { code: part.code }
    throw new TypeError('UsageNotes requires text or inline code')
  })
}

/** Content is text, never consumer markup. The top-layer panel is allocated only while open. */
export function createUsageNotes(options, doc = document) {
  const parts = normalize(options)
  const view = doc.defaultView
  const element = (tag, className) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    return node
  }
  const control = (label, icon) => {
    const button = element('button', 'agentic-toolbar-item')
    button.type = 'button'
    button.dataset.iconOnly = ''
    button.setAttribute('aria-label', label)
    button.append(icon)
    return button
  }
  const label = 'Usage notes: ' + options.name.trim()
  const button = control(label, createUsageNotesIcon(doc))
  button.classList.add('agentic-usage-notes-trigger')
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')
  button.addEventListener('click', event => {
    event.preventDefault()
    if (button.popoverTargetElement) {
      button.popoverTargetElement.hidePopover()
      return
    }
    const panel = element('div', 'agentic-usage-notes')
    const close = control('Close', createDesignIcon('X', doc))
    close.autofocus = true
    const header = element('header')
    header.append(createUsageNotesIcon(doc), 'Usage notes', close)
    const body = element('p')
    do { body.id = 'agentic-usage-notes-' + ++sequence } while (doc.getElementById(body.id))
    for (const part of parts) {
      if (typeof part === 'string') body.append(part)
      else {
        const code = element('code')
        code.textContent = part.code
        body.append(code)
      }
    }
    const card = element('div', 'agentic-popover-surface agentic-usage-notes-card')
    card.append(header, body)
    panel.append(card)
    panel.popover = 'auto'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', label)
    panel.setAttribute('aria-describedby', body.id)
    const events = new view.AbortController()
    const place = () => positionDropdownMenu(button, panel)
    const observer = new view.MutationObserver(() => {
      if (!button.isConnected) panel.hidePopover()
    })
    panel.addEventListener('beforetoggle', event => {
      if (event.newState !== 'closed') return
      observer.disconnect()
      events.abort()
      button.popoverTargetElement = null
      button.setAttribute('aria-expanded', 'false')
      queueMicrotask(() => {
        panel.remove()
        if (button.isConnected && doc.activeElement === doc.body) button.focus({ preventScroll: true })
      })
    })
    close.onclick = () => panel.hidePopover()
    doc.body.append(panel)
    button.focus({ preventScroll: true })
    button.popoverTargetElement = panel
    panel.showPopover({ source: button })
    button.setAttribute('aria-expanded', 'true')
    place()
    observer.observe(doc.body, { childList: true, subtree: true })
    view.addEventListener('resize', place, { signal: events.signal })
    view.addEventListener('scroll', place, { capture: true, signal: events.signal })
  })
  return button
}
