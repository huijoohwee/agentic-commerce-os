import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { earthRadiusMeters, mapPositions, nearbyPlaces, readPlaces } from '../../public/local-first/housing-places.js'
import { sphericalDistanceMeters } from '../../public/local-first/agentic-geo-core.mjs'

const origin = [179.999, 20]
const place = (id, point, category = 'Park') => ({ id, point, category, name: id })
const feature = (id = 'x') => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [1, 2] }, properties: { name: 'Place', category: 'Food' } })
const dataset = features => JSON.stringify({ type: 'FeatureCollection', features })

test('category, inclusive distance, zero and stable IDs use unrounded native Geo metres', () => {
  const across = [-179.999, 20], boundary = sphericalDistanceMeters(origin, across, earthRadiusMeters)
  const places = [place('z', across), place('other', origin, 'Shop'), place('a', across), place('here', origin)]
  assert.deepEqual(nearbyPlaces(places, origin, 'Park', boundary).map(row => row.id), ['here', 'a', 'z'])
  assert.deepEqual(nearbyPlaces(places, origin, 'Park', boundary - 0.001).map(row => row.id), ['here'])
  assert.deepEqual(nearbyPlaces(places, origin, '', 0).map(row => row.id), ['here', 'other'])
  assert.deepEqual(nearbyPlaces(places, origin, 'Transit', boundary), [])
  for (const invalid of [-1, NaN, Infinity]) assert.throws(() => nearbyPlaces(places, origin, '', invalid))
})

test('map positions frame the date line and include coincident and axis-aligned points', () => {
  assert.deepEqual(mapPositions([origin, origin]), [{ x: 50, y: 50 }, { x: 50, y: 50 }])
  assert.deepEqual(mapPositions([[1,90], [120,90]]), [{ x: 50, y: 50 }, { x: 50, y: 50 }])
  const [west, center, east] = mapPositions([[179,1], [180,0], [-179,-1]])
  assert.deepEqual([west.x, center.x, east.x], [12, 50, 88])
  const [wideWest, wideEast] = mapPositions([[179,0], [-179,0]], 3)
  assert.deepEqual([wideWest.x, wideEast.x], [8,92])
  assert.deepEqual([west.y, center.y, east.y], [12, 50, 88])
})

test('local GeoJSON accepts caller categories and rejects ambiguous IDs, invalid coordinates and oversized collections', () => {
  assert.deepEqual(readPlaces(dataset([feature(0)])), [{ id: '0', name: 'Place', category: 'Food', point: [1, 2] }])
  assert.deepEqual(readPlaces(dataset([])), [])
  const invalid = feature(); invalid.geometry.coordinates = [181, 0]
  const missing = feature(); delete missing.properties.category
  for (const value of ['{}', dataset([null]), dataset([invalid]), dataset([missing]), dataset([feature(1),feature('1')]),
    dataset(Array.from({length:101}, (_, i) => feature(i)))]) assert.throws(() => readPlaces(value))
})

test('attributed transit stop collections fit a single search and survive local point-only storage', async () => {
  const { searchPoints } = await import('../../public/local-first/housing-nearby-storage.js')
  const packet = { type:'FeatureCollection', transit:{schema:'transit-stops/v1',kind:'model',routes:[{id:'L',name:'Line',mode:'MRT',stops:['0','1']}]},
    attribution:{source:'Test',licence:'Fixture',accessedOn:'2026-01-01',inputSha256:'a'.repeat(64)},
    features:Array.from({length:184},(_,i)=>({...feature(String(i)),properties:{name:'Stop '+i,category:'Transit'}})) }
  const read = () => readPlaces(JSON.stringify(packet))
  const rows = read()
  assert.equal(rows.length,184)
  assert.deepEqual(readPlaces(JSON.stringify(searchPoints(rows))).stopCredit, packet.attribution)
  packet.features[0].properties.category='Food'
  assert.throws(read)
  packet.features[0].properties.category='Transit'
  packet.attribution.licence=''
  assert.throws(read, /source credit/)
  packet.attribution.licence='Fixture'
  packet.features[2].properties.name='x'.repeat(101)
  assert.throws(read, /Shorten/)
  packet.features[2].properties.name='Stop 2'
  delete packet.transit.routes
  assert.throws(read, /routes/)
  packet.transit.kind='points'
  assert.equal(read().length,184)
  packet.features.push(...Array.from({length:67},(_,i)=>({...packet.features[0],id:'extra-'+i})))
  assert.throws(read, /number of stops/)
})

test("Geo's Singapore rail stations load as attributed nearby places", () => {
  const read = file => readFileSync(new URL(import.meta.resolve('agentic-geo/data/sg/' + file)), 'utf8')
  const text = read('rail.geojson')
  const rows = readPlaces(text)
  // Geo's own description gives the station count, so a newer LTA edition needs no change here.
  assert.equal(rows.length, JSON.parse(read('rail-manifest.json')).review.stopCount)
  assert.equal(rows.stopCredit.source, 'LTA MRT Station Exit')
  const bedok = rows.find(row => row.name === 'Bedok')
  assert.equal(nearbyPlaces(rows, bedok.point, 'Transit', 500)[0].id, bedok.id)
})
