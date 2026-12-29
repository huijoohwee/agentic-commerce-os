/** The one exchange format for transit stops: a GeoJSON point collection with ordered routes and source credit. */
export const TRANSIT_STOPS_SCHEMA = 'transit-stops/v1'
export const TRANSIT_STOPS_LIMITS = Object.freeze({ maxStops: 1000, maxBytes: 499_999 })

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value !== '' && value.trim() === value
const day = value => text(value) && /^\d{4}-\d\d-\d\d$/u.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value
function check(valid, what) {
  if (!valid) throw new RangeError('Invalid transit stops: ' + what)
}
function limit(value, name) {
  const most = TRANSIT_STOPS_LIMITS[name]
  if (value === undefined) return most
  if (!Number.isInteger(value) || value < 1 || value > most) throw new RangeError(`Expected ${name} from 1 to ${most}`)
  return value
}

/**
 * Checks a parsed collection and returns `{ kind, credit, stops, routes }`, ready for `indexTransit` when the kind is `model`.
 * A `points` collection has no routes. Callers may tighten `maxStops` and `maxBytes` to their own budget.
 */
export function readTransitStops(collection, options = {}) {
  const maxStops = limit(options.maxStops, 'maxStops'), maxBytes = limit(options.maxBytes, 'maxBytes')
  check(record(collection) && collection.type === 'FeatureCollection' && Array.isArray(collection.features), 'collection')
  const { transit, attribution: credit, features } = collection
  check(record(transit) && transit.schema === TRANSIT_STOPS_SCHEMA, 'schema')
  check(['model', 'schedule', 'points'].includes(transit.kind), 'kind')
  check(features.length > 0 && features.length <= maxStops, 'number of stops')
  check(new TextEncoder().encode(JSON.stringify(collection)).length <= maxBytes, 'size')
  check(record(credit) && text(credit.source) && text(credit.licence) && day(credit.accessedOn)
    && typeof credit.inputSha256 === 'string' && /^[a-f0-9]{64}$/u.test(credit.inputSha256), 'source credit')

  const ids = new Set()
  const stops = features.map((feature, index) => {
    const properties = feature?.properties, coords = feature?.geometry?.coordinates, id = feature?.id, codes = properties?.codes
    check(feature?.type === 'Feature' && text(id) && !ids.has(id) && text(properties?.name) && properties.category === 'Transit'
      && feature.geometry?.type === 'Point' && Array.isArray(coords) && coords.length === 2 && coords.every(Number.isFinite)
      && Math.abs(coords[0]) <= 180 && Math.abs(coords[1]) <= 90
      && (codes === undefined || Array.isArray(codes) && codes.every(text) && codes.includes(id)), 'stop ' + (index + 1))
    ids.add(id)
    return { id, name: properties.name, ...(codes ? { codes: [...codes] } : {}), coords: [...coords] }
  })

  const { kind, routes, serviceDate } = transit
  check(serviceDate === undefined || kind === 'schedule' && typeof serviceDate === 'string' && /^\d{8}$/u.test(serviceDate), 'service date')
  if (kind === 'points') check(routes === undefined, 'routes')
  else check(Array.isArray(routes) && routes.length > 0, 'routes')
  return {
    kind, credit: structuredClone(credit), stops,
    routes: (routes ?? []).map((route, index) => {
      check(record(route) && text(route.id) && text(route.name) && text(route.mode) && Array.isArray(route.stops) && route.stops.length > 1
        && route.stops.every((id, i) => ids.has(id) && id !== route.stops[i - 1]), 'route ' + (index + 1))
      return { id: route.id, name: route.name, mode: route.mode, stops: [...route.stops] }
    }),
    ...(serviceDate ? { serviceDate } : {}),
  }
}

/** Writes a network's stops, routes and credit. Timetable runs and any other stop or route fields are left out. */
export function writeTransitStops(network) {
  check(record(network) && Array.isArray(network.stops) && network.stops.every(record), 'network')
  const { kind, credit, stops, routes, serviceDate } = network
  check(kind === 'points' || Array.isArray(routes) && routes.every(record), 'routes')
  const collection = structuredClone({
    type: 'FeatureCollection', attribution: credit,
    transit: { schema: TRANSIT_STOPS_SCHEMA, kind,
      ...(kind === 'points' ? {} : { routes: routes.map(route => ({ id: route.id, name: route.name, mode: route.mode, stops: route.stops })) }),
      ...(serviceDate ? { serviceDate } : {}) },
    features: stops.map(({ id, name, coords, codes }) => ({ type: 'Feature', id,
      properties: { name, category: 'Transit', ...(codes ? { codes } : {}) }, geometry: { type: 'Point', coordinates: coords } })),
  })
  readTransitStops(collection)
  return collection
}
