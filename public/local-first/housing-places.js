import { sphericalDistanceMeters } from './agentic-geo-core.mjs'

export const earthRadiusMeters = 6371000
export const maxPlaceBytes = 65536
const maxPlaces = 100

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

export function readPlaceCollection(data) {
  const transit = data?.transit?.schema === 'transit-stops/v1'
  const limit = transit ? 250 : maxPlaces
  const credit = data?.attribution
  if (transit && (!textField(credit?.source, 160) || !textField(credit.licence, 160) ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(credit.accessedOn) ||
      !/^[0-9a-f]{64}$/u.test(credit.inputSha256) ||
      new TextEncoder().encode(JSON.stringify(data)).length > maxPlaceBytes)) throw Error('Check transit stop source, licence, date and file size.')
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || data.features.length > limit) {
    throw Error('Choose a GeoJSON FeatureCollection with up to ' + limit + ' points.')
  }
  const ids = new Set()
  const places = data.features.map((feature, index) => {
    const point = feature?.geometry?.coordinates, properties = feature?.properties
    const id = Number.isSafeInteger(feature?.id) ? String(feature.id) : feature?.id
    if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Point' ||
        !Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) || Math.abs(point[0]) > 180 ||
        !Number.isFinite(point[1]) || Math.abs(point[1]) > 90 || !textField(properties?.name, 100) ||
        (transit && properties.category !== 'Transit') || !textField(properties?.category, 60) || !textField(id, 100) || ids.has(id.trim())) {
      throw Error('Check point ' + (index + 1) + ' for longitude, latitude, name, category and a unique feature ID.')
    }
    ids.add(id.trim())
    return { id: id.trim(), name: properties.name.trim(), category: properties.category.trim(), point }
  })
  if (transit) {
    const { source, licence, accessedOn, inputSha256 } = credit
    Object.defineProperty(places, 'stopCredit', { value: Object.freeze({ source, licence, accessedOn, inputSha256 }) })
  }
  return places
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
