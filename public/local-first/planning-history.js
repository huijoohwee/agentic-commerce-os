import { createWorkbookFacade } from './facade.mjs';

const HISTORY_DEPTH = 8;
export function createPlanHistory(plan) {
  const facade = createWorkbookFacade(), states = [structuredClone(plan)]; let cursor = 0;
  return {
    record(snapshot) {
      states.splice(cursor + 1); states.push(structuredClone(snapshot));
      if (states.length > HISTORY_DEPTH + 1) { states.shift(); cursor--; }
      cursor = states.length - 1;
      facade.getActiveWorkbook().getActiveSheet().getRange('A1').setValue(cursor + 1);
    },
    refresh(snapshot) { states[cursor] = structuredClone(snapshot); },
    canUndo: () => cursor > 0,
    canRedo: () => cursor < states.length - 1,
    undo() { if (cursor <= 0) return null; facade.getActiveWorkbook().undo(); return structuredClone(states[--cursor]); },
    redo() { if (cursor >= states.length - 1) return null; facade.getActiveWorkbook().redo(); return structuredClone(states[++cursor]); },
  };
}

export function bindPlanHistoryKeys(document, host, { onSearch, onUndo, onRedo }) {
  document.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || !host.isConnected || host.offsetParent === null) return;
    if (event.key.toLowerCase() === 'k') { event.preventDefault(); onSearch(); return; }
    if (event.key.toLowerCase() === 'z' && !event.target.closest?.('input,textarea,select,[contenteditable="true"]')) {
      event.preventDefault(); (event.shiftKey ? onRedo : onUndo)();
    }
  });
}
