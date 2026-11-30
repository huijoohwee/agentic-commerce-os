import { createElement as el } from './commerce-toolbar.js'
import { listDrafts } from './drafts.js'
import { formatMoney, parseMoney } from './launch.js'
import { PACK_PATH } from './sme-business-pack-core.js'
import { SOURCE_ID, PUBLIC_FACTS, LISTING_LABELS, prepareSubmission, visibleTransfers, checkTransfer,
  prepareEnquiry, takeoverProtocol, catalogueFields, ENQUIRY_FIELDS } from './transfer-records.js'
import { SELLER_FACTS, readAdditionalInput } from './transfer-facts.js'
import { mountSourceView } from './transfer-source-view.js'

const unknown = 'Not provided'
const link = (text, href) => Object.assign(el('a', text, 'button secondary'), { href })
function action(text, handler) {
  const button = Object.assign(el('button', text, 'secondary'), { type: 'button' })
  button.addEventListener('click', handler)
  return button
}
function field(parent, label, control) {
  const wrapper = el('label', label)
  wrapper.style.minWidth = '0'; control.style.maxWidth = '100%'
  wrapper.append(control); parent.append(wrapper)
  return control
}
function select(names, first) {
  const control = el('select')
  control.add(new Option(first, ''))
  for (const name of names) control.add(new Option(name.replaceAll('_', ' '), name))
  return control
}
const input = (type, options = {}) => Object.assign(el('input'), { type, ...options })
const status = () => { const text = el('p', '', 'footnote'); text.setAttribute('role', 'status'); return text }
function saveFile(name, object) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(object, null, 2)], { type: 'application/json' }))
  const anchor = Object.assign(el('a'), { href: url, download: name })
  anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function showFact(key, value, currency) {
  if (value === null) return unknown
  return key.endsWith('Minor') ? formatMoney(value, currency) : String(value)
}
function pair(list, label, value) {
  const row = el('div', undefined, 'offer-detail-pair')
  row.append(el('dt', label), el('dd', value)); list.append(row)
}

function sellerFactEditor(form, synthetic, consent) {
  const details = el('details'), sections = new Map()
  details.append(el('summary', 'Additional listing facts'))
  const inputs = SELLER_FACTS.map(definition => {
    const { name, label, type, group, constraint } = definition
    if (!sections.has(group)) {
      const section = el('fieldset', undefined, 'sme-input-form')
      section.append(el('legend', group)); sections.set(group, section); details.append(section)
    }
    const control = type === 'code' ? select(constraint, 'Not provided')
      : type === 'text' ? Object.assign(el('textarea'), { maxLength: constraint })
      : name.endsWith('Minor') ? input('text', { inputMode: 'decimal' })
      : type === 'integer' ? input('number', { min: String(constraint[0]), max: String(constraint[1]), step: '1' })
      : input('date')
    field(sections.get(group), label + (name.endsWith('Minor') ? ' (listing currency)' : ''), control)
    return { definition, control }
  })
  const overview = inputs.find(({ definition }) => definition.name === 'businessOverview').control
  function showOverview() {
    overview.disabled = !synthetic.checked
    overview.parentElement.hidden = !synthetic.checked
  }
  synthetic.addEventListener('change', () => { showOverview(); consent.checked = false })
  details.addEventListener('input', () => { consent.checked = false })
  showOverview()
  form.append(details)
  return {
    clear() { for (const { control } of inputs) control.value = '' },
    read(currency) {
      return Object.fromEntries(inputs.filter(({ control }) => !control.disabled && control.value.trim())
        .map(({ definition, control }) => [definition.name, readAdditionalInput(definition, control.value.trim(), currency)]))
    },
  }
}

async function mountSeller(section, signal) {
  section.replaceChildren(el('h2', 'List a business'))
  section.append(el('p', 'Save the listing facts in your private editor, then choose that draft here. Use a public alias and a broad Singapore region.'),
    link('Open listing editor', '#vendor-editor'))
  const drafts = await listDrafts()
  if (signal.aborted) return
  const available = drafts.filter(draft => draft.listing?.status === 'draft')
  if (!available.length) { section.append(el('p', 'No active listing drafts on this device.')); return }
  const form = el('form', undefined, 'sme-input-form'), feedback = status()
  const choice = field(form, 'Saved private listing', select([], 'Choose a draft'))
  for (const draft of available) choice.add(new Option(draft.title, draft.id))
  choice.required = true
  const alias = field(form, 'Public listing title', input('text', { required: true, maxLength: 120 }))
  const facts = el('div')
  form.append(facts)
  const display = () => {
    facts.replaceChildren()
    const draft = available.find(d => d.id === choice.value)
    if (!draft) return
    const list = el('dl')
    for (const { key } of PUBLIC_FACTS) pair(list, LISTING_LABELS[key], showFact(key, draft.listing[key] === '' ? null : draft.listing[key], draft.listing.currency))
    facts.append(el('h3', 'Facts for public review'), list)
    extra.clear(); authority.checked = consent.checked = false
    feedback.textContent = ''
  }
  const contact = field(form, 'Private reply channel for the moderator', input('text', { maxLength: 180, required: true }))
  const authority = field(form, 'I am authorised to offer this business.', input('checkbox', { required: true }))
  const consent = field(form, 'I consent to publication of the displayed public title and facts after moderation.', input('checkbox', { required: true }))
  const synthetic = field(form, 'This submission uses invented rehearsal data.', input('checkbox'))
  const extra = sellerFactEditor(form, synthetic, consent)
  form.append(consent.parentElement)
  form.append(el('button', 'Download submission'), feedback)
  choice.addEventListener('change', display)
  alias.addEventListener('input', () => { consent.checked = false })
  form.addEventListener('submit', async event => {
    event.preventDefault()
    try {
      const draft = available.find(d => d.id === choice.value)
      // Capture the reviewed values before rereading storage or allowing another edit.
      const submission = prepareSubmission(draft, { title: alias.value.trim(), contact: contact.value.trim(),
        authority: authority.checked, consent: consent.checked, synthetic: synthetic.checked, additional: extra.read(draft.listing.currency) })
      const current = (await listDrafts()).find(d => d.id === draft.id)
      if (signal.aborted) return
      if (current?.revision !== draft.revision || current.listing?.status !== 'draft') throw Error('The draft changed. Reopen this form and review its latest facts.')
      saveFile('business-submission.json', submission)
      feedback.textContent = 'Submission prepared on this device. The file includes your private reply channel. Operator intake is closed.'
    } catch (error) { feedback.textContent = error.message }
  })
  section.append(form)
}

function protocolInput(form, definition) {
  const choices = definition.type === 'enum'
  const control = choices ? select(definition.values, 'Choose') : input('number', {
    min: String(definition.min ?? 0), max: String(definition.max ?? 1000000000), step: definition.type === 'integer' ? '1' : '0.0001' })
  control.name = definition.name
  field(form, definition.label, control)
  return control
}
function values(form) {
  return Object.fromEntries(Array.from(form.elements).filter(control => control.name && control.value !== '').map(control =>
    [control.name, control.type === 'number' ? control.valueAsNumber : control.value]))
}
function mountEnquiry(section, answer, row, protocol) {
  const form = el('form', undefined, 'sme-input-form'), feedback = status()
  form.append(el('h3', 'Prepare an enquiry'))
  for (const key of ['buyer_budget', 'target_handover_months', 'operator_experience'])
    protocolInput(form, protocol.input_fields.find(def => def.name === key)).required = true
  for (const [key, label] of [['buyer_intent', 'Plans for the business'], ['buyer_industry', 'Current business sector']]) {
    const control = select(ENQUIRY_FIELDS[key], 'Not provided')
    control.name = key; field(form, label, control)
  }
  const message = field(form, 'Message to the seller', Object.assign(el('textarea'), { required: true, maxLength: 280 }))
  const reply = field(form, 'Your private reply channel', input('text', { required: true, maxLength: 180 }))
  form.append(el('button', 'Download enquiry'), feedback); section.append(form)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    try {
      const packet = await prepareEnquiry(answer, row, { ...values(form), message: message.value.trim(), replyChannel: reply.value.trim() })
      if (!form.isConnected) return
      saveFile('transfer-enquiry.json', packet); feedback.textContent = 'Enquiry prepared locally. You control who receives the file.'
    } catch (error) { feedback.textContent = error.message }
  })
}

async function mountCheck(section, answer, row, protocol) {
  const first = await checkTransfer(answer, row)
  if (!section.isConnected) return
  const form = el('form', undefined, 'sme-input-form'), feedback = status(), results = el('dl'), prefill = el('dl')
  const byName = new Map(protocol.input_fields.map(d => [d.name, d]))
  for (const [key, value] of Object.entries(first.worksheet.inputs)) pair(prefill, byName.get(key).label, String(value))
  form.append(el('h3', 'Private takeover check'), el('p', 'Seller-declared inputs dated ' + row.asOf + ' · ' + row.currency), prefill)
  const keys = new Set(Object.values(first.model.missing_inputs).flat())
  for (const key of ['location_deposit', 'location_monthly_cost', 'location_term_months']) keys.add(key)
  for (const key of keys) if (!Object.hasOwn(first.worksheet.inputs, key)) protocolInput(form, byName.get(key))
  let checked = first, version = 0
  function render() {
    results.replaceChildren()
    for (const [key, value] of Object.entries(checked.model.display)) pair(results, key.replaceAll('_', ' '), value)
    feedback.textContent = 'Inputs needed for cash to close: ' + (checked.model.missing_inputs.cash_to_close.map(k => byName.get(k).label).join(', ') || 'none')
  }
  const worksheet = action('Download worksheet', () => saveFile('takeover-worksheet.json', checked.worksheet))
  const receipt = action('Download dated check', () => saveFile('dated-takeover.json', { schema: 'commerce.transfer-check/v1', citation: checked.citation, worksheet: checked.worksheet }))
  form.append(el('button', 'Calculate with my inputs'), results, feedback, worksheet, receipt)
  form.addEventListener('input', () => { version++; worksheet.disabled = receipt.disabled = true; results.replaceChildren(); feedback.textContent = 'Calculate to update the worksheet.' })
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const current = ++version
    try {
      const result = await checkTransfer(answer, row, values(form))
      if (current !== version) return
      checked = result; render(); worksheet.disabled = receipt.disabled = false
    } catch (error) { if (version === current) feedback.textContent = error.message }
  })
  render(); section.replaceChildren(form)
}

async function reference(tool, signal) {
  const response = await fetch(PACK_PATH + '/api', { method: 'POST', credentials: 'omit', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, arguments: { sourceId: SOURCE_ID } }) })
  if (!response.ok) throw Error('Catalogue unavailable.')
  return response.json()
}
const refusal = { 'source-unknown': 'There are no published businesses in this catalogue yet.',
  'snapshot-expired': 'This catalogue is out of date. A refreshed snapshot is required.',
  'result-over-bound': 'This catalogue exceeds the read limit. Narrow the query with the reference reader.' }

async function readCatalogue(signal) {
  const answer = await reference('reference.records.find', signal)
  if (answer.state !== 'KNOWN') return { answer }
  const { source } = await reference('reference.source.describe', signal)
  if (!source?.snapshot || source.snapshot.digest !== answer.snapshotDigest || !source.limits?.maxAgeMs || !Array.isArray(source.fields)
    || answer.source.id !== SOURCE_ID || source.identity?.revision !== answer.source.revision
    || source.identity.jurisdiction + '/' + source.identity.id !== SOURCE_ID
    || source.snapshot.asOf !== answer.asOf || answer.rows.length !== answer.matchedCount) throw Error('Catalogue verification failed.')
  const expires = Date.parse(answer.retrievedAt) + source.limits.maxAgeMs.value
  const now = answer.demonstration?.synthetic ? Date.parse(answer.demonstration.clock) : Date.now()
  const remaining = expires - now
  if (!Number.isFinite(remaining)) throw Error('Catalogue has an invalid date.')
  return { answer, source, remaining }
}

export async function mountTransferAdmin(root, signal) {
  const heading = el('h1', 'Catalogue source settings'), info = status(), host = el('div')
  heading.tabIndex = -1
  root.replaceChildren(heading, el('p', 'Activate a field row or card to show or hide it for shoppers on this browser.'),
    link('Open shopper catalogue', '#transfers'), info, host)
  heading.focus({ preventScroll: true })
  let catalogue
  let readError = ''
  try { catalogue = await readCatalogue(signal) } catch (error) { readError = error.message }
  if (signal.aborted) return
  const base = await import('./agentic-base-data-view.js')
  if (signal.aborted) return
  const { answer, source, remaining } = catalogue ?? {}
  const deadline = Date.now() + (remaining ?? -1)
  const fresh = () => Date.now() <= deadline && !signal.aborted && navigator.onLine
  const fields = new Map(catalogueFields().map(item => [item.name, item]))
  for (const item of source?.fields ?? []) fields.set(item.name, item)
  const view = mountSourceView(host, base, [...fields.values()], { admin: true, signal })
  const rows = fresh() ? answer?.rows ?? [] : []
  const picker = select([], 'Choose a listing')
  for (const row of rows) picker.add(new Option(row.title, row.ref))
  function show() {
    if (!fresh()) picker.disabled = true
    const row = fresh() ? rows.find(item => item.ref === picker.value) : undefined
    view.show(row)
    info.textContent = row ? 'Source values dated ' + row.asOf
      : readError || refusal[answer?.reason] || 'Choose a current listing to inspect its values.'
  }
  if (rows.length) {
    const pickerHost = el('div')
    field(pickerHost, 'Listing to inspect', picker)
    host.before(pickerHost)
    picker.addEventListener('change', show, { signal })
  }
  let timer
  function checkExpiry() {
    if (!fresh()) { show(); return }
    timer = setTimeout(checkExpiry, Math.min(2147483647, deadline - Date.now() + 1))
  }
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  window.addEventListener('offline', () => { picker.disabled = true; view.show(); info.textContent = 'Listing values are unavailable offline.' }, { signal })
  show()
  if (rows.length) checkExpiry()
}

export async function mountTransfers(root, signal, listMode) {
  const heading = el('h1', listMode ? 'Prepare a business listing' : 'Singapore businesses for sale')
  heading.tabIndex = -1
  const navigation = el('nav', undefined, 'actions')
  navigation.append(link(listMode ? 'Browse businesses' : 'List a business', listMode ? '#transfers' : '#transfers?list'))
  const section = el('section', undefined, 'agentic-dashboard-card')
  root.replaceChildren(heading, navigation, section); heading.focus({ preventScroll: true })
  if (listMode) { await mountSeller(section, signal); return }
  const info = status(), count = status(), filters = el('form', undefined, 'table-tools'), grid = el('div'), detail = el('section')
  filters.style.display = 'grid'; filters.style.gridTemplateColumns = 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))'
  const citation = el('details'), hashes = el('p', '', 'footnote'), factsHost = el('div')
  hashes.style.overflowWrap = 'anywhere'
  citation.append(el('summary', 'Catalogue source'), hashes, factsHost)
  const savedWork = el('section')
  section.append(info, filters, count, grid, citation, detail, savedWork)
  const shadow = grid.attachShadow({ mode: 'open' }), body = el('div')
  const style = Object.assign(el('link'), { rel: 'stylesheet', href: new URL('./agentic-base-data-view.css', import.meta.url).href })
  shadow.append(style, body)
  let table, sourceView, resize, generation = 0, expiryTimer, currentRows = [], selected, verified
  function reset(message) {
    const privateWork = detail.querySelector('[data-private-work]')
    if (privateWork) savedWork.replaceChildren(el('p', 'Private draft from the previous catalogue read. Reopen the business to check current availability.'), privateWork)
    verified = null; currentRows = []; selected = null
    sourceView?.dispose(); sourceView = undefined; factsHost.replaceChildren(); citation.open = false
    clearTimeout(expiryTimer); resize?.disconnect(); table?.destroy(); table = undefined
    info.textContent = message; count.textContent = ''; filters.replaceChildren(); detail.replaceChildren(); detail.before(citation); hashes.textContent = ''
    citation.hidden = true
    delete root.dataset.answerDigest
  }
  const offline = () => { generation++; reset('Catalogue unavailable offline. Reconnect to read the latest listings.') }
  signal.addEventListener('abort', () => { generation++; reset(''); root.replaceChildren() }, { once: true })
  window.addEventListener('offline', offline, { signal })
  async function load() {
    const visit = ++generation
    reset('Reading the dated catalogue…')
    if (!navigator.onLine) { offline(); return }
    try {
      const { answer, source, remaining } = await readCatalogue(signal)
      if (signal.aborted || visit !== generation) return
      if (answer.state !== 'KNOWN') { reset(refusal[answer.reason] ?? 'Catalogue unavailable until its source is verified.'); return }
      const [adapter, protocol] = await Promise.all([import('./agentic-base-data-view.js'), takeoverProtocol()])
      if (signal.aborted || visit !== generation) return
      if (remaining < 0) { reset(refusal['snapshot-expired']); return }
      const deadline = Date.now() + remaining
      const fresh = () => { if (Date.now() <= deadline && verified && !signal.aborted) return true; reset(refusal['snapshot-expired']); return false }
      const checkExpiry = () => { if (fresh()) expiryTimer = setTimeout(checkExpiry, Math.min(2147483647, Math.max(1, deadline - Date.now() + 1))) }
      verified = answer
      checkExpiry()
      info.textContent = (answer.demonstration?.synthetic ? 'Synthetic rehearsal · ' : '') + 'Catalogue as of ' + answer.asOf
      root.dataset.answerDigest = answer.answerDigest
      hashes.textContent = 'Snapshot ' + answer.snapshotDigest + ' · Answer ' + answer.answerDigest
      citation.hidden = false
      const sourceRoot = el('div')
      factsHost.append(el('p', 'Seller declarations, evidence review and calculated comparisons have separate groups.'), sourceRoot)
      sourceView = mountSourceView(sourceRoot, adapter, source.fields, { signal })
      citation.ontoggle = () => { if (citation.open) sourceView?.show(selected) }
      const options = key => [...new Set(answer.rows.map(row => row[key]))].sort()
      const category = field(filters, 'Category', select(options('category'), 'All categories'))
      const region = field(filters, 'Area', select(options('region'), 'All areas'))
      const ceiling = field(filters, 'Maximum asking price (SGD)', input('number', { min: '0', step: '0.01' }))
      filters.onsubmit = event => event.preventDefault()
      function openRow(ref) {
        if (!fresh()) return
        selected = currentRows.find(row => row.ref === ref)
        if (!selected) return
        savedWork.replaceChildren()
        const row = selected, title = el('h2', row.title), check = el('section'), work = el('section')
        work.dataset.privateWork = ''; work.append(check)
        title.tabIndex = -1
        if (citation.open) sourceView.show(row)
        else citation.open = true
        const start = action('Start private takeover check', () => {
          if (fresh()) void mountCheck(check, answer, row, protocol).catch(error => { check.textContent = error.message })
        })
        detail.replaceChildren(title, el('p', row.ref + ' · Seller-declared facts as of ' + row.asOf + ' · Moderated ' + row.moderatedOn), start, citation, work)
        mountEnquiry(work, answer, row, protocol); title.focus()
      }
      function update() {
        if (!fresh()) return
        let limit = null
        try { if (ceiling.validity.badInput || !ceiling.validity.valid) throw Error(); if (ceiling.value) limit = parseMoney(ceiling.value, 'SGD') }
        catch { count.textContent = 'Enter a valid SGD ceiling with up to two decimal places.'; clearSelection(); table?.destroy(); table = undefined; return }
        currentRows = visibleTransfers(answer.rows, { category: category.value, region: region.value, ceiling: limit })
        if (selected && !currentRows.includes(selected)) clearSelection()
        count.textContent = currentRows.length + (currentRows.length === 1 ? ' listing' : ' listings')
        const compact = root.clientWidth < 650
        const names = compact ? ['Business and terms'] : ['Business', 'Category', 'Area', 'Asking price', 'Facts as of']
        const view = { ariaLabel: 'Businesses for sale', wrapText: true, columns: names.map((name, i) => ({ id: 'field-' + i, name })),
          rows: currentRows.map(row => { const cells = [row.title, row.category, row.region, showFact('askingPriceMinor', row.askingPriceMinor, row.currency), row.asOf]
            return { id: row.ref, cells: compact ? [[row.title, row.category + ' · ' + row.region, 'Asking: ' + cells[3], 'Facts as of ' + row.asOf].join('\n')] : cells } }), selectedRowId: selected?.ref, onActivateRow: openRow }
        if (table) table.update(view); else table = adapter.mountDataView(body, view)
      }
      function clearSelection() {
        selected = null; detail.replaceChildren(); detail.before(citation); citation.open = false
      }
      filters.oninput = update; filters.onchange = update
      resize = new ResizeObserver(() => { if (visit === generation && !signal.aborted && verified) update() })
      resize.observe(root)
      update()
    } catch { if (!signal.aborted && visit === generation) reset('Catalogue unavailable. Reopen this view to retry.') }
  }
  window.addEventListener('online', load, { signal })
  await load()
}
