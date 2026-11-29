/* Which page a link opens, and which sidebar entry it belongs to.

   The sidebar has five entries. The pages that used to stand beside them are still
   there, reached from the page they belong to: what is missing and what an update
   will do from the Overview, what is left out from Selection. Every old link -- a
   bookmark, "#wanted" in a hint -- opens what it always opened, with its parent lit.
   Imports nothing, so node can test it. */

export const PAGES = [
  { id: 'overview', label: 'Overview', icon: 'overview' },
  { id: 'library', label: 'Library', icon: 'library' },
  { id: 'selection', label: 'Selection', icon: 'selection' },
  { id: 'activity', label: 'Activity', icon: 'activity' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
  { id: 'wanted', label: 'To download', icon: 'wanted', parent: 'overview' },
  { id: 'changes', label: 'Update console', icon: 'transfer', parent: 'overview' },
  { id: 'leftout', label: 'Left out', icon: 'leftout', parent: 'selection' },
];

export const NAV = PAGES.filter((page) => !page.parent).map((page) => page.id);

/* System became the About section at the foot of Activity. */
const ALIASES = { system: 'activity' };

export function resolve(hash) {
  const [raw, detail] = (hash || '').replace(/^#/, '').split('/');
  const name = ALIASES[raw] || raw;
  const page = PAGES.find((entry) => entry.id === name) || PAGES[0];
  const result = { page: page.id, nav: page.parent || page.id };
  if (detail) result.detail = detail;
  return result;
}

export function labelOf(id) {
  return (PAGES.find((entry) => entry.id === id) || PAGES[0]).label;
}

/* The hash a name settles on: "#system" is "#activity". app.js replaces the history
   entry rather than adding one when only the name differs, so Back is one press. */
export function canonical(hash) {
  const { page, detail } = resolve(hash);
  return detail ? `#${page}/${detail}` : `#${page}`;
}
