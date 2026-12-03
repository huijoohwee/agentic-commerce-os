import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { assertAnnotationTargets } from 'agentic-design-system/annotation-targets'
import { serializeComparison } from '../../public/local-first/housing-engine.js'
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
        const station = map.getByRole('button', { name: 'Map place 2, Station grocer' })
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
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  await writeFile(join(output, 'nearby-browser-results.json'), JSON.stringify(evidence, null, 2) + '\n')
  return evidence
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [url, output] = process.argv.slice(2)
  if (!url || !output) throw Error('Expected workspace URL and evidence directory')
  const browser = await chromium.launch({ channel: 'chrome' })
  try { console.log(await checkHousingNearby({ browser, url, output })) }
  finally { await browser.close() }
}
