import { createElement as el } from './commerce-toolbar.js'
import { compareFacts, describeFacts, formatCatalogueValue } from './transfer-facts.js'

export const catalogueVisibilityKey = 'commerce.transfer.source.hidden/'
const fieldColumn = { id: 'field', name: 'Field' }
const keyColumn = { id: 'key', name: 'Key' }
const typeColumn = { id: 'type', name: 'Type' }
const groupColumn = { id: 'group', name: 'Group', kind: 'select' }
const visibility = { id: 'visibility', name: 'Shopper visibility' }
const overviewOrder = ['title', 'category', 'region', 'askingPriceMinor', 'asOf']

function isShown(key) {
  try { return localStorage.getItem(catalogueVisibilityKey + key) !== '1' }
  catch { return true }
}

export function catalogueBusinessNames(listings, manage) {
  const titles = manage || isShown('title'), references = manage || isShown('ref'), counts = new Map()
  for (const { title } of listings) counts.set(title, (counts.get(title) ?? 0) + 1)
  return listings.map((listing, index) => {
    const fallback = 'Business ' + (index + 1)
    if (!titles) return references ? listing.ref : fallback
    if (counts.get(listing.title) === 1) return listing.title
    return listing.title + ' · ' + (references ? listing.ref : fallback)
  })
}

function comparisonRow(field, businesses, manage, shown) {
  const { name, label, type, unit, group } = field
  const values = businesses.map(({ listing, derived }) => {
    const value = group === 'Derived comparisons' ? derived[name] : listing[name]
    if (!manage) return formatCatalogueValue(field, value, listing.currency)
    return value == null ? 'Not provided' : String(value)
  })
  const cells = manage ? [label, name, ...values] : [label, ...values]
  if (manage) cells.push(unit ? type + ' · ' + unit : type)
  cells.push(group)
  if (manage) cells.push(shown ? 'Shown' : 'Hidden')
  return { id: name, cells }
}

export function mountCatalogueGrid(host, base, signal) {
  const shadow = host.attachShadow({ mode: 'open' })
  const css = Object.assign(el('link'), { rel: 'stylesheet', href: new URL('./agentic-base-data-view.css', import.meta.url).href })
  const controls = el('div'), board = el('div'), feedback = el('p', '', 'footnote')
  feedback.setAttribute('role', 'status')
  host.style.minInlineSize = '0'
  host.style.maxInlineSize = '100%'
  board.style.overflow = 'auto'
  board.tabIndex = 0
  board.setAttribute('role', 'group'); board.setAttribute('aria-label', 'Catalogue table scroll area')
  shadow.append(css, controls, board, feedback)

  let layout = 'multiDimensional', orientation = 'columns', current, grid, toolbar
  function changeField(key) {
    if (!current.manage) return
    const field = current.dictionary.find(item => item.name === key)
    if (!field) return
    try {
      const shown = !isShown(key)
      localStorage.setItem(catalogueVisibilityKey + key, shown ? '0' : '1')
      feedback.textContent = field.label + (shown ? ' shown for shoppers.' : ' hidden from shoppers.')
      render()
    } catch { feedback.textContent = 'The browser could not save this setting.' }
  }
  function render() {
    if (!current || signal.aborted) return
    const { dictionary, businesses, manage } = current
    const shown = new Set(dictionary.filter(field => isShown(field.name)).map(field => field.name))
    const fields = manage ? dictionary : dictionary.filter(field => shown.has(field.name))
    const columns = [fieldColumn, ...(manage ? [keyColumn] : []),
      ...businesses.map(({ listing, name }) => ({ id: 'business-' + listing.ref, name }))]
    if (manage) columns.push(typeColumn)
    columns.push(groupColumn)
    if (manage) columns.push(visibility)
    const view = {
      columns, rows: fields.map(field => comparisonRow(field, businesses, manage, shown.has(field.name))),
      ariaLabel: 'Business catalogue', wrapText: true, layout,
      ...(manage ? { onActivateRow: changeField } : {}),
      ...(layout === 'kanban' ? { groupByColumnId: 'group' } : {}),
      ...(layout === 'multiDimensional' ? { orientation, onOrientationChange(value) {
        orientation = value
        if (manage) feedback.textContent = value === 'columns'
          ? 'Fields are columns. Use Pivot to switch to rows as records, then activate a field row to change its Shopper visibility.'
          : ''
        render()
      } } : {}),
    }
    const toolbarState = { label: 'Catalogue layouts', layout, actions: [],
      status: manage ? shown.size + ' of ' + fields.length + ' fields shown' : fields.length + ' fields',
      onLayoutChange(value) { layout = value; render() } }
    if (grid) grid.update(view)
    else grid = base.mountDataView(board, view)
    if (toolbar) toolbar.update(toolbarState)
    else toolbar = base.mountRecordViewToolbar(controls, toolbarState)
  }
  signal.addEventListener('abort', () => { grid?.destroy(); toolbar?.destroy() }, { once: true })
  return {
    show(fields, listings, names, manage) {
      const dictionary = describeFacts(fields)
      const order = name => overviewOrder.includes(name) ? overviewOrder.indexOf(name) : overviewOrder.length
      dictionary.sort((a, b) => order(a.name) - order(b.name))
      const businesses = listings.map((listing, index) => ({ listing, name: names[index], derived: compareFacts(listing) }))
      current = { dictionary, businesses, manage }
      feedback.textContent = manage
        ? 'Fields are columns. Use Pivot to switch to rows as records, then activate a field row to change its Shopper visibility.'
        : ''
      render()
    },
  }
}
