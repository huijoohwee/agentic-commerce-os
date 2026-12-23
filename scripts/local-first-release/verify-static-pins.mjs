import fs from 'node:fs'
import path from 'node:path'

export function readDesignSystemStaticRelease() {
  const release = JSON.parse(fs.readFileSync('config/design-system-static-release.json', 'utf8'))
  if (release.schema !== 'agentic-commerce-design-system-static-release/v1'
    || release.source?.repository !== 'github.com/huijoohwee/agentic-design-system'
    || !/^[a-f0-9]{40}$/.test(release.source?.revision ?? '') || !Array.isArray(release.files)
    || !release.profilePins?.sharedUi) {
    throw Error('Design System static release provenance invalid')
  }
  const files = new Map(release.files.map(file => [file.path, file]))
  if (files.size !== release.files.length) throw Error('Design System static release has duplicate paths')
  return { owner: release.source.repository, revision: release.source.revision, profilePins: release.profilePins, files,
    localControls: release.localControls }
}

export function readSharedUiIconPin() {
  const pin = JSON.parse(fs.readFileSync('config/shared-ui-profile.pin.json', 'utf8'))
  const profile = pin.profile
  if (pin.schema !== 'agentic-design-system/consumer-pin/v1' || profile?.id !== 'shared-ui'
    || profile.owner !== 'github.com/huijoohwee/agentic-design-system'
    || !/^[a-f0-9]{40}$/.test(profile.sourceRevision ?? '') || !/^[a-f0-9]{40}$/.test(profile.registryRevision ?? '')
    || profile.sourcePath !== 'site/tokens/shared-ui-profile.json'
    || !/^sha256:[a-f0-9]{64}$/.test(profile.sourceSha256 ?? '')
    || profile.projectionPath !== 'site/vendor/shared-ui-profile.css'
    || !/^sha256:[a-f0-9]{64}$/.test(profile.projectionSha256 ?? '')) {
    throw Error('Design System shared UI profile pin invalid')
  }
  return Object.freeze({ owner: profile.owner, sourceRevision: profile.sourceRevision, registryRevision: profile.registryRevision,
    profileSha256: profile.sourceSha256.slice(7), projectionSha256: profile.projectionSha256.slice(7) })
}

export function verifySharedThemeOwnerWith({ files, readAsset, digest }) {
  const directory = 'public/local-first'
  const themeBytes = fs.readFileSync(path.join(directory, 'commerce-theme.css'))
  const theme = themeBytes.toString('utf8')
  const provenance = theme.match(/^\/\* Generated from agentic-design-system ([a-f0-9]{40}); profile sha256 ([a-f0-9]{64})\. Do not edit\. \*\//u)
  const release = readDesignSystemStaticRelease()
  const localControls = ['calendar.mjs', 'calendar.css', 'popover-surface.css', 'map-panel.css', 'graph-theme.css']
  if (release.localControls?.length !== localControls.length || localControls.some((file, index) =>
    release.localControls[index].path !== file ||
    release.localControls[index].sha256 !== digest(fs.readFileSync(path.join(directory, file))))) {
    throw Error('Commerce local controls differ from the exact Design System release')
  }
  const catalogBytes = fs.readFileSync('public/agentic-design-system/catalog.json')
  if (digest(catalogBytes) !== release.files.get('catalog.json')?.sha256)
    throw Error('Commerce theme catalog differs from its pinned Design System release')
  const profile = JSON.parse(catalogBytes).registry.profiles.find(item => item.id === 'commerce')
  if (!profile || profile.owner !== release.owner || profile.source !== './tokens/commerce-profile.json'
    || profile.projection?.path !== './vendor/commerce-theme.css' || provenance?.[1] !== profile.revision
    || 'sha256:' + provenance?.[2] !== profile.digest || profile.digest !== 'sha256:' + release.files.get('tokens/commerce-profile.json')?.sha256
    || profile.projection.digest !== 'sha256:' + digest(themeBytes) || digest(themeBytes) !== release.files.get('vendor/commerce-theme.css')?.sha256)
    throw Error('Commerce theme projection differs from its pinned design-system profile')
  if (/@import\b|url\(\s*["']?(?:https?:|\/\/)/i.test(theme))
    throw Error('Commerce theme projection must stay self-contained and offline')
  const tokenNames = [...theme.matchAll(/(?:^|[;{])\s*(--commerce-[\w-]+)\s*:/g)].map(match => match[1])
  if (!theme.includes(':root {') || !tokenNames.length || new Set(tokenNames).size !== tokenNames.length)
    throw Error('Commerce theme tokens must have one generated owner and one definition each')
  const shell = fs.readFileSync(path.join(directory, 'workspace-shell.css'), 'utf8')
  if (/(?:^|[;{])\s*--commerce-[\w-]+\s*:/i.test(shell))
    throw Error('Shared shell layout must not redefine Commerce theme tokens')
  const stylesheets = fs.readdirSync(directory).filter(name => name.endsWith('.css'))
  const declaredTokens = new Set(tokenNames)
  const oldNames = '(?:ink|muted|line|control|paper|green|surface|accent|soft|focus|mono|radius-control|radius-panel|space-[\\w-]+)'
  if (new RegExp(`--${oldNames}(?![\\w-])`).test(theme) || new RegExp(`--${oldNames}(?![\\w-])`).test(shell))
    throw Error('Legacy Commerce theme tokens remain in the shared owner')
  const unresolvedTokens = new Set()
  for (const file of stylesheets) {
    const css = fs.readFileSync(path.join(directory, file), 'utf8')
    if (file !== 'commerce-theme.css' && /--commerce-[\w-]+\s*:/i.test(css)) {
      throw Error(`Shared Commerce theme override found in ${file}`)
    }
    for (const [, name] of css.matchAll(/var\(\s*(--commerce-[\w-]+)/g)) {
      if (!declaredTokens.has(name)) unresolvedTokens.add(name)
    }
  }
  for (const file of files.filter(name => !name.endsWith('.css'))) {
    const source = readAsset(file).toString('utf8')
    if (/(?:^|[;{])\s*--commerce-[\w-]+\s*:/i.test(source)) throw Error(`Non-CSS Commerce theme override found in ${file}`)
  }
  if (unresolvedTokens.size) throw Error(`Unresolved Commerce theme tokens: ${[...unresolvedTokens].join(', ')}`)
  for (const file of ['style.css', 'sme-business-pack.css', 'workspace-pack.css']) {
    const css = fs.readFileSync(path.join(directory, file), 'utf8')
    if (new RegExp(`--${oldNames}(?![\\w-])`).test(css)) throw Error(`Legacy generic theme alias found in ${file}`)
  }
  const html = fs.readFileSync(path.join(directory, 'index.html'), 'utf8')
  const themeImports = html.match(/<link\b[^>]*href=["'][^"']*commerce-theme\.css(?:\?[^"']*)?["'][^>]*>/gi) || []
  const shellImports = html.match(/<link\b[^>]*href=["'][^"']*workspace-shell\.css(?:\?[^"']*)?["'][^>]*>/gi) || []
  if (themeImports.length !== 1 || shellImports.length !== 1 || html.indexOf(themeImports[0]) > html.indexOf(shellImports[0]))
    throw Error('Commerce routes must load one generated theme and one shared shell')
  const legacyPalette = ['#315ff5', '#202a39', '#cbd8ef', '#eaf0ff', '#8391a8', '#7788a4', '#526581', '#43536d',
    '#b6c8eb', '#f5f8ff', '#f8faff', '#f7f9fd', '#f9fbff', '#fbfcff', '#f4f7fd', '#edf3ff', '#eef3ff', '#f0f4ff', '#9999a1', '#fff']
  for (const file of ['index.html', 'style.css', 'workspace-shell.css', 'sme-business-pack.css']) {
    const source = fs.readFileSync(path.join(directory, file), 'utf8')
    const stale = legacyPalette.find(color => new RegExp(`${color}(?![a-f0-9])`, 'i').test(source))
    if (stale) throw Error(`Shared Commerce palette literal remains in ${file}: ${stale}`)
  }
  const illustrationPalette = new Set(['#eaf0f9', '#edf1f8', '#e8eef8', '#dce7fb', '#d7e2f5', '#e3ebfa', '#526587', '#7183a3', '#34445f', '#eaf0fb', '#00000004'])
  for (const file of ['style.css', 'sme-business-pack.css', 'housing-comparison.css', 'workspace-shell.css']) {
    const source = fs.readFileSync(path.join(directory, file), 'utf8')
    if (/var\(\s*--commerce-[^)]+\)[a-f0-9]{2,8}/i.test(source)) throw Error(`Malformed Commerce color token in ${file}`)
    const unowned = [...source.matchAll(/#[a-f0-9]{3,8}\b/gi)].map(match => match[0].toLowerCase()).find(color => !illustrationPalette.has(color))
    if (unowned) throw Error(`Unowned Commerce color literal remains in ${file}: ${unowned}`)
  }
  const canvas = theme.match(/--commerce-canvas\s*:\s*(#[a-f0-9]{6})\s*;/i)?.[1]?.toLowerCase()
  const browserTheme = html.match(/<meta\b[^>]*name=["']theme-color["'][^>]*content=["'](#[a-f0-9]{6})["'][^>]*>/i)?.[1]?.toLowerCase()
  if (!canvas || browserTheme !== canvas) throw Error('Browser theme color must match the shared Commerce canvas token')
  if (/(?:^|[;{])\s*--commerce-[\w-]+\s*:/i.test(html)) throw Error('Inline Commerce theme overrides are not allowed')
  const symbols = [...html.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map(match => match[1])
  if (new Set(symbols).size !== symbols.length) throw Error('Commerce icon symbol IDs must be unique')
  for (const symbol of ['icon-search']) {
    if (symbols.filter(id => id === symbol).length !== 1) throw Error(`Shared Commerce icon missing or duplicated: ${symbol}`)
  }
  const navigationTemplates = [...html.matchAll(/<template\s+id="(shop|vendor|admin|sme|housing)-navigation-content">([\s\S]*?)<\/template>/g)]
  if (navigationTemplates.length !== 5) throw Error('Each commerce role must use the shared navigation icon template contract')
  for (const [, role, source] of navigationTemplates) {
    const refs = [...source.matchAll(/<use\b[^>]*href=["']#(icon-[\w-]+)["']/g)].map(match => match[1])
    if (!refs.length || refs.some(ref => !symbols.includes(ref)) || /<(?:path|circle|rect|line|polyline|polygon)\b/.test(source))
      throw Error(`Commerce ${role} navigation must reference shared icon symbols without duplicate path art`)
  }
  const navigation = fs.readFileSync(path.join(directory, 'workspace-navigation.js'), 'utf8')
  if (!navigation.includes("createIcon('icon-search')")
    || /<(?:path|circle|rect)\b/.test(navigation)
    || !navigation.includes('export function assertSharedWorkspaceShell()')
    || !navigation.includes("document.querySelectorAll('.topbar').length !== 1")
    || !navigation.includes("document.querySelectorAll('.console-sidebar').length !== 1")
    || !navigation.includes("document.querySelectorAll('.workspace-footer').length !== 1")) {
    throw Error('Shared shell components and icons must keep one fail-loud source')
  }
  return { owner: 'commerce-theme.css', tokenCount: tokenNames.length, iconCount: symbols.length }
}

export function verifySharedUiIconProfileWith({ directory = 'public/local-first', files, digest }) {
  if (!files.includes('shared-ui-profile.css')) throw Error('Shared UI icon profile must be a released local-first asset')
  const designSystemFiles = readDesignSystemStaticRelease().files
  for (const file of ['icons.json', 'toolbar-icons.js', 'toolbar.css', 'key-type-value.js', 'markdown.js', 'markdown-parser.js', 'color.js', 'rich-text.css', 'viewer-surface.js', 'viewer-surface.css', 'panel-section.js', 'panel-section.css', 'hover.js', 'hover-text.js', 'hover.css']) {
    const central = designSystemFiles.get(file)
    if (!central || !files.includes(file)
      || digest(fs.readFileSync(path.join(directory, file))) !== central.sha256)
      throw Error('Commerce must consume the exact pinned Design System icon and toolbar projection: ' + file)
  }
  const sharedUiPin = readSharedUiIconPin()
  const releaseProfile = readDesignSystemStaticRelease().profilePins.sharedUi
  const centralCatalog = JSON.parse(fs.readFileSync('public/agentic-design-system/catalog.json', 'utf8'))
  const centralProfile = centralCatalog.registry?.profiles?.find(profile => profile.id === 'shared-ui')
  if (!centralProfile || releaseProfile.id !== 'shared-ui'
    || releaseProfile.owner !== sharedUiPin.owner
    || releaseProfile.sourceRevision !== sharedUiPin.sourceRevision
    || releaseProfile.registryRevision !== sharedUiPin.registryRevision
    || releaseProfile.sourceSha256 !== `sha256:${sharedUiPin.profileSha256}`
    || releaseProfile.projectionSha256 !== `sha256:${sharedUiPin.projectionSha256}`
    || centralProfile.revision !== sharedUiPin.sourceRevision
    || centralProfile.digest !== `sha256:${sharedUiPin.profileSha256}`
    || centralProfile.projection?.digest !== `sha256:${sharedUiPin.projectionSha256}`)
    throw Error('Commerce shared UI profile pin differs from the exact Design System registry source')
  const cssBytes = fs.readFileSync(path.join(directory, 'shared-ui-profile.css'))
  const css = cssBytes.toString('utf8')
  const provenance = css.match(/^\/\* Generated from agentic-design-system@([a-f0-9]{40}); profile sha256 ([a-f0-9]{64})\. Do not edit\. \*\//u)
  if (!provenance || provenance[1] !== sharedUiPin.sourceRevision
    || provenance[2] !== sharedUiPin.profileSha256 || digest(cssBytes) !== sharedUiPin.projectionSha256
    || /@import\b|url\(\s*["']?(?:https?:|\/\/)/i.test(css))
    throw Error('Shared UI icon projection differs from its pinned Design System profile or uses a network dependency')
  for (const name of ['floating-panel', 'toolbar', 'dashboard-columns']) {
    const file = name + (name === 'dashboard-columns' ? '.js' : '.css')
    const artifactPin = JSON.parse(fs.readFileSync(new URL('../../config/' + name + '.pin.json', import.meta.url), 'utf8'))
    const bytes = fs.readFileSync(path.join(directory, file))
    if (name === 'toolbar' && (!files.includes('toolbar-icons.js')
      || digest(fs.readFileSync(path.join(directory, 'toolbar-icons.js'))) !== artifactPin.iconsSha256))
      throw Error('Commerce differs from the pinned Design System icon helpers')
    if (artifactPin.owner !== sharedUiPin.owner || !/^[a-f0-9]{40}$/.test(artifactPin.revision)
      || artifactPin.path !== 'site/' + file || !files.includes(file) || digest(bytes) !== artifactPin.sha256)
      throw Error('Commerce differs from the pinned Design System shell: ' + file)
    if (name !== 'dashboard-columns' && artifactPin.revision !== readDesignSystemStaticRelease().revision)
      throw Error('Commerce panel and toolbar must use one pinned Design System revision')
  }
  const renderer = JSON.parse(fs.readFileSync('config/dashboard-renderer.pin.json', 'utf8'))
  if (renderer.owner !== sharedUiPin.owner || renderer.revision !== readDesignSystemStaticRelease().revision
    || renderer.path !== 'site/dashboard.mjs' || digest(fs.readFileSync(path.join(directory, 'dashboard.js'))) !== renderer.sha256)
    throw Error('Commerce dashboard renderer differs from its Design System pin')
  const panelShell = fs.readFileSync(path.join(directory, 'commerce-shell.css'), 'utf8')
  const imports = text => [...text.matchAll(/@import "\.\/(?:vendor\/)?([^"/]+)";/gu)].map(match => match[1])
  const owner = fs.readFileSync('public/agentic-design-system/panels.css', 'utf8')
  const assets = imports(owner)
  if (!assets.length || JSON.stringify(imports(panelShell)) !== JSON.stringify(assets))
    throw Error('Commerce must import the ordered Design System panel styles exactly once')
  for (const file of [...assets, 'floating-panel.js']) {
    const source = file === 'shared-ui-profile.css' ? 'vendor/' + file : file
    if (!fs.readFileSync(path.join(directory, file)).equals(fs.readFileSync('public/agentic-design-system/' + source)))
      throw Error('Commerce must use the exact Design System panel asset: ' + file)
  }
  if (/\.agentic-(?:base-floating-panel|floating-panel|panel-(?:main|bottom|section|tab|control|body|scroll))/.test(panelShell))
    throw Error('Commerce must not override Design System panel layout or appearance')
  const shell = fs.readFileSync(path.join(directory, 'workspace-shell.css'), 'utf8')
  const rule = shell.match(/\.workspace-shell>\.sidebar \.console-search>svg\s*\{([^}]*)\}/u)?.[1] ?? ''
  if (JSON.stringify(imports(shell)) !== JSON.stringify(['graph-theme.css', 'commerce-shell.css'])
    || !rule.includes('width: var(--agentic-icon-size-default)')
    || !rule.includes('height: var(--agentic-icon-size-default)')
    || !rule.includes('flex: 0 0 var(--agentic-icon-size-default)')
    || /(?:width|height|flex):[^;]*(?:16px|1rem)/.test(rule))
    throw Error('Commerce console search icon must use the owned default icon-size token')
  if (!fs.readFileSync(path.join(directory, 'graph-theme.css')).equals(fs.readFileSync('public/agentic-design-system/graph-theme.css'))
    || /--agentic-theme-[\w-]+\s*:/u.test(shell))
    throw Error('Commerce must import the owned Design System theme without local overrides')
  const serviceWorker = fs.readFileSync(path.join(directory, 'sw.js'), 'utf8')
  if (!/\bgraph-theme\.css\b/u.test(serviceWorker))
    throw Error('Shared theme must be cached for offline use')
  if (!/\bshared-ui-profile\.css\b/u.test(serviceWorker))
    throw Error('Shared UI icon projection must be cached for offline use')
  return sharedUiPin
}
