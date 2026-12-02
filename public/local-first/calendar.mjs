import { createDesignIcon } from './toolbar-icons.js';

const firstMonth = '0001-01';
const isoDay = date => date.toISOString().slice(0, 10);
const utcDay = day => new Date(day + 'T00:00:00Z');

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(day) || day.startsWith('0000')) return false;
  const date = utcDay(day);
  return Number.isFinite(+date) && isoDay(date) === day;
}

function move(date, days) {
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

function monthGrid(month) {
  const first = utcDay(month + '-01');
  const leading = (first.getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(first.getUTCMonth() + 1, 0);
  const cells = Math.ceil((last.getUTCDate() + leading) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => isoDay(move(new Date(first), i - leading)));
}

export function createCalendarNavigator(document, {
  label, value, max, optional = false, showLabel = true,
  referenceDay = max, referenceLabel = 'Latest available', onSelect,
}) {
  if (!validDay(max) || !validDay(referenceDay) || referenceDay > max) {
    throw new RangeError('Expected an ISO calendar maximum and a reference date within range');
  }
  const lastMonth = max.slice(0, 7);
  let selected = '';
  let month = lastMonth;
  let days = [];
  const weekday = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
    calendar: 'iso8601', weekday: 'short', timeZone: 'UTC',
  });

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  function button(text, action) {
    const element = el('button', 'agentic-form-control', text);
    element.type = 'button';
    element.addEventListener('click', event => {
      if (!event.defaultPrevented) action();
    });
    return element;
  }

  const element = el('div', 'agentic-calendar');
  const field = el('span', 'agentic-calendar-label', label);
  const trigger = button('', () => {
    const day = selected || referenceDay;
    if (!picker.matches(':popover-open')) showMonth(day.slice(0, 7), day);
  });
  trigger.classList.add('agentic-calendar-trigger');
  const displayed = el('time');
  const empty = el('span', '', 'Any date');
  trigger.append(createDesignIcon('CalendarClock', document), displayed, empty);
  const picker = el('section', 'agentic-calendar-picker agentic-popover-surface');
  picker.setAttribute('popover', 'manual');
  picker.setAttribute('aria-label', label + ' navigator');
  trigger.popoverTargetElement = picker;

  const monthLabel = el('label', 'agentic-calendar-month', 'Month');
  const monthField = el('input', 'agentic-form-control');
  monthField.placeholder = 'YYYY-MM';
  monthField.setAttribute('aria-label', 'Month (YYYY-MM)');
  monthLabel.append(monthField);
  monthField.addEventListener('change', () => showMonth(monthField.value));
  monthField.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      showMonth(monthField.value);
    }
  });
  function shiftMonth(offset) {
    const date = utcDay(month + '-01');
    date.setUTCMonth(date.getUTCMonth() + offset);
    showMonth(isoDay(date).slice(0, 7));
  }
  const previous = button('‹', () => shiftMonth(-1));
  previous.setAttribute('aria-label', 'Previous month');
  const next = button('›', () => shiftMonth(1));
  next.setAttribute('aria-label', 'Next month');
  const navigation = el('div', 'agentic-calendar-navigation');
  navigation.append(previous, monthLabel, next);
  const table = el('table');
  const headings = table.createTHead().insertRow();
  for (let day = 4; day <= 10; day++) {
    const heading = el('th', '', weekday.format(utcDay('2021-01-' + String(day).padStart(2, '0'))));
    heading.scope = 'col';
    headings.append(heading);
  }
  const dates = table.createTBody();
  function focusDay(day) {
    const target = days.find(item => item.dataset.date === day && !item.disabled);
    if (!target) return;
    for (const item of days) item.tabIndex = item === target ? 0 : -1;
    target.focus();
  }
  dates.addEventListener('keydown', event => {
    const day = event.target.dataset?.date;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!day || !Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const target = isoDay(move(utcDay(day), offsets[event.key]));
    if (!validDay(target) || target > max) return;
    if (target.slice(0, 7) !== month) showMonth(target.slice(0, 7), target);
    focusDay(target);
  });
  const actions = el('div', 'agentic-calendar-actions');
  actions.append(button(referenceLabel, () => choose(referenceDay)));
  if (optional) actions.append(button('Clear date', () => choose('')));
  actions.append(button('Close', dismiss));
  picker.append(navigation, table, actions);
  if (showLabel) element.append(field);
  element.append(trigger, picker);
  element.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.key !== 'Escape' || !picker.matches(':popover-open')) return;
    event.preventDefault();
    dismiss();
  });

  function setValue(day) {
    if (!(optional && day === '') && (!validDay(day) || day > max)) throw new RangeError('Date outside the calendar');
    selected = day;
    displayed.hidden = !day;
    empty.hidden = !!day;
    displayed.textContent = day;
    displayed.dateTime = day;
    trigger.setAttribute('aria-label', label + ', ' + (day || empty.textContent));
  }
  function close() {
    if (picker.matches(':popover-open')) picker.hidePopover();
  }
  function dismiss() {
    close();
    trigger.focus();
  }
  function choose(day) {
    setValue(day);
    dismiss();
    onSelect(day);
  }
  function showMonth(requested, preferred = selected) {
    if (!/^\d{4}-\d{2}$/u.test(requested) || !validDay(requested + '-01') || requested > lastMonth) {
      monthField.setAttribute('aria-invalid', 'true');
      return;
    }
    monthField.removeAttribute('aria-invalid');
    month = requested;
    monthField.value = month;
    previous.disabled = month === firstMonth;
    next.disabled = month === lastMonth;
    table.setAttribute('aria-label', month);
    dates.replaceChildren();
    days = [];
    const grid = monthGrid(month);
    for (let i = 0; i < grid.length; i += 7) {
      const row = dates.insertRow();
      for (const day of grid.slice(i, i + 7)) {
        const cell = row.insertCell();
        if (!validDay(day)) continue;
        const item = button(String(Number(day.slice(-2))), () => choose(day));
        item.dataset.date = day;
        item.dataset.outside = String(!day.startsWith(month));
        item.disabled = day > max;
        item.tabIndex = -1;
        item.setAttribute('aria-label', day);
        item.setAttribute('aria-pressed', String(day === selected));
        cell.append(item);
        days.push(item);
      }
    }
    const tabStop = days.find(item => item.dataset.date === preferred && !item.disabled)
      || days.find(item => item.dataset.date.startsWith(month) && !item.disabled);
    if (tabStop) tabStop.tabIndex = 0;
  }
  setValue(value);
  return { element, setValue, close };
}
