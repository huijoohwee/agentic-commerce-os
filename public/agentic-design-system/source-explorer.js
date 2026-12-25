import { createDesignIcon } from './toolbar-icons.js';
import { createDisclosureChevron } from './panel-section.js';
import { menuOptionClassName } from './dropdown-menu.js';

export const SOURCE_FOLDER_ROOT_PATH = '';

export function normalizeSourceFolderPath(value) {
    return String(value || '').trim().replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
}

export function resolveSourceParentFolderPath(path) {
    return normalizeSourceFolderPath(path).split('/').slice(0, -1).join('/');
}

export function expandSourceFolderAncestors({ expandedPaths, selectedFolderPath }) {
    const paths = new Set(expandedPaths).add('');
    let parent = '';
    for (const part of normalizeSourceFolderPath(selectedFolderPath).split('/').filter(Boolean)) {
        parent = parent ? parent + '/' + part : part;
        paths.add(parent);
    }
    return paths;
}

export function toggleSourceFolderPath(expandedPaths, path) {
    const result = new Set(expandedPaths);
    const key = normalizeSourceFolderPath(path);
    if (!result.delete(key)) result.add(key);
    return result.add('');
}

export function listPersistedSourceFolderPaths(paths) {
    return [...new Set(Array.from(paths, normalizeSourceFolderPath).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function buildSourceFileTree(items) {
    const root = { kind: 'folder', key: '', path: '', label: '', depth: 0, children: [] };
    const folders = new Map([['', root]]);
    for (const item of items || []) {
        const path = String(item?.name || '').trim().replaceAll('\\', '/').replace(/\/+$/g, '');
        const parts = path.split('/').filter(Boolean);
        if (!parts.length) continue;
        const label = parts.pop().trim() || path;
        let parent = root;
        for (const part of parts.map(name => name.trim()).filter(Boolean)) {
            const key = parent.path ? parent.path + '/' + part : part;
            if (!folders.has(key)) {
                const folder = { kind: 'folder', key: 'folder:' + key, path: key, label: part, depth: parent.depth + 1, children: [] };
                parent.children.push(folder);
                folders.set(key, folder);
            }
            parent = folders.get(key);
        }
        parent.children.push({ kind: 'file', key: 'file:' + (item.id || path), fileId: String(item.id || ''),
            label, path, depth: parts.length + 1, active: Boolean(item.active), versionCount: Math.max(0, Math.floor(Number(item.versionCount || 0))) });
    }
    return { root };
}

export function flattenVisibleSourceFileTree({ root, expandedPaths }) {
    const visible = [];
    const pending = [...(root.children || [])].reverse();
    while (pending.length) {
        const { children, ...node } = pending.pop();
        visible.push({ ...node, hasChildren: Boolean(children?.length) });
        if (children && expandedPaths.has(node.path)) pending.push(...[...children].reverse());
    }
    return visible;
}

const explorerState = new WeakMap();

// Native tree for model pages and source files. Products supply items and activation.
export function mountSourceExplorer(host, { items, label = 'Source files', selectedId, onOpen }) {
    const document = host.ownerDocument;
    let root = buildSourceFileTree(items).root;
    const prior = explorerState.get(host);
    const active = items.find(item => item.id === selectedId);
    let expandedPaths = expandSourceFolderAncestors({
        expandedPaths: prior?.expandedPaths || new Set(['']), selectedFolderPath: resolveSourceParentFolderPath(active?.name || '')
    });
    const tree = document.createElement('div');
    tree.className = 'agentic-source-explorer agentic-tree';
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-label', label);
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Filter pages and files';
    search.setAttribute('aria-label', search.placeholder);
    search.value = prior?.query || '';
    host.replaceChildren(search, tree);
    let hoveredKey = null;
    let focusedKey = null;
    let wrappers = [];
    let indexByKey = new Map();
    function updateGuideVisibility() {
        const activeKey = hoveredKey || focusedKey;
        for (const wrapper of wrappers) {
            const segments = new Map(treeGuideSegments(indexByKey, wrapper.dataset.treeKey, activeKey, selectedId ? 'file:' + selectedId : null).map(segment => [segment.key, segment]));
            for (const guide of wrapper.querySelectorAll('.agentic-tree-guide')) {
                const segment = segments.get(guide.dataset.ancestor);
                guide.hidden = !segment;
                if (!segment) continue;
                guide.dataset.shape = segment.shape;
                for (const line of guide.querySelectorAll('.agentic-tree-guide-line')) {
                    const shape = line.dataset.state === 'selected' ? segment.selectedShape : segment.hoverShape;
                    if (shape) line.dataset.shape = shape;
                    else delete line.dataset.shape;
                    line.hidden = !shape;
                }
                if (segment.first) guide.dataset.first = 'true';
                else delete guide.dataset.first;
            }
        }
    }
    function filter() {
        const query = search.value.trim().toLocaleLowerCase();
        const matches = query ? items.filter(item => item.name.toLocaleLowerCase().includes(query)) : items;
        root = buildSourceFileTree(matches).root;
        if (query) for (const item of matches) {
            expandedPaths = expandSourceFolderAncestors({ expandedPaths, selectedFolderPath: resolveSourceParentFolderPath(item.name) });
        }
        render();
    }
    search.oninput = filter;
    let focusKey = active ? 'file:' + active.id : null;
    function render(moveFocus = false) {
        // Replacing rows also removes the elements that owned hover and focus.
        hoveredKey = null;
        focusedKey = null;
        explorerState.set(host, { expandedPaths, query: search.value });
        const nodes = flattenVisibleSourceFileTree({ root, expandedPaths });
        const visibleKeys = new Set(nodes.map(node => node.key));
        if (!visibleKeys.has(hoveredKey)) hoveredKey = null;
        if (!visibleKeys.has(focusedKey)) focusedKey = null;
        if (!nodes.some(node => node.key === focusKey)) focusKey = nodes[0]?.key || null;
        indexByKey = indexTreeRows(nodes);
        wrappers = [];
        const rows = nodes.map((node, index) => {
            const folder = node.kind === 'folder', open = expandedPaths.has(node.path);
            const row = document.createElement('button');
            row.type = 'button';
            row.setAttribute('role', 'treeitem');
            row.setAttribute('aria-level', String(node.depth));
            const wrapper = document.createElement('div');
            wrapper.className = 'agentic-tree-row';
            wrapper.dataset.treeKey = node.key;
            wrapper.onpointerenter = () => { hoveredKey = node.key; updateGuideVisibility(); };
            wrapper.onpointerleave = () => { hoveredKey = null; updateGuideVisibility(); };
            wrapper.onfocusin = () => { focusedKey = node.key; updateGuideVisibility(); };
            wrapper.onfocusout = event => {
                if (!wrapper.contains(event.relatedTarget)) {
                    focusedKey = null;
                    updateGuideVisibility();
                }
            };
            wrapper.style.setProperty('--agentic-tree-depth', String(node.depth - 1));
            wrappers.push(wrapper);
            const slot = document.createElement(folder ? 'button' : 'span');
            slot.className = 'agentic-tree-slot' + (folder ? ' agentic-tree-disclosure' : '');
            if (folder) {
                slot.type = 'button'; slot.tabIndex = -1;
                slot.setAttribute('aria-label', (open ? 'Collapse' : 'Expand') + ' folder ' + node.label);
                slot.setAttribute('aria-expanded', String(open));
            }
            const glyph = folder ? createDisclosureChevron(document, open, 'start') : createDesignIcon(sourceTreeFileIcon(node.label), document);
            slot.append(glyph);
            row.className = 'agentic-tree-label ' + menuOptionClassName(false);
            row.textContent = node.label;
            wrapper.append(slot, row);
            if (folder) row.setAttribute('aria-expanded', String(open));
            else row.setAttribute('aria-selected', String(selectedId === node.fileId));
            row.tabIndex = focusKey === node.key || (!focusKey && !index) ? 0 : -1;
            const focusAt = i => {
                if (!nodes[i]) return;
                focusKey = nodes[i].key;
                rows.forEach((button, j) => { button.tabIndex = i === j ? 0 : -1; });
                rows[i].focus();
            };
            const toggle = () => {
                expandedPaths = toggleSourceFolderPath(expandedPaths, node.path);
                focusKey = node.key;
                render(true);
            };
            if (folder) slot.onclick = () => { focusKey = node.key; toggle(); };
            for (const ancestor of indexByKey.get(node.key).ancestors) {
                const guide = document.createElement('button');
                guide.type = 'button'; guide.tabIndex = -1; guide.className = 'agentic-tree-guide';
                guide.dataset.ancestor = ancestor.key;
                for (const state of ['hover', 'selected']) {
                    const line = document.createElement('span');
                    line.className = 'agentic-tree-guide-line';
                    line.dataset.state = state;
                    line.setAttribute('aria-hidden', 'true');
                    line.hidden = true;
                    guide.append(line);
                }
                guide.hidden = true;
                guide.style.setProperty('--agentic-tree-guide-depth', String(ancestor.depth - 1));
                guide.setAttribute('aria-label', 'Select ancestor ' + ancestor.key + ' from hierarchy guide');
                guide.onclick = () => focusAt(nodes.findIndex(item => item.key === ancestor.key));
                wrapper.prepend(guide);
            }
            row.onclick = () => {
                if (folder) return toggle();
                selectedId = node.fileId;
                updateGuideVisibility();
                focusAt(index);
                rows.forEach(button => {
                    if (button.hasAttribute('aria-selected')) button.setAttribute('aria-selected', String(button === row));
                });
                onOpen(node.fileId);
            };
            row.onkeydown = event => {
                const key = event.key;
                if (!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(key)) return;
                event.preventDefault();
                if (key === 'Home' || key === 'End') return focusAt(key === 'Home' ? 0 : nodes.length - 1);
                if (key === 'ArrowDown' || key === 'ArrowUp') return focusAt(index + (key === 'ArrowDown' ? 1 : -1));
                if (folder && ((key === 'ArrowLeft') === open)) return toggle();
                if (key === 'ArrowRight') { if (folder && open) focusAt(index + 1); return; }
                focusAt(nodes.findIndex(n => n.kind === 'folder' && n.path === resolveSourceParentFolderPath(node.path)));
            };
            return row;
        });
        tree.replaceChildren(...wrappers);
        updateGuideVisibility();
        if (moveFocus) rows.find(button => button.tabIndex === 0)?.focus();
    }
    filter();
}

/** Two signed extents on the same scale, with a common zero at the midpoint. */
export function createVarianceBar(document, low, high, scale, label) {
    if (![low, high, scale].every(Number.isFinite) || scale <= 0 || Math.max(Math.abs(low), Math.abs(high)) > scale)
        throw new RangeError('Invalid variance bar domain');
    const chart = document.createElement('span');
    chart.className = 'agentic-variance-bar';
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', label);
    for (const extent of [Math.max(0, -low, -high), Math.max(0, low, high)]) {
        const bar = document.createElement('progress');
        bar.max = scale;
        bar.value = extent;
        bar.setAttribute('aria-hidden', 'true');
        chart.append(bar);
    }
    return chart;
}

/** Index visible preorder rows. A guide ends at the last visible descendant. */
export function indexTreeRows(rows) {
    const index = new Map(), ancestors = [], entries = [];
    for (const [order, row] of rows.entries()) {
        while (ancestors.length && ancestors.at(-1).depth >= row.depth) ancestors.pop().end = order - 1;
        const entry = { key: row.key, depth: row.depth, start: order, end: rows.length - 1, ancestors: [...ancestors], last: true };
        index.set(row.key, entry);
        entries.push(entry);
        ancestors.push(entry);
    }
    for (const entry of entries) {
        const next = entries[entry.end + 1];
        entry.last = !next || next.depth !== entry.depth || next.ancestors.at(-1)?.key !== entry.ancestors.at(-1)?.key;
    }
    return index;
}

/** Connect selected and preview rows to their ancestors through intervening visible rows. */
export function treeGuideSegments(index, key, activeKey, selectedKey = null) {
    const row = index.get(key);
    if (!row) return [];
    const segmentFor = targetKey => {
        const target = index.get(targetKey);
        if (!target) return null;
        const path = [...target.ancestors, target];
        for (let i = 0; i < path.length - 1; i++) {
            const parent = path[i], child = path[i + 1];
            if (row.ancestors.includes(parent) && row.start <= child.start) {
                return { key: parent.key, depth: parent.depth, shape: row === child ? 'l' : 'i',
                    first: row.start === parent.start + 1 };
            }
        }
        return null;
    };
    const selected = segmentFor(selectedKey);
    const hover = activeKey !== selectedKey ? segmentFor(activeKey) : null;
    const segments = new Map();
    if (hover) segments.set(hover.key, { ...hover, hoverShape: hover.shape });
    if (selected) {
        const shared = segments.get(selected.key);
        segments.set(selected.key, { ...shared, ...selected, selectedShape: selected.shape });
    }
    return [...segments.values()];
}

export function sourceTreeFileIcon(name) {
    const extension = String(name).split('.').at(-1)?.toLowerCase();
    if (['json', 'jsonld'].includes(extension)) return 'FileJson2';
    if (['js', 'jsx', 'ts', 'tsx', 'py', 'html', 'xml', 'sh'].includes(extension)) return 'FileCode2';
    if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif'].includes(extension)) return 'FileImage';
    return 'FileText';
}
