import { bindOutsideDismiss, emitDropdownOpen, positionDropdownMenu, subscribeDropdownOpen } from './dropdown-menu.js'
import { createDesignIcon } from './toolbar-icons.js'

let sequence = 0

/** Use the same folded glyph for the trigger and the panel header. */
export function createUsageNotesIcon(doc = document) {
  const icon = createDesignIcon('StickyNote', doc)
  icon.classList.add('agentic-usage-notes-icon')
  return icon
}

const isText = value => typeof value === 'string' && Boolean(value.trim())

function inline(content) {
  const parts = Array.isArray(content) ? content : [content]
  if (!parts.length) throw new TypeError('UsageNotes requires a name and content')
  return parts.map(part => {
    if (isText(part)) return part
    if (part && isText(part.code) && Object.keys(part).length === 1) return { code: part.code }
    throw new TypeError('UsageNotes requires text or inline code')
  })
}

function textRows(rows, width, label) {
  if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || row.length !== width || !row.every(isText)))
    throw new TypeError(`UsageNotes ${label} require ${width} text values each`)
  return rows
}

function normalize(options) {
  const { name, content, points = [], usage, properties = [] } = options
  if (Object.keys(options).some(key => !['name', 'content', 'points', 'usage', 'properties'].includes(key)))
    throw new TypeError('UsageNotes accepts only name, content, points, usage and properties')
  if (!isText(name)) throw new TypeError('UsageNotes requires a name and content')
  return { name: name.trim(), content: inline(content), points: textRows(points, 2, 'points'),
    usage: usage === undefined ? [] : inline(usage), properties: textRows(properties, 3, 'properties') }
}

/** Content is text, never consumer markup. The panel is allocated only while open. */
export function createUsageNotes(options, doc = document) {
  const notes = normalize(options)
  const view = doc.defaultView
  const element = (tag, className, ...children) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    node.append(...children)
    return node
  }
  const control = (label, icon) => {
    const button = element('button', 'agentic-toolbar-item', icon)
    button.type = 'button'
    button.dataset.iconOnly = ''
    button.setAttribute('aria-label', label)
    return button
  }
  const paragraph = parts => element('p', '', ...parts.map(part => typeof part === 'string' ? part : element('code', '', part.code)))
  const propertyTable = () => {
    const cells = (tag, values) => element('tr', '', ...values.map(value => element(tag, '', value)))
    const head = cells('th', ['Prop', 'Type', 'Notes'])
    for (const cell of head.children) cell.scope = 'col'
    return element('table', '', element('thead', '', head), element('tbody', '', ...notes.properties.map(row => cells('td', row))))
  }
  const label = 'Usage notes: ' + notes.name
  const button = control(label, createUsageNotesIcon(doc))
  let dismiss = null
  button.classList.add('agentic-usage-notes-trigger')
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')

  const open = () => {
    const panel = element('section', 'agentic-usage-notes')
    do { panel.id = 'agentic-usage-notes-' + ++sequence } while (doc.getElementById(panel.id))
    const close = control('Close', createDesignIcon('X', doc))
    const body = paragraph(notes.content)
    body.id = panel.id + '-content'
    const card = element('div', 'agentic-popover-surface agentic-usage-notes-card',
      element('header', '', createUsageNotesIcon(doc), 'Usage notes', close), body)
    if (notes.points.length) card.append(element('ul', '', ...notes.points.map(([term, text]) =>
      element('li', '', element('strong', '', term + ':'), ' ' + text))))
    if (notes.usage.length) card.append(paragraph(notes.usage))
    if (notes.properties.length) card.append(propertyTable())
    panel.append(card)
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', label)
    panel.setAttribute('aria-describedby', body.id)
    // One note is open at a time, so its name is unique while annotation tools can reach it.
    const slug = notes.name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '')
    panel.dataset.selectionTarget = 'usage-notes.' + (slug || sequence)

    const events = new view.AbortController()
    const place = () => positionDropdownMenu(button, panel)
    const observer = new view.MutationObserver(() => { if (!button.isConnected) dismiss?.() })
    // The panel stays below the top layer and open while an annotation tool works on it. A tool may cover the panel,
    // or draw its own controls in a shadow root or beside the body.
    const outside = bindOutsideDismiss(event => {
      const route = event.composedPath(), box = panel.getBoundingClientRect()
      return route.includes(panel) || route.includes(button) || Boolean(event.target.shadowRoot) || !doc.body.contains(event.target)
        || event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    }, () => dismiss?.())
    emitDropdownOpen(panel.id)
    const unsubscribe = subscribeDropdownOpen(({ sourceId }) => { if (sourceId !== panel.id) dismiss?.() })
    dismiss = () => {
      dismiss = null
      observer.disconnect()
      events.abort()
      outside()
      unsubscribe()
      const focused = panel.contains(doc.activeElement)
      panel.remove()
      button.setAttribute('aria-expanded', 'false')
      button.removeAttribute('aria-controls')
      if (focused && button.isConnected) button.focus({ preventScroll: true })
    }
    close.addEventListener('click', () => dismiss?.())
    doc.addEventListener('keydown', event => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') { event.preventDefault(); dismiss?.() }
      // Close is the only stop, so Tab continues from the trigger.
      else if (event.key === 'Tab' && panel.contains(event.target)) {
        if (event.shiftKey) event.preventDefault()
        dismiss?.()
      }
    }, { signal: events.signal })
    // A trigger inside a modal or popover needs its panel there too, or the panel would be covered and inert.
    const host = button.closest('dialog:modal, :popover-open') ?? doc.body
    host.append(panel)
    button.setAttribute('aria-controls', panel.id)
    button.setAttribute('aria-expanded', 'true')
    place()
    close.focus({ preventScroll: true })
    observer.observe(doc.body, { childList: true, subtree: true })
    view.addEventListener('resize', place, { signal: events.signal })
    view.addEventListener('scroll', place, { capture: true, signal: events.signal })
  }
  button.addEventListener('click', event => {
    event.preventDefault()
    if (dismiss) dismiss()
    else open()
  })
  return button
}
