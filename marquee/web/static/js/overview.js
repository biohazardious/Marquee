/* Overview: one answer to "where does my console stand, and what now?"

   A big line saying where things are, with the one button that moves them on; the
   three figures that matter (on the console, to download, room left), each opening
   its page; a list of problems only when there is one; and the last few updates.
   What to say is status.js's to work out -- it is tested there; this draws it. */

import { $, append, banner, clear, el, human, count, pressable } from './util.js';
import { post } from './api.js';
import { icon } from './icons.js';
import { nextStep, problems, tiles } from './status.js';

let navigate = null;
let update = null;

/* app.js owns navigation and the Update console action; the page only asks. */
export function onNavigate(fn) { navigate = fn; }
export function onUpdate(fn) { update = fn; }

const go = (page) => () => navigate?.(page);

let surveyAsked = false;

export function render(data) {
  const host = $('overviewBody');
  if (!host) return;
  clear(host);
  if (!data || !data.state) {
    host.append(el('div', { class: 'muted', style: 'padding:14px', text: 'Reading…' }));
    return;
  }
  // The folder walk tells the plan what is in the torrent folder. It used to run
  // only when the settings page asked for it.
  if (!surveyAsked && data.config?.rom_dir && data.survey && !data.survey.data
      && !data.survey.running) {
    surveyAsked = true;
    post('/api/survey', {}).catch(() => {});
  }
  append(host, hero(data), figures(data), problemList(data), historyPanel(data));
}

function hero(data) {
  const step = nextStep(data);
  // Amber only for what moves things on; an optional check is not that.
  const primary = step.tone === 'warn' || step.run === 'update' || step.page === 'changes';
  const button = el('button', { class: `btn ${primary ? 'primary' : ''}`, text: step.action });
  button.onclick = async () => {
    if (step.page) { navigate?.(step.page); return; }
    if (step.run === 'update') { update?.(); return; }
    button.disabled = true;
    try {
      await post(`/api/${step.run}`, {});
      navigate?.('activity');
    } catch (error) {
      banner(error.message, 'bad');
      button.disabled = false;
    }
  };
  const mark = step.tone === 'good' ? 'check' : step.tone === 'warn' ? 'warn' : 'bolt';
  return el('div', { class: `next hero ${step.tone}` },
    el('div', { class: 'next-mark' }, icon(mark)),
    el('div', { class: 'next-text' },
      el('div', { class: 'next-title', text: step.title }),
      el('div', { class: 'muted', text: step.text })),
    button);
}

const TILE = {
  library: { name: 'On the console', glyph: 'library' },
  download: { name: 'To download', glyph: 'download' },
  space: { name: 'Free on the console', glyph: 'folder' },
};

function figures(data) {
  return el('div', { class: 'tiles' }, tiles(data).map((tile) => {
    const { name, glyph } = TILE[tile.key];
    // Focusable was not enough: Enter and Space did nothing.
    return pressable(el('div', { class: `stage ${tile.tone}`, onclick: go(tile.page) },
      el('div', { class: 'stage-head' }, icon(glyph), el('span', { text: name }),
        el('i', { class: 'dot' })),
      el('div', { class: 'stage-value', text: tile.value }),
      tile.percent !== undefined
        ? el('div', { class: `bar ${tile.tone === 'on' ? '' : tile.tone}`, style: 'margin-top:8px' },
          el('i', { style: `width:${tile.percent}%` }))
        : null,
      el('div', { class: 'stage-unit', text: tile.unit })), go(tile.page));
  }));
}

function problemList(data) {
  const found = problems(data);
  if (!found.length) return null;
  return el('div', { class: 'panel' },
    el('h2', {}, 'Needs attention',
      el('span', { class: 'sub', text: `${found.length}` })),
    el('div', { class: 'body tight' }, el('ul', { class: 'health' }, found.map((item) => {
      const row = el('li', { class: item.tone },
        icon(item.tone === 'info' ? 'info' : 'warn'),
        el('b', { text: item.label }),
        // Paths are long and the line truncates them: the whole of it on hover.
        el('span', { class: 'muted', text: item.text, title: item.text }));
      if (!item.page) return row;
      row.style.cursor = 'pointer';
      row.onclick = go(item.page);
      return pressable(row, go(item.page));
    }))));
}

const RECENT = 5;

function historyPanel(data) {
  const history = data.destination?.history || [];
  const body = el('div', { class: 'body tight' });
  if (!history.length) {
    body.append(el('div', { class: 'body muted', text: 'No update recorded on this console yet. Each one from now on is listed here.' }));
  } else {
    body.append(el('table', { class: 'grid' }, el('tbody', {},
      [...history].reverse().slice(0, RECENT).map((run) => el('tr', { style: 'cursor:default' },
        el('td', { class: 'nowrap dim', text: (run.date || '').replace('T', ' ').slice(0, 16) }),
        el('td', {}, el('b', { text: run.to ? `MAME ${run.to}` : '—' }),
          run.from && run.from !== run.to ? el('small', { class: 'dim', text: ` from ${run.from}` }) : null),
        el('td', { class: 'muted', text: summarise(run) }),
        el('td', { class: 'num nowrap', text: human(run.bytes || 0) }))))));
  }
  return el('div', { class: 'panel' }, el('h2', {}, 'Recent updates',
    el('span', { class: 'sub', text: `${count(data.destination?.runs || 0)} in all` }),
    el('span', { class: 'spacer' }),
    el('a', { href: '#activity', text: 'Activity', onclick: (event) => { event.preventDefault(); navigate?.('activity'); } })),
  body);
}

function summarise(run) {
  const parts = [];
  if (run.copied) parts.push(`${count(run.copied)} copied`);
  if (run.updated) parts.push(`${count(run.updated)} replaced`);
  if (run.moved) parts.push(`${count(run.moved)} moved`);
  if (run.deleted) parts.push(`${count(run.deleted)} deleted`);
  if (run.cancelled) parts.push('stopped early');
  return parts.join(' · ') || 'nothing to do';
}
