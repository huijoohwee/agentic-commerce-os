import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { assertAnnotationTargets } from 'agentic-design-system/annotation-targets'

export async function checkHousingDestination({ browser, url, output }) {
  await mkdir(output, { recursive: true })
  const results = []
  for (const [device, options] of [
    ['desktop', { viewport: { width: 1280, height: 900 } }],
    ['mobile', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }],
  ]) {
    const context = await browser.newContext({ ...options, locale: 'en-US', reducedMotion: 'reduce' })
    try {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(url + '#housing')
      const toggle = page.locator('[data-selection-target="housing.destination"]')
      const section = toggle.locator('..')
      const table = page.locator('[data-housing-table-host] table')
      const cells = label => table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Column type: ' + label, exact: true }) }).getByRole('cell')
      const expand = async control => {
        if (device === 'mobile') await control.tap()
        else { await control.focus(); await control.press('Enter') }
      }
      await expect(table).toBeVisible()
      await page.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#offline-ready')?.dataset.housingOfflineState === 'ready')
      for (const offline of [false, true]) {
        if (offline) {
          await context.setOffline(true)
          await page.reload()
          await expect(table).toBeVisible()
          await expect(page.locator('#offline-ready')).toHaveAttribute('data-housing-offline-state', 'ready')
        }
        const uncachedProbe = await page.evaluate(async () => {
          try {
            const response = await fetch('./uncached-destination-probe-' + crypto.randomUUID(), { cache: 'no-store' })
            return response.status
          } catch (error) {
            if (error instanceof TypeError) return 'network-error'
            throw error
          }
        })
        assert.equal(uncachedProbe, offline ? 'network-error' : 404)
        await expand(toggle)
        await section.getByRole('button', { name: 'Use sample destination' }).click()
        await expect(cells('Direct distance')).toHaveText(['445 m', '667 m', '334 m'])
        await expect(cells('Walking distance')).toHaveText(['1,250 m', '850 m', 'Unknown'])
        await expect(cells('Walking time')).toHaveText(['16 min', '11 min', 'Unknown'])
        const first = section.locator('article details').first()
        await expand(first.locator(':scope > summary'))
        const route = first.getByRole('form', { name: 'Walking route evidence' })
        await expect(route.getByLabel('Walking route source')).toHaveValue('Fictional walking observation')
        const targetAudit = await section.evaluate(assertAnnotationTargets, {
          requiredTargets: ['housing.destination'], scrollIntoView: true,
        })
        assert(targetAudit.ok)
        await expand(section.locator('summary').filter({ hasText: 'Set a destination' }))
        const destination = section.getByRole('form', { name: 'Destination', exact: true })
        await destination.getByLabel('Destination name').fill('Workshop')
        await destination.getByLabel('Longitude').fill('0.004')
        await destination.getByRole('button', { name: 'Use destination' }).click()
        await expect(cells('Direct distance').first()).toHaveText('0 m')
        await expect(cells('Walking distance')).toHaveText(['Unknown', 'Unknown', 'Unknown'])
        await expect(route.getByLabel('Walking route source')).toHaveValue('')
        await route.getByLabel('Walking distance').fill('0')
        await route.getByLabel('Walking time').fill('0')
        await route.getByLabel('Walking route source').fill('Local field note')
        await route.getByLabel('Route checked on').fill('2026-10-22')
        await route.getByRole('button', { name: 'Use walking evidence' }).click()
        await expect(cells('Walking distance').first()).toHaveText('0 m')
        await expect(cells('Walking time').first()).toHaveText('0 min')
        await expect(cells('Route checked on').first()).toHaveText('2026-10-22')
        const origin = first.getByRole('form', { name: 'Listing coordinates' })
        await origin.getByLabel('Longitude').fill('0.005')
        await origin.getByRole('button', { name: 'Set listing coordinates' }).click()
        await expect(cells('Direct distance').first()).toHaveText('111 m')
        await expect(cells('Walking distance').first()).toHaveText('Unknown')
        await expect(route.getByLabel('Walking route source')).toHaveValue('')
        await route.getByLabel('Walking time').fill('7')
        await route.getByLabel('Walking route source').fill('Timed walk')
        await route.getByLabel('Route checked on').fill('2026-10-23')
        await route.getByRole('button', { name: 'Use walking evidence' }).click()
        await expect(cells('Walking time').first()).toHaveText('7 min')
        await expect(cells('Walking distance').first()).toHaveText('Unknown')
        const workflow = page.locator('[data-housing-workflow] > summary')
        await expand(workflow)
        const garden = page.locator('input[name="listing"][value="garden-court-studios"]')
        await garden.uncheck()
        await expect(garden).toBeFocused()
        await expect(cells('Direct distance')).toHaveCount(2)
        await garden.check()
        await expect(cells('Walking distance').last()).toHaveText('Unknown')
        const transfer = page.locator('.housing-portable-tools')
        await expand(transfer.locator(':scope > summary'))
        const download = page.waitForEvent('download')
        await transfer.getByRole('button', { name: 'Export JSON' }).click()
        const data = await readFile(await (await download).path())
        assert.equal(JSON.parse(data).schema, 'commerce.housing-comparison/v1')
        assert(!/Local field note|Workshop|longitude|latitude/.test(data.toString()))
        await transfer.locator('[data-action="import"]').setInputFiles({ name: 'round-trip.json', mimeType: 'application/json', buffer: data })
        await expect(page.locator('[data-housing-global-status]')).toContainText('Imported 3 listings')
        await expect(cells('Walking distance')).toHaveCount(0)
        await expand(toggle)
        await section.getByRole('button', { name: 'Use sample destination' }).click()
        await expect(cells('Direct distance')).toHaveText(['Unknown', 'Unknown', 'Unknown'])
        if (offline) {
          await page.reload()
          await expect(table).toBeVisible()
          await expand(toggle)
          await section.getByRole('button', { name: 'Use sample destination' }).click()
          const results = section.locator('.agentic-collection')
          await expect(results.locator('article')).toHaveCount(3)
          await results.scrollIntoViewIfNeeded()
          await results.screenshot({ path: join(output, device + '-shortlist.png'), animations: 'disabled' })
          await expand(toggle)
          await page.getByRole('searchbox', { name: 'Search table dimensions' }).fill('Walking')
          await expect(table.getByRole('columnheader').nth(1)).toContainText('Cedar Study Lofts')
          await page.locator('.housing-comparison-table-scroll').scrollIntoViewIfNeeded()
          await page.screenshot({ path: join(output, device + '-offline.png') })
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
        results.push({ device, viewport: options.viewport, offline, uncachedProbe, targetAudit: targetAudit.ok, v1RoundTrip: true })
      }
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  await writeFile(join(output, 'browser-results.json'), JSON.stringify(results, null, 2) + '\n')
  return results
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [url, output] = process.argv.slice(2)
  if (!url || !output) throw Error('Expected local workspace URL and evidence directory')
  const browser = await chromium.launch({ channel: 'chrome' })
  try { console.log(await checkHousingDestination({ browser, url, output })) }
  finally { await browser.close() }
}
