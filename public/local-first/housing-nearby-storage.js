import { readPlaceCollection, samplePlaces } from './housing-places.js'

export const nearbyStorageKey = 'commerce.housing.nearby-searches/v1'
export const maxSearches = 5
export const maxSearchName = 60
const maxStoredLength = 400000
const validName = value => typeof value === 'string' && value.length > 0 && value.length <= maxSearchName && value === value.trim()

function validSearch(search) {
  if (!validName(search?.name) || typeof search.revision !== 'string' || !/^[a-f0-9-]{36}$/u.test(search.revision) ||
      !Number.isFinite(search.distance) || search.distance < 0 || typeof search.category !== 'string' ||
      typeof search.filename !== 'string' || search.filename.length > 128) return false
  const places = search.geojson === null ? null : readPlaceCollection(search.geojson)
  if (Boolean(places) !== Boolean(search.filename)) return false
  return search.category === '' || (places ?? samplePlaces).some(place => place.category === search.category)
}

export function readSearches() {
  let raw
  try { raw = localStorage.getItem(nearbyStorageKey) }
  catch { throw Error('Search storage is unavailable on this device.') }
  if (raw === null) return { searches: [], active: null }
  try {
    if (raw.length > maxStoredLength) throw Error()
    const { searches, active } = JSON.parse(raw)
    if (!Array.isArray(searches) || searches.length > maxSearches || !searches.every(validSearch) ||
        new Set(searches.map(search => search.name)).size !== searches.length ||
        active !== null && !searches.some(search => search.name === active)) throw Error()
    return { searches, active }
  } catch {
    throw Error('Saved searches could not be read. Their stored data was kept.')
  }
}

export function searchPoints(places) {
  return { type: 'FeatureCollection',
    ...(places.stopCredit ? { transit: { schema: 'transit-stops/v1', kind: 'points' }, attribution: places.stopCredit } : {}),
    features: places.map(({ id, name, category, point }) =>
    ({ type: 'Feature', id, properties: { name, category }, geometry: { type: 'Point', coordinates: point } })) }
}

export async function changeSearches(change) {
  if (!navigator.locks) throw Error('This browser cannot save searches on this device.')
  return navigator.locks.request(nearbyStorageKey, () => {
    const next = change(readSearches())
    if (!next) return null
    const encoded = JSON.stringify(next)
    if (encoded.length > maxStoredLength) throw Error('Saved searches exceed the device limit. Remove a saved search first.')
    try { localStorage.setItem(nearbyStorageKey, encoded) }
    catch { throw Error('Search storage is unavailable. Your current search is still open.') }
    return next
  })
}
