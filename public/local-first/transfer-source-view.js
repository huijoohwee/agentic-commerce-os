import { createElement as el } from './commerce-toolbar.js'
import { compareFacts, describeFacts, formatCatalogueValue } from './transfer-facts.js'

const savedField = 'commerce.transfer.source.hidden/'
const fieldColumns = [
  { id: 'key', name: 'Key' }, { id: 'type', name: 'Type' },
  { id: 'value', name: 'Value' }, { id: 'group', name: 'Group', kind: 'select' },
]

function isShown(key) {
  try { return localStorage.getItem(savedField + key) !== '1' }
  catch { return true }
}

export function mountSourceView(host, base, descriptorFields, { admin = false, signal } = {}) {
  const dictionary = describeFacts(descriptorFields)
  const shadow = host.attachShadow({ mode: 'open' })
  const css = Object.assign(el('link'), { rel: 'stylesheet', href: new URL('./agentic-base-data-view.css', import.meta.url).href })
  const controls = el('div'), board = el('div'), feedback = el('p', '', 'footnote')
  feedback.setAttribute('role', 'status')
  host.style.minInlineSize = '0'
  host.style.maxInlineSize = '100%'
  board.style.overflow = 'auto'
  shadow.append(css, controls, board, feedback)

  const events = new AbortController()
  let layout = 'table', orientation = 'rows', current, grid, toolbar, active = true
  function changeField(key) {
    const field = dictionary.find(item => item.name === key)
    if (!field) return
    try {
      const shown = !isShown(key)
      localStorage.setItem(savedField + key, shown ? '0' : '1')
      feedback.textContent = field.label + (shown ? ' shown for shoppers.' : ' hidden from shoppers.')
      render()
    } catch { feedback.textContent = 'The browser could not save this setting.' }
  }
  function render() {
    if (!active) return
    const fields = admin ? dictionary : dictionary.filter(field => isShown(field.name))
    const selections = current ? compareFacts(current) : {}
    const columns = admin ? [...fieldColumns, { id: 'visibility', name: 'Shopper visibility' }] : fieldColumns
    const rows = fields.map(field => {
      const { name, label, type, unit, group } = field
      const value = group === 'Derived comparisons' ? selections[name] : current?.[name]
      const display = formatCatalogueValue(field, value, current?.currency)
      const exact = value != null && display !== String(value) ? display + '\n' + String(value) : display
      const cells = [label === name ? name : label + '\n' + name, unit ? type + ' · ' + unit : type,
        exact, group]
      if (admin) cells.push(isShown(name) ? 'Shown' : 'Hidden')
      return { id: name, cells }
    })
    const view = {
      columns, rows, wrapText: true, layout, ariaLabel: 'Catalogue source fields',
      ...(layout === 'kanban' ? { groupByColumnId: 'group' } : {}),
      ...(layout === 'multiDimensional' ? { orientation, onOrientationChange(value) { orientation = value; render() } } : {}),
      ...(admin ? { onActivateRow: changeField } : {}),
    }
    const toolbarState = { label: 'Catalogue source views', layout, actions: [],
      status: admin ? dictionary.filter(field => isShown(field.name)).length + ' of ' + dictionary.length + ' fields shown'
        : rows.length + (rows.length === 1 ? ' field' : ' fields'),
      onLayoutChange(value) { layout = value; render() } }
    if (grid) grid.update(view)
    else grid = base.mountDataView(board, view)
    if (toolbar) toolbar.update(toolbarState)
    else toolbar = base.mountRecordViewToolbar(controls, toolbarState)
  }
  const dispose = () => {
    if (!active) return
    active = false
    events.abort(); grid?.destroy(); toolbar?.destroy()
    signal?.removeEventListener('abort', dispose)
  }
  window.addEventListener('storage', event => { if (event.key === null || event.key?.startsWith(savedField)) render() },
    { signal: events.signal })
  signal?.addEventListener('abort', dispose, { once: true })
  return { show(row) { current = row; render() }, dispose }
}
