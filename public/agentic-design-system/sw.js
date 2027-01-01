const CACHE_NAME = "agentic-design-system-registry-r81";
// Every file the page loads, once. scripts/single-owner.test.mjs compares this list with the page's real imports.
const CORE_FILES = [
  "./", "./favicon.svg", "./THIRD-PARTY-NOTICES.txt",
  "./usage-notes.js", "./usage-notes.css", "./theme.js", "./app.js", "./registry-query.js", "./registry-previews.js", "./component-catalog.js", "./token-catalog.js",
  "./catalog.json", "./icons.json",
  "./tokens/base-profile.json", "./tokens/commerce-profile.json", "./tokens/graph-profile.json", "./tokens/shared-ui-profile.json",
  "./vendor/commerce-theme.css", "./vendor/graph-profile.css", "./vendor/shared-ui-profile.css",
  "./registry.css", "./graph-theme.css", "./toolbar.css", "./floating-panel.css", "./panel-section.css", "./collection-layout.css",
  "./skills-commands.css", "./hover.css", "./source-explorer.css", "./rich-text.css", "./viewer-surface.css", "./dialog-shell.css",
  "./action.css", "./field.css", "./feedback.css",
  "./popover-surface.css", "./calendar.css", "./transit-control.css", "./dashboard-range.css", "./map-panel.css", "./inline-chip.css", "./widget-card.css", "./command-ribbon.css", "./worksheet.css", "./document-review.css", "./slide-deck.css",
  "./action.js", "./field.js", "./feedback.js", "./toolbar-icons.js", "./floating-panel.js", "./panel-section.js", "./collection-layout.js", "./skills-commands.js",
  "./hover.js", "./hover-text.js", "./key-type-value.js", "./dropdown-menu.js", "./native-select.js", "./inline-editor.js",
  "./source-explorer.js", "./bottom-sheet.js", "./map-panel.js", "./markdown.js", "./color.js", "./viewer-surface.js",
  "./calendar.mjs", "./transit-control.mjs", "./dashboard-range.mjs", "./dashboard.mjs", "./widget-card.js",
  "./dialog.js", "./dialog-shell.js", "./command-menu.js", "./command-ribbon.js", "./zoom-control.js", "./worksheet.js", "./document-review.js", "./slide-deck.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    await cache.addAll(CORE_FILES);
    await self.skipWaiting();
  }));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("agentic-design-system-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const path = new URL(request.url).pathname;
  const isCacheable = CORE_FILES.some((file) => new URL(file, self.registration.scope).pathname === path);
  if (!isCacheable) return;

  event.respondWith(
    fetch(request).then((response) => {
      if (!response.ok) return response;
      return caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()).then(() => response));
    }).catch(async () => {
      const cached = await caches.match(request);
      const index = new URL("./", self.registration.scope).href;
      return cached || caches.match(index);
    }),
  );
});
