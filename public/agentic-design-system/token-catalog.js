// Group the pinned profiles by what a token does. Values stay in their profile; this module only reads them.
export const TOKEN_THEMES = Object.freeze([
  Object.freeze({ id: "light", label: "Light" }),
  Object.freeze({ id: "dark", label: "Dark" }),
  Object.freeze({ id: "black", label: "Black" }),
]);

/** Section IDs match SECTION_ROUTES in registry-query.js. `names` are other words people search for. */
export const TOKEN_CATEGORIES = Object.freeze([
  { id: "colors", names: "color palette", note: "Each product keeps its own palette. Shared roles use the agentic- prefix." },
  { id: "typography", names: "font type text", note: "System font stacks only. Body text is 14px on a 20px line." },
  { id: "spacing", names: "space padding", note: "Gaps, padding, margins and insets." },
  { id: "corner-radius", names: "border radius rounded", note: "Panels and controls each have one radius. Commerce uses larger ones." },
  { id: "shadows", names: "shadow elevation", note: "Faint on toolbars, stronger only on overlays." },
  { id: "sizing", names: "size height width", note: "Control, row, icon and panel dimensions." },
  { id: "layout", names: "grid breakpoint", note: "Column tracks, breakpoints and safe-area insets." },
  { id: "layering", names: "z-index opacity", note: "Stacking order and surface opacity." },
  { id: "motion", names: "animation duration easing transition", note: "Durations, easing and transitions. Respect reduced motion." },
  { id: "borders", names: "border outline stroke width", note: "Border and outline widths, and the composite borders built from them." },
].map(Object.freeze));

/** The inputs a host theme supplies, read from the first rule of its stylesheet. */
export const readThemeBindings = css => new Map([...css.split("}")[0].matchAll(/(--[\w-]+):\s*([^;]+);/gu)].map(([, name, value]) => [name, value]));

const COLOR = /^(?:#[0-9a-f]{3,8}$|(?:rgba?|hsla?|oklch|color-mix)\(|transparent$|\d+,\s*\d+,\s*\d+$)/iu;
const NAME_RULES = Object.freeze([
  ["typography", /-font-|-text-(?:xs|sm|base|lg|\d?xl)(?:-line)?$|-line-height|-heading-weight$/u],
  ["shadows", /shadow/u],
  ["motion", /-(?:motion|transition)-/u],
  ["layering", /-(?:layer|opacity)$/u],
  ["corner-radius", /-radius(?:-|$)/u],
  ["borders", /-(?:border|outline|border-width|focus-width|focus-offset)$/u],
  ["layout", /-(?:columns(?:-narrow)?|breakpoint(?:-\w+)?|safe-(?:top|right|bottom|left))$/u],
  ["spacing", /(?:^--|-)(?:gap|padding|pad|space|inset|margin)(?:-|$)/u],
]);

/** Read a balanced call such as var(...) that starts at `open`, the index of its parenthesis. */
function callEnd(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    else if (text[index] === ")" && (depth -= 1) === 0) return index;
  }
  throw new TypeError(`Unbalanced token value: ${text}`);
}

function splitArguments(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    else if (text[index] === ")") depth -= 1;
    else if (text[index] === "," && depth === 0) { parts.push(text.slice(start, index).trim()); start = index + 1; }
  }
  return [...parts, text.slice(start).trim()];
}

function replaceCall(text, name, replace) {
  const start = text.search(new RegExp(`(?<![\\w-])${name}\\(`, "u"));
  if (start < 0) return text;
  const open = start + name.length, end = callEnd(text, open);
  return replaceCall(text.slice(0, start) + replace(splitArguments(text.slice(open + 1, end))) + text.slice(end + 1), name, replace);
}

/**
 * One reader for every profile. `declared` keeps references; `resolve` follows them for the chosen theme.
 * `bindings` maps the inputs a host theme supplies, such as --agentic-theme-panel-bg, to their declared value.
 */
export function createTokenReader(profiles, bindings = new Map()) {
  const byVariable = new Map();
  for (const profile of profiles) {
    const byKey = new Map(profile.tokens.map(token => [token.key, token]));
    for (const token of profile.tokens) byVariable.set(token.cssVar, { token, byKey });
  }
  function declared(token, theme) {
    const { byKey } = byVariable.get(token.cssVar);
    if (token.type === "alias") return `var(${byKey.get(token.targetKey).cssVar})`;
    if (token.type === "outline") return `${token.width} ${token.style} var(${byKey.get(token.colorKey).cssVar})`;
    const value = String(token.values ? token.values[theme] : token.value);
    return replaceCall(value, "light-dark", ([light, dark]) => theme === "light" ? light : dark);
  }
  function follow(value, theme, seen) {
    return replaceCall(value, "var", ([variable, ...fallback]) => {
      if (seen.includes(variable)) throw new TypeError(`Circular token reference: ${variable}`);
      const target = byVariable.get(variable);
      if (target) return follow(declared(target.token, theme), theme, [...seen, variable]);
      if (bindings.has(variable)) return follow(bindings.get(variable), theme, [...seen, variable]);
      // Without a host binding, use the profile's own default.
      return fallback.length ? fallback.join(", ") : "initial";
    });
  }
  const resolve = (token, theme) => follow(declared(token, theme), theme, [token.cssVar]);
  /** What a person reads: a registered reference by name, or this profile's own value. */
  function describe(token, theme) {
    let value = declared(token, theme), reference = /^var\((--[\w-]+)/u.exec(value);
    const bound = !byVariable.has(reference?.[1]) && bindings.get(reference?.[1]);
    if (bound) { value = bound; reference = /^var\((--[\w-]+)/u.exec(value); }
    if (!reference || callEnd(value, 3) !== value.length - 1) return value;
    return byVariable.has(reference[1]) ? reference[1].slice(2) : resolve(token, theme);
  }
  function category(token) {
    if (COLOR.test(resolve(token, "light"))) return "colors";
    const target = /^var\((--[\w-]+)\)$/u.exec(declared(token, "light"));
    const rule = NAME_RULES.find(([, pattern]) => pattern.test(token.cssVar));
    if (rule) return rule[0];
    return target && byVariable.has(target[1]) ? category(byVariable.get(target[1]).token) : "sizing";
  }
  return { declared, describe, resolve, category, get: variable => byVariable.get(variable)?.token };
}

/** Every token lands in exactly one category, grouped under the profile that owns it. */
export function buildTokenCatalog(profiles, bindings) {
  const reader = createTokenReader(profiles, bindings);
  const sections = TOKEN_CATEGORIES.map(category => ({ ...category, groups: [] }));
  for (const profile of profiles) {
    for (const token of profile.tokens) {
      const section = sections.find(item => item.id === reader.category(token));
      let group = section.groups.find(item => item.profileId === profile.id);
      if (!group) section.groups.push(group = { profileId: profile.id, tokens: [] });
      group.tokens.push({ ...token, id: `token:${profile.id}:${token.key}` });
    }
  }
  return { reader, sections };
}
