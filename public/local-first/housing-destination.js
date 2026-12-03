import { sphericalDistanceMeters } from './agentic-geo-core.mjs'
import { createKeyTypeValueRow } from './key-type-value.js'
import { createPanelSectionSummary } from './panel-section.js'
import { earthRadiusMeters } from './housing-places.js'
import { createNearbySearch } from './housing-nearby.js'
const example = { name: 'Campus library · sample', point: [0, 0] }
const samples = new Map([
  ['cedar-study-lofts', [[0.004, 0], 1250, 16]],
  ['harborline-rooms', [[0.006, 0], 850, 11]],
  ['garden-court-studios', [[0.003, 0]]],
])
const samePoint = (a, b) => a && b && a[0] === b[0] && a[1] === b[1]
const meters = value => value == null ? 'Unknown' : Math.round(value).toLocaleString() + ' m'
const field = (name, label, type, extra = {}) => ({ name, label, type, ...extra })
const coordinates = [
  field('longitude', 'Longitude (°)', 'number', { min: -180, max: 180, step: 'any', required: true }),
  field('latitude', 'Latitude (°)', 'number', { min: -90, max: 90, step: 'any', required: true }),
]

function section(title, level) {
  const element = document.createElement('details')
  element.dataset.agenticSection = ''
  element.dataset.agenticSticky = 'false'
  element.append(createPanelSectionSummary(document, title, level))
  return element
}

function editor(title, fields, submitLabel, save) {
  const form = document.createElement('form')
  form.className = 'housing-form'
  form.setAttribute('aria-label', title)
  for (const { name, label, type, ...options } of fields) {
    const input = document.createElement('input')
    Object.assign(input, { name, type }, options)
    const caption = document.createElement('label')
    input.id = 'housing-destination-' + crypto.randomUUID()
    caption.htmlFor = input.id
    caption.textContent = label
    form.append(createKeyTypeValueRow({ keyNode: caption, typeNode: type === 'number' ? 'Number' : type === 'date' ? 'Date' : 'Text', valueNode: input }))
  }
  const button = document.createElement('button')
  button.type = 'submit'
  button.textContent = submitLabel
  form.append(button)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(form))
    save(values)
  })
  return form
}

const pointOf = formValues => [Number(formValues.longitude), Number(formValues.latitude)]
function setPoint(form, point) {
  form.elements.longitude.value = point?.[0] ?? ''
  form.elements.latitude.value = point?.[1] ?? ''
}

export function createDestinationComparison(onChange, sampleIds) {
  const panel = section('Destination comparison', 2)
  panel.firstElementChild.dataset.selectionTarget = 'housing.destination'
  const homes = new Map(), views = new Map()
  const editors = document.createElement('div'), status = document.createElement('p')
  status.setAttribute('role', 'status')
  let destination = null
  const originFor = id => homes.get(id)?.point
  function distances(id) {
    const home = homes.get(id)
    return { direct: home?.point && destination ? sphericalDistanceMeters(home.point, destination.point, earthRadiusMeters) : null,
      route: home?.route }
  }
  function refreshSummary(id, view) {
    const { direct, route } = distances(id)
    view.metrics.hidden = !destination
    const directLabel = direct == null ? 'Direct distance unknown' : meters(direct) + ' direct'
    const walkLabel = route?.distance == null ? 'Walking distance unknown' : meters(route.distance) + ' walking'
    view.metrics.textContent = route ? [directLabel, walkLabel, route.minutes == null ? 'Time unknown' : route.minutes + ' min'].join(' · ')
      : directLabel + ' · Walking route unknown'
  }
  function announce(text) {
    status.textContent = text
    for (const [id, view] of views) refreshSummary(id, view)
    nearby.refresh()
    onChange()
  }
  function clearRoute(id) {
    if (homes.has(id)) delete homes.get(id).route
    views.get(id)?.routeForm.reset()
  }
  function useSampleOrigin(id, point) {
    const home = homes.get(id) ?? {}
    if (!home.point) {
      clearRoute(id)
      home.point = point
      homes.set(id, home)
      if (views.has(id)) setPoint(views.get(id).pointForm, point)
    }
    return home
  }
  function choose(name, point) {
    if (!samePoint(destination?.point, point) || destination.name !== name) {
      for (const home of homes.values()) delete home.route
      for (const view of views.values()) view.routeForm.reset()
    }
    destination = { name, point }
    destinationHeading.textContent = 'Access to ' + name
    destinationHeading.hidden = false
    for (const { routeForm } of views.values()) routeForm.hidden = false
  }
  const form = editor('Destination', [field('place', 'Destination name', 'text', { required: true, maxLength: 80 }), ...coordinates],
    'Use destination', values => {
      if (!values.place.trim()) { status.textContent = 'Enter a destination name.'; return }
      choose(values.place.trim(), pointOf(values))
      announce('Comparing access to ' + destination.name + '.')
    })
  const sample = document.createElement('button')
  sample.type = 'button'
  sample.className = 'secondary'
  sample.textContent = 'Use sample destination'
  sample.addEventListener('click', () => {
    choose(example.name, example.point)
    form.elements.place.value = example.name
    setPoint(form, example.point)
    for (const id of sampleIds) {
      const fixture = samples.get(id)
      if (!fixture) continue
      const [point, distance, minutes] = fixture
      const home = useSampleOrigin(id, point)
      if (samePoint(home.point, point) && distance != null && !home.route) {
        home.route = { distance, minutes, source: 'Fictional walking observation', date: '2026-10-20' }
      }
      const view = views.get(id)
      if (view) populate(view, home)
    }
    announce('Comparing sample access to the campus library.')
  })
  const intro = document.createElement('p')
  intro.textContent = 'Add a destination to compare direct distance and documented walks in the table. Inputs last for this visit.'
  const custom = section('Set a destination', 3)
  custom.append(form)
  editors.className = 'agentic-collection'
  editors.dataset.layout = 'list'
  const destinationHeading = document.createElement('h3')
  destinationHeading.hidden = true
  panel.append(intro, sample, custom, destinationHeading, editors, status)

  const nearby = createNearbySearch({
    section,
    startWithSamples: sampleIds.length > 0,
    originFor: id => originFor(id) ?? (sampleIds.includes(id) ? samples.get(id)?.[0] : null),
    editOrigin: id => {
      const view = views.get(id)
      if (!view) return
      panel.open = true
      view.pointForm.closest('details').open = true
      view.pointForm.elements.longitude.focus()
    },
    usePlace: place => {
      for (const id of sampleIds) {
        const point = samples.get(id)?.[0]
        if (point) useSampleOrigin(id, point)
      }
      choose(place.name, place.point)
      form.elements.place.value = place.name
      setPoint(form, place.point)
      panel.open = true
      announce('Comparing access to ' + place.name + '.')
      panel.firstElementChild.focus()
    },
  })

  function populate({ pointForm, routeForm }, home) {
    setPoint(pointForm, home?.point)
    routeForm.reset()
    for (const [key, value] of Object.entries(home?.route ?? {})) routeForm.elements.namedItem(key).value = value ?? ''
  }

  function viewFor(listing) {
    const id = listing.id, title = document.createTextNode(listing.label), element = section(title, 3)
    const pointForm = editor('Listing coordinates', coordinates, 'Set listing coordinates', values => {
      const point = pointOf(values)
      if (!samePoint(originFor(id), point)) { clearRoute(id); homes.set(id, { point }) }
      announce('Coordinates saved for ' + title.data + '.')
    })
    const routeForm = editor('Walking route evidence', [
      field('distance', 'Walking distance (m)', 'number', { min: 0, step: 'any' }),
      field('minutes', 'Walking time (min)', 'number', { min: 0, step: 'any' }),
      field('source', 'Walking route source', 'text', { required: true, maxLength: 160 }),
      field('date', 'Route checked on', 'date', { required: true }),
    ], 'Use walking evidence', values => {
      if (!values.source.trim() || (!values.distance && !values.minutes)) {
        status.textContent = 'Enter a source and a walking distance or duration.'; return
      }
      const home = homes.get(id) ?? {}
      home.route = { distance: values.distance === '' ? null : Number(values.distance),
        minutes: values.minutes === '' ? null : Number(values.minutes), source: values.source.trim(), date: values.date }
      homes.set(id, home)
      announce('Walking evidence saved for ' + title.data + '.')
    })
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'secondary'
    clear.textContent = 'Clear walking evidence'
    clear.addEventListener('click', () => { clearRoute(id); announce('Walking evidence cleared for ' + title.data + '.') })
    routeForm.append(clear)
    routeForm.hidden = !destination
    element.append(pointForm, routeForm)
    const entry = document.createElement('article'), metrics = document.createElement('p')
    entry.className = 'agentic-collection-item'
    entry.append(element, metrics)
    const view = { entry, title, metrics, pointForm, routeForm }
    populate(view, homes.get(id))
    return view
  }

  function mount(slot, selected) {
    slot.replaceWith(panel, nearby.panel)
    nearby.setHomes(selected)
    const visible = selected.map(listing => {
      if (!views.has(listing.id)) views.set(listing.id, viewFor(listing))
      const view = views.get(listing.id)
      view.title.data = listing.label
      refreshSummary(listing.id, view)
      return view.entry
    })
    editors.replaceChildren(...visible)
  }
  function remove(id) { homes.delete(id); views.delete(id) }
  function fields() {
    if (!destination) return []
    const route = id => homes.get(id)?.route
    return [
      { id: 'destination', name: 'Destination', value: () => destination.name },
      { id: 'direct-distance', name: 'Direct distance', value: ({ id }) => meters(distances(id).direct) },
      { id: 'walk-distance', name: 'Walking distance', value: ({ id }) => meters(route(id)?.distance) },
      { id: 'walk-time', name: 'Walking time', value: ({ id }) => route(id)?.minutes == null ? 'Unknown' : route(id).minutes + ' min' },
      { id: 'walk-date', name: 'Route checked on', value: ({ id }) => route(id)?.date ?? 'Unknown' },
    ]
  }
  return { mount, fields, remove, dispose: nearby.dispose }
}
