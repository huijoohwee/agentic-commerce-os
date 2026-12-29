import { sphericalDistanceMeters } from './agentic-geo-core.mjs'
import { readTransitStops } from './geo-transit-stops.mjs'

export const earthRadiusMeters = 6371000
export const maxPlaceBytes = 65536
const maxPlaces = 100
const maxStops = 250

export const samplePlaces = [
  { id: 'library', name: 'Campus library', category: 'Study', point: [0, 0] },
  { id: 'market', name: 'Courtyard market', category: 'Groceries', point: [0.005, 0.001] },
  { id: 'grocer', name: 'Station grocer', category: 'Groceries', point: [0.012, 0] },
  { id: 'bus', name: 'North bus stop', category: 'Transit', point: [0.004, 0.003] },
  { id: 'train', name: 'East station', category: 'Transit', point: [0.018, -0.002] },
  { id: 'garden', name: 'Orchard garden', category: 'Park', point: [-0.003, 0.002] },
]

function textField(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit
}

export function readPlaces(text) {
  return readPlaceCollection(JSON.parse(text))
}

// Geo owns the transit format. This page only adds its own size and text limits.
function readStops(data) {
  let network
  try { network = readTransitStops(data, { maxStops, maxBytes: maxPlaceBytes }) }
  catch (error) { throw Error('Check the transit stop file: ' + error.message.replace('Invalid transit stops: ', '') + '.') }
  const { stops, credit: { source, licence, accessedOn, inputSha256 } } = network
  if (!textField(source, 160) || !textField(licence, 160) || !stops.every(stop => textField(stop.id, 100) && textField(stop.name, 100))) {
    throw Error('Shorten the transit source, licence or stop names.')
  }
  const places = stops.map(({ id, name, coords }) => ({ id, name, category: 'Transit', point: coords }))
  return Object.defineProperty(places, 'stopCredit', { value: Object.freeze({ source, licence, accessedOn, inputSha256 }) })
}

export function readPlaceCollection(data) {
  if (data?.transit?.schema === 'transit-stops/v1') return readStops(data)
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || data.features.length > maxPlaces) {
    throw Error('Choose a GeoJSON FeatureCollection with up to ' + maxPlaces + ' points.')
  }
  const ids = new Set()
  return data.features.map((feature, index) => {
    const point = feature?.geometry?.coordinates, properties = feature?.properties
    const id = Number.isSafeInteger(feature?.id) ? String(feature.id) : feature?.id
    if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Point' ||
        !Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) || Math.abs(point[0]) > 180 ||
        !Number.isFinite(point[1]) || Math.abs(point[1]) > 90 || !textField(properties?.name, 100) ||
        !textField(properties?.category, 60) || !textField(id, 100) || ids.has(id.trim())) {
      throw Error('Check point ' + (index + 1) + ' for longitude, latitude, name, category and a unique feature ID.')
    }
    ids.add(id.trim())
    return { id: id.trim(), name: properties.name.trim(), category: properties.category.trim(), point }
  })
}

export function nearbyPlaces(places, origin, category, limit) {
  if (!Number.isFinite(limit) || limit < 0) throw RangeError('Enter a distance of zero or more metres.')
  return places.filter(place => !category || place.category === category)
    .map(place => ({ ...place, meters: sphericalDistanceMeters(origin, place.point, earthRadiusMeters) }))
    .filter(place => place.meters <= limit)
    .sort((a, b) => a.meters - b.meters || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

// Retain the published housing helper name while using the same fit as the rendered SVG.
export { projectGeographicPoints as mapPositions } from './geo-svg-view.mjs'
