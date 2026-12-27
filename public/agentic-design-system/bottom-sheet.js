import { isDismissEscape } from './floating-panel.js';

const POSITIONS = ['collapsed', 'half', 'full'];
const DRAG_THRESHOLD_PX = 6;
const SWIPE_STEP_PX = 48;

/**
 * Three-position phone bottom sheet. The host owns the content; this controller owns the handle,
 * pointer-drag snapping, keyboard steps, Escape, focus return and the data-agentic-sheet-position
 * attribute that site/floating-panel.css turns into geometry. Not a mountFloatingPanel variant:
 * that shell is a tabbed dialog with a boolean minimized state, while a sheet has three ordered positions and no tabs.
 */
export function mountBottomSheet(dock, { label, opener, position = 'collapsed', onChange, returnFocus } = {}) {
  const doc = dock.ownerDocument;
  if (!label || !POSITIONS.includes(position) || onChange !== undefined && typeof onChange !== 'function' ||
      returnFocus !== undefined && typeof returnFocus !== 'function') throw new TypeError('Invalid BottomSheet binding');
  let current = position, origin = opener, drag = null, suppressClick = false;
  const handle = doc.createElement('button');
  handle.type = 'button';
  handle.className = 'agentic-sheet-handle';
  handle.setAttribute('aria-label', label);
  handle.dataset.agenticSheetHandle = 'true';
  dock.prepend(handle);
  dock.classList.add('agentic-panel-bottom-dock');

  function render() {
    dock.dataset.agenticSheetPosition = current;
    const expanded = String(current !== 'collapsed');
    handle.setAttribute('aria-expanded', expanded);
    opener?.setAttribute('aria-expanded', expanded);
  }
  function setPosition(next) {
    if (!POSITIONS.includes(next)) throw new RangeError('Unknown BottomSheet position');
    if (next === current) return current;
    // Without an explicit opener, the control focused when the sheet leaves collapsed gets focus back.
    if (!opener && current === 'collapsed' && doc.activeElement && !dock.contains(doc.activeElement)) origin = doc.activeElement;
    current = next;
    render();
    onChange?.(current);
    return current;
  }
  const step = delta => setPosition(POSITIONS[Math.min(POSITIONS.length - 1, Math.max(0, POSITIONS.indexOf(current) + delta))]);
  function clearDrag() {
    if (!drag) return;
    try { handle.releasePointerCapture?.(drag.id); } catch {}
    drag = null;
    delete dock.dataset.agenticSheetDragging;
    dock.style?.removeProperty?.('--agentic-sheet-drag-size');
  }
  function escape(event) {
    if (!isDismissEscape(event, dock) || current === 'collapsed') return;
    event.preventDefault();
    event.stopPropagation();
    step(-1);
    (returnFocus ? returnFocus() : origin?.focus?.());
  }

  handle.addEventListener('pointerdown', event => {
    if ((event.button && event.button !== 0) || !dock.dataset.agenticSheetPosition) return;
    suppressClick = false;
    const view = doc.defaultView;
    const viewHeight = view?.innerHeight || 640;
    const handleHeight = Math.max(44, handle.getBoundingClientRect?.().height || 48);
    const dockRect = dock.getBoundingClientRect?.();
    const startHeight = dockRect?.height || handleHeight;
    const styles = view?.getComputedStyle?.(dock);
    const parsedTop = Number.parseFloat(styles?.scrollMarginTop ?? '') ||
      Number.parseFloat(styles?.getPropertyValue?.('--agentic-floating-panel-block-start-offset') ?? '');
    const topInset = Number.isFinite(parsedTop) && parsedTop > 0 ? parsedTop : 12;
    const bottomInset = dockRect ? Math.max(0, viewHeight - dockRect.bottom) : 12;
    const collapsed = current === 'collapsed' && startHeight > 0 ? Math.min(handleHeight, startHeight) : handleHeight;
    const half = Math.max(collapsed + SWIPE_STEP_PX, Math.round(viewHeight * 0.45));
    const full = Math.max(half + SWIPE_STEP_PX, Math.round(viewHeight - topInset - bottomInset), current === 'full' ? startHeight : 0);
    drag = { id: event.pointerId, startY: event.clientY, startHeight, moved: false, stops: { collapsed, half, full } };
    try { handle.setPointerCapture?.(event.pointerId); } catch {}
  });
  handle.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const delta = drag.startY - event.clientY;
    if (!drag.moved && Math.abs(delta) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    const size = Math.min(drag.stops.full, Math.max(drag.stops.collapsed, drag.startHeight + delta));
    dock.dataset.agenticSheetDragging = 'true';
    dock.style?.setProperty?.('--agentic-sheet-drag-size', `${Math.round(size)}px`);
  });
  handle.addEventListener('pointerup', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { startY, startHeight, moved, stops } = drag;
    clearDrag();
    if (!moved) return;
    suppressClick = true;
    doc.defaultView?.setTimeout?.(() => { suppressClick = false; }, 0);
    const delta = startY - event.clientY;
    const endHeight = Math.min(stops.full, Math.max(stops.collapsed, startHeight + delta));
    let nearest = POSITIONS[0];
    for (const candidate of POSITIONS) {
      if (Math.abs(stops[candidate] - endHeight) < Math.abs(stops[nearest] - endHeight)) nearest = candidate;
    }
    if (nearest === current && Math.abs(delta) >= SWIPE_STEP_PX) {
      step(delta > 0 ? 1 : -1);
      return;
    }
    setPosition(nearest);
  });
  handle.addEventListener('pointercancel', event => {
    if (drag && event.pointerId === drag.id) clearDrag();
  });
  handle.addEventListener('click', event => {
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      return;
    }
    setPosition(current === 'full' ? 'collapsed' : POSITIONS[POSITIONS.indexOf(current) + 1]);
  });
  handle.addEventListener('keydown', event => {
    suppressClick = false;
    if (event.isComposing || event.defaultPrevented) return;
    const next = { ArrowUp: () => step(1), ArrowDown: () => step(-1), Home: () => setPosition('collapsed'), End: () => setPosition('full') }[event.key];
    if (!next) return;
    event.preventDefault();
    next();
  });
  dock.addEventListener('keydown', escape);
  if (opener) {
    opener.setAttribute('aria-expanded', 'false');
    opener.addEventListener('click', () => setPosition(current === 'collapsed' ? 'half' : 'collapsed'));
    opener.addEventListener('keydown', escape);
  }
  render();
  return { setPosition, step, handle, get position() { return current; } };
}
