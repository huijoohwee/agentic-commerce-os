import { createElement as el } from './commerce-toolbar.js'
import { compareFacts, describeFacts, formatCatalogueValue } from './transfer-facts.js'

const savedField = 'commerce.transfer.source.hidden/'
const price = { name: 'askingPriceMinor' }
const listingColumns = [
  { id: 'business', name: 'Business' }, { id: 'category', name: 'Category', kind: 'select' },
  { id: 'area', name: 'Area' }, { id: 'ask', name: 'Asking price' }, { id: 'date', name: 'Facts as of' },
]
const fieldColumns = [
  { id: 'key', name: 'Key' }, { id: 'type', name: 'Type' },
  { id: 'value', name: 'Value' }, { id: 'group', name: 'Group', kind: 'select' },
]
const visibility = { id: 'visibility', name: 'Visitor visibility' }

function isShown(key) {
  try { return localStorage.getItem(savedField + key) !== '1' }
  catch { return true }
}

function listingView(listings, compact, openListing) {
  return {
    ariaLabel: 'Businesses for sale',
    columns: compact ? [{ id: 'business', name: 'Business and terms' }] : listingColumns,
    rows: listings.map(row => {
      const asking = formatCatalogueValue(price, row.askingPriceMinor, row.currency)
      const cells = compact ? [[row.title, row.category + ' · ' + row.region, 'Asking ' + asking, 'Facts as of ' + row.asOf].join('\n')]
        : [row.title, row.category, row.region, asking, row.asOf]
      return { id: row.ref, cells }
    }),
    onActivateRow: openListing,
  }
}

function sourceView(dictionary, listing, manage, changeField) {
  const derived = listing ? compareFacts(listing) : {}
  const fields = manage ? dictionary : dictionary.filter(field => isShown(field.name))
  return {
    ariaLabel: 'Catalogue source fields',
    columns: manage ? [...fieldColumns, visibility] : fieldColumns,
    rows: fields.map(field => {
      const { name, label, type, unit, group } = field
      const value = group === 'Derived comparisons' ? derived[name] : listing?.[name]
      const display = formatCatalogueValue(field, value, listing?.currency)
      const exact = value != null && display !== String(value) ? display + '\n' + String(value) : display
      const cells = [label === name ? name : label + '\n' + name, unit ? type + ' · ' + unit : type, exact, group]
      if (manage) cells.push(isShown(name) ? 'Shown' : 'Hidden')
      return { id: name, cells }
    }),
    ...(manage ? { onActivateRow: changeField } : {}),
  }
}

export function mountCatalogueGrid(host, base, signal) {
  const shadow = host.attachShadow({ mode: 'open' })
  const css = Object.assign(el('link'), { rel: 'stylesheet', href: new URL('./agentic-base-data-view.css', import.meta.url).href })
  const controls = el('div'), board = el('div'), feedback = el('p', '', 'footnote')
  feedback.setAttribute('role', 'status')
  host.style.minInlineSize = '0'
  host.style.maxInlineSize = '100%'
  board.style.overflow = 'auto'
  shadow.append(css, controls, board, feedback)

  let layout = 'table', orientation = 'rows', current, grid, toolbar
  function changeField(key) {
    if (!current?.manage) return
    const field = current.dictionary.find(item => item.name === key)
    if (!field) return
    try {
      const shown = !isShown(key)
      localStorage.setItem(savedField + key, shown ? '0' : '1')
      feedback.textContent = field.label + (shown ? ' shown for visitors.' : ' hidden from visitors.')
      render()
    } catch { feedback.textContent = 'The browser could not save this setting.' }
  }
  function render() {
    if (!current || signal.aborted) return
    const fields = current.dictionary
    const projection = fields ? sourceView(fields, current.listing, current.manage, changeField)
      : listingView(current.listings, current.compact && layout === 'table', current.openListing)
    const total = projection.rows.length
    const noun = fields ? 'field' : 'listing'
    const view = {
      ...projection, wrapText: true, layout,
      ...(layout === 'kanban' ? { groupByColumnId: fields ? 'group' : 'category' } : {}),
      ...(layout === 'multiDimensional' ? { orientation, onOrientationChange(value) { orientation = value; render() } } : {}),
    }
    const toolbarState = { label: 'Catalogue layouts', layout, actions: [],
      status: current.manage ? fields.filter(field => isShown(field.name)).length + ' of ' + total + ' fields shown'
        : total + ' ' + noun + (total === 1 ? '' : 's'),
      onLayoutChange(value) { layout = value; render() } }
    if (grid) grid.update(view)
    else grid = base.mountDataView(board, view)
    if (toolbar) toolbar.update(toolbarState)
    else toolbar = base.mountRecordViewToolbar(controls, toolbarState)
  }
  window.addEventListener('storage', event => {
    if (current?.dictionary && (event.key === null || event.key?.startsWith(savedField))) render()
  }, { signal })
  signal.addEventListener('abort', () => { grid?.destroy(); toolbar?.destroy() }, { once: true })
  return {
    listings(listings, compact, openListing) {
      current = { listings, compact, openListing }
      feedback.textContent = ''; render()
    },
    fields(fields, listing, manage) {
      current = { dictionary: describeFacts(fields), listing, manage }
      feedback.textContent = ''; render()
    },
  }
}
