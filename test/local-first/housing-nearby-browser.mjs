import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { assertAnnotationTargets } from 'agentic-design-system/annotation-targets'
import { serializeComparison } from '../../public/local-first/housing-engine.js'
import { nearbyStorageKey } from '../../public/local-first/housing-nearby-storage.js'
import { SAMPLE_LISTINGS } from '../../public/local-first/housing-sample.js'

const scenarios = [
  ['desktop', { viewport: { width: 1280, height: 900 } }],
  ['mobile', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
]
const localFile = (name, data) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
const point = { type: 'Feature', id: 'bench', properties: { name: 'Courtyard bench', category: 'Rest' },
  geometry: { type: 'Point', coordinates: [0.004, 0] } }

export async function checkHousingNearby({ browser, url, output }) {
  await mkdir(output, { recursive: true })
  const evidence = []
  for (const [device, options] of scenarios) {
    const context = await browser.newContext({ ...options, locale: 'en-US', reducedMotion: 'reduce' })
    try {
      const page = await context.newPage(), errors = []
      page.on('pageerror', error => errors.push(error.message))
      const activate = async control => {
        if (device === 'mobile') await control.tap()
        else { await control.focus(); await control.press('Enter') }
      }
      const choose = async (control, option) => {
        await activate(control)
        await activate(page.getByRole('menuitemradio', { name: option, exact: true }))
      }
      const toggle = page.locator('[data-selection-target="housing.nearby"]'), panel = toggle.locator('..')
      const list = panel.getByRole('list', { name: 'Matching places' })
      const detail = panel.getByRole('region', { name: 'Selected place' })
      const category = panel.getByLabel('Place category'), limit = panel.getByLabel('Maximum direct distance')
      const home = panel.getByLabel('Search around'), map = panel.getByRole('region', { name: 'Scrollable place map' })
      const dataSummary = panel.locator('summary').filter({ hasText: 'Local place data' })
      const shortlist = page.locator('input[name=listing]:checked')
      await page.goto(url + '#housing')
      await page.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#offline-ready')?.dataset.housingOfflineState === 'ready')
      for (const offline of [false, true]) {
        if (offline) {
          await context.setOffline(true)
          await page.reload()
          await expect(page.locator('#offline-ready')).toHaveAttribute('data-housing-offline-state', 'ready')
        }
        const network = await page.evaluate(async () => {
          try { return (await fetch('./nearby-probe-' + crypto.randomUUID(), { cache: 'no-store' })).status }
          catch (error) { if (error instanceof TypeError) return 'network-error'; throw error }
        })
        assert.equal(network, offline ? 'network-error' : 404)
        await activate(toggle)
        await expect(home).toHaveAttribute('data-value', 'cedar-study-lofts')
        const original = await shortlist.evaluateAll(inputs => inputs.map(input => input.value))
        await choose(category, 'Groceries')
        await limit.fill('500')
        await expect(list.getByRole('button')).toHaveText(['Courtyard market'])
        await limit.fill('1000')
        await expect(list.getByRole('button')).toHaveText(['Courtyard market', 'Station grocer'])
        await activate(list.getByRole('button', { name: 'Station grocer' }))
        await activate(panel.locator('summary').filter({ hasText: 'Place map' }))
        await expect(map.locator('svg.agentic-geo-svg')).toBeVisible()
        const station = map.getByRole('button', { name: 'Map place 2, Station grocer' })
        if (device === 'mobile') {
          await expect.poll(async () => {
            const hit = await station.boundingBox()
            return hit ? Math.min(hit.width, hit.height) : 0
          }, { message: 'Numbered pins retain their touch target at fit zoom' }).toBeGreaterThanOrEqual(44)
        }
        await expect(station).toHaveAttribute('aria-pressed', 'true')
        await activate(map.getByRole('button', { name: 'Map place 1, Courtyard market' }))
        await expect(list.getByRole('button', { name: 'Courtyard market' })).toHaveAttribute('aria-pressed', 'true')
        await expect(detail.getByRole('heading')).toHaveText('Courtyard market')
        await choose(panel.getByLabel('Map zoom'), '2×')
        await expect(panel.getByLabel('Map zoom')).toHaveAttribute('data-value', '2')
        await expect.poll(() => map.evaluate(view => view.scrollWidth > view.clientWidth)).toBe(true)
        await map.evaluate(view => view.scrollTo({ left: 80, behavior: 'instant' }))
        await expect.poll(() => map.evaluate(view => view.scrollLeft)).toBeGreaterThan(0)
        await expect(detail.getByRole('heading')).toHaveText('Courtyard market')
        assert.deepEqual(await shortlist.evaluateAll(inputs => inputs.map(input => input.value)), original)
        await choose(panel.getByLabel('Map zoom'), 'Fit results')
        await page.setViewportSize({ width: device === 'mobile' ? 720 : 800, height: options.viewport.height })
        await expect(detail.getByRole('heading')).toHaveText('Courtyard market')
        await page.setViewportSize(options.viewport)
        await expect(category).toHaveAttribute('data-value', 'Groceries')
        const audit = await panel.evaluate(assertAnnotationTargets, { requiredTargets: ['housing.nearby'], scrollIntoView: true })
        assert(audit.ok)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
        if (offline) {
          await list.screenshot({ path: join(output, 'nearby-' + device + '-results.png') })
          await panel.locator('.housing-form').first().screenshot({ path: join(output, 'nearby-' + device + '-filters.png') })
          await map.evaluate(view => view.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.screenshot({ path: join(output, 'nearby-' + device + '-offline.png') })
        }
        await activate(detail.getByRole('button', { name: 'Use as comparison destination' }))
        await expect(page.locator('[data-housing-table-host] table')).toContainText('Courtyard market')
        await limit.fill('100')
        await expect(panel.getByText('No Groceries places within this distance.')).toBeVisible()
        await expect(detail).toBeHidden()
        await activate(dataSummary)
        const upload = panel.getByLabel('Open GeoJSON file')
        await upload.setInputFiles(localFile('local.geojson', { type: 'FeatureCollection', features: [point] }))
        await expect(panel.getByText('Local file · local.geojson', { exact: true })).toBeVisible()
        await choose(category, 'Rest')
        await limit.fill('0')
        await expect(list).toContainText('0 m direct')
        await upload.setInputFiles(localFile('bad.geojson', {}))
        await expect(panel.getByText('Choose a GeoJSON FeatureCollection with up to 100 points.')).toBeVisible()
        await expect(list.getByRole('button')).toHaveText(['Courtyard bench'])
        await choose(home, 'Harborline Rooms · sample')
        await expect(panel.getByText('No Rest places within this distance.')).toBeVisible()

        // Imported listing IDs can equal sample IDs. The previous coordinates and place data must not leak.
        await activate(page.locator('[data-housing-workflow] > summary'))
        const transfer = page.locator('.housing-portable-tools')
        await activate(transfer.locator(':scope > summary'))
        const json = serializeComparison(SAMPLE_LISTINGS, [SAMPLE_LISTINGS[0].id])
        await transfer.locator('[data-action="import"]').setInputFiles(localFile('shortlist.json', JSON.parse(json)))
        await expect(page.locator('[data-housing-global-status]')).toContainText('Imported')
        await activate(toggle)
        await expect(panel.getByText('This home needs coordinates to search nearby.')).toBeVisible()
        await activate(panel.getByRole('button', { name: 'Set home coordinates' }))
        const editor = page.getByRole('form', { name: 'Listing coordinates' }).first()
        await expect(editor.getByLabel('Longitude')).toBeFocused()
        await editor.getByLabel('Longitude').fill('0.004')
        await editor.getByLabel('Latitude').fill('0')
        await editor.getByRole('button', { name: 'Set listing coordinates' }).click()
        await expect(panel.getByText('No local place dataset is loaded.')).toBeVisible()
        await activate(dataSummary)
        await upload.setInputFiles(localFile('empty.geojson', { type: 'FeatureCollection', features: [] }))
        await expect(panel.getByText('This local dataset contains no places.')).toBeVisible()
        await activate(panel.getByRole('button', { name: 'Use sample places' }))
        await expect(list.getByRole('button', { name: 'Campus library' })).toBeVisible()
        evidence.push({ device, viewport: options.viewport, offline, uncachedProbe: network,
          categoryAndDistance: true, sharedMapSelection: true, localFile: true, shortlistPreserved: true, annotationTargets: audit.ok })
      }
      await checkSavedSearches({ page, device, output, activate, choose, toggle, panel, list, limit, category, dataSummary })
      evidence.push({ device, viewport: options.viewport, offline: true, savedSearches: true, localFileRestored: true,
        resaved: true, removed: true, staleWriteRefused: true, invalidStoragePreserved: true })
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  await writeFile(join(output, 'nearby-browser-results.json'), JSON.stringify(evidence, null, 2) + '\n')
  return evidence
}

async function checkSavedSearches({ page, device, output, activate, choose, toggle, panel, list, limit, category, dataSummary }) {
  async function reloadSearch() {
    await page.reload()
    await expect(page.locator('#offline-ready')).toHaveAttribute('data-housing-offline-state', 'ready')
    await activate(toggle)
  }
  const saved = panel.locator('details').filter({ has: page.getByLabel('Search name') })
  const savedSummary = panel.locator('summary').filter({ hasText: 'Saved searches' })
  const picker = saved.getByLabel('Saved search', { exact: true })
  const name = saved.getByLabel('Search name')
  const save = saved.getByRole('button', { name: 'Save or replace search' })
  const open = saved.getByRole('button', { name: 'Open saved search' })
  const remove = saved.getByRole('button', { name: 'Remove saved search' })
  const nearby = list.getByRole('button')
  await reloadSearch()
  await activate(dataSummary)
  const feature = (id, label, category, longitude) => ({ ...point, id, properties: { name: label, category, privateNote: 'excluded' },
    geometry: { ...point.geometry, coordinates: [longitude, 0] } })
  const data = { type: 'FeatureCollection', features: [
    feature('bench', 'Courtyard bench', 'Rest', 0.004),
    feature('lake', 'Lake bench', 'Rest', 0.014),
    feature('grocer', 'Local grocer', 'Groceries', 0.0042),
  ] }
  await panel.getByLabel('Open GeoJSON file').setInputFiles(localFile('local-search.geojson', data))
  await expect(panel.getByText('Local file · local-search.geojson', { exact: true })).toBeVisible()
  await choose(category, 'Rest')
  await limit.fill('125.5')
  await expect(nearby).toHaveText(['Courtyard bench'])
  await activate(dataSummary)
  await activate(savedSummary)
  await name.fill('Quiet spots')
  await activate(save)
  await expect(saved.getByRole('status')).toHaveText('Saved “Quiet spots”.')
  await choose(category, 'Groceries')
  await limit.fill('450')
  await name.fill('Groceries near home')
  await activate(save)
  await expect(saved.getByRole('status')).toHaveText('Saved “Groceries near home”.')
  const stored = await page.evaluate(key => localStorage.getItem(key), nearbyStorageKey)
  assert(!stored.includes('privateNote'))
  assert(!stored.includes('cedar-study-lofts'))
  await limit.fill('25')
  await reloadSearch()
  await expect(category).toHaveAttribute('data-value', 'Groceries')
  await expect(limit).toHaveValue('450')
  await expect(panel.getByText('Local file · local-search.geojson')).toBeVisible()
  await expect(nearby).toHaveText(['Local grocer'])
  await activate(savedSummary)
  await choose(picker, 'Quiet spots')
  await activate(open)
  await expect(category).toHaveAttribute('data-value', 'Rest')
  await expect(limit).toHaveValue('125.5')
  await expect(nearby).toHaveText(['Courtyard bench'])
  await limit.fill('0')
  await activate(save)
  await expect(saved.getByRole('status')).toHaveText('Saved “Quiet spots”.')
  await reloadSearch()
  await expect(category).toHaveAttribute('data-value', 'Rest')
  await expect(limit).toHaveValue('0')
  await expect(nearby).toHaveText(['Courtyard bench'])
  await activate(savedSummary)
  await expect(picker).toHaveAttribute('data-value', 'Quiet spots')
  await saved.evaluate(section => section.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: join(output, 'saved-nearby-' + device + '-offline.png') })
  await activate(remove)
  await expect(saved.getByRole('status')).toHaveText('Removed “Quiet spots”.')
  await reloadSearch()
  await expect(panel.getByText('Fictional sample places')).toBeVisible()
  await activate(savedSummary)
  await expect(picker).toHaveAttribute('data-value', 'Groceries near home')
  // A queued save must not overwrite a newer revision another writer commits under the same lock.
  await name.fill('Groceries near home')
  await page.evaluate(key => new Promise(resolve => {
    void navigator.locks.request(key, async () => {
      await new Promise(release => { window.releaseSearchTestLock = release; resolve() })
      const current = JSON.parse(localStorage.getItem(key))
      current.searches[0].revision = crypto.randomUUID()
      current.searches[0].distance = 725
      localStorage.setItem(key, JSON.stringify(current))
    })
  }), nearbyStorageKey)
  await activate(save)
  await expect(save).toBeDisabled()
  await page.evaluate(() => window.releaseSearchTestLock())
  await expect(saved.getByRole('status')).toContainText('This search changed in another tab.')
  await activate(open)
  await expect(limit).toHaveValue('725')
  await page.evaluate(key => localStorage.setItem(key, '{invalid'), nearbyStorageKey)
  await reloadSearch()
  await activate(savedSummary)
  await expect(saved.getByRole('status')).toContainText('Saved searches could not be read.')
  await name.fill('Another search')
  await activate(save)
  await expect(saved.getByRole('status')).toContainText('Saved searches could not be read.')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), nearbyStorageKey), '{invalid')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [url, output] = process.argv.slice(2)
  if (!url || !output) throw Error('Expected workspace URL and evidence directory')
  const browser = await chromium.launch({ channel: 'chrome' })
  try { console.log(await checkHousingNearby({ browser, url, output })) }
  finally { await browser.close() }
}
