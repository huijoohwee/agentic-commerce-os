import { createFieldTypeIcon, createKeyTypeValueRow } from './key-type-value.js'
import { renderSvgView } from './geo-svg-view.mjs'
import { maxPlaceBytes, nearbyPlaces, readPlaceCollection, readPlaces, samplePlaces } from './housing-places.js'
import { changeSearches, maxSearches, maxSearchName, nearbyStorageKey, readSearches, searchPoints } from './housing-nearby-storage.js'

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text, act) {
  const node = element('button', text, 'secondary')
  node.type = 'button'
  node.addEventListener('click', act)
  return node
}

function row(label, control, type) {
  const caption = element('label', label)
  control.id = 'nearby-' + crypto.randomUUID()
  caption.htmlFor = control.id
  return createKeyTypeValueRow({ keyNode: caption, typeNode: createFieldTypeIcon(type), valueNode: control })
}

const distanceText = meters => Math.round(meters).toLocaleString() + ' m'

export function createNearbySearch({ section, originFor, editOrigin, usePlace, startWithSamples }) {
  const panel = section('Nearby places', 2)
  panel.classList.add('housing-nearby')
  panel.firstElementChild.dataset.selectionTarget = 'housing.nearby'
  const home = element('select'), category = element('select'), limit = element('input')
  limit.type = 'number'; limit.min = '0'; limit.step = 'any'; limit.value = '1000'
  const controls = element('div', undefined, 'housing-form')
  controls.append(row('Search around', home, 'list'), row('Place category', category, 'list'), row('Maximum direct distance (m)', limit, 'number'))
  const source = element('p'), files = section('Local place data', 3), upload = element('input')
  upload.type = 'file'; upload.accept = '.geojson,.json,application/geo+json,application/json'
  const loadMessage = element('p')
  loadMessage.setAttribute('role', 'status')
  files.append(element('p', 'Choose a GeoJSON FeatureCollection, up to 100 points or 250 attributed transit stops, within 64 KiB. Each point needs a unique feature ID, longitude and latitude, and name and category properties.'),
    row('Open GeoJSON file', upload, 'object'), button('Use sample places', () => {
      ++loadTicket
      setDataset(samplePlaces)
    }), loadMessage)
  const saved = section('Saved searches', 3), searchName = element('input'), searchPicker = element('select')
  searchName.maxLength = maxSearchName
  const savedStatus = element('p')
  savedStatus.setAttribute('role', 'status')
  const save = button('Save or replace search', saveSearch)
  const open = button('Open saved search', () => selectSaved(false))
  const remove = button('Remove saved search', () => selectSaved(true))
  const savedFields = element('div', undefined, 'housing-form')
  savedFields.append(row('Search name', searchName, 'text'), row('Saved search', searchPicker, 'list'))
  const savedActions = element('div', undefined, 'agentic-dashboard-actions')
  savedActions.append(save, open, remove)
  saved.append(element('p', 'Keep up to five searches on this device. Saving the same name replaces that search. The last saved or opened search returns on reload.'),
    savedFields, savedActions, savedStatus)
  const status = element('p'), list = element('ol', undefined, 'agentic-collection nearby-results')
  status.setAttribute('role', 'status')
  list.dataset.layout = 'list'
  list.setAttribute('aria-label', 'Matching places')
  const fix = button('Set home coordinates', () => editOrigin(home.value))
  const map = section('Place map', 3), viewport = element('div', undefined, 'nearby-viewport')
  viewport.tabIndex = 0; viewport.setAttribute('role', 'region'); viewport.setAttribute('aria-label', 'Scrollable place map')
  const plot = element('div', undefined, 'nearby-plot')
  viewport.append(plot)
  const zoom = element('select')
  zoom.add(new Option('Fit results', '1')); zoom.add(new Option('2×', '2')); zoom.add(new Option('4×', '4'))
  zoom.addEventListener('change', () => {
    plot.style.width = (100 * Number(zoom.value)) + '%'
    plot.style.height = (100 * Number(zoom.value)) + '%'
  })
  map.append(element('p', 'North is up. Numbers match the results below. Zoom to pan.'), row('Map zoom', zoom, 'list'), viewport)
  const detail = element('section', undefined, 'nearby-detail'), heading = element('h3'), facts = element('p')
  detail.setAttribute('aria-label', 'Selected place')
  detail.setAttribute('aria-live', 'polite')
  const use = button('Use as comparison destination', () => {
    const place = results.find(item => item.id === selectedId)
    if (place) usePlace(place)
  })
  detail.append(heading, facts, use)
  panel.append(controls, source, files, saved, status, fix, map, list, detail)

  let places = null, loadTicket = 0, selectedId = null, results = [], mapOrigin = null
  let filename = '', library = [], writing = false, disposed = false
  const resultButtons = new Map(), mapButtons = new Map()

  function selectPlace(id) {
    selectedId = id
    for (const [key, control] of resultButtons) control.setAttribute('aria-pressed', String(key === id))
    for (const [key, control] of mapButtons) control.setAttribute('aria-pressed', String(key === id))
    const place = results.find(item => item.id === id)
    detail.hidden = !place
    if (place) {
      heading.textContent = place.name
      facts.textContent = place.category + ' · ' + distanceText(place.meters) + ' direct · ' + place.point[1] + '° latitude, ' + place.point[0] + '° longitude'
    }
  }

  function positionMap() {
    if (!panel.open || !map.open || !mapOrigin || !results.length || !viewport.clientHeight || !viewport.clientWidth) return
    const places = [
      { id:'', label:'Home', glyph:'Home', point:mapOrigin, selectable:false },
      ...results.map((place,index)=>({ id:place.id, label:'Map place '+(index+1)+', '+place.name,
        glyph:String(index+1), point:place.point })),
    ]
    const focused = plot.contains(document.activeElement) ? document.activeElement.dataset.placeId : null
    const svg = renderSvgView(document,{label:'Nearby places',places,width:viewport.clientWidth,
      height:viewport.clientHeight,onSelect:selectPlace})
    mapButtons.clear()
    for (const control of svg.querySelectorAll('[role="button"]')) {
      const id=control.dataset.placeId
      control.setAttribute('aria-pressed',String(id===selectedId))
      mapButtons.set(id,control)
    }
    plot.replaceChildren(svg)
    if (focused) mapButtons.get(focused)?.focus({preventScroll:true})
  }

  function refresh() {
    if (!panel.open) return
    const origin = originFor(home.value), value = limit.valueAsNumber
    mapOrigin = origin
    fix.hidden = !home.value || Boolean(origin)
    let message
    if (!home.value) message = 'Select a home in the housing shortlist.'
    else if (!origin) message = 'This home needs coordinates to search nearby.'
    else if (!places) message = 'No local place dataset is loaded.'
    else if (!places.length) message = 'This local dataset contains no places.'
    else if (!Number.isFinite(value) || value < 0) message = 'Enter a distance of zero or more metres.'
    results = message ? [] : nearbyPlaces(places, origin, category.value, value)
    status.textContent = message ?? (results.length ? results.length + (results.length === 1 ? ' place' : ' places') + ' within ' + limit.value + ' m direct.'
      : 'No ' + (category.value || 'local') + ' places within this distance.')
    resultButtons.clear(); mapButtons.clear()
    list.replaceChildren(...results.map((place, index) => {
      const item = element('li', undefined, 'agentic-collection-item')
      const control = button(place.name, () => selectPlace(place.id))
      resultButtons.set(place.id, control)
      item.append(control, element('span', place.category + ' · ' + distanceText(place.meters) + ' direct'))
      item.value = index + 1
      return item
    }))
    map.hidden = !results.length
    if (results.length) positionMap()
    else plot.replaceChildren()
    selectPlace(resultButtons.has(selectedId) ? selectedId : null)
  }

  function setDataset(data, file = '', filter = '') {
    places = data; filename = file; selectedId = null; loadMessage.textContent = ''
    source.textContent = file ? 'Local file · ' + file : data ? 'Fictional sample places' : ''
    source.hidden = !data
    if (data?.stopCredit) {
      const { source: provider, licence, accessedOn } = data.stopCredit
      source.textContent += ' · ' + provider + ' · Accessed ' + accessedOn + ' · ' + licence + ' · Direct distances only'
    }
    const categories = [...new Set((places ?? []).map(place => place.category))].sort()
    category.replaceChildren(new Option('All categories', ''), ...categories.map(value => new Option(value, value)))
    category.value = filter
    refresh()
  }

  function updateSaved(searches, preferred = searchPicker.value) {
    library = searches
    searchPicker.replaceChildren(...(searches.length ? searches.map(({ name }) => new Option(name, name))
      : [new Option('No saved searches', '')]))
    if (searches.some(({ name }) => name === preferred)) searchPicker.value = preferred
    open.disabled = remove.disabled = writing || !searches.length
  }

  function restore(search) {
    limit.value = String(search.distance)
    searchName.value = search.name
    setDataset(search.geojson === null ? samplePlaces : readPlaceCollection(search.geojson), search.filename, search.category)
  }

  function syncSaved(initial = false) {
    try {
      const { searches, active } = readSearches()
      updateSaved(searches, initial ? active : searchPicker.value)
      if (initial && active) restore(searches.find(({ name }) => name === active))
    } catch (error) { updateSaved([]); savedStatus.textContent = error.message }
  }

  async function changeSaved(action, name, change, completed) {
    if (writing) return
    const expected = library.find(search => search.name === name)?.revision
    writing = save.disabled = open.disabled = remove.disabled = true
    try {
      const next = await changeSearches(current => {
        if (disposed) return null
        const found = current.searches.find(search => search.name === name)
        if (found?.revision !== expected) throw Error('This search changed in another tab. Review the saved list and try again.')
        return change(current, found)
      })
      if (disposed || !next) return
      updateSaved(next.searches, name)
      completed?.()
      savedStatus.textContent = action + ' “' + name + '”.'
    } catch (error) {
      if (!disposed) { syncSaved(); savedStatus.textContent = error.message }
    } finally {
      writing = save.disabled = false
      open.disabled = remove.disabled = !library.length
    }
  }

  function saveSearch() {
    const name = searchName.value.trim(), distance = limit.valueAsNumber
    if (!name || !places || !Number.isFinite(distance) || distance < 0) {
      savedStatus.textContent = 'Enter a search name, load place data, and enter a distance of zero or more metres.'
      return
    }
    const search = { name, revision: crypto.randomUUID(), category: category.value, distance, filename,
      geojson: filename ? searchPoints(places) : null }
    return changeSaved('Saved', name, ({ searches }, previous) => {
      if (!previous && searches.length >= maxSearches) throw Error('Remove a saved search before adding another.')
      return { searches: [...searches.filter(item => item.name !== name), search], active: name }
    })
  }

  function selectSaved(deleting) {
    const name = searchPicker.value
    if (!name || writing) return
    const ticket = deleting ? loadTicket : ++loadTicket
    let opened
    return changeSaved(deleting ? 'Removed' : 'Opened', name, ({ searches, active }, search) => {
      if (deleting) return { searches: searches.filter(item => item !== search), active: active === name ? null : active }
      if (ticket !== loadTicket) return null
      opened = search
      return { searches, active: name }
    }, () => {
      if (opened && ticket === loadTicket) restore(opened)
      if (deleting && searchName.value === name) searchName.value = ''
    })
  }

  const onStorage = event => {
    if (event.key === nearbyStorageKey || event.key === null) syncSaved()
  }
  window.addEventListener('storage', onStorage)
  upload.addEventListener('change', async () => {
    const file = upload.files[0], ticket = ++loadTicket
    upload.value = ''
    if (!file) return
    try {
      if (file.size > maxPlaceBytes) throw Error('Choose a GeoJSON file of 64 KiB or less.')
      const data = readPlaces(await file.text())
      if (ticket === loadTicket) setDataset(data, file.name.slice(0, 128))
    } catch (error) {
      if (ticket === loadTicket) loadMessage.textContent = error instanceof SyntaxError ? 'The selected file contains invalid JSON.' : error.message
    }
  })
  const resize = new ResizeObserver(positionMap)
  map.addEventListener('toggle', () => {
    resize.disconnect()
    if (map.open && panel.isConnected) { resize.observe(viewport); positionMap() }
  })
  panel.addEventListener('toggle', refresh)
  home.addEventListener('change', refresh)
  category.addEventListener('change', refresh)
  limit.addEventListener('input', refresh)
  setDataset(startWithSamples ? samplePlaces : null)
  syncSaved(startWithSamples)
  function setHomes(homes) {
    const previous = home.value
    home.replaceChildren(...homes.map(item => new Option(item.label, item.id)))
    if (homes.some(item => item.id === previous)) home.value = previous
    refresh()
  }
  return { panel, setHomes, refresh, dispose() {
    disposed = true
    ++loadTicket
    window.removeEventListener('storage', onStorage)
    resize.disconnect()
  } }
}
