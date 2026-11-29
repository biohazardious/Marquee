/* What the app says about where things stand: what Update console does when it is
   pressed, the one sentence at the top of the update preview, and (on the Overview)
   the next step, the problems worth a line and the three figures. Imports nothing,
   so node can test it. */

// The browser's own grouping, as util.js's count() uses: 10,022 or 10.022 alike
// on every page.
const fmt = (n) => (n || 0).toLocaleString();
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

/* ---------------- Update console ---------------- */

/* A plan is the preview's raw material. It is worked out again when there is none,
   when the selection has moved on, when downloads finished since (what arrived is not
   in it yet), or when asked for outright -- and never on top of a job already
   running: then the preview simply opens and shows that job's progress. */
export function updateAction({ hasPlan, stale, busy, arrived = false, again = false }) {
  if (busy) return 'open';
  return !hasPlan || stale || arrived || again ? 'plan-then-open' : 'open';
}

/* The preview's first line: what pressing the button will do, in one sentence. */
export function updateHeadline(data, deleting) {
  const of = (kind) => (data.kinds || []).find((entry) => entry.kind === kind)
    || { files: 0, machines: 0 };
  const copy = of('new').machines;
  const replace = of('update').machines;
  const moves = of('move').files;
  const orphans = deleting ? of('orphan').files : 0;
  const fetch = of('fetch').machines;

  const parts = [];
  if (copy) parts.push(`${plural(copy, 'game', 'games')} to copy`);
  if (replace) parts.push(copy ? `${fmt(replace)} to replace` : `${plural(replace, 'game', 'games')} to replace`);
  if (moves) parts.push(plural(moves, 'move', 'moves'));
  if (orphans) parts.push(`${plural(orphans, 'file', 'files')} deleted`);

  const unwanted = deleting ? 0 : of('orphan').files;
  let text;
  if (!parts.length && unwanted) {
    // Not "matches": files nothing wants are still there, by choice.
    text = `Nothing to copy or move. ${plural(unwanted, 'file', 'files')} nothing wants `
      + `stay unless you tick “Also delete”.`;
  } else if (!parts.length) {
    text = 'Nothing to do — the console matches your selection.';
  } else if (parts.length === 1 && moves) {
    text = `${parts[0]} on the console.`;
  } else {
    text = `${parts.join(', ')}.`;
  }
  if (parts.length && !orphans) {
    text += copy || replace ? ' Nothing is deleted.' : ' Nothing is downloaded or deleted.';
  }
  if (fetch) text += ` ${plural(fetch, 'game', 'games')} must be downloaded first.`;
  return text;
}

/* ---------------- the Overview ---------------- */

/* "just now", "40 minutes ago", "3 days ago" -- util.js's, repeated so this module
   stays importable by node. */
function ago(when) {
  if (!when) return '';
  const seconds = Math.max(0, Date.now() / 1000 - when);
  if (seconds < 90) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${plural(minutes, 'minute', 'minutes')} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${plural(hours, 'hour', 'hours')} ago`;
  return `${plural(Math.round(hours / 24), 'day', 'days')} ago`;
}

const moving = (plan) => (plan.sync?.new?.count || 0) + (plan.sync?.update?.count || 0)
  + (plan.sync?.move?.count || 0);

/* One recommendation, worked out from the same numbers the tiles show. Ordered by
   what blocks what: nothing can be fetched before Marquee has worked out what is
   wanted, nothing can go to the console before it has been fetched. `run: 'update'`
   is Update console; `page` is a page to open. */
export function nextStep(data) {
  const config = data.config || {};
  const plan = data.plan;
  const busy = ['planning', 'copying', 'checking'].includes(data.state);
  if (busy) {
    const doing = { planning: 'Working out what is needed', copying: 'Updating the console',
      checking: 'Checking the library' }[data.state];
    return { tone: 'info', title: `${doing}…`,
             text: 'Watch it on the Activity page; the numbers here update when it is done.',
             action: 'Activity', page: 'activity' };
  }
  if (data.state === 'error' && !plan) {
    // A console switched off is the usual reason: the next try works once it answers.
    return { tone: 'warn', title: 'The last run did not finish',
             text: data.error || 'See the log on the Activity page.',
             action: 'Activity', page: 'activity' };
  }
  if (!config.rom_dir || !config.copy_path) {
    return { tone: 'warn', title: 'Set your folders',
             text: 'Where the romset is, and where the library should go. Everything else follows from those two.',
             action: 'Open Settings', page: 'settings' };
  }
  if (!plan) {
    return { tone: 'warn', title: 'See what your library needs',
             text: 'Marquee reads the release and your folders and works out what the console would hold. Nothing is written yet.',
             action: 'Update console', run: 'update' };
  }
  if (data.stale) {
    return { tone: 'warn', title: 'Your selection changed',
             text: 'The figures below are from before the change. Update console shows what it means before anything runs.',
             action: 'Update console', run: 'update' };
  }
  // A download finished since: what arrived is not counted yet.
  const arrived = data.queue?.finished_since_plan;
  if (arrived && arrived.games) {
    return { tone: 'good', title: `${plural(arrived.games, 'game', 'games')} arrived`,
             text: `${arrived.bytes_human} finished downloading. Update console takes them in and shows what goes to the console.`,
             action: 'Update console', run: 'update' };
  }
  const missing = plan.missing_roms || 0;
  const transfer = moving(plan);
  if (transfer && plan.fits === false) {
    // Saying "ready" over a disk that cannot take it is the one thing the front
    // page must not do.
    return { tone: 'warn', title: `Not enough space on the console: short by ${plan.short_human}`,
             text: `${plan.needed_human} has to be written and ${plan.free_human} is free. Free some space, or leave more out on the Selection page.`,
             action: 'Open Selection', page: 'selection' };
  }
  if (transfer) {
    const copying = (plan.sync?.new?.count || 0) + (plan.sync?.update?.count || 0);
    return { tone: 'good', title: copying
      ? `${plan.to_transfer_human || ''} ready to go to the console`.trim()
      : `${plural(transfer, 'file', 'files')} to move on the console`,
             text: 'See exactly what changes before anything runs.',
             action: 'Update console', page: 'changes' };
  }
  if (missing) {
    return { tone: 'info', title: `${plural(missing, 'game', 'games')} picked but not downloaded`,
             text: config.download_client
               ? 'Only the missing files are asked for; anything you are seeding keeps seeding.'
               : 'Set a download client in Settings and they can be fetched from here.',
             action: config.download_client ? 'See what they cost' : 'Open Settings',
             page: config.download_client ? 'wanted' : 'settings' };
  }
  if (plan.empty_folders) {
    return { tone: 'info', title: `${plural(plan.empty_folders, 'empty folder', 'empty folders')} on the console`,
             text: 'Games that left took their files with them but not their folders. An update removes them; nothing else changes.',
             action: 'Update console', page: 'changes' };
  }
  if (!Object.keys(plan.states || {}).length) {
    return { tone: 'good', title: 'Your console has every game you picked',
             text: `${plural(plan.library_machines ?? plan.wanted ?? 0, 'game', 'games')} by name and size. `
               + 'Checking every file as well opens each one and compares it with the release — optional, and slow over a share.',
             action: 'Check every file', run: 'check' };
  }
  const when = plan.checked_at ? ` (checked ${ago(plan.checked_at)})` : '';
  return { tone: 'good', title: 'Up to date',
           text: `The console holds what you picked, and every file that was checked matches MAME ${data.resolution?.xml_version || ''}${when}.`,
           action: 'Browse the library', page: 'library' };
}

/* Only what needs attention. A healthy library gets no list at all: the paths and
   versions that used to fill one are in Settings and Activity › About. */
export function problems(data) {
  const config = data.config || {};
  const plan = data.plan;
  const watch = data.release_watch || {};
  const out = [];
  const add = (tone, label, text, page) => out.push(page ? { tone, label, text, page } : { tone, label, text });
  if (data.state === 'error' && data.error) add('bad', 'Last run', data.error, 'activity');
  if (!config.copy_path) add('warn', 'Library folder', 'not set', 'settings');
  else if (data.resolution?.destination_exists === false) {
    add('warn', 'Library folder', `${config.copy_path} does not exist yet — it will be created`, 'settings');
  }
  if (data.resolution?.chd_set_found === false && plan?.disks_to_fetch) {
    add('warn', 'Disks', `no CHD set under ${config.chd_dir || config.rom_dir} yet — `
      + `${plural(plan.disks_to_fetch, 'wanted disk is', 'wanted disks are')} neither there nor on the console`, 'wanted');
  }
  if (watch.newer) {
    add('info', 'New release', `MAME ${watch.newest} is out; this library holds ${watch.library}`, 'wanted');
  }
  const fit = data.resolution?.console;
  if (fit?.error) {
    add('warn', 'Console MAME', `could not read MAME ${fit.version}; every game stays where it is`, 'selection');
  } else if (fit && (fit.newer || fit.missing)) {
    add('info', 'Console MAME', `${fit.version}: ${plural(fit.newer || 0, 'game needs', 'games need')} a newer MAME, `
      + `${plural(fit.missing || 0, 'game misses', 'games miss')} a ROM — filed apart`, 'selection');
  }
  const stale = plan?.states?.stale || 0;
  const damaged = plan?.states?.damaged || 0;
  if (stale || damaged) {
    add('warn', 'Library check', `${plural(stale + damaged, 'game', 'games')} out of date or damaged`
      + (plan.checked_at ? ` · checked ${ago(plan.checked_at)}` : ''), 'changes');
  }
  if (plan?.fits === false) add('bad', 'Free space', `short by ${plan.short_human} for the next update`, 'selection');
  if (plan?.partial_roms) {
    add('info', 'Downloading', `${plural(plan.partial_roms, 'game is', 'games are')} still arriving`, 'activity');
  }
  if (data.queue?.configured && data.queue?.error) {
    add('warn', 'qBittorrent', `unreachable — ${data.queue.error}`, 'settings');
  }
  if (data.app?.update?.newer) {
    add('info', 'Marquee', `${data.app.update.latest} is out; ${data.app.version} is running — pull the new image`);
  }
  return out;
}

/* The three figures: what the console holds, what is still to download, and the
   room left on the console. Each opens the page it is about. */
export function tiles(data) {
  const plan = data.plan;
  const none = '—';
  if (!plan) {
    return [
      { key: 'library', value: none, unit: 'not worked out yet', page: 'library', tone: 'off' },
      { key: 'download', value: none, unit: 'not worked out yet', page: 'wanted', tone: 'off' },
      { key: 'space', value: none, unit: 'not worked out yet', page: 'settings', tone: 'off' },
    ];
  }
  const missing = plan.missing_roms || 0;
  const used = plan.disk_used_percent;
  const space = { key: 'space', value: plan.free_human || none, page: 'settings',
    unit: plan.free_human
      ? (plan.disk_human ? `free of ${plan.disk_human} · ${used}% full` : 'free')
      : 'the console does not say',
    tone: plan.fits === false ? 'bad' : used !== undefined && used >= 90 ? 'warn' : 'on' };
  if (used !== undefined) space.percent = used;
  return [
    { key: 'library', value: fmt(plan.library_machines ?? 0), page: 'library', tone: 'on',
      unit: `games · ${plan.library_bytes_human || '0 B'}` },
    { key: 'download', value: fmt(missing), page: 'wanted', tone: missing ? 'warn' : 'on',
      unit: missing ? `missing · ${plan.missing_bytes_human || 'size unknown'}` : 'nothing missing' },
    space,
  ];
}
