import { bindDropdownPopup, bindRefusal, MENU_CLASS_NAME, createMenuOption, createMenuIndicator } from './dropdown-menu.js';
const mounted = new WeakMap();
const enhancedRoots = new WeakMap();
/** A native form value remains authoritative; only its visible popup is replaced. */
export function enhanceSelect(select) {
    const prior = mounted.get(select);
    if (prior)
        return prior;
    if (select.multiple || select.size > 1)
        throw new Error('Shared dropdown enhancement requires a single-choice select, not a listbox');
    const button = document.createElement('button'), label = document.createElement('span'), chevron = createMenuIndicator('chevron', 'Show choices');
    const id = `agentic-select-${crypto.randomUUID()}`;
    const wasHidden = select.hidden, tabIndex = select.tabIndex, hadFocus = document.activeElement === select;
    const ariaLabel = select.getAttribute('aria-label'), ariaLabelledBy = select.getAttribute('aria-labelledby'), ariaHidden = select.getAttribute('aria-hidden');
    const labels = [...(select.labels || [])], labelTargets = labels.map(item => item.htmlFor);
    let menu = null, release;
    button.type = 'button';
    button.id = `${id}-trigger`;
    button.className = `${select.className} agentic-form-control agentic-select-trigger`;
    button.dataset.agenticSelectFor = select.id;
    button.dataset.agenticSelect = 'true';
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    label.className = 'agentic-menu-label';
    button.append(label, chevron);
    const nativeFocus = select.focus, proxyFocus = button.focus.bind(button);
    select.focus = proxyFocus;
    select.after(button);
    select.classList.add('agentic-select-source');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.removeAttribute('aria-label');
    select.removeAttribute('aria-labelledby');
    labels.forEach(item => { item.htmlFor = button.id; });
    const fieldLabel = () => ariaLabel || labels.map(item => {
        const copy = item.cloneNode(true);
        copy.querySelectorAll('select, button, input, textarea, menu, svg').forEach(child => child.remove());
        return copy.textContent;
    }).join(' ').trim() || select.title || 'Choose value';
    const close = (restoreFocus = false) => {
        release?.();
        release = undefined;
        menu?.remove();
        menu = null;
        button.setAttribute('aria-expanded', 'false');
        button.removeAttribute('aria-controls');
        if (restoreFocus && button.isConnected)
            button.focus({ preventScroll: true });
    };
    const refresh = () => {
        const text = select.selectedOptions[0]?.label || 'Choose…';
        if (label.textContent !== text)
            label.textContent = text;
        if (button.disabled !== select.disabled)
            button.disabled = select.disabled;
        const hidden = select.hidden || Boolean(select.closest('[hidden]'));
        if (button.hidden !== hidden)
            button.hidden = hidden;
        button.setAttribute('aria-label', fieldLabel());
        button.dataset.value = select.value;
        // The select owns its error state. The trigger shows it, and drops it when the select does.
        for (const name of ['aria-describedby', 'aria-invalid']) {
            const value = select.getAttribute(name);
            if (value)
                button.setAttribute(name, value);
            else
                button.removeAttribute(name);
        }
        if (menu && (button.matches(':disabled') || button.hidden))
            close();
    };
    const open = () => {
        refresh();
        if (button.matches(':disabled') || button.hidden)
            return;
        if (menu) {
            close();
            return;
        }
        menu = document.createElement('menu');
        menu.id = `${id}-menu`;
        menu.className = `${MENU_CLASS_NAME} agentic-menu-popup`;
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', fieldLabel());
        let group = null;
        for (const option of select.options) {
            if (option.hidden)
                continue;
            const parent = option.parentElement, groupName = parent?.tagName === 'OPTGROUP' ? parent.label : null;
            if (groupName && groupName !== group) {
                const heading = document.createElement('li');
                heading.setAttribute('role', 'separator');
                heading.setAttribute('aria-label', groupName);
                heading.textContent = groupName;
                menu.append(heading);
            }
            group = groupName;
            const { element: row, button: item } = createMenuOption({ label: option.label, role: 'menuitemradio',
                selected: option.selected, disabled: option.disabled || parent?.tagName === 'OPTGROUP' && parent.disabled });
            item.value = option.value;
            menu.append(row);
            item.addEventListener('click', event => {
                if (event.defaultPrevented || item.disabled)
                    return;
                const changed = select.value !== option.value;
                select.value = option.value;
                close(true);
                select.removeAttribute('aria-invalid');
                refresh();
                if (changed) {
                    select.dispatchEvent(new Event('input', { bubbles: true }));
                    select.dispatchEvent(new Event('change', { bubbles: true }));
                }
            });
        }
        (select.closest('dialog, [popover]') || document.body).append(menu);
        button.setAttribute('aria-expanded', 'true');
        button.setAttribute('aria-controls', menu.id);
        release = bindDropdownPopup(button, menu, close);
    };
    const keys = (event) => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            open();
        }
    };
    const releaseRefusal = bindRefusal(select, () => { select.setAttribute('aria-invalid', 'true'); refresh(); });
    const focus = () => button.focus();
    // The form sets its first values only after this event ends.
    const reset = () => setTimeout(() => { close(); select.removeAttribute('aria-invalid'); refresh(); });
    const state = new MutationObserver(refresh);
    state.observe(select, { attributeFilter: ['aria-describedby', 'aria-invalid'] });
    button.addEventListener('click', open);
    button.addEventListener('keydown', keys);
    select.addEventListener('change', refresh);
    select.addEventListener('focus', focus);
    select.form?.addEventListener('reset', reset);
    const handle = { refresh, destroy() {
            close();
            if (select.focus === proxyFocus)
                select.focus = nativeFocus;
            button.remove();
            select.classList.remove('agentic-select-source');
            select.hidden = wasHidden;
            select.tabIndex = tabIndex;
            for (const [key, prior] of [['aria-label', ariaLabel], ['aria-labelledby', ariaLabelledBy], ['aria-hidden', ariaHidden]]) {
                if (prior === null)
                    select.removeAttribute(key);
                else
                    select.setAttribute(key, prior);
            }
            labels.forEach((item, index) => { if (item.htmlFor === button.id)
                item.htmlFor = labelTargets[index]; });
            state.disconnect();
            select.removeEventListener('change', refresh);
            releaseRefusal();
            select.removeEventListener('focus', focus);
            select.form?.removeEventListener('reset', reset);
            mounted.delete(select);
        } };
    mounted.set(select, handle);
    refresh();
    if (hadFocus && !button.disabled && !button.hidden)
        button.focus({ preventScroll: true });
    return handle;
}
/** Observe dynamic form projections; owners can explicitly refresh property-only updates. */
export function enhanceSelects(root = document) {
    const existing = enhancedRoots.get(root);
    if (existing)
        return existing;
    const handles = new Map();
    let queued = false, stopped = false;
    const refresh = () => {
        queued = false;
        if (stopped)
            return;
        for (const select of root.querySelectorAll('select:not([multiple])')) {
            if (select.size > 1)
                continue;
            if (!handles.has(select))
                handles.set(select, enhanceSelect(select));
            handles.get(select).refresh();
        }
        for (const [select, handle] of handles)
            if (!root.contains(select)) {
                handle.destroy();
                handles.delete(select);
            }
    };
    const schedule = () => { if (!queued) {
        queued = true;
        queueMicrotask(refresh);
    } };
    const observer = new MutationObserver(schedule);
    observer.observe(root.nodeType === 9 ? root.documentElement : root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label', 'value', 'hidden'] });
    root.addEventListener('change', schedule, true);
    refresh();
    const handle = { refresh, destroy() { enhancedRoots.delete(root); stopped = true; observer.disconnect(); root.removeEventListener('change', schedule, true); for (const handle of handles.values())
            handle.destroy(); handles.clear(); } };
    enhancedRoots.set(root, handle);
    return handle;
}
