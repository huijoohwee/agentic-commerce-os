import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import { chooseDropdown } from './dropdown-menu-browser.mjs'

export async function checkTransfers(browser, base) {
  const context = await browser.newContext({ viewport: { width: 320, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage(), errors = [], writes = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (request.method() !== 'GET') writes.push({ url: request.url(), body: request.postData() }) })
  const download = async (label, root = page) => {
    const [file] = await Promise.all([page.waitForEvent('download'), root.getByRole('button', { name: label, exact: true }).click()])
    return JSON.parse(readFileSync(await file.path(), 'utf8'))
  }
  try {
    await page.goto(base + '#transfers')
    const catalogue = page.locator('#transfer-catalogue')
    await expect(catalogue).toContainText('Synthetic rehearsal')
    const api = await (await context.request.post(base + 'services/sme-business-pack/api', {
      data: { tool: 'reference.records.find', arguments: { sourceId: 'SG/business-transfer-listings' } } })).json()
    await expect(catalogue).toHaveAttribute('data-answer-digest', api.answerDigest)
    for (const width of [320, 360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(catalogue.getByRole('row', { name: /^Data row:/ })).toHaveCount(api.matchedCount)
      await expect.poll(() => catalogue.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
      await expect.poll(() => catalogue.getByRole('cell').first().evaluate(cell => {
        const value = cell.firstElementChild
        return value.scrollWidth <= value.clientWidth + 1 && value.scrollHeight <= value.clientHeight + 1
      })).toBe(true)
    }
    await page.setViewportSize({ width: 320, height: 900 })
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await expect(catalogue.getByRole('row', { name: /^Data row:/ })).toHaveCount(3)
    await expect.poll(() => catalogue.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await page.evaluate(() => { document.documentElement.style.fontSize = '' })
    await page.setViewportSize({ width: 1280, height: 900 })
    const activePosts = writes.length
    await chooseDropdown(catalogue.locator('select').nth(1), 'East')
    await expect(catalogue.getByRole('row', { name: /^Data row:/ })).toHaveCount(1)
    await chooseDropdown(catalogue.locator('select').nth(1), '')
    await catalogue.getByLabel('Maximum asking price (SGD)').fill('47000')
    await expect(catalogue.getByRole('row', { name: /^Data row:/ })).toHaveCount(2)
    await catalogue.getByRole('row', { name: /Data row: Prototype workshop/ }).press('Enter')
    await expect(catalogue.getByRole('heading', { name: 'Prototype workshop' })).toBeVisible()
    await catalogue.getByRole('button', { name: 'Start private takeover check' }).click()
    const worksheet = await download('Download worksheet', catalogue)
    assert.equal(worksheet.inputs.purchase_price, 46125); assert.ok(!('monthly_revenue' in worksheet.inputs))
    assert.ok(worksheet.evidence.every(e => e.provenance === 'self_reported' && e.date === '2026-11-25'))
    const dated = await download('Download dated check', catalogue)
    assert.equal(dated.citation.snapshotDigest, api.snapshotDigest); assert.deepEqual(dated.worksheet, worksheet)
    await catalogue.getByLabel('Stated buyer budget').fill('50000')
    await catalogue.getByLabel('Desired time until handover').fill('3')
    await chooseDropdown(catalogue.locator('select[name="operator_experience"]'), 'related_reported')
    await catalogue.getByLabel('Message to the seller').fill('Could we discuss the handover?')
    await catalogue.getByLabel('Your private reply channel').fill('buyer fixture channel')
    await context.setOffline(true)
    await expect(catalogue).toContainText('Catalogue unavailable offline')
    const enquiry = await download('Download enquiry', catalogue)
    assert.equal(enquiry.replyChannel, 'buyer fixture channel'); assert.equal(enquiry.ref, 'EX-101')
    assert.equal(enquiry.buyer_budget, 50000); assert.equal(enquiry.snapshotDigest, api.snapshotDigest)
    assert.equal(writes.length, activePosts)
    await context.setOffline(false)
    await page.goto(base + '#vendor-editor')
    await page.locator('#title').fill('Private rehearsal draft')
    await page.locator('#listing-fields > summary').click(); await page.locator('#listing-enabled').check()
    for (const [key, value] of Object.entries({ country: 'SG', category: 'Design', region: 'North', currency: 'SGD', asOf: '2026-11-27' }))
      await page.locator('#listing-' + key).fill(value)
    await page.getByRole('button', { name: 'Save on this device', exact: true }).click()
    await expect(page.locator('#save-state')).toHaveText('Saved on this device')
    await page.getByRole('link', { name: 'Prepare a business listing submission' }).click()
    const draft = await page.evaluate(async () => {
      const path = new URL('drafts.js', document.querySelector('script[type=module]').src)
      return (await (await import(path.href)).listDrafts())[0]
    })
    await chooseDropdown(catalogue.locator('select').first(), draft.id)
    await catalogue.getByLabel('Public listing title').fill('Synthetic design workshop')
    await catalogue.getByLabel('Private reply channel for the moderator').fill('seller fixture channel')
    await catalogue.getByLabel('I am authorised').check(); await catalogue.getByLabel('I consent').check()
    await catalogue.getByLabel('This submission uses invented').check()
    const beforeSeller = writes.length, packet = await download('Download submission', catalogue)
    assert.equal(packet.synthetic, true); assert.equal(packet.private.contact, 'seller fixture channel')
    assert.equal(packet.public.askingPriceMinor, null); assert.ok(!JSON.stringify(packet.public).includes('fixture channel'))
    assert.equal(writes.length, beforeSeller)
    for (const request of writes.filter(entry => entry.body)) {
      assert.ok(!request.body.includes('fixture channel')); assert.ok(!request.body.includes('50000'))
    }
    await page.route('**/services/sme-business-pack/api', route => route.fulfill({ json: { state: 'UNKNOWN', reason: 'snapshot-expired', rows: [] } }))
    await catalogue.getByRole('link', { name: 'Browse businesses' }).click()
    await expect(catalogue).toContainText('out of date')
    await expect(catalogue.getByRole('row', { name: /^Data row:/ })).toHaveCount(0)
    assert.deepEqual(errors, [])
    console.log('PASS transfer catalogue, seller export, private worksheet and enquiry, expiry and offline checks')
  } finally { await context.close() }
}

const base = process.argv[2]
if (!/^http:\/\/127\.0\.0\.1:\d+\/agentic-commerce-os\/$/u.test(base ?? '')) throw Error('Supply the local transfer demo URL.')
const browser = await chromium.launch()
try { await checkTransfers(browser, base) } finally { await browser.close() }
