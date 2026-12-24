import { isDismissEscape } from './floating-panel.js'
import { createDesignIcon } from './toolbar-icons.js'

function replace(node, ...children) {
  if (node.replaceChildren) node.replaceChildren(...children)
  else { node.children = []; node.append(...children) }
}

const selectionTargetPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u

function setSelectionTarget(element, target) {
  if (target === undefined) return
  if (typeof target !== 'string' || !selectionTargetPattern.test(target)) {
    throw new TypeError('Invalid map selection target')
  }
  element.setAttribute('data-selection-target', target)
}

/**
 * The host owns the map engine, data, camera and selection.
 * `onDismiss` fires on Escape while the host shows the selection region (`selection.hidden` is false);
 * the host clears the selection and returns focus.
 */
export function createMapPanel(doc, {
  title, fitLabel, onFit, credit, onDismiss,
  toggleLabel, expandedLabel, onToggle, expanded = false,
  selectionTarget,
}) {
  const hasToggle = toggleLabel !== undefined || onToggle !== undefined || expandedLabel !== undefined
  if (hasToggle && (!toggleLabel || typeof onToggle !== 'function' || typeof expanded !== 'boolean' ||
      (expandedLabel !== undefined && !expandedLabel))) {
    throw new TypeError('Invalid map panel toggle binding')
  }
  let currentExpanded = expanded
  const element = doc.createElement('section')
  element.className = 'agentic-panel-card agentic-map-panel'
  element.setAttribute('aria-label', title)

  const header = doc.createElement('header')
  header.className = 'agentic-panel-header'
  const heading = doc.createElement('h2')
  heading.className = 'agentic-panel-title'
  heading.textContent = title
  const actions = doc.createElement('div')
  actions.className = 'agentic-map-actions'
  let toggle = null
  function syncExpanded() {
    if (currentExpanded) element.setAttribute('data-agentic-map-expanded', 'true')
    else element.removeAttribute?.('data-agentic-map-expanded')
    if (!toggle) return
    toggle.setAttribute('aria-pressed', String(currentExpanded))
    const label = currentExpanded && expandedLabel ? expandedLabel : toggleLabel
    replace(toggle, createDesignIcon(currentExpanded ? 'Minimize2' : 'Maximize2', doc), label)
  }
  function setExpanded(next) {
    if (typeof next !== 'boolean') throw new TypeError('Map panel expanded state must be boolean')
    currentExpanded = next
    syncExpanded()
    return currentExpanded
  }
  if (hasToggle) {
    toggle = doc.createElement('button')
    toggle.type = 'button'
    toggle.className = 'agentic-toolbar-item'
    toggle.setAttribute('data-agentic-map-toggle', 'true')
    toggle.addEventListener('click', () => {
      setExpanded(!currentExpanded)
      onToggle(currentExpanded)
    })
    actions.append(toggle)
  }
  syncExpanded()
  const fit = doc.createElement('button')
  fit.type = 'button'
  fit.className = 'agentic-toolbar-item'
  fit.append(createDesignIcon('LocateFixed', doc), fitLabel)
  fit.addEventListener('click', onFit)
  actions.append(fit)
  header.append(heading, actions)

  const viewport = doc.createElement('div')
  viewport.className = 'agentic-map-viewport'
  const selection = doc.createElement('section')
  selection.className = 'agentic-map-selection'
  if (selectionTarget !== undefined) selection.setAttribute('aria-label', title + ' selection')
  setSelectionTarget(selection, selectionTarget)
  selection.hidden = true
  const status = doc.createElement('p')
  status.className = 'agentic-map-status'
  status.setAttribute('role', 'status')
  const attribution = doc.createElement('p')
  attribution.className = 'agentic-map-attribution'
  attribution.append(credit)
  element.append(header, viewport, selection, status, attribution)
  // An open group list handles its own Escape first and stops it, so it never reaches this listener.
  element.addEventListener('keydown', event => {
    if (selection.hidden || !isDismissEscape(event, element)) return
    event.preventDefault()
    event.stopPropagation()
    onDismiss?.()
  })
  return { element, viewport, selection, status, fit, toggle, setExpanded, get expanded() { return currentExpanded } }
}

const markerDocs = new WeakMap()

/** Native button for map engines which accept an HTML marker. */
export function createMapMarker(doc, { label, glyph, badge, onSelect, selectionTarget }) {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'agentic-map-marker'
  button.title = label
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-pressed', 'false')
  setSelectionTarget(button, selectionTarget)
  const mark = doc.createElement('span')
  mark.className = 'agentic-map-marker-glyph'
  mark.textContent = glyph
  button.append(mark)
  markerDocs.set(button, doc)
  if (badge !== undefined) setMapMarkerBadge(button, badge)
  button.addEventListener('click', onSelect)
  return button
}

/** Set or clear the optional compact pill badge text on a `.agentic-map-marker`. */
export function setMapMarkerBadge(marker, badge) {
  if (!marker) return
  if (badge !== undefined && badge !== null && typeof badge !== 'string') {
    throw new TypeError('Map marker badge must be a string')
  }
  const text = badge ? badge.trim() : ''
  const existing = marker.querySelector
    ? marker.querySelector('.agentic-map-marker-badge')
    : marker.children?.find?.(child => child?.className === 'agentic-map-marker-badge') ?? null
  if (!text) {
    marker.removeAttribute?.('data-agentic-badge')
    if (existing) {
      if (existing.remove) existing.remove()
      else if (Array.isArray(marker.children)) marker.children = marker.children.filter(child => child !== existing)
    }
    return
  }
  marker.setAttribute('data-agentic-badge', text)
  if (existing) {
    existing.textContent = text
    return
  }
  const ownerDoc = markerDocs.get(marker) ?? marker.ownerDocument ?? globalThis.document
  const span = ownerDoc.createElement('span')
  span.className = 'agentic-map-marker-badge'
  span.textContent = text
  marker.append(span)
}

/** Pointer-safe floating route summary callout for `.agentic-map-viewport` (hidden when empty). */
export function createMapRouteCallout(doc, { label = 'Active route', selectionTarget } = {}) {
  if (!doc?.createElement || !label || typeof label !== 'string') {
    throw new TypeError('Invalid map route callout binding')
  }
  const element = doc.createElement('section')
  element.className = 'agentic-map-route-callout'
  element.setAttribute('role', 'region')
  element.setAttribute('aria-label', label)
  setSelectionTarget(element, selectionTarget)
  if (selectionTarget) element.style?.setProperty('pointer-events', 'auto')
  const status = doc.createElement('span')
  status.setAttribute('role', 'status')
  element.append(status)
  element.hidden = true
  function setText(text) {
    if (text !== undefined && text !== null && typeof text !== 'string') {
      throw new TypeError('Map route callout text must be a string')
    }
    const value = text ? text.trim() : ''
    status.textContent = value
    element.hidden = !value
    return value
  }
  function clear() {
    status.textContent = ''
    element.hidden = true
  }
  return { element, status, setText, clear }
}

/**
 * List of journeys from one selected place. The host owns routing, wording, order and the drawn line.
 * Each row states its basis, so a straight-line estimate is never presented as a street route.
 */
export function createMapRouteList(doc, { label, emptyText, onSelect }) {
  if (!label || !emptyText || typeof onSelect !== 'function') throw new TypeError('Invalid map route list binding')
  const element = doc.createElement('section')
  element.className = 'agentic-map-routes'
  element.setAttribute('aria-label', label)
  const empty = doc.createElement('p')
  empty.className = 'agentic-map-routes-empty'
  empty.textContent = emptyText
  const list = doc.createElement('ul')
  element.append(empty, list)
  let buttons = new Map(), selected = null
  function setSelected(id) {
    if (id !== null && !buttons.has(id)) throw new TypeError('Unknown map route: ' + id)
    selected = id
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === id))
  }
  function setRoutes(routes) {
    if (!Array.isArray(routes) || new Set(routes.map(route => route?.id)).size !== routes.length ||
        routes.some(route => !['id', 'label', 'detail', 'basisLabel'].every(key => typeof route?.[key] === 'string' && route[key].trim()) ||
          typeof route.estimated !== 'boolean')) {
      throw new TypeError('Invalid map routes')
    }
    const next = new Map()
    const items = routes.map(route => {
      const item = doc.createElement('li')
      const button = doc.createElement('button')
      button.type = 'button'
      button.setAttribute('data-agentic-route-basis', route.estimated ? 'estimate' : 'network')
      setSelectionTarget(button, route.selectionTarget)
      for (const [name, text] of [['label', route.label], ['detail', route.detail], ['basis', route.basisLabel]]) {
        const part = doc.createElement('span')
        part.className = 'agentic-map-route-' + name
        part.textContent = text
        button.append(part)
      }
      button.addEventListener('click', () => {
        setSelected(selected === route.id ? null : route.id)
        onSelect(selected)
      })
      next.set(route.id, button)
      item.append(button)
      return item
    })
    buttons = next
    replace(list, ...items)
    empty.hidden = items.length > 0
    list.hidden = !items.length
    setSelected(buttons.has(selected) ? selected : null)
  }
  setRoutes([])
  return { element, setRoutes, setSelected, get selected() { return selected } }
}

/** Toggle the non-destructive hover/focus preview attribute on a marker, group wrapper, or SVG place node. */
export function setMapMarkerPreview(target, preview) {
  if (!target) return
  const node = target.className === 'agentic-map-group' || target.classList?.contains('agentic-map-group')
    ? (target.firstElementChild ?? target.children?.[0])
    : target
  if (!node) return
  if (preview) node.setAttribute('data-agentic-preview', 'true')
  else node.removeAttribute?.('data-agentic-preview')
}

let groupSerial = 0

/** Pins that share one screen point. Choosing a member calls onSelect(id); the host owns the members and their camera. */
export function createMapGroupMarker(doc, { label, countLabel, members, onSelect, onActivate, selectionTarget }) {
  if (!Array.isArray(members) || members.length < 2 || typeof onSelect !== 'function' ||
      onActivate !== undefined && typeof onActivate !== 'function') {
    throw new TypeError('Invalid map group marker binding')
  }
  const root = doc.createElement('div')
  root.className = 'agentic-map-group'
  const toggle = doc.createElement('button')
  toggle.type = 'button'
  toggle.className = 'agentic-map-marker agentic-map-marker--group'
  toggle.title = label
  toggle.setAttribute('aria-label', label)
  setSelectionTarget(toggle, selectionTarget)
  toggle.setAttribute('aria-expanded', 'false')
  const mark = doc.createElement('span')
  mark.className = 'agentic-map-marker-glyph'
  mark.textContent = countLabel
  toggle.append(mark)
  const list = doc.createElement('ul')
  list.className = 'agentic-map-group-list'
  list.id = 'agentic-map-group-' + (++groupSerial)
  list.hidden = true
  toggle.setAttribute('aria-controls', list.id)
  function setOpen(open, focusToggle = false) {
    list.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    if (focusToggle) toggle.focus({ preventScroll: true })
  }
  for (const member of members) {
    const item = doc.createElement('li')
    const choice = doc.createElement('button')
    choice.type = 'button'
    choice.textContent = member.label
    choice.addEventListener('click', () => {
      setOpen(false, true)
      onSelect(member.id)
    })
    item.append(choice)
    list.append(item)
  }
  toggle.addEventListener('click', () => {
    if (list.hidden && onActivate?.() === true) return
    setOpen(list.hidden)
  })
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || list.hidden || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false, true)
  })
  root.setOpen = setOpen
  root.append(toggle, list)
  return root
}

/** Resolve the palette after the panel stylesheet and host theme have loaded. */
export function readMapPalette(element) {
  const css = element.ownerDocument.defaultView.getComputedStyle(element)
  return Object.fromEntries(['water','land','area','area-muted','boundary','label','halo'].map(role => {
    const color = css.getPropertyValue('--agentic-map-' + role).trim()
    if (!color) throw new Error('Missing map palette color: ' + role)
    return [role, color]
  }))
}
