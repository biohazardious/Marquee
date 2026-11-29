/* Settings, in the sections Sonarr puts them in: where the files go, what fetches
   them, and where releases come from. */

import { $, append, clear, el, keepFocus, more } from './util.js';
import { browse, post, state, testClient } from './api.js';
import * as rules from './rules.js';

let current = null;

export function adopt(config) {
  current = config || {};
  refreshIgnored(current.ignore_paths || []);
}


/* Only what is actually on screen. A key left undefined is dropped by JSON.stringify,
   and the server leaves anything it was not sent alone -- so a save issued from
   somewhere else says nothing about the settings rather than saying they are empty.

   It used to fall back to the last adopted config, which reads as the same thing until
   that config has not arrived: then every field reported "" and one Save cleared the
   download client, its credentials and all three paths. Reporting nothing cannot do
   that; reporting a guess can. */
export function values() {
  const read = (id) => ($(id) ? $(id).value.trim() : undefined);
  const checked = (id) => ($(id) ? $(id).checked : undefined);
  const out = {
    rom_dir: read('rom_dir'), chd_dir: read('chd_dir'), copy_path: read('copy_path'),
    download_client: read('download_client'),
    download_username: read('download_username'),
    download_password: read('download_password'),
    download_dir: read('download_dir'),
    remote_path_mappings: $('remoteMappings') ? mappingText() : undefined,
    ignore_paths: $('ignoreList') ? ignoredWithPending() : undefined,
    hardlink: $('hardlink') ? { auto: 'auto', on: true, off: false }[$('hardlink').value] : undefined,
    library_layout: read('library_layout'),
    write_gamelist: checked('write_gamelist'),
    copy_artwork: checked('copy_artwork'),
    mature_rom_folder: read('mature_rom_folder'),
    mame_version: read('mame_version'),
    version_mismatch_folder: read('version_mismatch_folder'),
    missing_rom_folder: read('missing_rom_folder'),
    // The rules are drawn on the Selection page; they are still one form with these.
    ...rules.values(),
  };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

/* Automatic unless pinned: on exactly when a link from the torrent folder into the
   library works, which the server tries rather than guesses. The hint says what
   automatic currently comes to, so nobody has to know what a filesystem is. */
function hardlinkField(config) {
  const saved = config.hardlink === true ? 'on' : config.hardlink === false ? 'off' : 'auto';
  const select = el('select', { id: 'hardlink' },
    [['auto', 'Automatic'], ['on', 'Always hardlink'], ['off', 'Always copy']]
      .map(([value, text]) => el('option', { value, text, selected: saved === value })));
  const now = config.hardlink_effective
    ? 'Right now that means hardlinks: the library costs no extra space and seeding carries on.'
    : 'Right now that means copies: the torrent folder and the library cannot share a file.';
  // A div, not a label: the "?" is interactive and a label may hold only text and
  // its control. The <label for> keeps the select named.
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' },
      el('label', { for: 'hardlink', text: 'Hardlink or copy' }),
      el('em', { text: ' — how files get into the library' }),
      more('A hardlinked file is the same file as the torrent’s: a tool that repairs sets in '
        + 'place (clrmamepro, RomVault) would change the seed too. Marquee itself never writes '
        + 'into a library file.', 'More about hardlink or copy')),
    select,
    saved === 'auto' ? el('div', { class: 'hint', text: now }) : null);
}

function field(id, label, note, value, type = 'text') {
  return el('label', { class: 'fld' },
    el('span', {}, label, note ? el('em', { text: ` — ${note}` }) : null),
    el('input', { type, id, value: value ?? '' }));
}

const REMOTE = /^(smb|ftp|ftps|sftp|ssh):\/\//i;

function folderField(id, label, note, value, { testable = false } = {}) {
  const input = el('input', { type: 'text', id, value: value ?? '' });
  const result = el('div', { class: 'fld-result' });
  // A share on the console cannot be walked by the picker, and pretending to
  // (it opened at "/") is what lost a whole live test. A remote URL gets tested
  // instead; a local path can have both.
  const test = async () => {
    clear(result);
    result.append(el('div', { class: 'muted small', text: 'Reaching it…' }));
    try {
      const answer = await post('/api/destination/test', { copy_path: input.value.trim() });
      clear(result);
      result.append(el('div', { class: 'banner good', style: 'margin:8px 0 0',
        text: `✓ ${answer.message}${answer.writable === false ? ' Not writable.' : ''}` }));
    } catch (error) {
      clear(result);
      result.append(el('div', { class: 'banner bad', style: 'margin:8px 0 0', text: `✗ ${error.message}` }));
    }
  };
  const browse = () => (REMOTE.test(input.value.trim()) ? test() : picker(input));
  return el('label', { class: 'fld' },
    el('span', {}, label, note ? el('em', { text: ` — ${note}` }) : null),
    el('div', { class: 'rowflex' },
      el('div', { style: 'flex:1' }, input),
      el('button', { class: 'btn sm', text: 'Browse', onclick: browse }),
      testable ? el('button', { class: 'btn sm', text: 'Test', onclick: test }) : null),
    result);
}

/* Genre/Category folders, or every game at the top. Switching is not a copy: the
   next update renames each file into place, and the update preview says how many
   before anything moves. */
function layoutField(config) {
  const saved = config.library_layout || 'categorised';
  const select = el('select', { id: 'library_layout' },
    [['categorised', 'Genre / Category folders'], ['flat', 'All games in one folder']]
      .map(([value, text]) => el('option', { value, text, selected: saved === value })));
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' },
      el('label', { for: 'library_layout', text: 'Folders on the console' }),
      el('em', { text: ' — how games are filed' }),
      more('One folder is what MAME itself, RetroArch and most frontends read. The adult and '
        + '“needs a newer MAME” folders stay folders either way. Changing this moves the '
        + 'files already there on the next update — renames only, nothing is copied again.',
      'More about folders on the console')),
    select);
}

/* The release the romset is. Nothing else on this page matters as much: the XML and
   the catlist are fetched for exactly this version, and a fresh install with no
   version chosen used to stop with "could not find a mame*.xml". Left on Automatic,
   the folder name decides ("MAME 0.289 ROMs (non-merged)" says 0.289). */
let versions = null;

export function renderVersions(payload) {
  versions = payload || null;
  const box = $('mameVersionBox');
  if (!box) return;
  const current = ($('mame_version') && $('mame_version').value) ?? (current_() || '');
  const list = (versions && versions.data) || [];
  const signature = `${list.map((entry) => entry.version).join('|')}|${Boolean(versions && versions.running)}`;
  // Polled every few seconds; rebuilding the <select> under an open menu closes it.
  if (box.dataset.signature === signature && $('mame_version')) return;
  box.dataset.signature = signature;
  clear(box);
  const select = el('select', { id: 'mame_version' },
    el('option', { value: '', text: 'Automatic — from the folder name' }),
    list.filter((entry) => entry.usable).map((entry) => el('option', {
      value: entry.version, text: `MAME ${entry.version}`, selected: entry.version === current })));
  if (current && !list.some((entry) => entry.version === current)) {
    // Chosen before the list arrived, or a release the list does not know: still
    // shown, still selected, never silently dropped.
    select.append(el('option', { value: current, text: `MAME ${current}`, selected: true }));
  }
  box.append(select);
  rules.renderConsoleVersions(list);
  if (versions && versions.running && !list.length) {
    box.append(el('div', { class: 'hint', text: 'Reading the list of releases…' }));
  } else if (versions && versions.error && !list.length) {
    box.append(el('div', { class: 'hint', text: `Could not read the release list: ${versions.error}. Type the version into settings.ini, or leave Automatic.` }));
  } else if (!list.length) {
    post('/api/versions').catch(() => {});
  }
}

function current_() { return current ? current.mame_version : ''; }

export function render() {
  const host = $('settingsBody');
  if (!host) return;
  clear(host);
  // Never draw the form before the settings have arrived. Empty fields are
  // indistinguishable from cleared ones once they exist, and a Save from that state
  // wipes the configuration they were supposed to be showing.
  if (current === null) {
    host.append(el('div', { class: 'muted', style: 'padding:14px',
                            text: 'Reading settings…' }));
    return;
  }
  const config = current;

  // The version box is filled after the form is on the page, from the catalogue.
  queueMicrotask(() => renderVersions(versions));

  /* Connections first -- the three things set once -- and everything a first run can
     leave alone folded under Advanced. What kinds of game the library takes is the
     Selection page's: its Rules panel. */
  host.append(
    el('div', { class: 'panel' },
      el('h2', {}, 'Where the romset is'),
      el('div', { class: 'body' },
        folderField('rom_dir', 'ROM folder', 'the flat folder of .zip files', config.rom_dir))),

    el('div', { class: 'panel' },
      el('h2', {}, 'The console', el('span', { class: 'sub', text: 'where the library goes' })),
      el('div', { class: 'body' },
        folderField('copy_path', 'Library', 'a local path, or smb://host/share/path — Test reaches it',
          config.copy_path, { testable: true }),
        layoutField(config),
        el('div', { class: 'check-row' },
          el('label', { class: 'check' },
            el('input', { type: 'checkbox', id: 'write_gamelist', checked: config.write_gamelist }),
            el('span', {}, el('b', { text: 'Write gamelist.xml' }),
              el('div', { class: 'hint', text: 'Names, years and makers for EmulationStation.' }))),
          more('One list at the root of the library, so the console shows '
            + '“Metal Slug - Super Vehicle-001, 1996, Nazca, 2 players” '
            + 'instead of “mslug”. Everything in it is already known — '
            + 'nothing is scraped.', 'More about gamelist.xml')),
        el('div', { class: 'check-row' },
          el('label', { class: 'check' },
            el('input', { type: 'checkbox', id: 'copy_artwork', checked: config.copy_artwork }),
            el('span', {}, el('b', { text: 'Copy artwork into the library' }),
              el('div', { class: 'hint', text: 'Download the pictures first, from the Library page.' }))),
          more('The downloaded pictures are placed beside the games so the console shows them.', 'More about copying artwork')))),

    el('div', { class: 'panel' },
      el('h2', {}, 'Downloads',
        el('span', { class: 'sub', text: 'qBittorrent' }),
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn sm', id: 'testClient', text: 'Test', onclick: runTest })),
      el('div', { class: 'body' },
        el('div', { id: 'clientResult' }),
        field('download_client', 'URL', 'e.g. http://192.168.1.10:8080/', config.download_client),
        el('div', { class: 'rowflex', style: 'gap:14px;align-items:flex-start' },
          el('div', { style: 'flex:1' }, field('download_username', 'Username', null, config.download_username)),
          el('div', { style: 'flex:1' }, field('download_password', 'Password', null, config.download_password, 'password'))),
        folderField('download_dir', 'Download folder',
          'the torrent folder as this app sees it', config.download_dir))),

    // Closed until asked for; its fields are on the page all the same, so a Save
    // reports them as they are and never as cleared.
    el('details', { class: 'panel advanced' },
      // A span, not an h2: a summary's children are read as plain text, so a heading
      // in it would only mislead the outline.
      el('summary', {}, el('span', { class: 'summary-title' }, 'Advanced',
        el('span', { class: 'sub', text: 'usually right as they are' }))),
      el('div', { class: 'body' },
        folderField('chd_dir', 'CHD folder', 'leave empty to use the ROM folder', config.chd_dir),
        el('label', { class: 'fld' },
          el('span', {}, 'MAME release', el('em', { text: ' — the XML and catlist are fetched for exactly this version' })),
          el('div', { id: 'mameVersionBox' })),
        hardlinkField(config),
        field('mature_rom_folder', 'Adult folder', null, config.mature_rom_folder),
        el('div', { class: 'rowflex', style: 'gap:14px;align-items:flex-start' },
          el('div', { style: 'flex:1' }, field('version_mismatch_folder', 'Needs a newer MAME',
            'folder', config.version_mismatch_folder)),
          el('div', { style: 'flex:1' }, field('missing_rom_folder', 'Missing a ROM',
            'folder', config.missing_rom_folder))),
        ignoreField(config),
        mappingsField(config))),
  );
}

async function runTest() {
  const button = $('testClient');
  const result = $('clientResult');
  button.disabled = true;
  button.textContent = 'Testing…';
  clear(result);
  try {
    const answer = await testClient(values());
    loadClientPaths();
    result.append(el('div', { class: `banner ${answer.visible === false ? 'warn' : 'good'}`,
      text: `${answer.visible === false ? '!' : '✓'} ${answer.message}` }));
    if (answer.category_path) {
      // A category pinned to a folder is the usual reason a download errors on
      // the spot: the folder was this app's, not qBittorrent's. Offer the way out.
      const fix = el('button', { class: 'btn sm', style: 'margin-top:8px',
        text: `Let qBittorrent use its default folder (${answer.default_path || 'as set there'}) for the marquee category` });
      fix.onclick = async () => {
        fix.disabled = true;
        try {
          const done = await post('/api/client/category/reset', values());
          fix.replaceWith(el('div', { class: 'hint', text: `✓ ${done.message}` }));
        } catch (error) {
          fix.disabled = false;
          fix.textContent = error.message;
        }
      };
      result.append(fix);
    }
  } catch (error) {
    result.append(el('div', { class: 'banner bad', text: `✗ ${error.message}` }));
  } finally {
    button.disabled = false;
    button.textContent = 'Test';
  }
}

/* ---------------- things in the library to leave alone ---------------- */

/* A list with a remove button on each entry, not a textarea: what is there is what
   is listed, and an entry cannot quietly pick up a stray space or a second line. */
let ignored = [];
// What the list was drawn from, and how to draw it again: the update preview's Ignore
// saves to this same list from elsewhere, and the Settings page stays in the DOM
// while hidden -- working out the plan from any page read the old list and undid the Ignore.
let ignoredDrawn = [];
let ignoreRedraw = null;
let ignoreInput = null;

function tidyIgnore(text) {
  return (text || '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

/* The list, plus whatever is typed in the box and not yet added -- Save used to say
   "saved" and leave it behind. Something that leads out of the library is left for
   the box to complain about. */
function ignoredWithPending() {
  const pending = tidyIgnore(ignoreInput?.value);
  if (!pending || pending.split('/').includes('..') || ignored.includes(pending)) return [...ignored];
  return [...ignored, pending];
}

function refreshIgnored(list) {
  const same = (a, b) => a.length === b.length && a.every((entry, i) => entry === b[i]);
  if (!ignoreRedraw || !same(ignored, ignoredDrawn) || same(list, ignoredDrawn)) return;
  ignored = [...list];
  ignoredDrawn = [...list];
  ignoreRedraw();
}

function ignoreField(config) {
  ignored = [...(config.ignore_paths || [])];
  ignoredDrawn = [...ignored];
  const list = el('div', { id: 'ignoreList', class: 'chips' });
  const input = el('input', { type: 'text', placeholder: 'neogeo.zip  or  *.zip',
    'aria-label': 'A file or pattern to leave alone' });
  ignoreInput = input;
  const problem = el('div', { class: 'hint bad-text' });
  const draw = () => {
    clear(list);
    append(list, ignored.length
      ? ignored.map((entry, index) => el('span', { class: 'chip on mono' },
        el('span', { class: 'chip-text', text: entry }),
        el('button', { type: 'button', class: 'mini', text: '×', title: 'Remove',
          'aria-label': `Stop leaving ${entry} alone`, data: { focus: `remove:${entry}` },
          onclick: () => { ignored.splice(index, 1); keepFocus(list, draw); } })))
      : el('span', { class: 'muted small', text: 'Nothing — every file in the library is Marquee’s to manage.' }));
  };
  ignoreRedraw = draw;
  const add = () => {
    const entry = tidyIgnore(input.value);
    problem.textContent = '';
    if (!entry) return;
    if (entry.split('/').includes('..')) {
      problem.textContent = 'That leads out of the library; paths start at its top.';
      return;
    }
    if (!ignored.includes(entry)) ignored.push(entry);
    input.value = '';
    draw();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); add(); }
  });
  draw();
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' }, el('b', { text: 'Leave alone in the library' }),
      more('Files Marquee must never delete, move or count — a BIOS pack’s zips at the top of the '
        + 'library, say. The quickest way to add one is Ignore in the update preview’s delete '
        + 'list. Paths start at the library’s top; * never crosses a folder, so *.zip is '
        + 'every zip at the top level.', 'More about leaving files alone')),
    list,
    el('div', { class: 'rowflex', style: 'margin-top:8px' },
      el('div', { style: 'flex:1' }, input),
      el('button', { type: 'button', class: 'btn sm', text: 'Add', onclick: add })),
    problem);
}

/* ---------------- remote path mappings ---------------- */

/* Rows of pairs. The left side is a folder in qBittorrent's world, which cannot be
   browsed from here -- but qBittorrent already uses it, so it is picked from the
   folders the client reports. The right side is one of this app's, picked with the
   folder browser. Stored as the same "remote -> local" lines as before. */
let clientPaths = null;
let clientPathsError = '';
let mappingBox = null;
let mappingRowsSeed = [];

function parseMappings(text) {
  return (text || '').split('\n').map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const separator = ['->', '=>', '|'].find((mark) => line.includes(mark));
      if (!separator) return [line, ''];
      const at = line.indexOf(separator);
      return [line.slice(0, at).trim(), line.slice(at + separator.length).trim()];
    });
}

/* Only whole pairs. A row with one side empty was sent as it was, and the server's
   "needs both sides" then failed every Save and every plan -- from any page,
   with qBittorrent's side impossible to fill while the client was down. It is marked
   on the page instead, and left out until it is whole. */
function mappingText() {
  const rows = [...document.querySelectorAll('#remoteMappings .maprow')];
  const pairs = [];
  for (const row of rows) {
    const remote = row.querySelector('select').value;
    const local = row.querySelector('input').value.trim();
    row.classList.toggle('incomplete', Boolean(remote) !== Boolean(local));
    if (remote && local) pairs.push(`${remote} -> ${local}`);
  }
  return pairs.join('\n');
}

function mappingRow([remote, local]) {
  // The client's folders come without a trailing slash; a saved one with it would
  // otherwise sit in the menu as a second, identical-looking choice.
  remote = remote && remote !== '/' ? remote.replace(/\/+$/, '') : remote;
  const known = [...new Set([...(clientPaths || []), remote].filter(Boolean))].sort();
  const select = el('select', { 'aria-label': 'qBittorrent’s folder' },
    el('option', { value: '', text: clientPaths === null
      ? 'Reading qBittorrent’s folders…' : 'qBittorrent’s folder…' }),
    known.map((path) => el('option', { value: path, text: path, selected: path === remote })));
  const input = el('input', { type: 'text', readonly: true, value: local || '',
    placeholder: 'this app’s folder', 'aria-label': 'This app’s folder' });
  const row = el('div', { class: 'maprow' },
    select,
    el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
    el('div', { class: 'rowflex' },
      el('div', { style: 'flex:1' }, input),
      el('button', { type: 'button', class: 'btn sm', text: 'Browse', onclick: () => picker(input) })),
    el('button', { type: 'button', class: 'mini', text: '×', title: 'Remove this mapping',
      'aria-label': 'Remove this mapping', onclick: () => row.remove() }));
  return row;
}

function drawMappings(rows) {
  if (!mappingBox) return;
  clear(mappingBox);
  append(mappingBox,
    rows.map(mappingRow),
    clientPathsError && !(clientPaths || []).length
      ? el('div', { class: 'hint', text: `qBittorrent’s folders cannot be listed yet: ${clientPathsError}` })
      : null,
    el('div', { class: 'hint incomplete-note', text:
      'A row with one side empty is not saved until both are filled.' }),
    el('button', { type: 'button', class: 'btn sm', text: '+ Add a mapping',
      onclick: (event) => event.target.before(mappingRow(['', ''])) }));
}

/* The rows on screen, half-filled ones included, for a redraw that must keep them. */
function rowsOnScreen() {
  return [...mappingBox.querySelectorAll('.maprow')].map((row) =>
    [row.querySelector('select').value, row.querySelector('input').value.trim()]);
}

async function loadClientPaths() {
  const box = mappingBox;
  if (!box) return;
  let answer;
  try {
    answer = await post('/api/client/paths', values());
  } catch (error) {
    answer = { paths: [], error: error.message };
  }
  // Settings drawn again while this was out: it belongs to a box nobody sees.
  if (box !== mappingBox) return;
  clientPaths = answer.paths || [];
  clientPathsError = answer.error || '';
  // Read after the answer, not before: qBittorrent can take a minute to reply, and
  // a row added or browsed to meanwhile was drawn over by the rows as they had been.
  // An empty screen is an empty list -- not a cue to bring the saved rows back.
  drawMappings(box.isConnected ? rowsOnScreen() : mappingRowsSeed);
}

function mappingsField(config) {
  mappingRowsSeed = parseMappings(config.remote_path_mappings);
  mappingBox = el('div', { id: 'remoteMappings' });
  drawMappings(mappingRowsSeed);
  loadClientPaths();
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' }, el('b', { text: 'Remote path mappings' }),
      el('em', { text: ' — usually not needed' }),
      more('The torrent folder is normally found by its name inside the Download folder, '
        + 'whatever qBittorrent calls its parent. Only when the Downloads Test says a download '
        + 'would not be visible from here: pick qBittorrent’s folder on the left and the same '
        + 'folder as this app sees it on the right.', 'More about remote path mappings')),
    mappingBox);
}

/* ---------------- folder picker ---------------- */

async function picker(input) {
  const scrim = el('div', { class: 'scrim', onclick: () => shut() });
  const panel = el('aside', { class: 'drawer' });
  const body = el('div', { class: 'scroll' });
  const onKey = (event) => { if (event.key === 'Escape') shut(); };
  const shut = () => {
    scrim.remove(); panel.remove();
    document.removeEventListener('keydown', onKey);
  };
  document.addEventListener('keydown', onKey);

  panel.append(
    el('header', {}, el('div', {}, el('h3', { text: 'Choose a folder' })),
      el('button', { class: 'close', text: '×', onclick: shut })),
    body);
  document.body.append(scrim, panel);

  let here = input.value.trim() || '/';
  const show = async () => {
    clear(body);
    body.append(el('div', { class: 'muted', style: 'margin-bottom:10px' }, 'Loading…'));
    let listing;
    try {
      listing = await browse(here);
    } catch (error) {
      clear(body);
      body.append(el('div', { class: 'banner bad', text: error.message }));
      return;
    }
    here = listing.path;
    clear(body);
    append(body,
      // Somewhere to start from. In a container the useful paths are the mounted
      // volumes and there is no home directory to fall back on.
      el('div', { class: 'rowflex', style: 'margin-bottom:12px' },
        (listing.roots || []).map((root) => el('button', {
          class: `btn sm ${root === here ? 'primary' : ''}`, text: root,
          onclick: () => { here = root; show(); },
        }))),
      el('div', { class: 'mono', style: 'margin-bottom:12px;word-break:break-all', text: here }),
      el('div', { class: 'rowflex', style: 'margin-bottom:14px' },
        el('button', { class: 'btn primary sm', text: 'Use this folder',
          onclick: () => { input.value = here; shut(); } }),
        listing.parent ? el('button', { class: 'btn sm', text: '↑ Up',
          onclick: () => { here = listing.parent; show(); } }) : null),
      listing.note ? el('div', { class: 'banner warn', text: listing.note }) : null,
      el('div', { class: 'tree' }, (listing.entries || []).map((entry) => el('div', {
        class: 'row', onclick: () => { here = entry.path; show(); },
      }, el('span', { class: 'twist', text: '▸' }), el('span', { class: 'name', text: entry.name })))));
    if (!(listing.entries || []).length) {
      body.append(el('div', { class: 'empty', text: 'No subfolders here.' }));
    }
  };
  show();
}

export { state };
