import { mountCommerceDashboards } from './commerce-dashboard.js'
import { installPanelSections } from './panel-section.js'; import { installHoverLabels } from './hover.js';
import { createPackRoute, isPackRoute } from './workspace-pack.route.js';
import { enhanceSelects } from './dropdown-menus.js';
import { isArchived, listDrafts, groupProjects } from './drafts.js'; import { getOrCreateSingleton } from './workspace-singleton.js'; import { bindDemoOfferDetails, bindExampleFilters, offerDetailsButton } from './shopper-demo-detail.js';
import { createElement as node, openCommercePanel, getCommercePanelView, isCommercePanelOpen, closeCommercePanel } from './commerce-toolbar.js';
import { WORKSPACE_ROLES, bindWorkspaceNavigation, selectWorkspaceDestination, mountWorkspaceShell, mountWorkspaceSidebar } from './workspace-navigation.js?v=workspace-navigation-mobile-51';
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; await getOrCreateSingleton('workspace-application', async () => { mountCommerceDashboards(document); installHoverLabels(document); installPanelSections(document); mountWorkspaceShell(); const packRoute = createPackRoute(); enhanceSelects();
const agentPanel = document.getElementById('commerce-panel-agent-tools'), packAgentPanel = document.getElementById('commerce-pack-agent-content');
const agentPanelContent = document.getElementById('workspace-agent-content'); if (!agentPanel || !packAgentPanel || !agentPanelContent) throw new Error('Commerce Agent tools panel is incomplete.');
agentPanel.append(agentPanelContent);
const displayLocale = document.documentElement.lang || 'en'; const $ = selector => document.querySelector(selector); const monogram = title => { const words = title.trim().split(/\s+/u); return (words.length > 1 ? words.slice(0, 2).map(word => [...word][0]).join('') : [...words[0]].slice(0, 2).join('')).toUpperCase(); }; const merchantName = id => String(id || '').replace(/[-._]+/gu, ' ').replace(/(^|\s)\p{L}/gu, initial => initial.toUpperCase());
const checkoutMode = document.querySelector('meta[name="commerce-checkout-mode"]')?.content, shopCheckoutNav = document.querySelector('#shop-navigation-content')?.content.querySelector('#shop-checkout-nav');
const liveCheckout = ['live', 'live-reader'].includes(checkoutMode); if (liveCheckout && shopCheckoutNav) {
  shopCheckoutNav.textContent = 'Education materials'; shopCheckoutNav.setAttribute('aria-label', 'Education materials'); $('#live-offer-heading').textContent = 'Education materials';
  $('#shop-offer-note').textContent = 'Markdown · Download after payment';
  $('#shop-checkout-badge').textContent = checkoutMode === 'live-reader' ? 'New purchases paused' : 'Live payment';
  $('#shop-checkout-price').textContent = 'SGD 8.00';
  $('#shop-checkout-action').textContent = checkoutMode === 'live-reader' ? 'Restore a purchase ↗' : 'Review education materials ↗';
  $('#shop-checkout-note').textContent = checkoutMode === 'live-reader' ? 'Restore a purchase · Save your recovery file' : 'One-time payment · Save your recovery file before payment';
}
const views = new Set(['shop', 'transfers', 'checkout', 'vendor', 'vendor-editor', 'vendor-preview', 'vendor-planning', 'vendor-merchant-close', 'admin', 'admin-reviews', 'admin-data', 'admin-runtime', 'admin-project', 'admin-tools', 'sme', 'housing']), resolveRoute = hash => { const requested = hash.split('?')[0], view = requested === 'admin-catalogue' ? 'transfers' : views.has(requested) ? requested : requested.startsWith('sme-') ? 'sme' : requested.startsWith('housing-') ? 'housing' : 'shop'; return { requested, view, role: view === 'transfers' ? (requested === 'admin-catalogue' || hash === 'transfers?manage' ? 'admin' : 'shop') : view.split('-')[0] }; }, setRolePanels = role => document.querySelectorAll('[data-role-panel]').forEach(panel => { panel.hidden = panel.dataset.rolePanel !== role; }), initialRole = resolveRoute(location.hash.slice(1)).role; document.body.dataset.workspaceRole = initialRole; setRolePanels(initialRole === 'sme' ? '' : initialRole);
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('commerce-local-drafts') : null;
let routeVisit, drafts = [], draftsLoaded = false, launch, editor, editorPromise, generation = 0, shopPage = 0, detailId = null, searchRequested = null, smeRoute = null, housingRoute = null, workspaceSwitchPending = null, draftLoading = true, draftError = '', graphView, tableGeneration = 0;
const tablePages = { vendor: 0, admin: 0 };
function message(error) { $('#status').textContent = error.message || 'Could not open this workspace.'; $('#status').dataset.error = 'true'; }
async function loadEditor() {
  editorPromise ??= import('./app.js').catch(error => { editorPromise = null; throw error; });
  editor = await editorPromise; return editor;
}
function stateOf(draft) {
  return isArchived(draft) ? 'archived' : !draft.launch ? 'draft' : launch.evaluateLaunch(draft.launch).constraints.length ? 'revise' : 'reviewable';
}
const stateLabel = state => ({ archived: 'Archived', draft: 'Draft', revise: 'Revise costs', reviewable: 'Ready for review' })[state];
function reviewReason(draft) {
  if (isArchived(draft)) return 'Restore this private listing before launch review.'; if (!draft.launch) return 'Complete merchant, buyer, outcome, price and cost terms.';
  const result = launch.evaluateLaunch(draft.launch); return 'Estimated contribution ' + launch.formatMoney(result.contributionMinor, result.currency)
    + (result.constraints.length ? ' · Increase price or revise per-sale costs.' : ' · Human review still required.') + ' Demand unvalidated.';
}
function renderDraftStatus() {
  const text = draftLoading ? (draftsLoaded ? 'Refreshing saved offers… Showing the last loaded snapshot.' : 'Loading saved offers…')
    : draftError ? (draftsLoaded ? 'Saved offers could not be refreshed. Showing the last loaded snapshot. ' : 'Saved offers are unavailable. ') + draftError : '';
  $('#draft-storage-status').textContent = text; $('#draft-storage-state').hidden = !text;
  $('#draft-storage-retry').hidden = !draftError; $('#draft-storage-retry').disabled = draftLoading;
  $('#draft-storage-state').dataset.error = String(!!draftError);
  for (const selector of ['#shop-grid', '#vendor-table', '#admin-table', '#project-list', '#project-detail']) $(selector).setAttribute('aria-busy', String(draftLoading));
  for (const label of document.querySelectorAll('[data-draft-storage]')) label.textContent = draftLoading ? 'Checking browser storage…' : draftError ? 'Unavailable · Last read failed' : 'Available · This browser';
  if (!draftsLoaded) for (const id of ['vendor-total', 'vendor-complete', 'admin-stores', 'admin-reviewable', 'admin-attention']) $('#' + id).textContent = '—';
}
function unavailableDrafts(container) {
  if (draftsLoaded) return false;
  clearNativeTable(container); container.replaceChildren(node('p', draftLoading ? 'Loading saved offers…' : 'Saved offers are unavailable. Use Retry loading offers above.', 'muted'));
  return true;
}
function art(draft) {
  const visual = node('figure', undefined, 'product-art');
  visual.dataset.selectionTarget = 'offer-art'; visual.dataset.selectionLabel = 'Offer artwork: ' + draft.title;
  const image = node('span', monogram(draft.title), 'product-monogram');
  image.setAttribute('role', 'img'); image.setAttribute('aria-label', 'Offer artwork for ' + draft.title); image.dataset.coverTitle = draft.title;
  visual.append(image); return visual;
}
function price(draft) { return draft.launch ? launch.formatMoney(draft.launch.priceMinor, draft.launch.currency) : 'Not set'; }
function matches(draft, query, management = false) { return [draft.title, draft.listing?.category, draft.listing?.country, draft.listing?.region, management ? draft.listing?.sourceUrl : '', draft.launch?.merchantId, merchantName(draft.launch?.merchantId), draft.launch?.outcome, draft.launch?.audience].join(' ').toLowerCase().includes(query); }
function openDetail(dialog, heading) { heading.tabIndex = -1; dialog.showModal(); heading.focus({ preventScroll: true }); }
function showDetail(draft) { if (draft === 'sandbox') { detailId = null; const dialog = $('#offer-detail'), header = $('#shop-sandbox header'), illustration = $('#shop-sandbox .live-offer-art svg').cloneNode(true), artwork = node('figure', undefined, 'product-art'), heading = node('h2', $('#shop-sandbox header h3').textContent), action = node('a', $('#shop-checkout-action').textContent, 'button'); illustration.setAttribute('class', 'detail-sandbox-art'); artwork.append(illustration); heading.id = 'detail-heading'; action.href = $('#shop-checkout-action').getAttribute('href'); $('#detail-content').replaceChildren(artwork, node('small', 'Airvio · Sandbox'), heading, node('p', header.querySelector('p:not(.footnote)').textContent), node('p', $('#shop-offer-note').textContent, 'muted'), node('p', $('#shop-checkout-price').textContent, 'preview-price'), node('p', `${$('#shop-checkout-badge').textContent} · ${$('#shop-checkout-note').textContent}`, 'muted'), action); dialog.classList.add('detail-split'); openDetail(dialog, heading); return; }
  const current = drafts.find(item => item.id === draft.id && item.revision === draft.revision); if (!current?.launch) return;
  $('#offer-detail').classList.add('detail-split'); detailId = current.id; const heading = node('h2', current.title); heading.id = 'detail-heading';
  const body = $('#detail-content');
  body.replaceChildren(art(current), node('small', merchantName(current.launch.merchantId)), heading,
    node('p', current.launch.outcome, 'detail-outcome'), node('p', current.launch.audience, 'detail-audience muted'),
    node('p', price(current), 'preview-price'), node('p', 'Planned price · Preview only', 'footnote'),
    node('p', 'This offer is a private draft. Orders and payments are not available in this preview.', 'muted'));
  openDetail($('#offer-detail'), heading);
}
$('#shop-offer-details').addEventListener('click', () => showDetail('sandbox')); $('#close-detail').addEventListener('click', () => $('#offer-detail').close()); bindDemoOfferDetails({ dialog: $('#offer-detail'), onError: message });
$('#offer-detail').addEventListener('close', () => { detailId = null; $('#offer-detail').classList.remove('detail-split'); });
const exampleFilters = bindExampleFilters($('#shop-demo-filters'), () => { shopPage = 0; renderShop(); });
function renderShop() {
  if (unavailableDrafts($('#shop-grid'))) { $('#shop-demo-filters').hidden = true; $('#collection').hidden = false; $('#shop-demo-shelf').hidden = true; $('#shop-grid').hidden = false; $('#shop-empty').hidden = true; $('#collection-heading').textContent = 'Your offers'; $('#shop-pagination').hidden = true; $('#shop-count-value').textContent = '?'; $('#shop-count-label').textContent = 'saved offers unknown'; $('#shop-search').hidden = true; $('#shop-navigation [data-workspace-search]').hidden = true; return; }
  const query = $('#shop-query').value.trim().toLowerCase(), store = $('#shop-store').value;
  const offered = drafts.filter(draft => draft.launch && !isArchived(draft)), hasOffers = offered.length > 0; $('#collection').hidden = false; $('#shop-demo-shelf').hidden = hasOffers; $('#shop-demo-filters').hidden = hasOffers; $('#shop-grid').hidden = !hasOffers; $('#collection-heading').textContent = hasOffers ? 'Your offers' : 'Example offers';
  $('#shop-search').hidden = false; $('#shop-navigation [data-workspace-search]').hidden = !hasOffers; $('#shop-store').closest('label').hidden = !hasOffers; $('#shop-sort').closest('label').hidden = !hasOffers; $('#shop-query').placeholder = hasOffers ? 'Search offers or stores' : 'Search example offers';
  const filtered = offered.filter(draft => matches(draft, query) && (!store || draft.launch.merchantId === store));
  if ($('#shop-sort').value === 'name') filtered.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const pages = Math.max(1, Math.ceil(filtered.length / 12)); shopPage = Math.min(shopPage, pages - 1);
  $('#shop-grid').replaceChildren();
  for (const draft of filtered.slice(shopPage * 12, shopPage * 12 + 12)) {
    const card = node('article', undefined, 'agentic-dashboard-card'); card.dataset.accent = 'primary'; card.dataset.selectionTarget = 'offer-card'; card.dataset.selectionLabel = 'Offer: ' + draft.title;
    card.append(node('small', merchantName(draft.launch.merchantId), 'agentic-dashboard-eyebrow'), node('h3', draft.title),
      node('p', draft.launch.outcome, 'agentic-dashboard-description'), node('p', draft.launch.audience, 'offer-audience'), node('p', price(draft), 'preview-price'), Object.assign(node('time', `Updated ${new Intl.DateTimeFormat(displayLocale, { month: 'short', day: 'numeric' }).format(draft.updatedAt)}`, 'offer-updated'), { dateTime: new Date(draft.updatedAt).toISOString() }), offerDetailsButton(draft.title, () => showDetail(draft)));
    $('#shop-grid').append(card);
  }
  const { count: demoCount, total, filtered: demoFiltered } = exampleFilters.filter($('#shop-demo-shelf'), query); $('#shop-count-value').textContent = hasOffers ? filtered.length : String(demoCount); $('#shop-count-label').textContent = hasOffers ? `preview offer${filtered.length === 1 ? '' : 's'}` : demoFiltered ? `of ${total} examples` : 'demo offers'; const noMatches = hasOffers ? filtered.length === 0 : demoCount === 0;
  $('#shop-demo-shelf .demo-shelf-note').hidden = !hasOffers && demoCount === 0; $('#shop-empty').hidden = !noMatches; $('#shop-empty').dataset.empty = 'filtered';
  $('#shop-empty h3').textContent = hasOffers ? 'No offers match your search.' : 'No example offers match your search.';
  $('#shop-empty p').textContent = hasOffers ? 'Try another search or choose a different store.' : 'Try another search or choose another type.';
  $('#shop-empty .empty-mark').hidden = false; $('#shop-reset-filters').hidden = !noMatches;
  $('#shop-pagination').hidden = pages <= 1; $('#shop-page').textContent = `Page ${shopPage + 1} of ${pages}`;
  $('#shop-previous').disabled = shopPage === 0; $('#shop-next').disabled = shopPage + 1 >= pages;
}
function offerLink(draft, text, focus = 'title') {
  const link = node('a', text); link.href = '#vendor-editor';
  link.addEventListener('click', event => {
    event.preventDefault();
    void openOffer(draft.id, focus).catch(message);
  }); return link;
}
async function openOffer(id, focus = 'title') {
  const app = await loadEditor(); if (!await app.openSavedDraft(id)) return; if (location.hash !== '#vendor-editor') history.pushState(null, '', '#vendor-editor');
  await route();
  const target = document.getElementById(focus) || $('#title');
  if (target.closest('details')) target.closest('details').open = true; target.focus();
}
function renderTable(role) { if (role === 'vendor') { const search = document.querySelector('[data-workspace-sidebar][data-sidebar-variant="vendor"] [data-workspace-search]'); if (search) search.hidden = !draftsLoaded || drafts.length === 0; }
  if ($('#' + role + '-table').closest('[data-view-panel]')?.hidden) return;
  if (unavailableDrafts($('#' + role + '-table'))) { if (role === 'vendor') $('#create-offer').hidden = false; $('#' + role + '-count').textContent = 'Saved offer count unknown'; return; }
  const filters = $('#' + role + '-query').closest('.table-tools'); filters.hidden = drafts.length === 0; if (!drafts.length) { $('#' + role + '-query').value = ''; $('#' + role + '-state').value = ''; }
  const query = $('#' + role + '-query').value.trim().toLowerCase(), state = $('#' + role + '-state').value;
  const filtered = drafts.filter(draft => matches(draft, query, true) && (state ? stateOf(draft) === state : !isArchived(draft)));
  if (role === 'vendor') $('#create-offer').hidden = false;
  const pages = Math.max(1, Math.ceil(filtered.length / 10)); tablePages[role] = Math.min(tablePages[role], pages - 1);
  const container = $('#' + role + '-table'); clearNativeTable(container);
  if (!filtered.length) {
    const start = role === 'vendor' && drafts.length === 0, empty = node('section', undefined, 'empty-state' + (start ? ' vendor-start-state' : '')); empty.setAttribute('aria-label', role === 'vendor' ? 'Offer status' : 'Launch review queue status'); empty.append(node('h3', start ? 'Your first offer starts with three clear details.' : drafts.length ? 'No matching offers' : 'No offers yet'), node('p', start ? 'Capture the buyer, expected outcome and estimated costs in a private draft before launch review.' : drafts.length ? 'Change the search or status filter.' : role === 'admin' ? 'Save an offer to add it to the launch review queue.' : 'Start with one offer. Add its buyer, outcome and estimated costs before launch review.'));
    if (start) { const art = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); art.classList.add('vendor-start-art'); art.setAttribute('viewBox', '0 0 128 160'); art.setAttribute('aria-hidden', 'true'); const cover = document.createElementNS('http://www.w3.org/2000/svg', 'use'); cover.setAttribute('href', '#sample-offer-cover'); art.append(cover); empty.prepend(art); const steps = node('ol', undefined, 'vendor-start-steps'); for (const label of ['Buyer', 'Outcome', 'Estimated costs']) steps.append(node('li', label)); empty.append(steps); }
    else if (drafts.length === 0) { const link = node('a', 'Create an offer', 'button'); link.href = '#vendor-editor'; empty.append(link); }
    container.append(empty);
  } else {
    renderNativeTable(container, filtered.slice(tablePages[role] * 10, tablePages[role] * 10 + 10), role);
    if (pages > 1) {
      const pager = node('nav', undefined, 'pagination'); pager.setAttribute('aria-label', role + ' pagination');
      for (const [label, offset] of [['Previous', -1], ['Next', 1]]) {
        const button = node('button', label, 'secondary'); button.type = 'button';
        button.disabled = offset < 0 ? tablePages[role] === 0 : tablePages[role] + 1 >= pages;
        button.addEventListener('click', () => { tablePages[role] += offset; renderTable(role); });
        if (offset > 0) pager.append(node('span', `Page ${tablePages[role] + 1} of ${pages}`)); pager.append(button);
      }
      container.append(pager);
    }
  }
  $('#' + role + '-count').textContent = role === 'vendor' && filtered.length === 0 ? '' : `${filtered.length} offer${filtered.length === 1 ? '' : 's'} · Saved on this device`;
}
function clearNativeTable(container) {
  container.dataset.graphGeneration = String(++tableGeneration); for (const mount of container.querySelectorAll('[data-graph-mount]')) graphView?.disposeTable(mount); container.replaceChildren();
}
function renderNativeTable(container, offers, role, label = role === 'vendor' ? 'Vendor offers' : 'Launch review queue') {
  clearNativeTable(container);
  const ticket = container.dataset.graphGeneration, view = node('section'); view.dataset.graphMount = ''; view.setAttribute('aria-label', label); container.append(view);
  view.append(node('p', 'Loading shared table…', 'muted'));
  void import('./workspace-graph.js').then(async module => {
    if (ticket !== container.dataset.graphGeneration) return;
    graphView = module;
    await module.mountCommerceTable(view, offers, { status: offer => stateLabel(stateOf(offer)), state: stateOf, price, reason: reviewReason, monogram, merchantName }, {
      label, display: role === 'vendor' ? 'cards' : 'table', editLabel: role === 'admin' ? 'Review offer ↗' : 'Edit offer ↗',
      open: offer => void openOffer(offer.id, stateOf(offer) === 'draft' ? 'merchant-id' : stateOf(offer) === 'revise' ? 'sale-price' : 'title').catch(message),
      inspect: (offer, trigger) => void openAgentTools({ name: 'commerce.workspace.offer.review', input: { offerId: offer.id, expectedRevision: offer.revision }, label: 'Offer · ' + offer.title + ' · v' + offer.revision }, trigger),
    });
  }).catch(error => {
    if (ticket !== container.dataset.graphGeneration) return;
    const retry = node('button', 'Retry shared table', 'secondary'); retry.type = 'button';
    retry.addEventListener('click', () => renderNativeTable(container, offers, role, label));
    view.replaceChildren(node('p', error.message || 'Shared table unavailable.', 'muted'), retry);
  });
}
async function refresh() {
  const revision = ++generation; draftLoading = true; draftError = ''; renderCurrent();
  let next;
  try { next = await listDrafts(); if (next.some(draft => draft.launch)) launch ??= await import('./launch.js'); }
  catch (error) { if (revision === generation) { draftLoading = false; draftError = error.message; renderCurrent(); } return; }
  if (revision !== generation) return;
  drafts = next; draftsLoaded = true; draftLoading = false;
  if (detailId) $('#offer-detail').close();
  const selectedStore = $('#shop-store').value;
  $('#shop-store').replaceChildren(new Option('All stores', ''), ...[...new Set(drafts.filter(d => d.launch).map(d => d.launch.merchantId))].sort().map(store => new Option(merchantName(store), store)));
  if ([...$('#shop-store').options].some(option => option.value === selectedStore)) $('#shop-store').value = selectedStore;
  const complete = drafts.filter(draft => draft.launch && !isArchived(draft)), reviewable = complete.filter(draft => stateOf(draft) === 'reviewable');
  $('#vendor-total').textContent = String(drafts.filter(draft => !isArchived(draft)).length); $('#vendor-complete').textContent = String(complete.length);
  $('#admin-stores').textContent = String(new Set(complete.map(d => d.launch.merchantId)).size);
  $('#admin-reviewable').textContent = String(reviewable.length); $('#admin-attention').textContent = String(drafts.filter(draft => !isArchived(draft)).length - reviewable.length);
  renderScope();
  renderCurrent();
}
function renderCurrent() {
  renderDraftStatus();
  if (!$('#shop').hidden && $('#transfer-catalogue').hidden) renderShop(); if (!$('#vendor').hidden) renderTable('vendor');
  if (!$('#admin').hidden) { renderTable('admin'); renderProjects(); }
  renderEnvironment();
}
async function route() {
  routeVisit?.abort(); routeVisit = new AbortController();
  const { signal } = routeVisit, legacyHousingRoute = ['housing-needs', 'housing-priorities', 'housing-listings', 'housing-compare', 'housing-plan'].includes(location.hash.slice(1).split('?')[0]);
  if (isPackRoute()) return packRoute.enter(() => !signal.aborted, () => { housingRoute?.deactivate(); housingRoute = null; smeRoute?.deactivate(); });
  if (legacyHousingRoute) history.replaceState(history.state, '', `${location.pathname}${location.search}#housing`);
  const hash = location.hash.slice(1), { requested, view, role } = resolveRoute(hash), switchState = workspaceSwitchPending?.role === role ? workspaceSwitchPending : null, switchedWorkspace = !!switchState, subsection = ['sme', 'housing'].includes(role) && requested !== role, sectionRoute = subsection || ['collection', 'shop-sandbox'].includes(requested); workspaceSwitchPending = null;
  $('#status').textContent = ''; $('#status').removeAttribute('data-error');
  if (role === 'sme') try { const module = await import('./sme-business-pack.js?v=workspace-singleton-4'); if (signal.aborted) return; await module.prepareSmeBusinessPackStyles(); if (signal.aborted) return; if (!smeRoute) smeRoute = await module.mountSmeBusinessPack(); if (signal.aborted) { smeRoute?.deactivate(); return; } } catch (error) { if (!signal.aborted) throw error; return; }
  if (role === 'housing') try { const module = await import('./housing-comparison.js?v=housing-comparison-23'); if (signal.aborted) return; await module.prepareHousingStyles(); if (signal.aborted) return; if (!housingRoute) housingRoute = module.mountHousingWorkspace($('#housing-root')); if (signal.aborted) { housingRoute?.deactivate(); housingRoute = null; return; } housingRoute.activate(requested); } catch (error) { if (!signal.aborted) throw error; return; } else if (housingRoute) { housingRoute.deactivate(); housingRoute = null; }
  if (view === 'vendor-planning') await (await import('./planning-workspace.js')).openPlanning($('#planning-root'), hash); else if (view === 'vendor-merchant-close') { const module = await import('./merchant-journal.js'); if (signal.aborted) return; await module.openMerchantJournal($('#merchant-journal-root')); } else if (view === 'vendor-editor' || view === 'admin-data') await loadEditor();
  if (signal.aborted) return;
  packRoute.leave(); document.body.classList.add('console-mode'); document.body.dataset.workspaceRole = role;
  renderNavigation(role); if (role === 'sme') smeRoute?.updateSectionNavigation(); if (role !== 'sme') $('#' + role + ' .workspace-content').prepend($('#draft-storage-state'));
  const activeDestination = selectWorkspaceDestination(role === 'checkout' ? 'shop' : role);
  setRolePanels(role); if (view === 'transfers') $('#' + role + ' .workspace-content').append($('#transfer-catalogue'));
  document.querySelectorAll('[data-view-panel]').forEach(panel => { panel.hidden = panel.dataset.viewPanel !== view; });
  if (!switchedWorkspace && !sectionRoute && hash !== 'main') window.scrollTo({ top: 0, behavior: 'instant' });
  for (const mount of document.querySelectorAll('[data-graph-mount]')) if (mount.closest('[hidden]')) { mount.parentElement.dataset.graphGeneration = String(++tableGeneration); graphView?.disposeTable(mount); mount.remove(); }
  document.querySelectorAll('[data-view]').forEach(link => { if (link.dataset.view === view || (view === 'admin-project' && link.dataset.view === 'admin')) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
  $('#workspace-context').hidden = role !== 'vendor';
  document.title = `${view === 'transfers' ? 'Business transfers' : view === 'vendor-merchant-close' ? 'Record & today' : role === 'checkout' ? 'Checkout' : WORKSPACE_ROLES[role].title} · Airvio`;
  if (view === 'transfers') { const catalogue = await import('./transfer-catalogue.js'); if (!signal.aborted) await catalogue.mountTransfers($('#transfer-catalogue'), signal, role === 'admin' ? 'manage' : hash.endsWith('?list') ? 'list' : 'view'); }
  if (view === 'admin-tools') await loadTools();
  if (signal.aborted) return;
  if (view === 'checkout') await (await import('./checkout.js')).openCheckout();
  if (signal.aborted) return;
  if (role === 'sme') void smeRoute.activate().catch(message);
  else smeRoute?.deactivate();
  renderCurrent(); if (role === 'sme' && requested !== 'sme') document.getElementById(requested)?.scrollIntoView({ block: 'start' });
  const checksView = view === 'admin-runtime' && new URLSearchParams(hash.split('?')[1]).get('section') === 'checks';
  if (checksView) $('#environment-checks').scrollIntoView({ block: 'start' });
  else if (['collection', 'shop-sandbox'].includes(hash)) document.getElementById(hash)?.scrollIntoView({ block: 'start' });
  if (searchRequested && hash === location.hash.slice(1)) {
    const target = searchRequested; searchRequested = null;
    if (view === role && target.startsWith('#' + (role === 'admin' ? 'project' : role) + '-')) { $(target).focus(); return; }
  }
  if (view !== 'transfers' && hash !== 'collection' && hash !== 'main' && !subsection) {
    const heading = checksView ? $('#environment-history-heading') : hash === 'shop-sandbox' ? $('#live-offer-heading') : document.querySelector(`#${role} [data-view-panel="${view}"] h1, #${role}-heading`);
    if (heading && !switchedWorkspace) { const x = window.scrollX, y = window.scrollY; heading.focus({ preventScroll: true }); const restore = () => !signal.aborted && (window.scrollX !== x || window.scrollY !== y) && window.scrollTo({ left: x, top: y, behavior: 'instant' }); restore(); requestAnimationFrame(restore); }
  }
  if (switchedWorkspace) { activeDestination.focus({ preventScroll: true }); window.scrollTo({ left: switchState.x, top: 0, behavior: 'instant' }); }
}
$('#shop-search').addEventListener('submit', event => event.preventDefault()); $('#shop-reset-filters').addEventListener('click', () => { $('#shop-query').value = ''; $('#shop-store').value = ''; $('#shop-sort').value = 'recent'; exampleFilters.reset(); shopPage = 0; renderShop(); $('#shop-query').focus({ preventScroll: true }); });
for (const id of ['shop-query', 'shop-store', 'shop-sort']) $('#' + id).addEventListener('input', () => { shopPage = 0; renderShop(); });
$('#shop-previous').addEventListener('click', () => { shopPage--; renderShop(); });
$('#shop-next').addEventListener('click', () => { shopPage++; renderShop(); });
for (const role of ['vendor', 'admin']) for (const field of ['query', 'state']) $('#' + role + '-' + field).addEventListener('input', () => { tablePages[role] = 0; renderTable(role); });
for (const link of document.querySelectorAll('#create-offer, [data-create-offer]')) link.addEventListener('click', event => {
  event.preventDefault(); void loadEditor().then(app => { if (app.newDraft()) location.hash = 'vendor-editor'; }).catch(message);
});
window.addEventListener('hashchange', () => { closeCommercePanel(false); if ($('#environment-check-detail').open) $('#environment-check-detail').close(); if ($('#offer-detail').open) $('#offer-detail').close(); void route().catch(message); });
document.addEventListener('commerce:drafts-updated', () => { channel?.postMessage('changed'); void refresh().catch(message); });
$('#draft-storage-retry').addEventListener('click', async () => {
  const previousError = draftError;
  try {
    await Promise.all([refresh(), editor?.externalChange()]);
    if (!draftError && $('#status').dataset.error === 'true' && $('#status').textContent === previousError) { $('#status').textContent = ''; $('#status').dataset.error = 'false'; }
  } catch (error) { message(error); }
});
if (channel) channel.onmessage = () => { void refresh().catch(message); void editor?.externalChange().catch(message); };
function connection() { const status = $('#connection'), label = status.querySelector('.workspace-status-label'), online = navigator.onLine, full = online ? 'Local workspace · Online' : 'Offline · Drafts available'; label.textContent = matchMedia('(max-width:680px)').matches ? (online ? 'Online' : 'Offline') : (online ? 'Local · Online' : 'Offline · Local drafts'); status.title = full; status.setAttribute('aria-label', full); }
window.addEventListener('online', connection); window.addEventListener('offline', connection); matchMedia('(max-width:680px)').addEventListener('change', connection); connection();
function projectPreview(project) {
  const preview = node('figure', undefined, 'console-preview'); preview.setAttribute('aria-label', 'Storefront preview for ' + project.name); preview.dataset.selectionTarget = 'project-storefront-preview';
  const frame = node('section', undefined, 'mini-storefront'); const masthead = node('header', undefined, 'mini-masthead'); masthead.append(node('b', 'airvio'), node('span', 'LOCAL PREVIEW'));
  const hero = node('section', undefined, 'mini-hero');
  hero.append(node('span', project.name), node('strong', project.offers[0]?.launch?.outcome || 'Useful work. Thoughtfully prepared.'), node('i', 'Your collection'));
  const collection = node('section', undefined, 'mini-collection');
  for (const offer of project.offers.slice(0, 3)) {
    const tile = node('article'); tile.append(art(offer), node('small', offer.title)); collection.append(tile);
  }
  if (!project.offers.length) {
    for (const text of ['Plan', 'Prepare', 'Review']) { const tile = node('article'); tile.append(node('span', text.slice(0, 1), 'mini-placeholder'), node('small', text)); collection.append(tile); }
  }
  frame.append(masthead, hero, collection); preview.append(frame); return preview;
}
function projectLink(text, href, label) {
  const link = node('a', text, 'button secondary'); link.href = href;
  if (label) link.setAttribute('aria-label', label); return link;
}
function projectCard(project, detail = false) {
  const card = node('article', undefined, 'project-card'); card.dataset.project = project.id;
  const info = node('section', undefined, 'project-info'), content = node('section', undefined, 'project-copy');
  const title = node('h2', detail ? 'Device workspace' : project.name); const facts = node('dl', undefined, 'project-facts');
  const saved = project.offers.length, reviewed = project.offers.filter(offer => stateOf(offer) === 'reviewable').length;
  facts.append(node('dt', 'Draft storage'), node('dd', draftLoading || draftError ? 'Last loaded snapshot · Check storage status' : 'Available · This browser', 'project-available'),
    node('dt', 'Storefront'), node('dd', 'Private preview · Not published'),
    node('dt', 'Offers'), node('dd', saved + ' saved · ' + reviewed + ' ready for review'));
  const activity = node('footer', undefined, 'project-activity'), latest = [...project.offers].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  activity.append(node('span', 'Latest local activity', 'muted'), node('p', latest ? latest.title : 'Create your first offer to begin.'),
    node('small', latest ? 'Saved ' + new Date(latest.updatedAt).toLocaleString(displayLocale) : 'No saved activity yet', 'muted'));
  content.append(title, facts, activity);
  const actions = node('footer', undefined, 'project-actions');
  actions.append(projectLink(detail ? 'Environment details' : 'Project details', (detail ? '#admin-runtime?project=' : '#admin-project?project=') + encodeURIComponent(project.id)));
  actions.append(projectLink('▤', '#admin-reviews', 'Open all launch reviews'), projectLink('⇄', '#admin-data', 'Back up all drafts'));
  info.append(content, actions); card.append(projectPreview(project), info); return card;
}
function renderProjects() {
  if (unavailableDrafts($('#project-list'))) { unavailableDrafts($('#project-detail')); $('#project-result-count').textContent = 'Project count unknown'; $('#project-description').textContent = 'Waiting for saved offers; no project availability is inferred.'; return; }
  const projects = groupProjects(drafts), query = $('#project-query').value.trim().toLowerCase();
  renderAdminContext(projects);
  const filtered = projects.filter(project => [project.name, ...project.offers.map(offer => offer.title)].some(value => value.toLowerCase().includes(query)));
  $('#project-result-count').textContent = filtered.length + (filtered.length === 1 ? ' project' : ' projects');
  $('#project-list').replaceChildren(...filtered.map(project => projectCard(project)));
  if (!filtered.length) $('#project-list').append(node('section', 'No projects match. Try a merchant name or offer title.', 'empty-state'));
  const activity = $('#workspace-activity'); clearNativeTable(activity); if (!activity.closest('[data-view-panel]')?.hidden) activity.append(offerRecords(filtered.flatMap(project => project.offers), 'Recent offer activity'));
  if (!location.hash.startsWith('#admin-project')) return;
  const requested = new URLSearchParams(location.hash.split('?')[1] || '').get('project');
  const project = requested === null ? projects[0] : projects.find(item => item.id === requested);
  const detail = $('#project-detail'); clearNativeTable(detail);
  $('#project-heading').textContent = project?.name || 'Project unavailable';
  $('#project-description').textContent = project ? 'Local-first · ' + project.offers.length + ' saved offers · Private to this browser' : 'This project is not saved on this device. Return to your projects or import its backup.';
  if (!project) return;
  detail.append(node('p', 'Environments', 'console-section-label'), projectCard(project, true));
  const sandbox = node('article', undefined, 'console-sandbox');
  const summary = node('section'); summary.append(node('h2', liveCheckout ? 'Education checkout' : 'Sandbox checkout'), node('p', liveCheckout ? 'Separate education offer · Draft offers are not sold here' : 'Shared example offer · Test mode only · No real money', 'muted'));
  const observation = node('span', $('#environment-badge').textContent, 'state-badge'); observation.dataset.environmentObservation = '';
  const timestamp = node('small', '', 'muted'); timestamp.dataset.environmentTime = ''; const evidence = node('section', undefined, 'sandbox-observation'); evidence.append(observation, timestamp);
  sandbox.append(summary, evidence, projectLink('Inspect environment', '#admin-runtime?project=' + encodeURIComponent(project.id))); detail.append(sandbox);
  detail.append(offerRecords(project.offers, 'Project offers'));
}
function offerRecords(offers, label) {
  const section = node('section', undefined, 'project-records offer-records'), heading = node('header', undefined, 'records-heading');
  const search = node('input'); search.type = 'search'; search.name = label.toLowerCase().replace(/[^a-z0-9]+/gu, '-') + '-search'; search.maxLength = 120; search.placeholder = 'Search saved offers'; search.setAttribute('aria-label', 'Search ' + label.toLowerCase());
  const field = node('section', undefined, 'console-query'); field.append(search); heading.append(node('h2', label), field);
  const content = node('section'), pager = node('nav', undefined, 'pagination'); pager.setAttribute('aria-label', label + ' pagination');
  const previous = node('button', 'Previous', 'secondary'), next = node('button', 'Next', 'secondary'), count = node('span');
  previous.type = next.type = 'button'; count.setAttribute('role', 'status'); pager.append(previous, count, next); section.append(heading, content, pager);
  let page = 0;
  const render = () => {
    const query = search.value.trim().toLowerCase(), filtered = offers.filter(offer => matches(offer, query) || stateLabel(stateOf(offer)).toLowerCase().includes(query))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
    const pages = Math.max(1, Math.ceil(filtered.length / 10)); page = Math.min(page, pages - 1); clearNativeTable(content);
    if (!filtered.length) content.append(node('p', offers.length ? 'No saved offers match this search.' : 'No saved activity yet. Create an offer to begin.', 'records-empty'));
    else {
      renderNativeTable(content, filtered.slice(page * 10, page * 10 + 10), 'admin', label);
    }
    pager.hidden = pages <= 1; previous.disabled = page === 0; next.disabled = page + 1 >= pages;
    count.textContent = filtered.length + ' offers · Page ' + (page + 1) + ' of ' + pages;
  };
  search.addEventListener('input', () => { page = 0; render(); });
  previous.addEventListener('click', () => { page--; render(); }); next.addEventListener('click', () => { page++; render(); }); render(); return section;
}
function scrollTable(table) {
  const region = node('section', undefined, 'table-region'); region.tabIndex = 0; region.setAttribute('role', 'region');
  region.setAttribute('aria-label', table.getAttribute('aria-label') + ' scroll area'); region.append(table); return region;
}
function recordTable(columns, rows, label) {
  const table = node('table', undefined, 'data-table'), header = node('thead'), heading = node('tr'), body = node('tbody'); table.setAttribute('aria-label', label);
  for (const column of columns) { const th = node('th', column); th.scope = 'col'; heading.append(th); } header.append(heading);
  for (const values of rows) { const row = node('tr'); values.forEach((value, index) => { const cell = node('td'); cell.dataset.label = columns[index]; cell.append(value); row.append(cell); }); body.append(row); }
  table.append(header, body); return scrollTable(table);
}
function renderAdminContext(projects) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const requested = params.get('project'), detail = location.hash.startsWith('#admin-project');
  const project = requested === null ? (detail ? projects[0] : { name: 'All projects', offers: drafts }) : projects.find(item => item.id === requested);
  const select = $('#admin-project-select'), selected = requested ?? (detail ? project?.id : '') ?? '';
  select.replaceChildren(new Option('All projects', ''), ...projects.map(item => new Option(item.name, item.id)));
  if (selected && !projects.some(item => item.id === selected)) select.append(new Option('Project unavailable', selected));
  select.value = selected;
  const suffix = selected ? '?project=' + encodeURIComponent(selected) : '';
  $('#admin-environment-link').href = '#admin-runtime' + suffix;
  $('#environment-checks-link').href = '#admin-runtime' + suffix + (suffix ? '&' : '?') + 'section=checks';
  $('#admin-environment-history-link').href = $('#environment-checks-link').getAttribute('href');
  const showingChecks = location.hash.startsWith('#admin-runtime') && params.get('section') === 'checks';
  $('#admin-environment-history-link').toggleAttribute('data-active', showingChecks);
  if (showingChecks) { $('#admin-environment-history-link').setAttribute('aria-current', 'location'); $('#admin-environment-link').removeAttribute('aria-current'); }
  else $('#admin-environment-history-link').removeAttribute('aria-current');
  $('#environment-project-link').href = selected ? '#admin-project' + suffix : '#admin';
  $('#environment-context').textContent = project ? project.name + ' · Shared local runtime' : 'Project unavailable · Return to All projects or import its backup';
  $('#environment-scope').textContent = project?.name || 'Project unavailable';
  $('.environment-overview').hidden = !project;
  $('#environment-preview').replaceChildren(...(project ? [projectPreview(project)] : []));
  const latest = project && [...project.offers].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  $('#environment-latest').textContent = latest?.title || 'No saved activity yet';
  $('#environment-latest-time').textContent = latest ? 'Saved ' + new Date(latest.updatedAt).toLocaleString(displayLocale) : 'Create an offer in the offer workspace.';
}
document.addEventListener('change', event => {
  if (!(event.target instanceof HTMLSelectElement) || event.target.id !== 'admin-project-select') return;
  const params = new URLSearchParams(), environment = location.hash.split('?')[0] === '#admin-runtime';
  if (event.target.value) params.set('project', event.target.value);
  if (environment && new URLSearchParams(location.hash.split('?')[1]).get('section') === 'checks') params.set('section', 'checks');
  location.hash = (environment ? 'admin-runtime' : event.target.value ? 'admin-project' : 'admin') + (params.size ? '?' + params : '');
});
function renderNavigation(role = document.body.dataset.workspaceRole || 'shop') {
  if (role === 'pack') return;
  const sidebarRole = role === 'checkout' ? 'shop' : role, sidebar = mountWorkspaceSidebar({ host: $('#workspace-shell'), template: $('#' + sidebarRole + '-navigation-content'), variant: sidebarRole, id: sidebarRole + '-navigation', className: 'sidebar console-sidebar', label: WORKSPACE_ROLES[sidebarRole].label + ' navigation' }), toggle = $('#workspace-navigation-toggle'), expanded = !document.body.classList.contains('navigation-collapsed');
  toggle.hidden = false;
  toggle.setAttribute('aria-controls', sidebar.id);
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-label', expanded ? 'Hide navigation' : 'Show navigation'); toggle.title = toggle.getAttribute('aria-label');
  sidebar.hidden = !expanded;
}
bindWorkspaceNavigation({ onChange: () => renderNavigation(), onWorkspaceChange: role => { workspaceSwitchPending = { role, x: window.scrollX }; } });
document.addEventListener('input', event => { if (event.target instanceof HTMLInputElement && event.target.id === 'project-query') renderProjects(); }); document.addEventListener('click', event => { const trigger = event.target.closest('[data-workspace-tour], [data-workspace-intro]'); if (!trigger) return; event.preventDefault(); const action = trigger.dataset.workspaceIntro ? 'openWorkspaceIntro' : 'openWorkspaceTour', role = trigger.dataset.workspaceIntro || trigger.dataset.workspaceTour; void import('./workspace-tour.js').then(module => module[action](role, trigger)).catch(message); });
async function focusWorkspaceSearch() {
  const currentRole = document.body.dataset.workspaceRole, role = currentRole === 'checkout' ? 'shop' : currentRole;
  const target = ({ shop: '#shop-query', vendor: '#vendor-query', admin: '#project-query' })[role];
  if (!target || (target === '#shop-query' && $('#shop-search').hidden)) return;
  if (location.hash === '#' + role) { $(target).focus(); return; }
  searchRequested = target; location.hash = role;
}
document.addEventListener('click', event => { if (event.target instanceof Element && event.target.closest('#project-search-shortcut, [data-workspace-search]')) void focusWorkspaceSearch().catch(message); });
window.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || isPackRoute()) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && document.body.classList.contains('console-mode') && (!['shop', 'checkout'].includes(document.body.dataset.workspaceRole) || !$('#shop-search').hidden)) {
    event.preventDefault(); void focusWorkspaceSearch().catch(message);
  }
});
const sourceRevision = document.querySelector('meta[name="commerce-source"]').content;
let environmentController = null, environmentGeneration = 0, environmentObservation = null, environmentExpiry;
const environmentHistory = [];
let environmentHistoryPage = 0, environmentDetailTrigger;
function renderScope() {
  const stores = [...new Set(drafts.filter(draft => draft.launch && !isArchived(draft)).map(draft => draft.launch.merchantId))];
  const scope = stores.length === 1 ? stores[0] : stores.length ? `${stores.length} stores in local drafts` : 'No saved merchant';
  $('#workspace-scope').textContent = scope + ' · This device';
  $('#environment-scope').textContent = scope;
}
function renderEnvironment() {
  const observation = environmentObservation;
  const stale = observation && (observation.stale || !navigator.onLine || Date.now() - observation.time > 60000);
  clearTimeout(environmentExpiry);
  if (observation && !stale) environmentExpiry = setTimeout(renderEnvironment, Math.max(1, 60001 - (Date.now() - observation.time)));
  $('#environment-source').textContent = sourceRevision === 'local-unreleased' ? 'Local development · Unreleased changes' : sourceRevision;
  $('#environment-badge').textContent = !navigator.onLine ? 'Offline' : stale ? 'Stale · Check again' : observation?.label || 'Not checked';
  $('#environment-checkout').textContent = stale ? 'Unknown · Observation is stale' : observation?.checkout || 'Unknown · Check environment';
  $('#environment-observed').textContent = observation ? new Date(observation.time).toLocaleString() + (stale ? ' · stale' : '') : 'Not checked';
  $('#environment-version').textContent = observation?.version || 'Unknown';
  $('#environment-refresh').disabled = !navigator.onLine || !!environmentController;
  $('#environment-cancel').hidden = !environmentController;
  for (const label of document.querySelectorAll('[data-environment-observation]')) label.textContent = $('#environment-badge').textContent;
  for (const label of document.querySelectorAll('[data-environment-time]')) label.textContent = observation ? new Date(observation.time).toLocaleString() : 'No observation yet';
  if (!navigator.onLine) $('#environment-status').textContent = 'Offline. Drafts remain available; reconnect and explicitly check the environment.';
  else if (stale) $('#environment-status').textContent = 'This observation is stale. Check again before relying on it; no action is authorized by a previous result.';
  else $('#environment-status').textContent = environmentController ? 'Checking this environment…' : observation?.message || 'Check the current environment. Opening this page grants no publishing or payment access.';
}
async function readEnvironment(response) {
  if (![200, 503].includes(response.status) || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') || '')) throw Error('Environment response is unavailable or invalid.');
  const reader = response.body?.getReader(); if (!reader) throw Error('Environment response is empty.');
  let bytes = 0, text = ''; const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const next = await reader.read(); if (next.done) break;
      bytes += next.value.byteLength; if (bytes > 32768) throw Error('Environment response exceeded its limit.');
      text += decoder.decode(next.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel(); }
}
async function checkEnvironment(signal) {
  if (signal?.aborted) throw Error('workspace_cancelled');
  if (environmentController || !navigator.onLine) throw Error('workspace_environment_busy_or_offline');
  const started = performance.now(), generation = ++environmentGeneration, controller = new AbortController(); environmentController = controller;
  clearTimeout(environmentExpiry); environmentObservation = null;
  const cancel = () => controller.abort(); signal?.addEventListener('abort', cancel, { once: true }); const timer = setTimeout(cancel, 5000);
  $('#environment-status').textContent = 'Checking this environment…'; renderEnvironment();
  let observation, evidence, httpStatus = null;
  try {
    const url = new URL('./readyz', location.href); url.hash = ''; url.search = '';
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
    httpStatus = response.status;
    const value = await readEnvironment(response);
    const scoped = value.readinessScope === 'configured-capabilities';
    const configured = ['sandbox', 'live', 'live-reader'].includes(value.checkout);
    if (controller.signal.aborted) throw Error('cancelled');
    if (value.profile !== 'local-first' || value.sourceRevision !== sourceRevision || value.storage !== 'browser-only'
      || value.realMoney !== liveCheckout || !['sandbox', 'live', 'live-reader', 'unavailable'].includes(value.checkout)
      || configured && value.checkout !== (liveCheckout ? checkoutMode : 'sandbox') || typeof value.ok !== 'boolean'
      || ![200, 503].includes(response.status) || value.ok !== (response.status === 200)
      || (scoped ? !['disabled', 'ready', 'unavailable'].includes(value.fulfillment)
        || value.ok !== (configured && value.fulfillment !== 'unavailable')
        : value.ok !== configured)
      || (sourceRevision !== 'local-unreleased' && !/^[a-f0-9]{40}$/.test(sourceRevision))
      || (value.ok && (value.paymentProvider !== 'stripe' || value.paymentStorage !== (liveCheckout ? 'stripe-live' : 'stripe-test')))
      || (value.workerVersionId !== null && (typeof value.workerVersionId !== 'string' || !/^[a-zA-Z0-9._-]{1,128}$/.test(value.workerVersionId)))) {
      throw Error('Evidence does not match this page and profile. Reload the page, then check again.');
    }
    evidence = value;
    const degraded = scoped && configured && value.fulfillment === 'unavailable';
    observation = { time: Date.now(), label: degraded ? 'Degraded' : value.ok ? (value.checkout === 'live-reader' ? 'Purchases paused' : liveCheckout ? 'Live checkout configured' : 'Sandbox configured') : 'Unavailable',
      checkout: configured ? (value.checkout === 'live-reader' ? 'Recovery only · New purchases paused' : liveCheckout ? 'Configured · Real payments' : 'Configured · Test mode only') : 'Unavailable · Drafts still work', version: value.workerVersionId,
      message: degraded ? 'The fulfillment host is unavailable. Drafts still work; the runtime owner must restore the host before starting new jobs.'
        : value.ok && liveCheckout ? 'Live education checkout configuration observed. ' + (value.checkout === 'live-reader' ? 'New purchases are paused; existing order recovery remains available. ' : 'Purchases require explicit confirmation. ') + 'This check does not prove a payment or completed download.'
        : value.ok ? (scoped && value.fulfillment === 'ready' ? 'The fulfillment host responded during this check. Device-session availability can change. No real payment or completed job is proved.'
          : scoped ? 'Sandbox configuration observed. Fulfillment is not enabled here. No real payment, offer publication or completed job is proved by this check.'
            : 'Sandbox configuration observed. No real payment, offer publication or fulfillment is proved by this check.')
          : 'Checkout is unavailable here. Continue preparing drafts; the runtime owner must resolve its configuration.' };
  } catch (error) {
    observation = { time: Date.now(), label: 'Unknown', checkout: 'Unknown · Check again',
      message: controller.signal.aborted ? 'Check cancelled or timed out. The outcome is unknown; you can explicitly check again.'
        : ['SyntaxError', 'TypeError'].includes(error.name) ? 'Could not verify the environment. Keep working locally and check again when available.' : error.message };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  if (generation !== environmentGeneration) return;
  Object.assign(observation, { id: generation, durationMs: Math.max(0, Math.round(performance.now() - started)), httpStatus,
    result: evidence ? (evidence.ok ? 'configured' : 'unavailable') : 'unknown',
    evidence: evidence ? Object.fromEntries(['ok', 'profile', 'checkout', 'storage', 'paymentStorage', 'paymentProvider', 'realMoney', 'sourceRevision', 'workerVersionId', 'readinessScope', 'fulfillment'].map(key => [key, evidence[key]])) : null });
  environmentController = null; environmentObservation = observation;
  $('#environment-status').textContent = observation.message;
  environmentHistoryPage = 0; environmentHistory.unshift(observation); environmentHistory.length = Math.min(20, environmentHistory.length);
  renderEnvironmentHistory();
  renderEnvironment();
  if (!evidence || controller.signal.aborted) throw Error('workspace_environment_unverified'); return evidence;
}
function inspectEnvironmentCheck(item) {
  environmentDetailTrigger = document.activeElement;
  $('#environment-check-title').textContent = 'Environment check ' + item.id;
  const facts = $('#environment-check-facts'); facts.replaceChildren(); const entries = { Result: item.label, Observed: new Date(item.time).toLocaleString(), Duration: item.durationMs + ' ms',
    'HTTP response': item.httpStatus ?? 'No response', 'Page source': sourceRevision,
    'Observed source': item.evidence?.sourceRevision ?? 'Unverified', 'Runtime version': item.evidence?.workerVersionId ?? 'Unknown' };
  for (const [label, value] of Object.entries(entries)) facts.append(node('dt', label), node('dd', String(value)));
  $('#environment-check-message').textContent = item.message;
  $('#environment-check-evidence').textContent = item.evidence ? JSON.stringify(item.evidence, null, 2) : 'No verified response was retained.';
  $('#environment-check-detail details').open = false; $('#environment-check-detail').showModal();
}
$('#environment-check-close').addEventListener('click', () => $('#environment-check-detail').close());
$('#environment-check-detail').addEventListener('close', () => {
  if (document.querySelector('dialog[open]')) return;
  if (environmentDetailTrigger?.isConnected) environmentDetailTrigger.focus({ preventScroll: true });
  else $('#environment-history-query').focus({ preventScroll: true });
});
function renderEnvironmentHistory() {
  const query = $('#environment-history-query').value.trim().toLowerCase(), result = $('#environment-history-result').value;
  const filtered = environmentHistory.filter(item => (!result || item.result === result)
    && [item.label, item.message, item.version || '', item.evidence?.sourceRevision || '', 'check ' + item.id].join(' ').toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(filtered.length / 10)); environmentHistoryPage = Math.min(environmentHistoryPage, pages - 1);
  $('#environment-history-count').textContent = filtered.length + (filtered.length === 1 ? ' check' : ' checks') + ' · Page ' + (environmentHistoryPage + 1) + ' of ' + pages; $('#environment-history-count').parentElement.hidden = pages <= 1;
  $('#environment-history-previous').disabled = environmentHistoryPage === 0; $('#environment-history-next').disabled = environmentHistoryPage + 1 >= pages;
  const holder = $('#environment-history'); holder.replaceChildren();
  if (!filtered.length) { holder.append(node('p', environmentHistory.length ? 'No checks match these filters.' : 'No checks yet. Use Check environment to inspect this runtime.', 'records-empty')); return; }
  holder.append(recordTable(['Source', 'Result', 'Checkout', 'Observed', 'Duration', 'Action'], filtered.slice(environmentHistoryPage * 10, (environmentHistoryPage + 1) * 10).map(item => {
    const source = item.evidence?.sourceRevision, identity = node('span', !source ? 'Unverified' : source === 'local-unreleased' ? 'Local development' : source.slice(0, 8));
    identity.append(node('small', 'Check ' + item.id));
    const status = node('span', item.label, 'check-result check-' + item.result);
    if (item === environmentHistory[0]) status.append(node('small', 'Latest check'));
    const inspect = node('button', 'Inspect', 'secondary'); inspect.type = 'button'; inspect.setAttribute('aria-label', 'Inspect environment check ' + item.id);
    inspect.addEventListener('click', () => inspectEnvironmentCheck(item));
    return [identity, status, node('span', ({ sandbox: 'Test mode', live: 'Real payments', 'live-reader': 'Recovery only' })[item.evidence?.checkout] || (item.evidence ? 'Unavailable' : 'Unknown')),
      node('span', new Date(item.time).toLocaleTimeString()), node('span', item.durationMs + ' ms'), inspect];
  }), 'Environment check history'));
}
for (const id of ['environment-history-query', 'environment-history-result']) $('#' + id).addEventListener('input', () => { environmentHistoryPage = 0; renderEnvironmentHistory(); });
$('#environment-history-previous').addEventListener('click', () => { environmentHistoryPage--; renderEnvironmentHistory(); });
$('#environment-history-next').addEventListener('click', () => { environmentHistoryPage++; renderEnvironmentHistory(); }); renderEnvironmentHistory();
$('#environment-refresh').addEventListener('click', () => void checkEnvironment().catch(() => {}));
$('#environment-cancel').addEventListener('click', () => environmentController?.abort());
window.addEventListener('offline', () => { if (environmentObservation) environmentObservation.stale = true; environmentController?.abort(); renderEnvironment(); });
window.addEventListener('online', renderEnvironment);
window.addEventListener('focus', renderEnvironment);
window.addEventListener('pagehide', () => { environmentGeneration++; environmentController?.abort(); environmentController = null; clearTimeout(environmentExpiry); });
window.addEventListener('pageshow', renderEnvironment);
let toolsPromise, toolsApi, agentGeneration = 0, agentTrigger, agentToolsActive = false, pendingAgentPreset;
function loadTools() {
  toolsPromise ??= import('./workspace-tools.js').then(module => module.mountWorkspaceTools({ checkEnvironment, sourceRevision })).then(api => { toolsApi = api; return api; }).catch(error => { toolsPromise = null; throw error; });
  return toolsPromise;
}
function agentContext() {
  const view = location.hash.slice(1).split('?')[0], projectId = new URLSearchParams(location.hash.split('?')[1] || '').get('project');
  if (view === 'admin-runtime') return { name: 'commerce.workspace.environment.read', input: {}, label: 'Environment · Shared local runtime' };
  if (view === 'admin-project') {
    const project = projectId === null ? groupProjects(drafts)[0] : groupProjects(drafts).find(item => item.id === projectId);
    if (!project) throw Error('This project is unavailable. Return to All projects or import its backup.');
    return { name: 'commerce.workspace.project.read', input: { projectId: project.id }, label: 'Project · ' + project.name };
  }
  return { name: 'commerce.workspace.projects.list', input: {}, label: 'Workspace · Projects on this device' };
}
async function openAgentTools(preset, trigger = document.activeElement) {
  pendingAgentPreset = preset; agentTrigger = trigger?.isConnected ? trigger : document.activeElement;
  openCommercePanel('agent-tools', { trigger: agentTrigger, focus: false });
  syncAgentPanel();
}
async function activateAgentTools(preset) {
  const generation = ++agentGeneration; agentToolsActive = true;
  $('#workspace-agent-context').textContent = 'Native workspace capabilities';
  $('#workspace-agent-status').textContent = 'Loading tools…';
  try {
    const api = await loadTools();
    if (!agentPanelIsActive(generation)) return;
    if (!draftsLoaded) await refresh();
    const current = preset ?? agentContext(); await api.configure(current.name, current.input);
    if (!agentPanelIsActive(generation)) return;
    $('#workspace-agent-context').textContent = current.label;
    $('#workspace-agent-content-body').append($('#workspace-tools-body'));
    enhanceSelects().refresh(); $('#workspace-agent-status').textContent = ''; $('#workspace-tool').focus();
  } catch (error) { if (agentPanelIsActive(generation)) $('#workspace-agent-status').textContent = error.message; }
}
function agentPanelIsActive(generation) { return agentToolsActive && generation === agentGeneration && isCommercePanelOpen() && getCommercePanelView() === 'agent-tools' && !isPackRoute(); }
function deactivateAgentTools() {
  if (!agentToolsActive) return;
  agentToolsActive = false; agentGeneration++; toolsApi?.deactivate(); $('#workspace-tools-home').append($('#workspace-tools-body'));
}
function syncAgentPanel() {
  if (isCommercePanelOpen() && getCommercePanelView() === 'agent-tools' && !isPackRoute()) {
    const preset = pendingAgentPreset; pendingAgentPreset = undefined;
    if (!agentToolsActive || preset) void activateAgentTools(preset);
  } else deactivateAgentTools();
}
document.addEventListener('commerce:panel-state', syncAgentPanel);
document.addEventListener('commerce:panel-context', event => {
  const pack = event.detail?.pack === true;
  agentPanelContent.hidden = pack; packAgentPanel.hidden = !pack; if (pack) deactivateAgentTools();
});
window.addEventListener('pagehide', deactivateAgentTools);
void Promise.all([refresh(), route()]).catch(message);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => { const status = $('#offline-ready'); if (!status.dataset.housingOfflineState) status.textContent = 'Offline access is ready. Core workspace is cached; open Housing to prepare its offline files.'; })
    .catch(() => { $('#offline-ready').textContent = 'Offline page loading is unavailable in this browser. Saved drafts still stay on this device.'; });
} else $('#offline-ready').textContent = 'This browser needs a connection to open the page. Your saved drafts stay on this device.'; });
