/* Small shared helpers. No framework: one user, one page, plain DOM. */

export const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'data') Object.assign(node.dataset, value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/* Node.append() stringifies whatever is not a node, so `cond ? thing : null` appends
   the literal word "null" to the page. el() already filters those out of its own
   children; this is the same filter for an existing node. */
export function append(node, ...children) {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/* A remembered preference, or `fallback`. Storage can be switched off or full, and
   then even reading it throws -- at module load, which left the whole page blank. */
export function stored(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

export function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not remembered, and nothing else lost */
  }
}

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

export function human(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes || 0, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(unit === 0 ? 0 : value < 10 ? 2 : 1)} ${units[unit]}`;
}

export const count = (n) => (n || 0).toLocaleString();

/* "1 file", "2 files": the page said "Also delete the 1 files nothing wants". */
export const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;

export function duration(seconds) {
  // 8,640,000 is qBittorrent's "no idea": it reports exactly that for anything that
  // is not moving, and the guard used to let it through as a confident "2400h 0m".
  if (!seconds || seconds < 0 || seconds >= 8640000) return '-';
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds)}s`;
}

/* How long a fetch should take, from the rate Marquee's own downloads ran at -- or
   nothing, when none has been seen. Always says which rate, since it is a guess. */
export function estimateText(estimate) {
  if (!estimate || !estimate.seconds) return '';
  const s = estimate.seconds;
  const span = s >= 2 * 86400 ? `about ${Math.round(s / 86400)} days`
    : s >= 3600 ? `about ${duration(s)}`
      : `about ${Math.max(1, Math.round(s / 60))} minutes`;
  return `${span} at ${estimate.rate_human}, the pace Marquee’s downloads ran at `
    + `(last seen ${ago(estimate.seen_at)}).`;
}

/* "just now", "40 minutes ago", "3 days ago" for a unix time in seconds. */
export function ago(when) {
  if (!when) return '';
  const seconds = Math.max(0, Date.now() / 1000 - when);
  if (seconds < 90) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${plural(minutes, 'minute', 'minutes')} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${plural(hours, 'hour', 'hours')} ago`;
  return `${plural(Math.round(hours / 24), 'day', 'days')} ago`;
}

/* One way to order a list, the same on every page: a choice of key and a direction
   button. `options` is [[value, label, defaultDir]]; picking a key takes its natural
   direction (sizes largest first, names A to Z), the arrow turns it round. Remembered
   per page, and `set` lets a table header move it without a second source of truth. */
export function sortControl(page, options, onChange, fallback) {
  const saved = stored(`marquee.sort.${page}`, '');
  const [savedKey, savedDir] = saved.split(':');
  const start = options.find(([value]) => value === savedKey) ? savedKey : fallback[0];
  const current = { sort: start, dir: savedKey === start && savedDir ? savedDir : fallback[1] };
  const select = el('select', { 'aria-label': 'Sort by' },
    options.map(([value, label]) => el('option', { value, text: label,
                                                   selected: value === current.sort })));
  const arrow = el('button', { class: 'btn sm ghost sortdir', type: 'button' });
  const paint = () => {
    arrow.textContent = current.dir === 'desc' ? '↓' : '↑';
    arrow.title = current.dir === 'desc' ? 'Descending — click for ascending'
      : 'Ascending — click for descending';
    arrow.setAttribute('aria-label', arrow.title);
    select.value = current.sort;
    store(`marquee.sort.${page}`, `${current.sort}:${current.dir}`);
  };
  const changed = () => { paint(); onChange({ ...current }); };
  select.onchange = () => {
    current.sort = select.value;
    current.dir = (options.find(([value]) => value === current.sort) || [])[2] || 'asc';
    changed();
  };
  arrow.onclick = () => { current.dir = current.dir === 'desc' ? 'asc' : 'desc'; changed(); };
  paint();
  const node = el('span', { class: 'sortctl' },
    el('label', { class: 'pick' }, el('span', { text: 'Sort' }), select), arrow);
  const moveTo = (sort, dir) => { current.sort = sort; current.dir = dir; paint(); };
  return { node, get: () => ({ ...current }), set: moveTo };
}

/* Order entries by name or by weight, the way sortControl says. The direction turns
   the chosen key round, never the tie-break: equal sizes -- every left-out game
   before the release is priced -- still read A to Z, not Z to A. */
export function ordered(list, how, label, weight) {
  const sign = how.dir === 'desc' ? -1 : 1;
  const byName = (a, b) => String(label(a)).localeCompare(String(label(b)), undefined, { sensitivity: 'base' });
  return [...(list || [])].sort(how.sort === 'size'
    ? (a, b) => sign * (weight(a) - weight(b)) || byName(a, b)
    : (a, b) => sign * byName(a, b));
}

export function debounce(fn, wait = 220) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); };
}

/* libretro-thumbnails names its files after MAME's own <description>, with the
   characters a filesystem dislikes replaced by underscores. That means a screenshot
   URL is derivable from data we already have, with no lookup table and no scraper.

   Asked for through our own server: it serves the picture from disk once it has been
   downloaded, and redirects to the source until then -- so the page looks the same
   either way and gets faster, and works offline, as the cache fills. */
const UNSAFE = /[&*/:`<>?\\|"]/g;

export function artUrl(description, kind = 'Named_Titles') {
  if (!description) return null;
  return `/art/${kind}/${encodeURIComponent(description.replace(UNSAFE, '_'))}.png`;
}

/* Not every machine has a thumbnail -- coverage is around three quarters, and the
   gaps are obscure gambling and bootleg sets. An <img> that 404s must not leave a
   broken-image icon, so the initials stand in. */
export function shot(machine, kind, suffix = '') {
  const wrap = el('div', { class: 'shot' });
  const initials = el('div', { class: 'fallback', text: (machine.name || '??').slice(0, 4).toUpperCase() });
  wrap.append(initials);
  const url = artUrl(machine.description, kind);
  if (!url) return wrap;
  // Transparent, never display:none. A lazily-loaded image with no layout box is
  // never in the viewport, so the browser never fetches it, so `load` never fires and
  // it never becomes visible -- which is a deadlock, and the reason no poster in the
  // grid ever showed a picture. Keeping the box and fading it in works, and the
  // initials show through underneath until the image lands.
  const img = el('img', { loading: 'lazy', alt: '', src: url + suffix });
  img.addEventListener('load', () => { initials.remove(); img.classList.add('on'); });
  img.addEventListener('error', () => img.remove());
  wrap.append(img);
  return wrap;
}

/* One large image for the detail panel: title screen, then in-game shot, then box
   art. When libretro has none of them -- about a quarter of the set, mostly gambling
   and laserdisc machines -- the whole block collapses rather than leaving a screen of
   empty placeholder. */
export function hero(machine, kinds = ['Named_Titles', 'Named_Snaps', 'Named_Boxarts']) {
  const wrap = el('div', { class: 'shot hero-shot' });
  wrap.style.display = 'none';
  let index = 0;
  const attempt = () => {
    if (index >= kinds.length) return;
    const url = artUrl(machine.description, kinds[index]);
    index += 1;
    if (!url) { attempt(); return; }
    const img = el('img', { alt: '', src: url, class: 'on' });
    img.addEventListener('load', () => { clear(wrap); wrap.append(img); wrap.style.display = ''; });
    img.addEventListener('error', attempt);
  };
  attempt();
  return wrap;
}

export function badges(machine) {
  const out = [];
  if (machine.chd) out.push(el('span', { class: 'badge chd', text: 'CHD' }));
  if (machine.vertical) out.push(el('span', { class: 'badge vert', text: 'VERT' }));
  if (machine.clone) out.push(el('span', { class: 'badge clone', text: 'CLONE' }));
  // Everything listed has passed MAME's working filter, so this is not "broken" --
  // it is what MAME says is imperfect or missing about a machine that does run.
  if (machine.condition && machine.condition.length) {
    out.push(el('span', { class: 'badge flaw', title: machine.condition.join(', '),
                          text: 'IMPERFECT' }));
  }
  if (machine.mature) out.push(el('span', { class: 'badge adult', text: '18+' }));
  // Set aside for another version of the same game: listed so it can be looked at,
  // not in the library, and not something a tick box brings back.
  if (machine.reason === 'other-region') {
    out.push(el('span', { class: 'badge keep', title: 'A version from a preferred region is kept',
                          text: 'OTHER REGION KEPT' }));
  } else if (machine.reason === 'another-version') {
    out.push(el('span', { class: 'badge keep', title: 'One game, one ROM: another version is kept',
                          text: 'OTHER VERSION KEPT' }));
  }
  // The console's MAME cannot start it: filed under its own folder, and said so here.
  if (machine.console === 'newer') {
    out.push(el('span', { class: 'badge flaw', title: 'The console\u2019s MAME does not have this machine',
                          text: 'NEWER MAME' }));
  } else if (machine.console === 'missing') {
    out.push(el('span', { class: 'badge flaw', title: (machine.console_detail || []).join(', '),
                          text: 'ROM MISSING' }));
  }
  // In the source folder but not finished -- a placeholder the torrent client has
  // allocated, or a download on its way. Not "missing": it is coming.
  // A set-aside version is not wanted, so "missing" would read as "go and fetch it".
  const setAside = machine.reason === 'other-region' || machine.reason === 'another-version';
  if (machine.partial) out.push(el('span', { class: 'badge move', text: 'downloading' }));
  else if (machine.status && !setAside) out.push(el('span', { class: `badge ${machine.status}`, text: machine.status }));
  return out;
}

/* A passing notice at the top of the page. Here rather than in app.js so any module
   can report a failed action; a button whose promise rejects in silence looks dead. */
export function banner(text, kind = 'info') {
  const host = document.getElementById('banners');
  if (!host) return;
  const note = el('div', { class: `banner ${kind}`, text });
  host.append(note);
  setTimeout(() => note.remove(), 7000);
}

/* Keyboard access for things that are clickable but are not buttons: a poster, a
   table row, a tree tick. Tab reaches them, Enter or Space activates them. */
export function pressable(node, activate) {
  node.setAttribute('tabindex', '0');
  node.setAttribute('role', 'button');
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate(event);
    }
  });
  return node;
}

export function subtitle(machine) {
  return [machine.year, machine.manufacturer].filter(Boolean).join(' · ');
}

/* Redraw a box without losing the keyboard's place: the control that had focus is
   found again by its data-focus key, or the box's first control takes it. Without
   this every tick, move or remove sent focus back to the top of the page. */
export function keepFocus(box, draw) {
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  draw();
  if (had === null || had === undefined) return;
  const again = box.querySelector(`[data-focus="${CSS.escape(had)}"]`)
    || box.querySelector('button:not([disabled])');
  again?.focus();
}

/* The long explanation behind a "?": one line on screen, the paragraph when asked
   for. A <details> needs no script and reads out as a button that expands. */
export function more(text, label = 'More about this') {
  return el('details', { class: 'more' },
    el('summary', { 'aria-label': label, title: label }, '?'),
    el('div', { class: 'hint', text }));
}
