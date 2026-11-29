/* Activity's About section: what used to be the System page -- the library check,
   what the library on disk records, which XML and catlist are in use, the releases
   Pleasuredome lists, and which Marquee this is. Reference, not setup, so it sits
   under the log rather than among the settings. */

import { $, ago, banner, clear, count, el, human } from './util.js';
import { post } from './api.js';

let refreshHook = null;

/* app.js owns the releases poll; the Fetch and Refresh buttons here have to be able
   to start it, or the table they fetched never appears until the page is reloaded. */
export function onRefreshReleases(fn) { refreshHook = fn; }

/* Checking the library against the release, rather than trusting the filenames.

   A name match says nothing: MAME replaces bad dumps and renames chips between
   releases, and a library that never looks inside carries those changes for ever.
   Reading each zip's directory is about a minute for 10,000 games on a local disk,
   ten over a share, and is exact. The answer is kept for later plans. */
function libraryCheck(data) {
  const found = (data.plan || {}).states;
  const busy = data.state === 'checking';
  const button = el('button', {
    class: 'btn primary sm', disabled: busy || !data.plan,
    text: busy ? 'Checking…' : 'Check the library',
  });
  button.onclick = async () => {
    button.disabled = true;
    try { await post('/api/check', {}); } catch (error) { banner(error.message, 'bad'); }
  };
  /* The deep check reads every disk in full and hashes it against the torrent's own
     piece hashes: the one exact answer to "was this copied before it finished". It
     needs the download client and takes as long as reading the library does. */
  const deep = el('button', {
    class: 'btn sm', disabled: busy || !data.plan || !(data.config || {}).download_client,
    text: 'Deep check',
    title: 'Hash every disk against the torrent it came from (reads the whole library)',
  });
  deep.onclick = async () => {
    deep.disabled = true;
    try { await post('/api/check', { deep: true }); } catch (error) { banner(error.message, 'bad'); }
  };

  const rows = found && Object.keys(found).length
    ? el('table', { class: 'grid' }, el('tbody', {},
      [['stale', 'Out of date'], ['damaged', 'Damaged'],
        ['incomplete', 'Missing an inherited ROM'], ['current', 'Matches the release']]
        .filter(([key]) => found[key])
        .map(([key, label]) => el('tr', { style: 'cursor:default' },
          el('td', {}, label),
          el('td', { class: 'num nowrap', text: count(found[key]) })))))
    : null;

  return el('div', { class: 'panel' },
    el('h2', {}, 'The library itself',
      el('span', { class: 'sub', text: data.plan?.checked_at
        ? `checked ${ago(data.plan.checked_at)}` : 'is what is there still the right file?' }),
      el('span', { class: 'spacer' }), deep, button),
    el('div', { class: 'body tight' },
      rows,
      el('div', { class: 'hint', text: rows
        ? 'Each zip was read and its ROMs compared with the release, entry by entry; '
          + 'each disk was opened and, where a finished download or the torrent\u2019s '
          + 'piece hashes were there to compare against, held to them. '
          + 'Anything out of date counts as something to fetch.'
        : 'Not checked yet. Until it is, a game counts as present because a file with '
          + 'its name and size is there. A check opens each one and compares it with '
          + 'the release; on a share that takes a while \u2014 about ten minutes for '
          + 'ten thousand games.' })));
}

export function render(host, data, releases) {
  if (!host) return;
  // Called on every poll while Activity is open. Rebuilt only when something it shows
  // has changed: a redraw each tick took the focus off Check and Refresh releases, and
  // a press that spanned one was lost.
  const signature = JSON.stringify([data.state, data.plan?.checked_at, data.plan?.states,
    Boolean(data.plan), Boolean(data.config?.download_client), data.destination, data.resolution,
    data.app, releases?.running, releases?.error, (releases?.data || []).length]);
  if (host.dataset.signature === signature && host.firstChild) return;
  host.dataset.signature = signature;
  clear(host);
  const resolution = data.resolution || {};
  const destination = data.destination;

  host.append(el('div', {},
    el('h2', { class: 'section-title', text: 'About' }),
    libraryCheck(data),
    destination
      ? el('div', { class: 'panel' },
          el('h2', {}, 'Library on disk',
            el('span', { class: 'sub', text: destination.copy_path || '' })),
          el('div', { class: 'body' },
            el('dl', { class: 'facts' },
              el('dt', { text: 'MAME version' }), el('dd', { text: destination.mame_version || '—' }),
              el('dt', { text: 'Last run' }),
              el('dd', { text: destination.updated ? destination.updated.replace('T', ' ').slice(0, 19) : '—' }),
              el('dt', { text: 'Machines' }), el('dd', { text: count(destination.machines) }),
              el('dt', { text: 'Files' }), el('dd', { text: count(destination.files) }),
              el('dt', { text: 'Size' }), el('dd', { text: destination.bytes ? human(destination.bytes) : '—' }),
              el('dt', { text: 'Runs' }), el('dd', { text: count(destination.runs) }))))
      : null,
    el('div', { class: 'panel' },
      el('h2', {}, 'Status'),
      el('div', { class: 'body' },
        el('dl', { class: 'facts' },
          el('dt', { text: 'ROM folder' }), el('dd', { class: 'mono', text: resolution.rom_dir || '—' }),
          el('dt', { text: 'CHD folder' }), el('dd', { class: 'mono', text: resolution.chd_dir || '—' }),
          el('dt', { text: 'MAME XML' }), el('dd', { class: 'mono', text: resolution.xml_file || '—' }),
          el('dt', { text: 'XML version' }), el('dd', { text: resolution.xml_version || '—' }),
          el('dt', { text: 'catlist.ini' }), el('dd', { class: 'mono', text: resolution.catlist_file || '—' }),
          el('dt', { text: 'Machines read' }), el('dd', { text: count(resolution.machines_read) }),
          el('dt', { text: 'Machines kept' }), el('dd', { text: count(resolution.machines_kept) })))),
    releasesPanel(releases),
    el('div', { class: 'panel' },
      el('h2', {}, 'Marquee',
        el('span', { class: 'sub', text: data.app ? `Marquee ${data.app.version}` : '' })),
      el('div', { class: 'body' },
        data.app ? el('dl', { class: 'facts' },
          el('dt', { text: 'Version' }), el('dd', { text: data.app.version }),
          el('dt', { text: 'Build' }), el('dd', { class: 'mono', text: data.app.build }),
          el('dt', { text: 'Newest' }),
          el('dd', {}, data.app.update?.latest
            ? (data.app.update.newer
              ? el('a', { href: data.app.update.url, target: '_blank', rel: 'noreferrer',
                text: `${data.app.update.latest} — pull the new image` })
              : data.app.update.latest === data.app.version
                ? `${data.app.update.latest} — this is it`
                : `${data.app.update.latest} is the newest tagged; this build is ahead of it`)
            : (data.app.update?.error ? 'could not reach GitHub just now; it tries again within the hour' : 'checking…'))) : null,
        el('p', { class: 'muted' },
          'Marquee builds a categorised MAME library out of the Pleasuredome sets, '
          + 'fetching only the machines you actually keep. '),
        el('p', { class: 'muted', style: 'margin-bottom:0' },
          el('a', { href: 'https://github.com/biohazardious/Marquee', target: '_blank',
            rel: 'noreferrer', text: 'Source and releases' }), ' · ',
          el('a', { href: 'https://hub.docker.com/r/biohazardious/marquee', target: '_blank',
            rel: 'noreferrer', text: 'Docker Hub' }), ' · ',
          el('a', { href: 'https://pleasuredome.github.io/pleasuredome/mame/index.html',
            target: '_blank', rel: 'noreferrer', text: 'Pleasuredome index' }))))));
}

/* ---------------- releases ---------------- */

/* What Pleasuredome lists. Only the non-merged full ROM set and the merged CHD set
   build a library; the rest is shown so a missing set is not a mystery. */
function releasesPanel(releases) {
  const refresh = el('button', { class: 'btn sm', text: 'Refresh releases' });
  refresh.onclick = async () => {
    refresh.disabled = true;
    try {
      await post('/api/releases/refresh');
      refreshHook?.();
    } catch (error) {
      banner(error.message, 'bad');
    } finally {
      refresh.disabled = false;
    }
  };
  const list = el('div', { id: 'releaseList' });
  queueMicrotask(() => renderReleases(releases));
  return el('div', { class: 'panel' },
    el('h2', {}, 'Releases', el('span', { class: 'sub', text: 'Pleasuredome' }),
      el('span', { class: 'spacer' }), refresh),
    el('div', { class: 'body' },
      el('p', { class: 'muted', style: 'margin-top:0' },
        'Only the non-merged full ROM set and the merged CHD set are used to build a library '
        + '— non-merged zips are self-contained, which is what makes picking single games work.'),
      list));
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

