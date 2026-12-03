import { createDesignIcon } from './toolbar-icons.js'

/** The host owns the map engine, data, camera and selection. */
export function createMapPanel(doc, { title, fitLabel, onFit, credit }) {
  const element = doc.createElement('section')
  element.className = 'agentic-panel-card agentic-map-panel'
  element.setAttribute('aria-label', title)

  const header = doc.createElement('header')
  header.className = 'agentic-panel-header'
  const heading = doc.createElement('h2')
  heading.className = 'agentic-panel-title'
  heading.textContent = title
  const fit = doc.createElement('button')
  fit.type = 'button'
  fit.className = 'agentic-toolbar-item'
  fit.append(createDesignIcon('LocateFixed', doc), fitLabel)
  fit.addEventListener('click', onFit)
  header.append(heading, fit)

  const viewport = doc.createElement('div')
  viewport.className = 'agentic-map-viewport'
  const selection = doc.createElement('section')
  selection.className = 'agentic-map-selection'
  selection.hidden = true
  const status = doc.createElement('p')
  status.className = 'agentic-map-status'
  status.setAttribute('role', 'status')
  const attribution = doc.createElement('p')
  attribution.className = 'agentic-map-attribution'
  attribution.append(credit)
  element.append(header, viewport, selection, status, attribution)
  return { element, viewport, selection, status, fit }
}

/** Native button for map engines which accept an HTML marker. */
export function createMapMarker(doc, { label, glyph, onSelect }) {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'agentic-map-marker'
  button.title = label
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-pressed', 'false')
  const mark = doc.createElement('span')
  mark.className = 'agentic-map-marker-glyph'
  mark.textContent = glyph
  button.append(mark)
  button.addEventListener('click', onSelect)
  return button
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
