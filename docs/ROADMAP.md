# What was built, and what was measured and rejected

Written as a working note, not a wish list: each entry says what it was worth, what it
cost, and what it depended on. Ordered by value per unit of work at the time.

Every entry is closed as of 2026-09-28 -- the set that makes 0.7.0. They are kept as
the record of *why* each one was built the way it was, and, for the ones rejected, why
not. Entries 12 onwards came from outside suggestions (2026-09-24) and from MAME Smart
ROM Sorter (2026-09-28); each was checked against the code and the real set first.

Measured against the live set (MAME 0.289, 11,990 machines, 332 GB).

---

## 1. gamelist.xml — **done**

EmulationStation shows a folder of `mslug.zip` as "mslug". With a `gamelist.xml` it
shows *Metal Slug - Super Vehicle-001*, 1996, Nazca, 2 players, Platform, with the
title screen beside it.

Every field it wants is already in hand — description, year, manufacturer, genre,
players, and the artwork cache the Posters button fills. Nothing to fetch, nothing to
scrape, no new failure mode. It is the difference between "files on a console" and a
library somebody wants to browse.

**Cost:** small. One writer, one setting, one pass at the end of a transfer.

*Built.* One list at the root of the library rather than one per genre folder: that
is how EmulationStation reads a system, and it is also the only arrangement that
cleans up after itself -- a gamelist dropped into every folder keeps those folders
alive after the last game moves out, because nothing may prune a folder that is not
empty.

## 2. One game, one ROM — **done**

`dlair` ships as four revisions at 11.5 GB each; `thayers`/`thayersa` are 16.1 GB
each. The set is full of families where every member is the same game.

Keeping the parent and dropping its clones is the standard romset preference and it
is worth tens of gigabytes here. The rule has one subtlety: a clone whose parent did
not survive the filters must be kept, or the game disappears entirely.

**Cost:** small, and it interacts with everything downstream — do it before the
gamelist so the gamelist describes what was actually copied.

*Built.* Measured on the real set: 11,990 machines and 332 GB become 4,452 and
251.8 GB. **80.2 GB, 24.1%.** Off by default; it is a taste, not a correction.

## 3. Fetch what is missing — **done**

The Wanted page prices the gap; the acquisition stack underneath it is written and
tested. What is missing is the button.

The one hazard is real: the user's client holds 1.3 TB of finished MAME torrents, and
`select_only` would drop every unlisted file to priority 0 and stop them seeding.
`include()` exists for exactly this and only ever raises priorities.

**Cost:** medium. A job phase, a confirmation that states the cost, and progress.

*Built.* Two steps on purpose: "what would it cost" names the release and the bytes
before anything is committed. `include()` throughout, so nothing is ever deselected.

## 4. Version upgrades in the UI — **done**

The thesis of the project: 0.282 → 0.289 is 4.46 GB rather than 163 GB, because only
244 machines changed and 877 are new. `acquire.delta()` and the content signatures are
done and tested; what is missing is choosing a target release in the UI, showing the
delta, and running it.

**Cost:** medium. Needs two versions' catalogues in hand at once.

*Built.* On the Wanted page: pick a release, see how many machines are already the
right bytes and how many moved, then hand the delta to the same fetch path.

## 4b. Better artwork coverage — **measured, not worth building**

libretro-thumbnails has a title screen for about 60% of the set. A fallback chain
through the other kinds looked obvious, so it was measured on 60 machines that have no
title screen: **snaps cover 2% of them, box art 0%, logos 12%** -- and a logo is not a
screenshot. The gap is not a gap in our lookup, it is a gap in the source. Left alone.

## 5. Watch for new releases — **done**

Pleasuredome publishes roughly monthly. Now that (4) can act on it, a daily check and
a "0.290 is out" banner is worth having: the point of the project is that the answer
to a new release is a few gigabytes, not an afternoon.

**Cost:** small. One timer, one comparison against the recorded version, one banner.

*Built.* The listing is refreshed when it is more than six hours old, compared against
what the library's own record says it holds, and a line appears on every page with a
link straight to the cost of moving. Versions compare as numbers -- "0.9" sorts after
"0.289" as a string and is not a newer MAME.

## 6. Is the library still the release it claims to be? — **done**

The one thing a filename cannot answer. MAME replaces bad dumps and renames chips
between releases, so `strider2.zip` from 0.252 and from 0.289 are the same name and
different bytes; a library that decides "we have it" from the name carries those
differences for ever, which is the difference between a copy of a romset and one that
is kept up to date.

**Cost:** small, because a zip's central directory lists every entry's name and CRC-32
with no unpacking — measured at 8.7 ms a game, so a 10,000-game library is read in
under two minutes with no network.

*Built.* Each game comes back current, out of date, missing an inherited ROM, damaged
or absent, with the offending ROM and both CRCs on the row. A real 0.252-era library of
9,904 games against 0.289: **9,350 current, 386 out of date, 168 missing an inherited
ROM** — 5.8 GB to bring up to date against 250 GB to fetch the set again. What the
check finds outranks what the file sizes say, so a redump that weighs the same as the
dump it replaced is still replaced.

## 7. What a run will do, before it does it — **done**

Every figure was already computed — the sync report is what the copy runs from — and
none of it was on screen. A run that copies, replaces, renames and, if asked, deletes
should be readable beforehand rather than afterwards in a log.

**Cost:** small; a page over a report that already existed.

*Built.* Five rows — copy over, replace, move, delete, leave alone — each opening into
the games and files it means, with a reason on every deletion candidate. Building it
turned up the thing the diff had been getting wrong: a machine's **path** changes
between releases as well as its contents (catlist renamed `Casino` to `Gambling` in
0.289; a clone with a disk of its own leaves its parent's folder), and matching on the
exact path alone turned every one of those renames into a delete and a re-download. On
the live library that was **954 files and 23.7 GB** relocated instead of fetched again,
and 939 games that stopped counting as missing.

## 9. A QA pass over the whole thing — **done, 2026-09-16**

Four read-only reviews (engine, backends, web layer, front end) and then every
finding checked by hand. Sixty-odd findings, twenty-one of them real enough to log
(`.wolf/buglog.json` #59-79). The ones that mattered:

- A stale zip of the *same size* was reported as updated and left in place: every
  backend's same-size skip ran before the diff's UPDATE could. `replace=True` now.
- Only `smb://` counted as remote: an `ftp://` library wrote its manifest into a local
  folder named after the URL, password included.
- `gamelist.xml` was rebuilt from the source folder alone, so a partial torrent folder
  struck every already-present game off the console's list on every run.
- `narrow()` was applied to any torrent in the client, including the user's own
  half-finished download of the whole set (see D12).
- SMB's `storeFile` was passed `show_progress=True` by position; the test fake
  accepted any arity, so a green suite hid it.
- Two overlapping Start transfer requests both ran, into one destination.
- `set(needed)` rebuilt per machine: twenty seconds per Transfer page load.
- Settings showed pre-save values after a save; "Put back" was undone by the next
  Build plan; deleting orphans took one click and persisted across runs.

Every persistent write now goes through `marquee/atomic.py`. Test count 885 → 911.

## 10. Games the console's MAME cannot run — **done, 2026-09-23**

Batocera ships its own MAME, a few releases behind the set: 0.285 under a 0.289
library. Older full sets are not published, so they cannot be matched. Measured on the
real library: 714 of 10,022 games are machines 0.285 does not have, 67 are ones whose
0.289 zip lacks a ROM 0.285 still wants, and the other 9,241 run as they are (MAME
finds a ROM by CRC, so a relabelled chip is no obstacle). With *The console's MAME* set,
the first kind is filed under `ZZ-Version-Mismatch/`, the second under `ZZ-Missing-ROM/`,
genre and category kept inside; both names are settings. Nothing is deleted, and the
day the console catches up the setting changes and they move back by rename.

## 11. An ignore list — **done, 2026-09-23**

The library root on a Batocera box holds files Marquee did not put there and must never
touch: the BIOS zips a BIOS pack drops in (`neogeo.zip`, `pgm.zip`, `cpzn1.zip`...) for
the older libretro cores that want split sets. They showed up among "files nothing
wants", one tick away from deletion. `ignore_paths` (Settings, or "Ignore" / "Leave them
alone" on the Transfer page's delete list) takes them out of the diff altogether: never
deleted, never moved from, never counted. Patterns start at the library's top and `*`
never crosses a folder, so `*.zip` is exactly the top-level zips. A path the selection
itself wants stays Marquee's whatever the list says. The Transfer page applies it to the
plan in hand; nothing has to be listed again.

## 12. Space nobody wants any more — **done, 2026-09-28**

Reclaim frees a Marquee torrent once every file it holds is in the library. It has no
answer for a file that was fetched and then *stopped being wanted* -- a genre
unticked, a game excluded, one game one ROM turned on. Such a file is on disk, is not
in the library, and never will be, so Reclaim reports the torrent as blocked with
"not in the library yet. Transfer them first", which a Transfer can never satisfy.
The torrent stays blocked for ever and its space is invisible.

What to build: a third verdict beside "in the library" and "still arriving" --
*nobody wants it* -- with the files and bytes listed, so the page shows the space the
selection has left behind. Removing it is still the whole torrent (single files share
pieces with their neighbours; see `web/reclaim.py`), still priced first, and still a
second request naming the torrents; the warning changes from "the library keeps its
copies" to "these files exist nowhere else". Show each torrent's ratio and seeding
time on the same row -- the client already reports them -- so the decision to stop
seeding is made with the numbers in view.

To measure first: whether a torrent from an older release, left behind by an upgrade,
lands here or somewhere else.

**Cost:** small to medium. One more set in `reclaim_payload`, one more state on the page.

*Built.* A file on disk is in the library, wanted (some action of the plan reads it),
or used by no plan. The last blocks nothing any more: the torrent is priced with those
files named, and it goes only through its own two-step button, one torrent at a time,
never with "remove everything ready". Ratio and seeding time sit on every row. The
question left to measure answers itself: an older release's torrent, after an upgrade,
is read by no plan -- its files show as unused and it can be removed the same way.

## 13. A preferred region — **done, 2026-09-28**

One game one ROM keeps each family's parent (and, when the parent does not survive the
filters, the first clone by name). The parent is whichever set MAME's developers made
the parent, and that is often not the one an English-speaking player wants. On 0.289,
of 5,097 playable families 667 have a Japanese parent, and in **120 families the
parent is neither World nor US while a US clone exists**.

What to build: an ordered region list (e.g. World, US, Europe, Japan) consulted only
when one game one ROM is on. Within a family, the first surviving member whose
description names the best-ranked region wins; with no match, today's rule stands.
The region comes from the parenthesised part of `<description>` ("(US, set 1)",
"(World, rev A)"). Bootlegs, hacks and prototypes never win over a proper set on
region alone.

The things to get right: the chosen clone must pass every filter the parent would have
(working status, genre, blacklists); non-merged zips make any member self-contained,
but a clone's disk lives in the parent's folder (see the CHD layout note), so a family
with CHDs needs its disk found by name; and the gamelist, the Wanted price and the
upgrade preview must all describe the member actually kept. Off by default, like one
game one ROM itself.

Language as well as region (from MAME Smart ROM Sorter, 2026-09-28): AntoPISA's
`languages.ini`, in the same repository and version-matched like the catlist, names
each machine's language, which a description often does not. Among the machines
Marquee plans, **62 families have a Japanese-only parent and an English member**. The sorter ranks a
family by region, then language, then a bootleg penalty, then parent-before-clone;
the same order fits here. The user's own settings exclude hundreds of Japanese clones
by name -- this would do that by rule.

**Cost:** medium. Most of it is tests against real families.

*Built* -- and not only for one game one ROM, since the user does not use it: their
settings keep every version and exclude 1,824 by name, 1,555 of them Japan releases.
`preferred_regions` (Settings, best first; empty is off) sets aside a version whose
brackets name only other regions when its family has a proper version that is from a
preferred region *or names no region at all* (Pac-Man's is "(Midway)"). A game released
only in Japan stays -- the user's choice. With one game one ROM the list's order picks
the version kept, and a parent some other rule left out no longer takes the game with
it. Languages were not needed: the region tags carry it.

A country's release counts as its continent's -- "(UK)", "(Germany)" are European and
stay with Europe preferred; Korea, Taiwan, Hong Kong and China count as Asia.

On 0.289 with World, USA, Europe and the user's genre and category filters, the
exclude list emptied: **1,582 versions set aside, no game lost**; of the 1,173 Japan
releases among them, 1,142 (97%) were on the user's list, and the rule covers 1,179 of
its 1,824 names on its own. With the list kept, turning it on takes 401 more out of the
library, nearly all Korea, Asia, Hong Kong, Taiwan, Latin America and Brazil versions
the user had kept -- add Asia to keep those. With one game one ROM, 215 families keep a
different version than the parent, none of them a bootleg.

The QA pass the same day (buglog #181-#188) widened what counts as a region -- MAME
writes "(German)", "(Spanish)", "(Hispanic)", "(Export)" as often as country names,
and "World Cup" is not a market -- and made a proper release outrank a bootleg before
region does.

## 14. How long until it is on the console — **done, 2026-09-28**

The Activity page already shows each torrent's speed and ETA from the client. What
nothing says is how long a fetch *will* take before it is started: "what it would
cost" gives bytes only. Add a time to that confirmation, from the rate Marquee
observed on its last download, and say which rate it used. Before anything has
downloaded there is no honest rate, and the line is left out rather than guessed.

**Cost:** small. Record the last observed rate; one sentence on the confirmation.

*Built* (`web/pace.py`). While Marquee's torrents are downloading, every queue poll
feeds their combined speed into a running average, kept in the cache folder so a
restart does not forget it. Both prices -- Wanted's and the Library's Download --
add "about 5 days at 1.1 MB/s, the pace Marquee's downloads ran at (last seen 2 days
ago)". Nothing seen yet, no sentence.

## 15. A second download client — **interface done, 2026-09-28; clients when asked**

`marquee/download/__init__.py` has a `DownloadClient` base, but `QBittorrent` does not
inherit from it and the pipeline now depends on far more than it lists: `include()`,
`narrow()`, `delete()`, `piece_hashes()`, categories, `recent_errors()`. Before any
second client, the base class has to say what is actually called, and a fake client
in the tests has to satisfy it -- that is worth doing on its own, because today
nothing stops the interface drifting further.

Transmission's RPC and Deluge's both select files and set priorities, so either could
be written against that interface. The rule a new client must keep is the one
qBittorrent's does: it only ever *raises* file priorities on a torrent it did not
fetch, so nothing somebody else is seeding is ever deselected.

**Cost:** small for the interface, medium per client. Unraid users are the likely
askers; until one does, only the interface is worth the time.

*Built: the interface.* `DownloadClient` now lists the sixteen methods Marquee
really calls, with the shapes it reads back (`status` rows, `piece_size`), and the
rule about only ever raising priorities. `QBittorrent` inherits it. The unused
`select_only`, which lowers every other file to zero, is not part of it.
`tests/test_download_client.py` scans the call sites and fails when one uses a method
the interface does not declare -- checked by deleting `narrow` from it, which the test
caught. Transmission or Deluge is a class against that list, left until somebody asks:
there is no instance here to prove one against, and an unproven client is a client
that loses somebody's seed.

## 16. What the cabinet can play — **done, 2026-09-28**

A game that needs a light gun, a trackball or a spinner is a file on the console that
nobody can play with a pad. MAME's XML names every machine's controls, buttons,
players and screen orientation, and Marquee already keeps all four in its cache, so
this needs no new data. Of the 12,317 machines 0.289 gives Marquee to plan, **1,650
need a paddle, pedal, dial, light gun, trackball or positional control**.

What to build: in Selection, a short list of the controls the cabinet has (joystick,
buttons, light gun, trackball, spinner, wheel/pedals), a maximum button count, and
horizontal / vertical / both -- next to the condition, adult and on-disk filters
Selection already has. A game whose controls are not all covered is left out,
with the reason on Left out like every other rule. The choice is per control, not "no
special controls": driving games carry a paddle and pedals and play fine on an analog
stick. Named sets of these choices ("Pad", "Light gun cabinet", "Driving") are the
sorter's presets and can come later.

**Cost:** medium. The rule is small; the Selection UI and its tests are most of it.

*Built* -- in Settings, "On the console", since it describes the hardware rather than
a taste: seven control groups as toggles (joystick, twin sticks, wheel & pedals,
spinner, trackball, light gun, mahjong & casino panel), buttons per player and screen
orientation. Every MAME control type belongs to one group; a game needs all of its
groups switched on. Left out says which rule took it. The "Gamepad" and "Arcade stick"
presets keep the casino panel on: on the live selection, leaving it off took 2,069
slot, gambling and mahjong machines, which is the genre choice's decision to make, not
the cabinet's. What a gamepad really cannot play there: about 420 spinner, 270
trackball and 300 light gun games.

## 17. A rating on the console — **done, 2026-09-28**

AntoPISA's `bestgames.ini` scores a machine from 0 to 100 in bands of ten. It rates
only **3,497 of the 12,317 machines Marquee plans (28%)**, so as a filter (the sorter's "minimum
score") it would drop three unrated games in four. Written into `gamelist.xml` as
`<rating>` instead, EmulationStation shows it as stars and can sort by it, and an
unrated game simply has none. Also a column and a sort on the Library page.

**Cost:** small. One more support file, fetched like the catlist, and one field in the
gamelist writer.

*Built.* Fetched from the release's own commit and cached beside the catlist, but not
held to the release: bestgames.ini is revised every few releases, and the newest is
for 0.280. Written as `<rating>` only where the entry has none, so a rating given in
EmulationStation or by a scraper stays. Top of the band, so "90 to 100" is five stars.
Offline or with GitHub out of reach, the plan is the same without ratings. On 0.289:
**3,400 of 12,027 planned games rated**; mslug, sf2, galaga and dkong at five stars.
Library has a Rating column and sort, unrated games last either way.

## Already there

- **Imperfect games.** The sorter offers Working / Working and imperfect / All, and on
  first reading Marquee looked like it planned `status="good"` only. It does not: the
  working rule keeps a machine whose status *or* emulation is good, and all 3,014 of
  0.289's imperfect machines have `emulation="good"` (so do 260 preliminary ones). The
  Library shows each one's condition and Selection can filter on it. Checked
  2026-09-28, after it had been written down here as missing.

- **A health endpoint.** `/api/health` answers without a key (`web/server.py`), and
  both the Dockerfile's `HEALTHCHECK` and the TrueNAS catalog template use it. A hung
  mount under a probe shows as a timeout, which is the unhealthy signal it should be.
  Probing the library itself there would put SMB traffic on a 30-second timer.

## 8. A database — only when something needs it

The design note argues for SQLite. Nothing yet does: the plan is rebuilt from the XML
in 0.3 s and the parse cache makes that cheap. Adding a schema now would be structure
without a problem to solve. Revisit when the queue and history outlive a process.

---

## Deliberately not doing

- **Software List sets.** A separate library with its own layout and its own 1 TB.
  Indexed so they are visible; out of scope for the arcade library.
- **BIOS and device sets.** Pleasuredome's non-merged zips already embed them, which
  is what makes per-game copying work at all.
- **From MAME Smart ROM Sorter, not taken (2026-09-28):** dependency resolution for
  parents, BIOS and devices (a non-merged set does not need it); a minimum-score
  filter (see 17); keeping one game per series; a monochrome-display filter. A decade
  filter is cheap but the Library already groups by year. Samples stay in Tranche 5.
- **Stopping files at a seeding quota.** Ratio and seeding time belong to a torrent,
  not to a file, and a Marquee torrent is a whole release with only some of its files
  selected, so a file cannot "meet its quota". qBittorrent already enforces share
  limits per torrent and per category, and can pause or remove at the limit. The part
  worth having -- ratio and seeding time beside the button that stops seeding -- is in
  (12).
- **Rebuilding or repairing ROM sets.** Marquee reads a zip to answer "is this still
  the release we think it is" (6), and the download client hash-checks what it fetches.
  Merging, splitting and fixing a bad set is a rebuilder's job and it does it better
  than we would.
