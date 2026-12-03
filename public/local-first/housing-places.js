import { deriveRegionalPoiLongitudeSpan, sphericalDistanceMeters, unwrapRegionalPoiLongitude } from './agentic-geo-core.mjs'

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
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || data.features.length > maxPlaces) {
    throw Error('Choose a GeoJSON FeatureCollection with up to 100 points.')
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

// Positions are relative to the smallest wrapped longitude span that includes the home and results.
export function mapPositions(points, aspect = 1) {
  const span = deriveRegionalPoiLongitudeSpan(points.map(point => point[0]))
  const latitudes = points.map(point => point[1])
  const north = Math.max(...latitudes), south = Math.min(...latitudes)
  const midLatitude = (north + south) / 2
  const longitudeScale = Math.abs(midLatitude) === 90 ? 0 : Math.cos(midLatitude * Math.PI / 180)
  const width = span.spanDegrees * longitudeScale, height = north - south
  const scale = Math.min(width ? 84 * aspect / width : Infinity, height ? 76 / height : Infinity)
  if (!Number.isFinite(scale)) return points.map(() => ({ x: 50, y: 50 }))
  return points.map(([longitude, latitude]) => ({
    x: 50 + (unwrapRegionalPoiLongitude(longitude, span) - span.west - span.spanDegrees / 2) * longitudeScale * scale / aspect,
    y: 50 + (midLatitude - latitude) * scale,
  }))
}
