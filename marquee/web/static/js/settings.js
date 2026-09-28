/* Settings, in the sections Sonarr puts them in: where the files go, what fetches
   them, and where releases come from. */

import { $, append, clear, el } from './util.js';
import { browse, post, state, testClient } from './api.js';

let current = null;
let refreshHook = null;

export function adopt(config) {
  current = config || {};
  refreshIgnored(current.ignore_paths || []);
}

/* Redraw a box without losing the keyboard's place: the control that had focus is
   found again by its data-focus key, or the box's first control takes it. Without
   this every tick, move or remove sent focus back to the top of the page. */
function keepFocus(box, draw) {
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  draw();
  if (had === null || had === undefined) return;
  const again = box.querySelector(`[data-focus="${CSS.escape(had)}"]`)
    || box.querySelector('button:not([disabled])');
  again?.focus();
}

/* app.js owns the releases poll; the Fetch button here has to be able to start it,
   or the table it fetched never appears until the page is reloaded. */
export function onRefreshReleases(fn) { refreshHook = fn; }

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
    parents_only: checked('parents_only'),
    preferred_regions: $('preferredRegions') ? [...regionOrder] : undefined,
    cabinet_controls: $('cabinetControls') ? [...cabinetHave] : undefined,
    max_buttons: $('max_buttons') ? Number($('max_buttons').value) : undefined,
    cabinet_screen: read('cabinet_screen'),
    library_layout: read('library_layout'),
    write_gamelist: checked('write_gamelist'),
    copy_artwork: checked('copy_artwork'),
    allow_mature: checked('allow_mature'),
    mature_rom_folder: read('mature_rom_folder'),
    mame_version: read('mame_version'),
    console_mame_version: read('console_mame_version'),
    version_mismatch_folder: read('version_mismatch_folder'),
    missing_rom_folder: read('missing_rom_folder'),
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
  return el('label', { class: 'fld' },
    el('span', {}, 'Hardlink or copy', el('em', { text: ' — how files get into the library' })),
    select,
    el('div', { class: 'hint', text: `${saved === 'auto' ? now + ' ' : ''}A hardlinked file is `
      + 'the same file as the torrent’s: a tool that repairs sets in place (clrmamepro, '
      + 'RomVault) would change the seed too. Marquee itself never writes into a library file.' }));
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
   next transfer renames each file into place, and the Transfer page says how many
   before anything moves. */
function layoutField(config) {
  const saved = config.library_layout || 'categorised';
  const select = el('select', { id: 'library_layout' },
    [['categorised', 'Genre / Category folders'], ['flat', 'All games in one folder']]
      .map(([value, text]) => el('option', { value, text, selected: saved === value })));
  return el('label', { class: 'fld' },
    el('span', {}, 'Library layout', el('em', { text: ' — how games are filed in the library' })),
    select,
    el('div', { class: 'hint', text:
      'One folder is what MAME itself, RetroArch and most frontends read. The adult and '
      + '“needs a newer MAME” folders stay folders either way. Changing this moves the '
      + 'files already there on the next transfer — renames only, nothing is copied again.' }));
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
  renderConsoleVersions(list);
  if (versions && versions.running && !list.length) {
    box.append(el('div', { class: 'hint', text: 'Reading the list of releases…' }));
  } else if (versions && versions.error && !list.length) {
    box.append(el('div', { class: 'hint', text: `Could not read the release list: ${versions.error}. Type the version into settings.ini, or leave Automatic.` }));
  } else if (!list.length) {
    post('/api/versions').catch(() => {});
  }
}

function current_() { return current ? current.mame_version : ''; }

/* The MAME the console runs. Only its XML is needed -- nothing is categorised by it --
   so any release with a published XML will do. */
function renderConsoleVersions(list) {
  const box = $('consoleVersionBox');
  if (!box) return;
  const chosen = $('console_mame_version')
    ? $('console_mame_version').value : (current?.console_mame_version || '');
  const signature = list.map((entry) => entry.version).join('|');
  if (box.dataset.signature === signature && $('console_mame_version')) return;
  box.dataset.signature = signature;
  clear(box);
  const select = el('select', { id: 'console_mame_version' },
    el('option', { value: '', text: 'The same as the set' }),
    list.filter((entry) => entry.xml).map((entry) => el('option', {
      value: entry.version, text: `MAME ${entry.version}`, selected: entry.version === chosen })));
  if (chosen && !list.some((entry) => entry.version === chosen)) {
    select.append(el('option', { value: chosen, text: `MAME ${chosen}`, selected: true }));
  }
  box.append(select);
}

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

  host.append(
    el('div', { class: 'panel' },
      el('h2', {}, 'Media management',
        el('span', { class: 'sub', text: 'where the romset is, and where the library goes' })),
      el('div', { class: 'body' },
        folderField('rom_dir', 'ROM folder', 'the flat folder of .zip files', config.rom_dir),
        folderField('chd_dir', 'CHD folder', 'one subfolder per machine — leave empty to use the ROM folder', config.chd_dir),
        folderField('copy_path', 'Library', 'local path, or smb://host/share/path — Test reaches it',
          config.copy_path, { testable: true }),
        layoutField(config),
        el('label', { class: 'fld' },
          el('span', {}, 'MAME release', el('em', { text: ' — the XML and catlist are fetched for exactly this version' })),
          el('div', { id: 'mameVersionBox' })),
        hardlinkField(config),
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', id: 'parents_only', checked: config.parents_only }),
          el('span', {}, el('b', { text: 'One game, one ROM' }),
            el('div', { class: 'hint', text:
              'Keep each game\u2019s parent and leave its other revisions out. On MAME '
              + '0.289 that is 7,538 fewer machines and 80 GB less \u2014 Dragon\u2019s Lair '
              + 'alone ships four revisions at 11.5 GB each. A game whose parent did '
              + 'not survive the filters keeps one version, so nothing disappears.' }))),
        regionsField(config),
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', id: 'allow_mature', checked: config.allow_mature }),
          el('span', {}, el('b', { text: 'Include adult titles' }),
            el('div', { class: 'hint', text: 'Filed under their own folder.' }))),
        field('mature_rom_folder', 'Adult folder', null, config.mature_rom_folder),
        ignoreField(config))),

    el('div', { class: 'panel' },
      el('h2', {}, 'On the console',
        el('span', { class: 'sub', text: 'what EmulationStation sees' })),
      el('div', { class: 'body' },
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', id: 'write_gamelist',
            checked: config.write_gamelist }),
          el('span', {}, el('b', { text: 'Write gamelist.xml' }),
            el('div', { class: 'hint', text:
              'One list at the root of the library, so the console shows '
              + '\u201cMetal Slug - Super Vehicle-001, 1996, Nazca, 2 players\u201d '
              + 'instead of \u201cmslug\u201d. Everything in it is already known \u2014 '
              + 'nothing is scraped.' }))),
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', id: 'copy_artwork',
            checked: config.copy_artwork }),
          el('span', {}, el('b', { text: 'Copy artwork into the library' }),
            el('div', { class: 'hint', text:
              'Place the downloaded pictures beside the games so the console shows '
              + 'them. Download them first from the Library page.' }))),
        el('label', { class: 'fld' },
          el('span', {}, 'The console\u2019s MAME',
            el('em', { text: ' — when it is older than the set' })),
          el('div', { id: 'consoleVersionBox' }),
          el('div', { class: 'hint', text:
            'Batocera ships its own MAME, often a few releases behind. Games it does not '
            + 'have, and games whose zip lacks a ROM it still asks for, are filed under '
            + 'their own folders instead of among the ones that start. Nothing is deleted; '
            + 'they move back when this changes.' })),
        el('div', { class: 'rowflex', style: 'gap:14px;align-items:flex-start' },
          el('div', { style: 'flex:1' }, field('version_mismatch_folder', 'Needs a newer MAME',
            null, config.version_mismatch_folder)),
          el('div', { style: 'flex:1' }, field('missing_rom_folder', 'Missing a ROM',
            null, config.missing_rom_folder))),
        cabinetField(config))),

    el('div', { class: 'panel' },
      el('h2', {}, 'Download client',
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
          'the torrent folder as THIS app sees it (its mount in this container)', config.download_dir),
        mappingsField(config))),

    el('div', { class: 'panel' },
      el('h2', {}, 'Indexer', el('span', { class: 'sub', text: 'Pleasuredome' })),
      el('div', { class: 'body' },
        el('p', { class: 'muted', style: 'margin-top:0' },
          'Releases come from the public Pleasuredome index. Only the non-merged full ROM '
          + 'set and the merged CHD set are used to build a library — non-merged zips are '
          + 'self-contained, which is what makes picking single games work.'),
        el('div', { id: 'releaseList' }))),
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

export function renderReleases(payload) {
  const host = $('releaseList');
  if (!host) return;
  clear(host);

  if (payload?.running) {
    host.append(el('div', { class: 'muted', text: 'Reading the index…' }));
    return;
  }
  if (payload?.error) {
    host.append(el('div', { class: 'banner bad', text: payload.error }));
  }
  if (!payload?.data) {
    host.append(el('button', {
      class: 'btn', text: 'Fetch releases',
      onclick: async (event) => {
        event.target.disabled = true;
        event.target.textContent = 'Fetching…';
        try {
          await post('/api/releases/refresh');
          refreshHook?.();
        } catch (error) {
          event.target.disabled = false;
          event.target.textContent = error.message;
        }
      },
    }));
    return;
  }

  const full = payload.data.filter((release) => release.full_set);
  host.append(el('table', { class: 'grid' },
    el('thead', {}, el('tr', {},
      el('th', { text: 'Set' }), el('th', { text: 'Version' }),
      el('th', { text: 'Variant' }), el('th', { text: 'Infohash' }))),
    el('tbody', {}, payload.data.map((release) => el('tr', { style: 'cursor:default' },
      el('td', {}, el('b', { text: release.name }),
        release.from_version ? el('small', { class: 'dim', text: ` update from ${release.from_version}` }) : null),
      el('td', { class: 'mono', text: release.version }),
      el('td', { class: 'muted', text: release.variant || '-' }),
      el('td', { class: 'mono dim', style: 'font-size:11px', text: release.infohash.slice(0, 12) }))))));
  host.append(el('div', { class: 'hint' },
    `${full.length} full sets of ${payload.data.length} listed.`));
}

/* ---------------- preferred regions ---------------- */

/* Picked, not typed: the server lists the regions it can recognise, and the order
   they are picked in is the order one game one ROM ranks by. A text box took any
   spelling and hid below four lines of hint. */
let regionOrder = [];

function regionsField(config) {
  regionOrder = [...(config.preferred_regions || [])];
  const known = config.regions || [];
  const box = el('div', { id: 'preferredRegions' });
  const move = (index, step) => {
    const [region] = regionOrder.splice(index, 1);
    regionOrder.splice(index + step, 0, region);
    keepFocus(box, draw);
  };
  const draw = () => {
    clear(box);
    box.append(el('div', { class: 'chips' }, regionOrder.length
      ? regionOrder.map((region, index) => el('span', { class: 'chip on' },
        el('span', { class: 'rank', text: String(index + 1) }),
        el('span', { class: 'chip-text', text: region }),
        el('button', { type: 'button', class: 'mini', text: '‹', title: 'Earlier',
          'aria-label': `Move ${region} earlier`, disabled: index === 0,
          data: { focus: `up:${region}` }, onclick: () => move(index, -1) }),
        el('button', { type: 'button', class: 'mini', text: '›', title: 'Later',
          'aria-label': `Move ${region} later`, disabled: index === regionOrder.length - 1,
          data: { focus: `down:${region}` }, onclick: () => move(index, 1) }),
        el('button', { type: 'button', class: 'mini', text: '×', title: 'Remove',
          'aria-label': `Remove ${region}`, data: { focus: `remove:${region}` },
          onclick: () => { regionOrder.splice(index, 1); keepFocus(box, draw); } })))
      : el('span', { class: 'muted small', text: 'Off — every version is kept, whatever its region.' })));
    const rest = known.filter((region) => !regionOrder.includes(region));
    box.append(el('div', { class: 'chips offer' },
      regionOrder.length ? null : el('button', { type: 'button', class: 'btn sm',
        text: 'World, USA, Europe',
        data: { focus: 'preset' },
        onclick: () => { regionOrder = ['World', 'USA', 'Europe']; keepFocus(box, draw); } }),
      rest.map((region) => el('button', { type: 'button', class: 'chip add', text: `+ ${region}`,
        data: { focus: `add:${region}` },
        onclick: () => { regionOrder.push(region); keepFocus(box, draw); } }))));
  };
  draw();
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' }, el('b', { text: 'Preferred regions' }),
      el('em', { text: ' — best first' })),
    box,
    el('div', { class: 'hint', text:
      'A version from another region is left out when the game has one from these; a game '
      + 'released only elsewhere stays. A country counts as its continent (UK as Europe, '
      + 'Korea as Asia). With One game, one ROM, the first region that has a version wins.' }));
}

/* ---------------- what the cabinet can play ---------------- */

/* The controls a cabinet has, switched on and off rather than typed; a game needing
   one that is off goes to Left out with the reason. Nothing switched on is no rule. */
let cabinetHave = new Set();

/* The casino and mahjong panel is on in both: whether those games are wanted is the
   genre choice's to say. Measured on the live selection, leaving it off took 2,069
   slot, gambling and mahjong machines with it -- two thirds of what a gamepad
   "could not play". */
const CABINETS = [
  ['Gamepad', ['joystick', 'twin', 'wheel', 'panel']],
  ['Arcade stick', ['joystick', 'panel']],
];

function cabinetField(config) {
  cabinetHave = new Set(config.cabinet_controls || []);
  const groups = config.control_groups || [];
  const box = el('div', { id: 'cabinetControls' });
  const draw = () => {
    clear(box);
    box.append(el('div', { class: 'chips' }, groups.map((group) => {
      const on = cabinetHave.has(group.key);
      return el('button', { type: 'button', class: `chip toggle ${on ? 'on' : ''}`,
        'aria-pressed': on ? 'true' : 'false', title: `MAME: ${group.types.join(', ')}`,
        data: { focus: `toggle:${group.key}` },
        onclick: () => {
          if (on) cabinetHave.delete(group.key); else cabinetHave.add(group.key);
          keepFocus(box, draw);
        } },
      el('span', { class: 'tick', 'aria-hidden': 'true', text: on ? '✓' : '' }),
      el('span', { class: 'chip-text', text: group.label }));
    })));
    box.append(el('div', { class: 'chips offer' },
      CABINETS.map(([label, keys]) => el('button', { type: 'button', class: 'btn sm', text: label,
        data: { focus: `preset:${label}` },
        onclick: () => { cabinetHave = new Set(keys); keepFocus(box, draw); } })),
      cabinetHave.size ? el('button', { type: 'button', class: 'btn sm ghost', text: 'No rule',
        data: { focus: 'none' },
        onclick: () => { cabinetHave = new Set(); keepFocus(box, draw); } }) : null),
    el('div', { class: 'hint', text: cabinetHave.size
      ? 'A game that needs a control switched off here goes to Left out, with the reason.'
      : 'Off — every game is kept, whatever controls it needs.' }));
  };
  draw();
  // A count written into settings.ini by hand that the menu does not list is offered
  // as it is; shown as "Any", one Save would have quietly lifted the limit.
  const saved = Number(config.max_buttons || 0);
  const counts = [[0, 'Any number'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'],
    [6, '6'], [8, '8']];
  if (!counts.some(([value]) => value === saved)) {
    counts.push([saved, String(saved)]);
    counts.sort((a, b) => a[0] - b[0]);
  }
  const buttons = el('select', { id: 'max_buttons' },
    counts.map(([value, text]) => el('option', { value, text, selected: saved === value })));
  const screen = el('select', { id: 'cabinet_screen' },
    [['any', 'Either way'], ['horizontal', 'Horizontal only'], ['vertical', 'Vertical only']]
      .map(([value, text]) => el('option', { value, text,
        selected: (config.cabinet_screen || 'any') === value })));
  return el('div', { class: 'fld', style: 'margin-top:6px' },
    el('span', { class: 'fld-label' }, el('b', { text: 'The cabinet' }),
      el('em', { text: ' — the controls it has' })),
    box,
    el('div', { class: 'rowflex', style: 'gap:14px;align-items:flex-start;margin-top:12px' },
      el('label', { class: 'fld', style: 'flex:1;margin-bottom:0' },
        el('span', {}, 'Buttons per player'), buttons),
      el('label', { class: 'fld', style: 'flex:1;margin-bottom:0' },
        el('span', {}, 'Screen'), screen)));
}

/* ---------------- things in the library to leave alone ---------------- */

/* A list with a remove button on each entry, not a textarea: what is there is what
   is listed, and an entry cannot quietly pick up a stray space or a second line. */
let ignored = [];
// What the list was drawn from, and how to draw it again: the Transfer page's Ignore
// saves to this same list from elsewhere, and the Settings page stays in the DOM
// while hidden -- a Build plan from any page read the old list and undid the Ignore.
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
    el('span', { class: 'fld-label' }, el('b', { text: 'Leave alone in the library' })),
    list,
    el('div', { class: 'rowflex', style: 'margin-top:8px' },
      el('div', { style: 'flex:1' }, input),
      el('button', { type: 'button', class: 'btn sm', text: 'Add', onclick: add })),
    problem,
    el('div', { class: 'hint', text:
      'Files Marquee must never delete, move or count — a BIOS pack’s zips at the top of the '
      + 'library, say. The quickest way to add one is Ignore on the Transfer page’s delete '
      + 'list. Paths start at the library’s top; * never crosses a folder, so *.zip is '
      + 'every zip at the top level.' }));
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
   "needs both sides" then failed every Save and every Build plan -- from any page,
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
      el('em', { text: ' — usually not needed' })),
    mappingBox,
    el('div', { class: 'hint', text:
      'The torrent folder is normally found by its name inside the Download folder above, '
      + 'whatever qBittorrent calls its parent. Only when Test says a download would not be '
      + 'visible from here: pick qBittorrent’s folder on the left and the same folder as '
      + 'this app sees it on the right.' }));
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
