// Extracted from agentic-graph regionalPoiGeometry.ts; see docs/source-contract.md.
export function normalizeRegionalPoiLongitude(longitude) {
  if (!Number.isFinite(longitude)) {
    throw new RangeError('longitude must be finite')
  }
  if (longitude >= -180 && longitude < 180) {
    return Object.is(longitude, -0) ? 0 : longitude
  }
  const normalized = ((longitude + 180) % 360 + 360) % 360 - 180
  return Object.is(normalized, -0) ? 0 : normalized
}

/** Returns the shortest ordered longitude interval containing every input. */
export function deriveRegionalPoiLongitudeSpan(longitudes) {
  if (longitudes.length === 0) {
    throw new TypeError('longitude span requires at least one longitude')
  }
  const entries = [...new Set(longitudes.map(longitude => (
    normalizeRegionalPoiLongitude(longitude)
  )))].map(canonical => ({
    canonical,
    wrapped: canonical < 0 ? canonical + 360 : canonical,
  })).sort((left, right) => left.wrapped - right.wrapped)
  if (entries.length === 1) {
    const west = entries[0].canonical
    return Object.freeze({ center: west, east: west, spanDegrees: 0, west })
  }

  let largestGap = Number.NEGATIVE_INFINITY
  let west = entries[0].canonical
  let east = entries.at(-1).canonical
  for (let index = 0; index < entries.length; index += 1) {
    const current = entries[index]
    const next = index === entries.length - 1
      ? { ...entries[0], wrapped: entries[0].wrapped + 360 }
      : entries[index + 1]
    if (next.wrapped - current.wrapped > largestGap) {
      largestGap = next.wrapped - current.wrapped
      west = next.canonical
      east = current.canonical
    }
  }
  if (east < west) east += 360
  const spanDegrees = east - west
  return Object.freeze({
    center: normalizeRegionalPoiLongitude(west + spanDegrees / 2),
    east,
    spanDegrees,
    west,
  })
}

export function unwrapRegionalPoiLongitude(longitude, span) {
  const normalized = normalizeRegionalPoiLongitude(longitude)
  return span.west + ((normalized - span.west) % 360 + 360) % 360
}

function validatePoint(point, allowWrappedLongitude = false) {
  if (!Array.isArray(point) || point.length !== 2) throw new TypeError('Expected [longitude, latitude]')
  const [longitude, latitude] = point
  if (!Number.isFinite(longitude) || (!allowWrappedLongitude && Math.abs(longitude) > 180) || !Number.isFinite(latitude) || Math.abs(latitude) > 90) {
    throw new RangeError('Coordinates must be finite longitude and latitude in degrees')
  }
}

/** Shortest surface distance on a sphere with the supplied radius, in metres. */
export function sphericalDistanceMeters(from, to, radiusMeters) {
  validatePoint(from)
  validatePoint(to)
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) throw new RangeError('Radius must be positive and finite')
  const radians = Math.PI / 180
  const lat1 = from[1] * radians, lat2 = to[1] * radians
  let deltaDegrees = to[0] - from[0]
  if (deltaDegrees > 180) deltaDegrees -= 360
  if (deltaDegrees < -180) deltaDegrees += 360
  const delta = deltaDegrees * radians
  const cos1 = Math.abs(from[1]) === 90 ? 0 : Math.cos(lat1)
  const cos2 = Math.abs(to[1]) === 90 ? 0 : Math.cos(lat2)
  const sin1 = Math.sin(lat1), sin2 = Math.sin(lat2)
  const east = cos2 * Math.sin(delta)
  const north = cos1 * sin2 - sin1 * cos2 * Math.cos(delta)
  const dot = sin1 * sin2 + cos1 * cos2 * Math.cos(delta)
  const distance = radiusMeters * Math.atan2(Math.hypot(east, north), dot)
  if (!Number.isFinite(distance)) throw new RangeError('Distance exceeds numeric range')
  return distance
}

/** Immutable southwest/northeast bounds in degrees. East can exceed 180 at the dateline. */
export function geographicBounds(points) {
  const longitudes = []
  let south = Infinity
  let north = -Infinity
  for (const point of points) {
    validatePoint(point, true)
    const [longitude, latitude] = point
    longitudes.push(longitude)
    south = Math.min(south, latitude)
    north = Math.max(north, latitude)
  }
  const { west, east } = deriveRegionalPoiLongitudeSpan(longitudes)
  return Object.freeze([Object.freeze([west, south]), Object.freeze([east, north])])
}

// Six decimals is about 0.1 m. toFixed never prints an exponent, and "-0.000000" becomes "0.000000".
const linkDecimal = (value) => value.toFixed(6).replace(/^-(?=0\.0+$)/, '')

/** OpenStreetMap web link for one [longitude, latitude] point; zoom is an integer 0-19, default 17. */
export function openStreetMapPointLink(point, zoom = 17) {
  validatePoint(point)
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19) throw new RangeError('Zoom must be an integer from 0 to 19')
  const lon = linkDecimal(point[0]), lat = linkDecimal(point[1])
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`
}

/**
 * Groups screen points (pixels) whose neighbour chains stay within radiusPixels.
 * Two points are neighbours when their distance is at most the radius. Each group
 * lists its ids in input order and carries the centroid of its members.
 * shortcut: pairwise O(n²) scan, upgrade to a grid index when a view holds thousands of points.
 */
export function groupScreenPoints(points, radiusPixels) {
  if (!Number.isFinite(radiusPixels) || radiusPixels <= 0) throw new RangeError('Radius must be positive and finite')
  const items = Array.from(points, (point) => {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw new RangeError('Screen coordinates must be finite numbers')
    return point
  })
  const parent = items.map((_, index) => index)
  const find = (index) => {
    let root = index
    while (parent[root] !== root) root = parent[root]
    parent[index] = root
    return root
  }
  const limitSquared = radiusPixels * radiusPixels
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const dx = items[i].x - items[j].x
      const dy = items[i].y - items[j].y
      if (dx * dx + dy * dy <= limitSquared) parent[find(j)] = find(i)
    }
  }
  const groups = new Map()
  items.forEach((point, index) => {
    const root = find(index)
    if (!groups.has(root)) groups.set(root, { ids: [], sumX: 0, sumY: 0 })
    const group = groups.get(root)
    group.ids.push(point.id)
    group.sumX += point.x
    group.sumY += point.y
  })
  return [...groups.values()].map(({ ids, sumX, sumY }) => ({
    ids,
    x: sumX / ids.length,
    y: sumY / ids.length,
  }))
}
