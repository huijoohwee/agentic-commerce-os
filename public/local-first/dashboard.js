/*
MIT License

Copyright (c) 2026 huijoohwee

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// Extracted from Agentic Base's Mission dashboard. Copyright (c) 2026 huijoohwee, MIT.
import { mountDisclosureChevron } from './toolbar-icons.js';

const classes = (...values) => values.filter(Boolean).join(' ');

/** One panel disclosure. Collapsed height is the shared toolbar row; open state reuses the panel header and body. */
export const DASHBOARD_DISCLOSURE = Object.freeze({
  className: 'agentic-panel-surface agentic-panel-disclosure',
  summaryClassName: 'agentic-panel-header',
  titleClassName: 'agentic-panel-title',
  bodyClassName: 'agentic-panel-body',
  chevronAttribute: 'data-agentic-disclosure-chevron',
});

const PRIMITIVE_PROPS = new Set(['kind', 'level', 'columns', 'children', 'title', 'open', 'ariaLabel', 'headingId', 'onToggle']);

function disclosureHeadingId(title, headingId) {
  if (typeof headingId === 'string' && /^[A-Za-z][\w-]*$/u.test(headingId)) return headingId;
  if (typeof title !== 'string') return '';
  return title.trim().toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
}

function rejectPrimitiveOverrides(props) {
  if (props.className != null || props.style != null) {
    throw new TypeError('Dashboard primitives cannot apply consumer visual overrides');
  }
  for (const key of Object.keys(props)) {
    if (PRIMITIVE_PROPS.has(key)) continue;
    if (!/^data-[a-z][a-z0-9-]*$/u.test(key) || typeof props[key] !== 'string') {
      throw new TypeError('Dashboard primitives cannot apply consumer visual overrides');
    }
  }
}

/** The Mission shell and card tree are identical for React and native DOM hosts. */
export function createDashboardRenderer(element) {
  function DashboardCanvasLayout({
    ariaLabel = 'Dashboard content', beforeHeader, title, description, hero, observation,
    overview, insights, metrics, sections, children, metricsAttributes, sectionsAttributes,
    className, ...attributes
  }) {
    const region = (content, className, attributes) => content
      ? element('section', { className, ...attributes }, content) : null;
    return element('section', {
      className: classes('agentic-dashboard-layout agentic-base-dashboard-layout', className),
      'aria-label': ariaLabel, 'data-agentic-base-dashboard-layout': 'true', ...attributes,
    },
    beforeHeader,
    element('header', { className: 'agentic-dashboard-header agentic-base-dashboard-layout-header' },
      element('section', { className: 'agentic-base-dashboard-layout-heading' }, title,
        description ? element('div', { className: 'agentic-base-dashboard-layout-description' }, description) : null),
      region(hero, 'agentic-dashboard-hero agentic-base-dashboard-layout-hero', { 'aria-label': 'Dashboard highlight' })),
    observation ? element('p', { className: 'agentic-dashboard-observation agentic-base-dashboard-layout-observation' }, observation) : null,
    region(overview, 'agentic-base-dashboard-layout-overview'), insights,
    region(metrics, 'agentic-base-dashboard-layout-metrics', { 'aria-label': 'Dashboard metrics', ...metricsAttributes }),
    region(sections, 'agentic-dashboard-sections agentic-base-dashboard-layout-sections', sectionsAttributes),
    children);
  }

  function DashboardCardGrid({
    ariaLabel, cards, columns = 3, headingLevel = 3, className, cardClassName,
    eyebrowClassName, titleClassName, descriptionClassName, accentClassNameByRole = {},
  }) {
    const part = (tag, className, content) => content == null ? null : element(tag, { className }, content);
    return element('section', { className: 'agentic-dashboard-region' },
      element('ol', { 'aria-label': ariaLabel, 'data-columns': columns, 'data-layout': 'grid', className: classes('agentic-collection', className) },
        ...cards.map(card => element('li', {
          key: card.id, 'data-accent': card.accent, 'data-layout': 'grid',
          className: classes('agentic-collection-item agentic-dashboard-card', accentClassNameByRole[card.accent || 'neutral'], cardClassName),
        },
        part('p', classes('agentic-dashboard-eyebrow', eyebrowClassName), card.eyebrow),
        element('h' + headingLevel, { className: classes('font-semibold', titleClassName) }, card.title),
        part('p', classes('agentic-dashboard-description', descriptionClassName), card.description),
        part('div', 'agentic-dashboard-detail', card.content),
        part('div', 'agentic-dashboard-actions', card.actions)))));
  }

  function DashboardPrimitive(props) {
    rejectPrimitiveOverrides(props);
    const { kind, level = 2, columns, children, title, open, ariaLabel, headingId, onToggle } = props;
    const attr = { 'data-dashboard-primitive': kind };
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('data-')) attr[key] = value;
    }
    switch (kind) {
      case 'heading': return element('h' + level, attr, children);
      case 'text': return element('p', attr, children);
      case 'divider': return element('hr', attr);
      case 'container': return element('div', { className: 'agentic-dashboard-region' },
        element('div', { ...attr, 'data-columns': columns }, children));
      case 'disclosure': {
        if (title == null || title === '') throw new TypeError('Dashboard disclosure requires a title');
        const id = disclosureHeadingId(title, headingId);
        const headingLevel = Math.min(6, Math.max(1, Number(level) || 2));
        const details = {
          className: DASHBOARD_DISCLOSURE.className,
          ...attr,
          id: id || undefined,
          'aria-label': ariaLabel,
          onToggle: typeof onToggle === 'function' ? event => onToggle(event.currentTarget.open) : undefined,
        };
        // One annotation target covers the summary and the body, so a hit on either selects the disclosure.
        if (id) details['data-selection-target'] = id;
        if ('open' in props) details.open = Boolean(open);
        return element('details', details,
          element('summary', { className: DASHBOARD_DISCLOSURE.summaryClassName },
            element('h' + headingLevel, { className: DASHBOARD_DISCLOSURE.titleClassName }, title),
            element('span', { className: 'agentic-heading-actions' },
              id ? element('a', {
                className: 'agentic-heading-action', href: `#${id}`, 'aria-label': 'Permalink', title: 'Permalink',
                'data-agentic-heading-permalink': '', onClick: event => event.stopPropagation(),
              }) : null,
              element('span', { className: 'agentic-heading-action', [DASHBOARD_DISCLOSURE.chevronAttribute]: '', 'aria-hidden': 'true' }))),
          element('div', { className: DASHBOARD_DISCLOSURE.bodyClassName }, children));
      }
      default: throw new TypeError('Unknown dashboard primitive: ' + kind);
    }
  }

  return { DashboardCanvasLayout, DashboardCardGrid, DashboardPrimitive };
}

/** Hosts pass text and existing nodes as slots. Text is never parsed as HTML. */
export function createNativeDashboard(document) {
  return createDashboardRenderer((tag, attributes, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === 'key' || name === 'ref' || value == null || typeof value === 'function') continue;
      if (name === 'open') { if (value) node.setAttribute('open', ''); continue; }
      node.setAttribute(name === 'className' ? 'class' : name, String(value));
    }
    for (const child of children) {
      if (child != null && typeof child !== 'boolean') node.append(child);
    }
    mountDisclosureChevron(node);
    return node;
  });
}
