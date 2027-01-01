/**
 * One card for canvas widgets, probe questions and media panels.
 * A host owns its card types, content, state and callbacks. It picks a layout here and never draws another.
 */
export const WIDGET_CARD_CLASSES = Object.freeze({
  root: 'agentic-widget-card',
  header: 'agentic-widget-card-header',
  title: 'agentic-widget-card-title',
  actions: 'agentic-widget-card-actions',
  body: 'agentic-widget-card-body',
  slot: 'agentic-widget-card-slot',
  placeholder: 'agentic-widget-card-placeholder',
  choices: 'agentic-widget-card-choices',
});

/** Every layout a card can have. `card` and `probe` differ in their second slot, and `choices` is a probe with numbered answers. */
export const WIDGET_CARD_LAYOUTS = Object.freeze(['card', 'probe', 'choices', 'media', 'video', 'flow']);

const present = value => value != null && value !== false && value !== '';

function rejectOverrides(attributes) {
  if (attributes.className != null || attributes.style != null) throw new TypeError('A widget card cannot apply consumer visual overrides');
  return attributes;
}

/** The same card tree for React and native hosts. `element` creates one node from a tag, its attributes and its children. */
export function createWidgetCardRenderer(element) {
  const css = WIDGET_CARD_CLASSES;
  const box = (className, attributes, ...children) => element('div', { className, ...attributes }, ...children);

  /** One row that names the card. Text becomes a heading; an editable title is passed as a node. */
  function WidgetCardHeader({ title, level = 3, actions, actionsLabel, dragHandle = false, ...attributes }) {
    return element('header', { ...rejectOverrides(attributes), className: css.header, 'data-drag-handle': dragHandle ? 'true' : undefined },
      typeof title === 'string' ? element('h' + level, { className: css.title }, title) : box(css.title, {}, title),
      present(actions) ? box(css.actions, { role: 'group', 'aria-label': actionsLabel }, actions) : null);
  }

  /** Numbered answers, any of which can be selected, and an optional answer in the person's own words. Its text names each checkbox. */
  function WidgetCardChoices({ legend = 'Select one or more answers', options, selected, onToggle, other, disabled = false, ...attributes }) {
    if (!Array.isArray(options) || !options.length) throw new TypeError('Widget card choices require options');
    const chosen = new Set(selected);
    const checkbox = (checked, onChange) => element('input', { type: 'checkbox', checked, disabled, onChange });
    return element('fieldset', { ...rejectOverrides(attributes), className: `agentic-checkbox-group ${css.choices}` },
      element('legend', {}, legend),
      ...options.map(({ id, label }, index) => element('label', { key: id },
        checkbox(chosen.has(id), () => onToggle?.(id)),
        element('span', {}, `${index + 1}. `, label))),
      ...(other ? [
        element('label', { key: 'other', 'data-other': 'true' }, checkbox(other.selected, () => other.onToggle?.()), element('span', {}, 'Other')),
        element('input', {
          key: 'other-text', type: 'text', className: 'agentic-form-control', value: other.text, disabled,
          placeholder: 'Add another answer', 'aria-label': 'Other answer',
          onChange: event => other.onInput?.(event.target.value),
          onBlur: () => other.onCommit?.(),
          onKeyDown: event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            other.onCommit?.();
          },
        }),
      ] : []));
  }

  const chip = (label, intent) => element('span', { className: 'agentic-inline-chip', 'data-intent': intent }, label);
  const lines = () => box('agentic-widget-card-lines', {}, element('span', {}), element('span', {}), element('span', {}));
  const slot = (name, ...children) => box(css.slot, { 'data-slot': name }, ...children);
  const empty = (name, label) => slot(name, element('span', { className: css.placeholder }, label));
  const split = (lead, content, aside) => box(css.body, { 'data-columns': 'split' },
    slot('content', box('agentic-widget-card-lead', {}, ...lead), content), aside);
  const question = content => split(['P1', chip('Probe-Tree')], content, empty('output', 'Add output'));
  const drawings = {
    card: () => [split([chip('/', 'success'), chip('@', 'info'), chip('#', 'warning')], lines(), empty('media', '+'))],
    probe: () => [question(lines())],
    choices: () => [question(WidgetCardChoices({ selected: ['1'], other: { selected: false, text: '' },
      options: [{ id: '1', label: 'Option' }, { id: '2', label: 'Option' }] }))],
    media: () => [WidgetCardHeader({ title: box('agentic-widget-card-lines', {}, element('span', {})) }), box(css.body, {}, empty('media', '+'))],
    video: () => [box(css.body, { 'data-columns': 'timeline' }, slot('media', element('span', { className: 'agentic-widget-card-play' })),
      box('agentic-widget-card-track', {}, element('span', { 'data-intent': 'info' }), element('span', { 'data-intent': 'example' }), element('span', { 'data-intent': 'warning' })))],
    flow: () => [box(css.body, { 'data-columns': 'flow' }, slot('content', lines()), element('span', { className: 'agentic-widget-card-link' }), slot('content', lines()))],
  };

  /** A still picture of one layout, drawn with the parts of the real card. It fills its frame and takes no input. */
  function WidgetCardDrawing({ layout }) {
    if (!WIDGET_CARD_LAYOUTS.includes(layout)) throw new TypeError('Unknown widget card layout: ' + layout);
    return box('agentic-widget-card-drawing', { 'data-layout': layout, 'aria-hidden': 'true', inert: '' }, ...drawings[layout]());
  }

  return { WidgetCardHeader, WidgetCardChoices, WidgetCardDrawing };
}

/** Native hosts pass text and existing nodes. Text is never parsed as HTML. */
export function createNativeWidgetCard(document) {
  return createWidgetCardRenderer((tag, attributes, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === 'key' || value == null) continue;
      if (typeof value === 'function') {
        const event = name.slice(2).toLowerCase();
        node.addEventListener(event === 'change' && attributes.type === 'text' ? 'input' : event, value);
      } else if (['checked', 'disabled', 'value'].includes(name)) node[name] = value;
      else node.setAttribute(name === 'className' ? 'class' : name, String(value));
    }
    for (const child of children) if (child != null) node.append(child);
    return node;
  });
}

/** Report host rules that restyle the card. A host may set only its padding, and its own test expects an empty list. */
export function widgetCardStyleConflicts(css) {
  return [...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/([^{};]+)\{([^{}]*)\}/gu)]
    .filter(([, selector]) => /\.agentic-widget-card(?![a-z])/u.test(selector))
    .flatMap(([, selector, body]) => [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:/gu)].map(([, property]) => property)
      .filter(property => property !== '--agentic-widget-card-padding').map(property => `${selector.trim()} sets ${property}`));
}
