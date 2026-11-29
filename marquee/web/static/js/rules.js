/* The rules on the Selection page: which versions, regions, controls and kinds of
   game the library takes. They used to sit in Settings beside the folders and the
   download client, which are set once; these are changed whenever the selection is.

   The fields keep their ids, and settings.values() reports them with everything
   else, so a Save from either page and the "has the plan moved on?" check see one
   form, wherever its fields are drawn. */

import { $, clear, el, keepFocus, more } from './util.js';
import { post } from './api.js';
import { changedRules } from './rules-model.js';

let current = null;
let changed = null;

export function adopt(config) { current = config || {}; }

/* app.js redraws the Save button and the plan pill when a rule moves. */
export function onChange(fn) { changed = fn; }
const notify = () => changed?.();

/* Only what is on screen, like settings.values(). */
export function values() {
  const read = (id) => ($(id) ? $(id).value.trim() : undefined);
  const checked = (id) => ($(id) ? $(id).checked : undefined);
  const out = {
    parents_only: checked('parents_only'),
    preferred_regions: $('preferredRegions') ? [...regionOrder] : undefined,
    allow_mature: checked('allow_mature'),
    console_mame_version: read('console_mame_version'),
    cabinet_controls: $('cabinetControls') ? [...cabinetHave] : undefined,
    max_buttons: $('max_buttons') ? Number($('max_buttons').value) : undefined,
    cabinet_screen: read('cabinet_screen'),
  };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

export function unsaved(saved) { return changedRules(saved || {}, values()); }

/* Whether anything was changed on screen since the panel was drawn. Measured against
   the config it was drawn from, not the newest one: a rule saved from another tab
   makes the screen differ from the file without anyone having touched it here. */
let drawnFrom = null;
export function edited() { return drawnFrom !== null && changedRules(drawnFrom, values()); }

export function render(host) {
  if (!host) return;
  clear(host);
  // Never drawn before the settings arrive: an empty field reads as a cleared one,
  // and a Save from that state would clear it.
  if (current === null) {
    host.append(el('div', { class: 'muted', style: 'padding:14px', text: 'Reading settings…' }));
    return;
  }
  const config = current;
  drawnFrom = config;
  host.append(el('div', { class: 'panel rules' },
    el('h2', {}, 'Rules', el('span', { class: 'sub', text: 'for every genre' })),
    el('div', { class: 'body' },
      el('div', { class: 'fld' },
        el('span', { class: 'fld-label' }, el('b', { text: 'The console’s MAME' }),
          more('Batocera ships its own MAME, often a few releases behind. Games it does not '
            + 'have, and games whose zip lacks a ROM it still asks for, are filed under '
            + 'their own folders instead of among the ones that start. Nothing is deleted; '
            + 'they move back when this changes. The folder names are under Settings › Advanced.', 'More about the console’s MAME')),
        el('div', { id: 'consoleVersionBox' })),
      regionsField(config),
      // The "?" sits outside the label: a click on it inside one ticks the box.
      el('div', { class: 'check-row' },
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', id: 'parents_only', checked: config.parents_only }),
          el('span', {}, el('b', { text: 'One game, one ROM' }),
            el('div', { class: 'hint', text: 'Each game’s parent only; other revisions stay out.' }))),
        more('On MAME 0.289 that is 7,538 fewer machines and 80 GB less — '
          + 'Dragon’s Lair alone ships four revisions at 11.5 GB each. A game whose '
          + 'parent did not survive the filters keeps one version, so nothing disappears.', 'More about one game, one ROM')),
      el('label', { class: 'check' },
        el('input', { type: 'checkbox', id: 'allow_mature', checked: config.allow_mature }),
        el('span', {}, el('b', { text: 'Adult titles' }),
          el('div', { class: 'hint', text: 'Filed under their own folder.' }))),
      cabinetField(config))));
  host.onchange = notify;
  renderConsoleVersions(lastList);
}

/* ---------------- the console's MAME ---------------- */

/* Only its XML is needed -- nothing is categorised by it -- so any release with a
   published XML will do. */
let lastList = [];
let versionsAsked = false;

export function renderConsoleVersions(list) {
  lastList = list || [];
  const box = $('consoleVersionBox');
  if (!box) return;
  const chosen = $('console_mame_version')
    ? $('console_mame_version').value : (current?.console_mame_version || '');
  const signature = lastList.map((entry) => entry.version).join('|');
  // Polled every few seconds; rebuilding the <select> under an open menu closes it.
  if (box.dataset.signature === signature && $('console_mame_version')) return;
  box.dataset.signature = signature;
  clear(box);
  const select = el('select', { id: 'console_mame_version' },
    el('option', { value: '', text: 'The same as the set' }),
    lastList.filter((entry) => entry.xml).map((entry) => el('option', {
      value: entry.version, text: `MAME ${entry.version}`, selected: entry.version === chosen })));
  if (chosen && !lastList.some((entry) => entry.version === chosen)) {
    select.append(el('option', { value: chosen, text: `MAME ${chosen}`, selected: true }));
  }
  box.append(select);
  if (!lastList.length && !versionsAsked) {
    versionsAsked = true;
    post('/api/versions').catch(() => {});
  }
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
  const redraw = () => { keepFocus(box, draw); notify(); };
  const move = (index, step) => {
    const [region] = regionOrder.splice(index, 1);
    regionOrder.splice(index + step, 0, region);
    redraw();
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
          onclick: () => { regionOrder.splice(index, 1); redraw(); } })))
      : el('span', { class: 'muted small', text: 'Off — every version is kept, whatever its region.' })));
    const rest = known.filter((region) => !regionOrder.includes(region));
    box.append(el('div', { class: 'chips offer' },
      regionOrder.length ? null : el('button', { type: 'button', class: 'btn sm',
        text: 'World, USA, Europe',
        data: { focus: 'preset' },
        onclick: () => { regionOrder = ['World', 'USA', 'Europe']; redraw(); } }),
      rest.map((region) => el('button', { type: 'button', class: 'chip add', text: `+ ${region}`,
        data: { focus: `add:${region}` },
        onclick: () => { regionOrder.push(region); redraw(); } }))));
  };
  draw();
  return el('div', { class: 'fld' },
    el('span', { class: 'fld-label' }, el('b', { text: 'Preferred regions' }),
      el('em', { text: ' — best first' }),
      more('A version from another region is left out when the game has one from these; a game '
        + 'released only elsewhere stays. A country counts as its continent (UK as Europe, '
        + 'Korea as Asia). With One game, one ROM, the first region that has a version wins.', 'More about preferred regions')),
    box);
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
  const redraw = () => { keepFocus(box, draw); notify(); };
  const draw = () => {
    clear(box);
    box.append(el('div', { class: 'chips' }, groups.map((group) => {
      const on = cabinetHave.has(group.key);
      return el('button', { type: 'button', class: `chip toggle ${on ? 'on' : ''}`,
        'aria-pressed': on ? 'true' : 'false', title: `MAME: ${group.types.join(', ')}`,
        data: { focus: `toggle:${group.key}` },
        onclick: () => {
          if (on) cabinetHave.delete(group.key); else cabinetHave.add(group.key);
          redraw();
        } },
      el('span', { class: 'tick', 'aria-hidden': 'true', text: on ? '✓' : '' }),
      el('span', { class: 'chip-text', text: group.label }));
    })));
    box.append(el('div', { class: 'chips offer' },
      CABINETS.map(([label, keys]) => el('button', { type: 'button', class: 'btn sm', text: label,
        data: { focus: `preset:${label}` },
        onclick: () => { cabinetHave = new Set(keys); redraw(); } })),
      cabinetHave.size ? el('button', { type: 'button', class: 'btn sm ghost', text: 'No rule',
        data: { focus: 'none' },
        onclick: () => { cabinetHave = new Set(); redraw(); } }) : null),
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
