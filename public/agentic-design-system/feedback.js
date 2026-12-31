import { createActionButton } from './action.js'
import { createDesignIcon, updatePanelControlButton } from './toolbar-icons.js'

/** Each intent has one icon, so the same news looks the same in every product. */
export const NOTICE_ICONS = Object.freeze({ neutral: 'Info', info: 'Info', success: 'CircleCheck', warning: 'TriangleAlert', danger: 'CircleX' })
export const REGION_STATES = Object.freeze(['loading', 'empty', 'error'])
/** Bad news interrupts. Everything else waits for a pause. */
export const noticeRole = intent => intent === 'danger' ? 'alert' : 'status'

const VISIBLE_LIMIT = 3, READING_MS = 6000
// One region for each page, even when two bundles on it carry this module.
const CENTER = Symbol.for('agentic-design-system/notifications')
let sequence = 0

function make(doc, tag, className, text) {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
const words = value => typeof value === 'string' && value.trim() ? value : ''

function renderNotice({ intent = 'neutral', title, message, actions = [], busy = false, onDismiss }, doc) {
  if (!Object.hasOwn(NOTICE_ICONS, intent)) throw new RangeError(`Unknown notice intent: ${intent}`)
  if (!words(message)) throw new TypeError('A notice requires a message')
  if (!Array.isArray(actions)) throw new TypeError('Notice actions must be a list')
  const element = make(doc, 'section', 'agentic-notice'), body = make(doc, 'div', 'agentic-notice-body')
  element.dataset.intent = intent
  if (words(title)) body.append(make(doc, 'p', 'agentic-notice-title', title))
  body.append(make(doc, 'p', '', message))
  if (actions.length) {
    const row = make(doc, 'div', 'agentic-notice-actions')
    row.append(...actions.map(action => createActionButton(action, doc)))
    body.append(row)
  }
  element.append(busy ? make(doc, 'span', 'agentic-busy') : createDesignIcon(NOTICE_ICONS[intent], doc), body)
  if (onDismiss) element.append(updatePanelControlButton(make(doc, 'button'), 'close', { action: onDismiss }))
  return element
}

/** A lasting message beside the content it is about. Text is never parsed as markup. */
export function createNotice(options = {}, doc = globalThis.document) {
  const element = renderNotice(options, doc)
  element.setAttribute('role', noticeRole(options.intent))
  return element
}

/** Stands in for content that is loading, missing or failed. Replace it with the content when that is ready. */
export function createRegionMessage({ state, title, detail, icon, action, lines = 0 } = {}, doc = globalThis.document) {
  if (!REGION_STATES.includes(state)) throw new RangeError(`Unknown region state: ${state}`)
  if (!words(title)) throw new TypeError('A region message requires a title')
  if (!Number.isInteger(lines) || lines < 0 || lines > 12) throw new RangeError('A placeholder has 0 to 12 lines')
  const element = make(doc, 'div', 'agentic-region-message')
  element.dataset.state = state
  element.setAttribute('role', state === 'error' ? 'alert' : 'status')
  const glyph = state === 'error' ? NOTICE_ICONS.danger : state === 'empty' ? icon : null
  if (glyph) element.append(createDesignIcon(glyph, doc))
  element.append(make(doc, 'p', `agentic-region-message-title${state === 'loading' ? ' agentic-busy' : ''}`, title))
  if (words(detail)) element.append(make(doc, 'p', '', detail))
  if (action) element.append(createActionButton(action, doc))
  if (state === 'loading' && lines) element.append(createPlaceholder({ lines }, doc))
  return element
}

/** Shapes that hold the place of text. They say nothing, so put words about the wait beside them. */
export function createPlaceholder({ lines = 3 } = {}, doc = globalThis.document) {
  const element = make(doc, 'div', 'agentic-placeholder')
  element.setAttribute('aria-hidden', 'true')
  element.append(...Array.from({ length: lines }, () => make(doc, 'span')))
  return element
}

function createCenter(doc) {
  const view = doc.defaultView, items = new Map(), holds = new Set()
  const region = make(doc, 'section', 'agentic-notifications'), list = make(doc, 'ol')
  region.popover = 'manual'
  region.setAttribute('aria-label', 'Notifications')
  // These exist before any words do. A live region that arrives together with its text can stay silent.
  const voices = Object.fromEntries(['status', 'alert'].map(role => {
    const voice = make(doc, 'p', 'agentic-visually-hidden')
    voice.setAttribute('role', role)
    voice.setAttribute('aria-atomic', 'false')
    return [role, voice]
  }))
  region.append(list, voices.status, voices.alert)
  // A dialog can also leave the page without closing, and would take the region with it.
  const watcher = new view.MutationObserver(() => { if (!region.isConnected) place() })
  let returnTo = null

  /** A modal dialog makes the rest of the page inert, so the region moves into the topmost one and back. */
  function place() {
    const host = [...doc.querySelectorAll('dialog:modal')].at(-1) ?? doc.body
    if (region.parentNode !== host) {
      host.append(region)
      watcher.disconnect()
      if (host !== doc.body) {
        host.addEventListener('close', place, { once: true })
        watcher.observe(doc.body, { childList: true, subtree: true })
      }
      // The move took the focus and the pointer away, and no event says so.
      holds.delete('focus')
      hold('pointer', false)
    }
    if (!region.matches(':popover-open')) region.showPopover()
  }
  function schedule(item) {
    view.clearTimeout(item.timer)
    if (item.timeout && !holds.size) item.timer = view.setTimeout(dismiss, item.timeout, item.id)
  }
  /** Time stops while someone points at, focuses or cannot see the region. */
  function hold(reason, on) {
    if (on) holds.add(reason)
    else holds.delete(reason)
    items.forEach(schedule)
  }
  function dismiss(id) {
    const item = items.get(id)
    if (!item) return false
    const focused = item.element.contains(doc.activeElement)
    view.clearTimeout(item.timer)
    items.delete(id)
    item.element.remove()
    if (focused) (list.querySelector('button') ?? (returnTo?.isConnected ? returnTo : null))?.focus()
    // Not every browser reports that a removed element lost the focus.
    if (holds.has('focus') && !region.contains(doc.activeElement)) hold('focus', false)
    return true
  }
  function notify({ id = `notification-${++sequence}`, timeout, ...content }) {
    if (typeof id !== 'string' || !id) throw new TypeError('A notification ID must be a string')
    if (timeout != null && !(Number.isFinite(timeout) && timeout > 0)) throw new RangeError('A notification timeout must be a positive number or null')
    const element = make(doc, 'li')
    element.append(renderNotice({ ...content, onDismiss: () => dismiss(id) }, doc))
    // News that needs a decision, or that went wrong, stays until someone acts on it.
    const stays = content.busy || content.intent === 'danger' || content.actions?.length > 0
    const prior = items.get(id), item = { id, element, timeout: timeout === undefined && !stays ? READING_MS : timeout ?? null }
    const focused = prior?.element.contains(doc.activeElement)
    if (prior) { view.clearTimeout(prior.timer); prior.element.replaceWith(element) }
    else list.append(element)
    items.set(id, item)
    while (items.size > VISIBLE_LIMIT) {
      const others = [...items.values()].filter(other => other !== item)
      dismiss((others.find(other => other.timeout) ?? others[0]).id)
    }
    place()
    if (focused) element.querySelector('.agentic-notice > button').focus()
    schedule(item)
    const line = make(doc, 'span', '', [content.title, content.message].filter(words).join('. ') + ' ')
    view.setTimeout(() => { voices[noticeRole(content.intent)].append(line); view.setTimeout(() => line.remove(), READING_MS) }, 100)
    return id
  }
  region.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') hold('pointer', true) })
  region.addEventListener('pointerleave', () => hold('pointer', false))
  region.addEventListener('focusin', event => {
    if (event.relatedTarget && !region.contains(event.relatedTarget)) returnTo = event.relatedTarget
    hold('focus', true)
  })
  region.addEventListener('focusout', event => { if (!region.contains(event.relatedTarget)) hold('focus', false) })
  region.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    dismiss([...items.values()].find(item => item.element.contains(event.target))?.id)
  })
  doc.addEventListener('visibilitychange', () => hold('hidden', doc.hidden))
  return { notify, dismiss, clear: () => [...items.keys()].forEach(dismiss) }
}
const center = doc => doc[CENTER] ??= createCenter(doc)

/** Report something that happened away from where the person is looking. Reuse an ID to update that notification in place. */
export function notify(options = {}, doc = globalThis.document) { return center(doc).notify(options) }
export function dismissNotification(id, doc = globalThis.document) { return center(doc).dismiss(id) }
export function clearNotifications(doc = globalThis.document) { center(doc).clear() }
