/* The library: every machine the current plan covers, as posters or as a table,
   with a detail panel behind each one. */

import { icon } from './icons.js';
import { $, append, badges, banner, clear, count, debounce, el, estimateText, hero, human, plural, pressable, shot, sortControl, store, stored, subtitle } from './util.js';
import { api, lock, machine as fetchMachine, machines as fetchMachines, post, state } from './api.js';

const V = {
  view: stored('marquee.view', 'posters'),
  art: stored('marquee.art', 'Named_Titles'),
  query: '', genre: '', status: '', category: '', mature: '', have: '', condition: '',
  state: '', console: '',
  // Grouped by genre, category, year or maker, the list is headings that open and
  // close. `outline` is every heading, `open` the ones open (remembered per grouping),
  // `chunks` the games fetched so far for each open one.
  group: stored('marquee.libgroup', ''), outline: [], open: new Set(), chunks: new Map(),
  absent: 0,
  sort: 'description', dir: 'asc',
  offset: 0, limit: 60, total: 0, bytes: 0, rows: [], loading: false,
};

const PAGE = { posters: 60, table: 150 };

function setQuery(text) {
  V.query = text;
  V.offset = 0;
  load();
}

let generation = 0;

export async function load() {
  const host = $('libraryBody');
  if (!host || lock.on) return;
  // Requests can land out of order: a slow broad search used to overwrite the
  // narrower filter chosen after it. Only the latest one is allowed to draw.
  const mine = (generation += 1);
  V.loading = true;
  // The Console filter only means something while Settings names an older MAME.
  const consoleFilter = $('libConsole')?.closest('label');
  if (consoleFilter) consoleFilter.hidden = !state.data.resolution?.console;
  V.limit = PAGE[V.view];
  host.classList.add('loading');
  try {
    // Grouped, only the headings: a group's games are asked for once it is open.
    const found = await fetchMachines(V.group
      ? { ...filterParams(), group: V.group, outline: '1' }
      : { ...filterParams(), offset: V.offset, limit: V.limit });
    if (mine !== generation) return;
    V.rows = found.rows;
    V.total = found.total;
    V.bytes = found.bytes || 0;
    V.outline = found.outline || [];
    V.absent = found.absent || 0;
    V.chunks = new Map();
    if (V.group) {
      V.open = readOpen();
      // One heading and nothing under it is a click for nothing.
      if (V.outline.length === 1) V.open.add(V.outline[0].name);
    }
  } catch (error) {
    if (mine !== generation) return;
    clear(host);
    host.append(el('div', { class: 'banner bad', text: error.message }));
    return;
  } finally {
    if (mine === generation) {
      V.loading = false;
      host.classList.remove('loading');
    }
  }
  render();
}

function filterParams() {
  return { q: V.query, genre: V.genre, status: V.status, mature: V.mature, have: V.have,
    condition: V.condition, state: V.state, console: V.console, sort: V.sort, dir: V.dir };
}

export function clearFilters() {
  V.query = ''; V.genre = ''; V.status = ''; V.mature = '';
  V.have = ''; V.condition = ''; V.state = ''; V.console = '';
  V.offset = 0;
  const search = $('libSearch');
  if (search) search.value = '';
  for (const id of ['libGenre', 'libStatus', 'libAdult', 'libHave',
    'libCondition', 'libState', 'libConsole']) {
    if ($(id)) $(id).value = '';
  }
  load();
}

function poster(m) {
  // The badges go inside the picture rather than in a wrapper around it. A .shot
  // nested in another .shot was centred by the outer grid instead of filling it, and
  // with the image absolutely positioned there was nothing left in flow to give the
  // inner one a width -- so it collapsed to nothing the moment the image loaded.
  const art = shot(m, V.art, cacheBust);
  // "Missing" is said by the poster itself -- unlit, like a cabinet switched off --
  // not by a badge that on a fresh library sat on every single card.
  art.append(el('div', { class: 'corner' },
    badges({ ...m, status: m.status === 'missing' ? '' : m.status }).slice(0, 2)));
  return pressable(el('div', { class: `poster ${m.here ? '' : 'absent'}`, onclick: () => open(m.name) },
    art,
    el('div', { class: 'meta' },
      el('b', { title: m.description, text: m.description }),
      el('small', { text: `${subtitle(m) || m.name}${m.bytes ? ` · ${m.bytes_human}` : ''}` }))), () => open(m.name));
}

const COLUMNS = [
  { key: 'description', label: 'Game', sortable: true },
  { key: 'year', label: 'Year', sortable: true, cls: 'num' },
  { key: 'manufacturer', label: 'Manufacturer', sortable: true },
  { key: 'category', label: 'Category', sortable: true },
  { key: 'players', label: 'Players', cls: 'num' },
  { key: 'rating', label: 'Rating', sortable: true },
  { key: 'flags', label: '' },
  { key: 'size', label: 'Size', sortable: true, cls: 'num' },
];

function table(bodies) {
  const head = el('tr', {}, COLUMNS.map((column) => {
    const cell = el('th', {
      class: `${column.cls || ''} ${column.sortable ? 'sortable' : ''}`,
      onclick: column.sortable ? () => sortBy(column.key) : null,
      'aria-sort': V.sort === column.key
        ? (V.dir === 'desc' ? 'descending' : 'ascending') : null,
      text: column.label + (V.sort === column.key ? (V.dir === 'desc' ? ' ↓' : ' ↑') : ''),
    });
    // Sortable from the keyboard as well as by mouse.
    return column.sortable ? pressable(cell, () => sortBy(column.key)) : cell;
  }));

  return el('table', { class: 'grid' }, el('thead', {}, head), bodies);
}

function tableRow(m) {
  return pressable(el('tr', { class: m.here ? '' : 'absent', onclick: () => open(m.name) },
    el('td', { class: 'title-cell' },
      el('b', { text: m.description }),
      el('small', { text: m.name })),
    el('td', { class: 'num dim', text: m.year || '-' }),
    el('td', { class: 'muted', text: m.manufacturer || '-' }),
    el('td', { class: 'muted', text: m.category }),
    el('td', { class: 'num dim', text: m.players || '-' }),
    el('td', { class: 'nowrap dim', text: stars(m.rating) || '-',
      title: m.rating ? `${m.rating} / 100 in bestgames.ini` : 'Not rated' }),
    el('td', { class: 'rowflex' }, badges(m)),
    el('td', { class: 'num nowrap', text: m.bytes ? m.bytes_human : '—' })), () => open(m.name));
}

/* bestgames.ini's score as the five stars EmulationStation will show for it. */
function stars(rating) {
  if (!rating) return '';
  const filled = Math.round(rating / 20);
  return '\u2605'.repeat(filled) + '\u2606'.repeat(5 - filled);
}

function sortBy(key) {
  const column = key === 'size' ? 'size' : key;
  // Biggest and best first; everything else A to Z.
  if (V.sort === column) V.dir = V.dir === 'desc' ? 'asc' : 'desc';
  else { V.sort = column; V.dir = ['size', 'rating'].includes(column) ? 'desc' : 'asc'; }
  // The header and the Sort control are one setting, whichever was used.
  sorter.set(V.sort, V.dir);
  V.offset = 0;
  load();
}

/* Posters and table alike. The table's headers move the same setting. */
const sorter = sortControl('library', [
  ['description', 'Name', 'asc'], ['size', 'Size', 'desc'], ['genre', 'Genre', 'asc'],
  ['year', 'Year', 'asc'], ['manufacturer', 'Manufacturer', 'asc'],
  ['category', 'Category', 'asc'], ['rating', 'Rating', 'desc'],
], (how) => { V.sort = how.sort; V.dir = how.dir; V.offset = 0; load(); },
['description', 'asc']);
({ sort: V.sort, dir: V.dir } = sorter.get());

function pager() {
  const from = V.total ? V.offset + 1 : 0;
  const to = Math.min(V.offset + V.limit, V.total);
  return el('div', { class: 'rowflex', style: 'padding:14px 18px;border-top:1px solid var(--line)' },
    el('span', { class: 'muted', text: `${count(from)}–${count(to)} of ${count(V.total)}` }),
    el('span', { style: 'flex:1' }),
    el('button', {
      class: 'btn sm', disabled: V.offset === 0,
      onclick: () => { V.offset = Math.max(0, V.offset - V.limit); load(); },
      text: '‹ Previous',
    }),
    el('button', {
      class: 'btn sm', disabled: to >= V.total,
      onclick: () => { V.offset += V.limit; load(); },
      text: 'Next ›',
    }));
}

export function render() {
  const host = $('libraryBody');
  if (!host) return;
  clear(host);

  if (V.group ? !V.total : !V.rows.length) {
    const plan = state.data.plan || {};
    // Three different reasons for an empty page, and each needs its own sentence:
    // nothing has been checked, the genre is on the exclude list, or the filters
    // simply meet nowhere -- in which case they are named, each droppable alone.
    const checked = Object.keys(plan.states || {}).length;
    const unchecked = V.state && !checked;
    const outGenre = V.genre && (plan.genres || []).find(
      (genre) => genre.name === V.genre && genre.excluded);
    const active = chips();
    const empty = el('div', { class: 'empty' },
      el('div', { class: 'big' }, icon(unchecked ? 'search' : 'library')),
      el('div', { text: unchecked
        ? 'The library has not been checked yet, so no game has a check result. Check it from the System page.'
        : outGenre
          ? `${V.genre} is left out of the library, so none of its games are here.`
          : active.length > 1
            ? 'No game matches all of these at once.'
            : active.length
              ? 'Nothing matches that.'
              : 'No plan yet — set your folders and build one.' }));
    if (unchecked) {
      const button = el('button', { class: 'btn primary sm', text: 'Check the library',
        style: 'margin-top:12px' });
      button.onclick = async () => {
        button.disabled = true;
        button.textContent = 'Checking…';
        try { await post('/api/check', {}); } catch (error) { button.textContent = error.message; }
      };
      empty.append(button);
    } else if (outGenre) {
      empty.append(el('div', { class: 'rowflex', style: 'justify-content:center;margin-top:12px' },
        el('a', { class: 'btn sm primary', href: '#selection', text: 'Put it back on the Selection page' }),
        active[0]));
    } else if (active.length) {
      empty.append(el('div', { class: 'rowflex', style: 'justify-content:center;margin-top:12px' },
        active,
        active.length > 1
          ? el('button', { class: 'btn sm ghost', text: 'Clear all', onclick: clearFilters })
          : null));
    }
    host.append(empty);
    return;
  }

  host.append(summary());
  if (V.group) {
    host.append(grouped());
    return;
  }
  host.append(V.view === 'posters'
    ? el('div', { class: 'posters', style: 'padding:18px' }, V.rows.map(poster))
    : el('div', { style: 'overflow-x:auto' }, table(el('tbody', {}, V.rows.map(tableRow)))));
  host.append(pager());
}

function filtering() {
  return Boolean(V.query || V.genre || V.status || V.mature || V.have
    || V.condition || V.state);
}

/* What the current filter adds up to. This is the line the download decision is made
   on, so it says what the selection weighs and how much of it is already here. */
function summary() {
  // Grouped, the page holds only what has been opened; the server counts the rest.
  const absent = V.group ? V.absent : V.rows.filter((row) => !row.here).length;
  // A game in the library weighs what its files there weigh. One that is not
  // anywhere yet is only priced by the release's own file list, which is read on
  // request: it puts the release in the download client, stopped.
  const catalogue = state.data.catalogue || {};
  const priceable = !V.bytes && !catalogue.priced && catalogue.client;
  const note = V.bytes ? human(V.bytes) : 'size not known yet';
  return el('div', { class: 'rowflex libsum' },
    el('b', { text: `${count(V.total)} ${V.total === 1 ? 'game' : 'games'}` }),
    el('span', { class: 'muted', text: note }),
    priceable ? readSizesButton(catalogue) : null,
    V.have !== 'yes' && absent
      ? el('span', { class: 'badge missing', text: 'includes games not downloaded' })
      : null,
    el('span', { style: 'flex:1' }),
    V.group ? groupButtons() : null,
    filtering()
      ? el('button', { class: 'btn sm ghost', text: 'Clear filters', onclick: clearFilters })
      : null);
}

function readSizesButton(catalogue) {
  const button = el('button', {
    class: 'btn sm ghost', text: catalogue.running ? 'Reading sizes…' : 'Read sizes from the release',
    title: 'Adds the release to the download client stopped, reads its file list and '
      + 'downloads nothing. Takes about half a minute.',
  });
  button.disabled = Boolean(catalogue.running);
  button.onclick = async () => {
    button.disabled = true;
    button.textContent = 'Reading sizes…';
    try {
      await post('/api/catalogue', {});
    } catch (error) {
      button.textContent = error.message;
      return;
    }
    // The answer lands in the polled state; the page is redrawn once it is there.
    for (let tries = 0; tries < 60; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const now = state.data.catalogue || {};
      if (now.error) { button.textContent = now.error; return; }
      if (now.priced && !now.running) { load(); return; }
    }
  };
  return button;
}

/* Artwork -------------------------------------------------------------------
   The pictures come from the source until they are on disk, so downloading them is
   about speed and working offline rather than about seeing anything new. When a run
   finishes the grid is redrawn, because the images it is holding are now local. */
let artTimer = null;

export async function artStatus() {
  try {
    const status = await api('/api/art');
    // Navigating away and back must not lose sight of a run that is still going.
    if (status && status.running) watchArt();
    return status;
  } catch {
    return null;
  }
}

async function startArt(kind) {
  await post('/api/art/download', { kind });
  watchArt();
}

export function watchArt() {
  if (artTimer) return;
  artTimer = setInterval(async () => {
    const status = await artStatus();
    renderArtBar(status);
    // No answer counts as finished: on an error the timer used to run for ever.
    if (!status || !status.running) {
      clearInterval(artTimer);
      artTimer = null;
      // The browser is still holding redirects to the source; a redraw picks up the
      // local copies.
      bustCache();
      render();
    }
  }, 1200);
}

let cacheBust = '';

function bustCache() { cacheBust = `?v=${Date.now()}`; }

export function renderArtBar(status) {
  const host = $('artBar');
  if (!host) return;
  clear(host);
  if (!status) return;

  if (status.running) {
    const percent = status.total ? Math.round((status.done / status.total) * 100) : 0;
    host.append(el('div', { class: 'panel', style: 'margin-bottom:14px' },
      el('div', { class: 'body' },
        el('div', { class: 'rowflex', style: 'margin-bottom:8px' },
          el('b', { text: 'Downloading artwork' }),
          el('span', { class: 'muted', text: `${count(status.done)} of ${count(status.total)}` }),
          el('span', { style: 'flex:1' }),
          el('button', { class: 'btn sm danger', text: 'Stop',
            onclick: () => post('/api/art/stop', {}).catch((error) => banner(error.message, 'bad')) })),
        el('div', { class: 'bar' }, el('i', { style: `width:${percent}%` })))));
    return;
  }

  if (status.summary) {
    const done = status.summary;
    host.append(el('div', { class: 'banner good' },
      `Artwork done — ${count(done.fetched)} downloaded, ${count(done.cached)} already `
      + `here, ${count(done.missing)} not published. ${status.bytes_human} on disk.`));
  }
  if (status.error) host.append(el('div', { class: 'banner bad', text: status.error }));
}

export function toolbar() {
  const search = el('input', {
    type: 'text', placeholder: 'Search games…', value: V.query,
    oninput: debounce((event) => setQuery(event.target.value)),
  });

  const genres = el('select', {
    onchange: (event) => { V.genre = event.target.value; V.offset = 0; load(); },
  }, el('option', { value: '', text: 'All' }));

  const statuses = el('select', {
    onchange: (event) => { V.status = event.target.value; V.offset = 0; load(); },
  },
    el('option', { value: '', text: 'Any' }),
    // The same words the Transfer page uses. Two pages describing one run in two
    // vocabularies -- `keep` here, "Leave alone" there -- is a puzzle nobody asked for.
    // "Not downloaded" is the Have filter's job; offering it twice under two names
    // made the two look like they disagreed.
    [['new', 'Copy over'], ['update', 'Replace'], ['move', 'Move'],
      ['keep', 'Leave alone']].map(([kind, label]) =>
      el('option', { value: kind, text: label, selected: V.status === kind })));

  const have = el('select', {
    onchange: (event) => { V.have = event.target.value; V.offset = 0; load(); },
  }, [
    ['', 'All'],
    ['no', 'Not downloaded'],
    ['yes', 'On disk'],
  ].map(([value, label]) => el('option', { value, text: label, selected: V.have === value })));

  const condition = el('select', {
    onchange: (event) => { V.condition = event.target.value; V.offset = 0; load(); },
  }, [
    ['', 'Any'],
    ['good', 'Fully emulated'],
    ['flawed', 'Imperfect'],
  ].map(([value, label]) => el('option', { value, text: label,
                                           selected: V.condition === value })));

  /* What checking the library against the release found. Empty until something has
     looked, which is why the choice says so rather than reading "current". */
  // Not `state`: this module imports the poll store under that name, and a <select>
  // shadowing it inside one function is a trap laid for the next edit.
  const checkResult = el('select', {
    onchange: (event) => { V.state = event.target.value; V.offset = 0; load(); },
  }, [
    ['', 'Any'],
    ['stale', 'Out of date'],
    ['incomplete', 'Missing an inherited ROM'],
    ['current', 'Verified current'],
    ['damaged', 'Damaged'],
    ['absent', 'File missing'],
  ].map(([value, label]) => el('option', { value, text: label,
                                          selected: V.state === value })));

  /* What the console's own MAME makes of each game, when Settings names one older
     than the set. Hidden while it does not: then every game "runs". */
  const consoleFit = el('select', {
    onchange: (event) => { V.console = event.target.value; V.offset = 0; load(); },
  }, [
    ['', 'Any'],
    ['runs', 'Runs on it'],
    ['newer', 'Needs a newer MAME'],
    ['missing', 'Missing a ROM'],
  ].map(([value, label]) => el('option', { value, text: label,
                                          selected: V.console === value })));

  const adult = el('select', {
    onchange: (event) => { V.mature = event.target.value; V.offset = 0; load(); },
  }, [
    ['', 'Shown'],
    ['hide', 'Hidden'],
    ['only', 'Only'],
  ].map(([value, label]) => el('option', { value, text: label, selected: V.mature === value })));

  const art = el('select', {
    onchange: (event) => {
      V.art = event.target.value;
      store('marquee.art', V.art);
      render();
    },
  }, [
    ['Named_Titles', 'Title screens'],
    ['Named_Snaps', 'In-game shots'],
    ['Named_Boxarts', 'Box art'],
  ].map(([value, label]) => el('option', { value, text: label, selected: V.art === value })));

  const getArt = el('button', {
    class: 'btn sm', text: 'Artwork',
    title: 'Download every picture so the library loads them from here, not from the internet',
    onclick: async (event) => {
      event.target.disabled = true;
      try { await startArt(V.art); } catch (error) { banner(error.message, 'bad'); } finally { event.target.disabled = false; }
    },
  });

  const views = el('div', { class: 'seg' },
    el('button', {
      class: V.view === 'posters' ? 'on' : '', text: 'Posters',
      onclick: () => setView('posters'),
    }),
    el('button', {
      class: V.view === 'table' ? 'on' : '', text: 'Table',
      onclick: () => setView('table'),
    }));

  const get = el('button', {
    class: 'btn primary sm', text: 'Download',
    title: 'Ask the download client for exactly the games these filters are showing',
    onclick: () => downloadDrawer(),
  });

  // Drawn icons, the same set the navigation uses.
  getArt.prepend(icon('download'));
  get.prepend(icon('download'));
  views.children[0].prepend(icon('overview'));
  views.children[1].prepend(icon('menu'));

  /* Headings through the list, under the Sort: grouping orders the groups, the Sort
     orders the games inside each. */
  const grouping = el('select', {
    'aria-label': 'Group by',
    onchange: (event) => {
      V.group = event.target.value;
      store('marquee.libgroup', V.group);
      V.offset = 0;
      load();
    },
  }, [['', 'None'], ['genre', 'Genre'], ['category', 'Category'], ['year', 'Year'],
    ['manufacturer', 'Manufacturer']].map(([value, label]) => el('option', {
    value, text: label, selected: V.group === value })));
  const groupBy = el('label', { class: 'pick' }, el('span', { text: 'Group' }), grouping);

  return { search, genres, statuses, adult, have, condition, state: checkResult,
    console: consoleFit, sort: sorter.node, group: groupBy,
    art, getArt, get,
           views };
}

/* Grouped ------------------------------------------------------------------
   Every group is a heading that opens and closes. Its games are fetched when it is
   open and scrolled near, a page at a time with "Show more" -- so nothing is split
   across pages, and a collapsed group costs nothing. */
const NOUNS = { genre: ['genre', 'genres'], category: ['category', 'categories'],
  year: ['year', 'years'], manufacturer: ['manufacturer', 'manufacturers'] };

function openKey() { return `marquee.libopen.${V.group}`; }

function readOpen() {
  try {
    return new Set(JSON.parse(stored(openKey(), '[]')));
  } catch {
    return new Set();
  }
}

function saveOpen() { store(openKey(), JSON.stringify([...V.open])); }

function groupButtons() {
  const [one, many] = NOUNS[V.group] || ['group', 'groups'];
  const all = (open) => () => {
    V.open = open ? new Set(V.outline.map((group) => group.name)) : new Set();
    saveOpen();
    render();
  };
  return [el('span', { class: 'muted', text: plural(V.outline.length, one, many) }),
    el('button', { class: 'btn sm ghost', text: 'Expand all', onclick: all(true) }),
    el('button', { class: 'btn sm ghost', text: 'Collapse all', onclick: all(false) })];
}

const sections = new Map();
let watcher = null;

function grouped() {
  sections.clear();
  if (watcher) watcher.disconnect();
  watcher = null;
  const nodes = V.outline.map((group) => {
    const node = groupSection(group);
    sections.set(group.name, node);
    return node;
  });
  return V.view === 'posters'
    ? el('div', { class: 'libgroups' }, nodes)
    : el('div', { style: 'overflow-x:auto' }, table(nodes));
}

function groupSection(group) {
  const isOpen = V.open.has(group.name);
  const chunk = V.chunks.get(group.name);
  const inTable = V.view === 'table';
  const parts = [groupHead(group, isOpen, inTable)];
  if (isOpen) {
    if (chunk && chunk.rows.length) {
      if (inTable) parts.push(...chunk.rows.map(tableRow));
      else parts.push(el('div', { class: 'posters' }, chunk.rows.map(poster)));
    }
    parts.push(groupFoot(group.name, chunk, inTable));
  }
  const node = el(inTable ? 'tbody' : 'section', { class: 'libgroup', data: { group: group.name } },
    parts);
  if (isOpen && !chunk) watch(node);
  return node;
}

function groupHead(group, isOpen, inTable) {
  const toggle = () => toggleGroup(group.name);
  const text = [el('span', { class: 'twist', 'aria-hidden': 'true', text: isOpen ? '▾' : '▸' }),
    el('b', { text: group.name }),
    el('span', { class: 'muted', text: ` · ${plural(group.count, 'game', 'games')}`
      + (group.bytes ? ` · ${group.bytes_human}` : '') })];
  const node = inTable
    ? el('tr', { class: 'grouphead toggle', onclick: toggle },
      el('td', { colspan: String(COLUMNS.length) }, text))
    : el('div', { class: 'grouphead toggle', onclick: toggle }, text);
  node.setAttribute('aria-expanded', String(isOpen));
  return pressable(node, toggle);
}

/* Under an open group: loading, what went wrong, or how many are still to come. */
function groupFoot(label, chunk, inTable) {
  let inner = null;
  if (!chunk || chunk.loading) {
    inner = el('span', { class: 'muted', text: 'Loading…' });
  } else if (chunk.error) {
    inner = [el('span', { style: 'color:var(--bad)', text: chunk.error }),
      el('button', { class: 'btn sm', text: 'Try again', onclick: () => fillGroup(label) })];
  } else if (chunk.rows.length < chunk.total) {
    const left = chunk.total - chunk.rows.length;
    inner = el('button', { class: 'btn sm', onclick: () => fillGroup(label),
      text: `Show ${count(Math.min(left, V.limit))} more · ${count(left)} left` });
  }
  if (!inner) return null;
  return inTable
    ? el('tr', { class: 'groupfoot' }, el('td', { colspan: String(COLUMNS.length) }, inner))
    : el('div', { class: 'groupfoot' }, inner);
}

function toggleGroup(label) {
  if (V.open.has(label)) V.open.delete(label);
  else V.open.add(label);
  saveOpen();
  redraw(label);
}

function redraw(label) {
  const old = sections.get(label);
  const group = V.outline.find((item) => item.name === label);
  if (!old || !group || !old.isConnected) return;
  const fresh = groupSection(group);
  old.replaceWith(fresh);
  sections.set(label, fresh);
}

/* An open group fetches its games when it comes near the screen, so "Expand all"
   over a thousand makers asks for the few in view, not for all of them. */
function watch(node) {
  if (typeof IntersectionObserver === 'undefined') {
    setTimeout(() => fillGroup(node.dataset.group));
    return;
  }
  if (!watcher) {
    watcher = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        watcher.unobserve(entry.target);
        fillGroup(entry.target.dataset.group);
      }
    }, { rootMargin: '600px 0px' });
  }
  watcher.observe(node);
}

/* The next page of one group's games, added under the ones already shown. */
async function fillGroup(label) {
  const chunk = V.chunks.get(label) || { rows: [], total: 0, loading: false, error: '' };
  if (chunk.loading) return;
  chunk.loading = true;
  chunk.error = '';
  V.chunks.set(label, chunk);
  const mine = generation;
  redraw(label);
  try {
    const found = await fetchMachines({ ...filterParams(), group: V.group, within: label,
      offset: chunk.rows.length, limit: V.limit });
    if (mine !== generation) return;
    chunk.rows.push(...found.rows);
    chunk.total = found.total;
  } catch (error) {
    if (mine !== generation) return;
    chunk.error = error.message;
  }
  chunk.loading = false;
  redraw(label);
}

function setView(view) {
  V.view = view;
  store('marquee.view', view);
  // The toggle is built once; it has to follow the choice, or Table showed with
  // Posters still lit.
  const buttons = $('libViews')?.children || [];
  if (buttons.length === 2) {
    buttons[0].classList.toggle('on', view === 'posters');
    buttons[1].classList.toggle('on', view === 'table');
  }
  V.offset = 0;
  load();
}

export function fillGenres(select, plan) {
  if (!select || !plan) return;
  // The count is what the selection asks for, not what happens to be downloaded:
  // on a set nothing has arrived for yet, every genre would otherwise read (0).
  // A genre on the exclude list has nothing in the library, so it sits at the bottom
  // under its own heading rather than reading "Board Game (1)" among the others and
  // then answering with an empty page.
  const kept = (plan.genres || []).filter((genre) => !genre.excluded);
  const out = (plan.genres || []).filter((genre) => genre.excluded);
  const label = (genre) => `${genre.name} (${count(genre.wanted ?? genre.machines)})`;
  const signature = [...kept.map(label), '--', ...out.map(label)].join('|');
  // Rebuilt only when it would actually differ; the page polls every few seconds and
  // replacing the options under an open menu closes it in the reader's face.
  if (select.dataset.signature === signature) return;
  select.dataset.signature = signature;
  const current = V.genre;
  clear(select);
  select.append(el('option', { value: '', text: 'All' }));
  kept.forEach((genre) => select.append(el('option', {
    value: genre.name, selected: genre.name === current, text: label(genre) })));
  if (out.length) {
    select.append(el('optgroup', { label: 'Left out of the library' },
      out.map((genre) => el('option', {
        value: genre.name, selected: genre.name === current, text: label(genre) }))));
  }
}

const FILTER_LABELS = {
  query: 'search', genre: 'genre', have: 'downloaded', condition: 'condition',
  state: 'check result', status: 'action', mature: 'adult', console: 'console',
};
const CONTROL_FOR = {
  query: 'libSearch', genre: 'libGenre', have: 'libHave', condition: 'libCondition',
  state: 'libState', status: 'libStatus', mature: 'libAdult', console: 'libConsole',
};
const WORDS = {
  have: { yes: 'on disk', no: 'not downloaded' },
  condition: { good: 'fully emulated', flawed: 'imperfect' },
  mature: { hide: 'adult hidden', only: 'adult only' },
  status: { new: 'copy over', update: 'replace', move: 'move', keep: 'leave alone' },
  state: { stale: 'out of date', incomplete: 'missing an inherited ROM',
    current: 'verified current', damaged: 'damaged', absent: 'file missing' },
  console: { runs: 'runs on the console', newer: 'needs a newer MAME',
    missing: 'console misses a ROM' },
};

function describeFilter(key, value) {
  if (key === 'query') return `“${value}”`;
  return (WORDS[key] || {})[value] || value;
}

/* Every active filter as a chip that can be dropped on its own: with seven controls,
   "nothing matches" without saying which one emptied the page is a dead end. */
function chips() {
  return Object.entries(CONTROL_FOR)
    .filter(([key]) => V[key])
    .map(([key]) => {
      const drop = el('button', { class: 'btn sm', title: `Drop the ${FILTER_LABELS[key]} filter` },
        `${FILTER_LABELS[key]}: ${describeFilter(key, V[key])} ✕`);
      drop.onclick = () => {
        V[key] = '';
        V.offset = 0;
        const control = $(CONTROL_FOR[key]);
        if (control) { control.value = ''; control.classList.remove('active'); }
        load();
      };
      return drop;
    });
}

/* ---------------- detail drawer ---------------- */

function fact(term, value) {
  return value === null || value === undefined || value === '' || value === 0
    ? [] : [el('dt', { text: term }), el('dd', {}, value)];
}

/* A drawer is a dialog: it says so, takes focus when it opens, keeps Tab inside it,
   and hands focus back to whatever opened it. Before, a keyboard user opened a game
   and went on tabbing through the page hidden underneath. */
let returnFocus = null;

function drawerShell(label) {
  returnFocus = document.activeElement;
  const scrim = el('div', { class: 'scrim', onclick: close, id: 'drawerScrim' });
  const panel = el('aside', { class: 'drawer', id: 'drawer', role: 'dialog',
                              'aria-modal': 'true', 'aria-label': label, tabindex: '-1',
                              onkeydown: keepTabInside });
  return { scrim, panel };
}

function mount(scrim, panel) {
  document.body.append(scrim, panel);
  panel.focus();
}

function keepTabInside(event) {
  if (event.key !== 'Tab') return;
  const panel = event.currentTarget;
  const stops = [...panel.querySelectorAll(
    'a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]')]
    .filter((node) => node.offsetParent !== null);
  if (!stops.length) { event.preventDefault(); return; }
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export async function open(name) {
  close();
  // Linkable from the library, where the drawer belongs. Opened from Selection it
  // used to rewrite the address to #library/<name>, and a reload then landed there.
  if (location.hash.startsWith('#library') && location.hash !== `#library/${name}`) {
    history.replaceState(null, '', `#library/${name}`);
  }
  const { scrim, panel } = drawerShell('Game details');
  panel.append(el('div', { class: 'scroll', text: 'Loading…' }));
  mount(scrim, panel);

  let m;
  try {
    m = await fetchMachine(name);
  } catch (error) {
    clear(panel);
    panel.append(el('div', { class: 'scroll' }, el('div', { class: 'banner bad', text: error.message })));
    return;
  }

  const controls = (m.controls || []).join(', ');
  const screen = [m.display, m.resolution, m.refresh ? `${m.refresh} Hz` : '',
    m.vertical ? 'vertical' : 'horizontal'].filter(Boolean).join(' · ');

  clear(panel);
  panel.append(
    el('header', {},
      el('div', {},
        el('h3', { text: m.description }),
        el('div', { class: 'sub', text: m.name })),
      el('button', { class: 'close', text: '×', onclick: close })),
    el('div', { class: 'scroll' },
      artFor(m),
      el('div', { class: 'rowflex', style: 'margin-bottom:16px' }, badges(m)),
      // Unticked on Selection, or dropped by a filter: still in the release, so
      // everything the XML says is here -- with why it is not in the library.
      m.left_out
        ? el('div', { class: 'banner info', style: 'margin-bottom:16px' },
            `Not in the library: ${m.reason_label || 'left out'}.`)
        : null,
      el('dl', { class: 'facts' },
        fact('Year', m.year),
        fact('Manufacturer', m.manufacturer),
        fact('Genre', m.genre),
        fact('Category', m.category),
        fact('Players', m.players),
        fact('Rating', m.rating ? `${stars(m.rating)}  ${m.rating} / 100 (bestgames.ini)` : ''),
        fact('Controls', [controls, m.buttons ? `${m.buttons} buttons` : ''].filter(Boolean).join(', ')),
        fact('Screen', screen),
        fact('Condition', conditionText(m)),
        fact('Checked', checkedText(m)),
        fact('On the console', consoleText(m)),
        fact('Parent', m.parent ? el('a', { href: '#', text: m.parent,
          onclick: (event) => { event.preventDefault(); open(m.parent); } }) : ''),
        fact(m.left_out ? 'Would go to' : 'Goes to', el('span', { class: 'mono', text: m.folder || 'the library’s top' })),
        // A game nothing has priced yet reads 0 B, which is not its size.
        fact('Total size', m.bytes ? m.bytes_human : ''),
        fact('Signature', el('span', { class: 'mono dim', text: m.signature })),
      ),
      // Only what is nowhere yet. `missing_disks` means "not in the torrent folder",
      // and a disk the library already holds was being reported missing from it.
      m.disks_to_fetch && m.disks_to_fetch.length
        ? el('div', { class: 'banner warn' },
            `${plural(m.disks_to_fetch.length, 'disk', 'disks')} not downloaded yet: ${m.disks_to_fetch.join(', ')}`)
        : null,
      // A game the library does not take has nothing to copy, and "none of its files
      // are on disk yet" would read as something to fix.
      m.left_out && !(m.files || []).length ? null : filesTable(m),
      m.clones && m.clones.length ? clonesBlock(m) : null));
}

function artFor(m) {
  return hero(m);
}

/* Two different answers to "where is it": what the download folder holds and is ready
   to copy, and what the library already holds. A machine that came from an older
   romset has the second and not the first, and reading only the first put "none of
   this machine's files are on disk yet" under a row marked `keep`. */
function filesTable(m) {
  const source = m.files || [];
  const library = m.library_files || [];
  if (!source.length && !library.length) {
    return el('div', { class: 'banner warn',
      text: 'None of this machine’s files are on disk yet.' });
  }
  const rows = source.length
    ? source.map((file) => [file.destination, file.bytes_human, ''])
    : library.map((file) => [file.destination, file.bytes_human,
      file.moving_to ? `→ ${file.moving_to}` : '']);
  return el('div', { class: 'panel', style: 'margin:0' },
    el('h2', {}, 'Files',
      el('span', { class: 'sub',
        text: source.length ? `${source.length} ready to copy`
          : `${library.length} in the library` })),
    el('div', { class: 'body tight' },
      el('table', { class: 'grid' },
        el('tbody', {}, rows.map(([path, size, moving]) =>
          el('tr', { style: 'cursor:default' },
            el('td', { class: 'mono', style: 'font-size:12px' },
              el('div', { text: path }),
              moving ? el('div', { class: 'dim', text: moving }) : null),
            el('td', { class: 'num nowrap', text: size })))))));
}

function clonesBlock(m) {
  return el('div', { style: 'margin-top:18px' },
    el('div', { class: 'muted', style: 'margin-bottom:8px', text: 'Other versions' }),
    el('div', { class: 'rowflex' }, m.clones.map((name) => el('button', {
      class: 'btn sm ghost', text: name, onclick: () => open(name),
    }))));
}

export function close() {
  const open = document.getElementById('drawer');
  document.getElementById('drawer')?.remove();
  document.getElementById('drawerScrim')?.remove();
  if (open && location.hash.startsWith('#library/')) {
    history.replaceState(null, '', '#library');
  }
  if (open && returnFocus && document.contains(returnFocus)) returnFocus.focus();
  if (open) returnFocus = null;
}

document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });

export { human };

/* Downloading what the filters are showing ----------------------------------
   Two passes, always. The first prices the selection -- which means putting the
   release in the download client stopped, reading its file table and touching none of
   its content -- and the second commits. Nobody should discover after the fact that a
   click added 1.3 TB to their queue. */

function currentFilters() {
  return { query: V.query, genre: V.genre, status: V.status, mature: V.mature,
           have: V.have, condition: V.condition, state: V.state, console: V.console,
           category: V.category || '' };
}

async function downloadDrawer() {
  close();
  const { scrim, panel } = drawerShell('Download these games');
  const body = el('div', { class: 'scroll' });
  panel.append(
    el('header', {},
      el('div', {}, el('h3', { text: 'Download these games' }),
        el('div', { class: 'sub', text: `${count(V.total)} in view` })),
      el('button', { class: 'close', text: '×', 'aria-label': 'Close', onclick: close })),
    body);
  mount(scrim, panel);

  clear(body);
  body.append(
    el('div', { class: 'muted', text: 'Reading the release…' }),
    el('div', { class: 'hint', text:
      'The set is added to the download client stopped, so only its list of files '
      + 'arrives. Nothing is fetched until you confirm.' }));

  let quote;
  try {
    quote = await post('/api/download', { filters: currentFilters(), dry_run: true });
  } catch (error) {
    clear(body);
    body.append(el('div', { class: 'banner bad', text: error.message }));
    return;
  }

  clear(body);
  if (quote.nothing) {
    body.append(el('div', { class: 'banner good', text: quote.message }));
    return;
  }

  const parts = quote.parts || [];
  append(body,
    el('div', { class: 'stat big-stat' },
      el('b', { text: quote.bytes_human }),
      el('span', { class: 'muted', text: `to download for ${plural(quote.chosen, 'game', 'games')}` })),
    el('div', { class: 'hint', text:
      `${count(quote.machines)} ROM${quote.machines === 1 ? '' : 's'}`
      + (quote.disks ? ` and ${count(quote.disks)} disk${quote.disks === 1 ? '' : 's'}` : '')
      + ` — the published sets total ${quote.set_bytes_human}.` }),
    estimateText(quote.estimate)
      ? el('div', { class: 'hint', text: `Arriving in ${estimateText(quote.estimate)}` }) : null,
    el('table', { class: 'grid', style: 'margin:16px 0' },
      el('tbody', {}, parts.map((part) => el('tr', { style: 'cursor:default' },
        el('td', {}, el('b', { text: part.kind === 'chds' ? 'Disks' : 'ROMs' }),
          el('small', { class: 'dim', text: part.release || '' })),
        el('td', { class: 'num nowrap', text: part.error ? '—' : `${plural(part.files, 'file', 'files')}` }),
        el('td', { class: 'num nowrap', text: part.error ? '' : part.bytes_human })))))
  );

  const unavailable = parts.filter((part) => part.missing_count);
  if (unavailable.length) {
    body.append(el('div', { class: 'banner warn', text:
      unavailable.map((part) => `${part.missing_count} not in ${part.release}`).join('; ')
      + '. The CHD set trails the ROM set by a release or two, so a brand new machine’s '
      + 'disk is simply not published yet.' }));
  }
  for (const part of parts.filter((one) => one.error)) {
    body.append(el('div', { class: 'banner warn', text: part.error }));
  }

  const go = el('button', { class: 'btn primary', text: 'Download them' });
  go.onclick = async () => {
    go.disabled = true;
    go.textContent = 'Asking the client…';
    try {
      const done = await post('/api/download', { filters: currentFilters() });
      clear(body);
      append(body,
        el('div', { class: 'banner good', text:
          `Queued — ${done.bytes_human} across ${(done.parts || []).length} torrent(s).` }),
        el('div', { class: 'hint', text:
          'Watch it on the Activity page. When it has finished, build a plan and '
          + 'transfer it into the library.' }),
        whereItLands(done.parts || []));
    } catch (error) {
      go.disabled = false;
      go.textContent = 'Download them';
      body.append(el('div', { class: 'banner bad', text: error.message }));
    }
  };
  body.append(el('div', { class: 'rowflex' }, go,
    el('button', { class: 'btn', text: 'Cancel', onclick: close })));
}

/* Where the client is putting it, and a way to point the library at it.

   On a fresh install nobody knows the folder's name in advance -- a torrent lands in
   one named after itself, below whatever save path the client is configured with --
   and a settings page cannot browse to a folder that does not exist yet. */
/* MAME's own verdict, in its own words. Everything in the library has passed the
   working filter, so this is never "does not run" -- it is what is imperfect about a
   machine that does. */
function conditionText(m) {
  if (!m.condition || !m.condition.length) {
    return m.driver_status === 'good' ? 'Fully emulated' : (m.driver_status || '');
  }
  return m.condition.join(', ');
}

/* What the last check of this file against the release found, in its own words. */
/* Only when it does not run: a line saying "runs" under ten thousand games is noise. */
function consoleText(m) {
  const version = state.data.resolution?.console?.version;
  if (m.console === 'newer') return `MAME ${version || 'on the console'} does not have this machine`;
  if (m.console === 'missing') {
    return `MAME ${version || 'on the console'} also wants ${(m.console_detail || []).join(', ')}, which this set's zip does not hold`;
  }
  return '';
}

function checkedText(m) {
  if (!m.state) return '';
  if (m.state === 'current') return 'Matches the release';
  const detail = (m.state_detail || []).join(', ');
  const label = m.state === 'stale' ? 'Out of date'
    : m.state === 'incomplete' ? 'Missing an inherited ROM'
      : m.state === 'damaged' ? 'Cannot be read' : m.state;
  return detail ? `${label} — ${detail}` : label;
}

function landingRow(part) {
  const label = part.kind === 'chds' ? 'CHD' : 'ROM';
  const use = el('button', { class: 'btn sm', text: `Use as ${label} folder` });
  use.onclick = async () => {
    use.disabled = true;
    try {
      await post('/api/save', part.kind === 'chds'
        ? { chd_dir: part.path } : { rom_dir: part.path });
      use.textContent = 'Set';
    } catch (error) {
      use.disabled = false;
      use.textContent = error.message;
    }
  };
  const where = el('div', { style: 'flex:1;min-width:0' },
    el('b', { text: part.kind === 'chds' ? 'Disks' : 'ROMs' }),
    el('div', { class: 'mono dim', style: 'word-break:break-all', text: part.path }));
  const row = el('div', { class: 'rowflex', style: 'padding:10px 0' }, where, use);
  if (part.path_visible === false) {
    use.disabled = true;
    return el('div', {}, row, el('div', { class: 'banner warn', text:
      'That folder is not visible from here. The download will finish and the library '
      + 'step will find nothing. Add a remote path mapping in Settings → Download '
      + 'client so this app can read what the client writes.' }));
  }
  return row;
}

function whereItLands(parts) {
  const known = parts.filter((part) => part.path);
  if (!known.length) return null;
  return el('div', { class: 'panel', style: 'margin:16px 0 0' },
    el('h2', {}, 'Where it is going'),
    el('div', { class: 'body tight' }, known.map(landingRow)));
}
