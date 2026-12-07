# UI Simplification (9 pages → 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Marquee's web UI read as three steps (choose → fetch → update the console) instead of nine equal pages, without losing any feature.

**Architecture:** Front-end only; no API change. The sidebar shows five pages (Overview, Library, Selection, Activity, Settings). The old pages survive as sub-routes with a parent in the nav (Wanted and Transfer under Overview, Left out as a Selection tab, System folded into Activity's About section), so every existing link and `show('wanted')` call keeps working. The "what I want" settings move from Settings to a Rules panel on Selection; Settings keeps the connections and a collapsed Advanced section. One primary action, **Update console**, replaces Build plan + Transfer: it re-plans when the plan is stale and opens the existing Transfer preview, whose Start button stays the only thing that writes. Pure decision logic goes into import-free modules that node can test.

**Tech Stack:** Vanilla ES modules (no build), Python stdlib web server (unchanged), pytest + node 22 for module tests.

**Spec:** the draft canvas https://claude.ai/artifact/7JNFHzvPTxuAceNifnE8A2 plus the decisions below (agreed with the user on 2026-11-29).

## Decisions (from the conversation)

- Download and copy stay **two steps**. The update preview says when games must be downloaded first and links to them; no automation.
- The cabinet keeps its **multi-pick control chips and the Gamepad / Arcade stick presets**.
- Settings keeps its explicit **Save** button (no autosave).
- Visual language unchanged: tokens and the two faces in `app.css` (see memory `ui-design-direction`). No new hex values outside tokens.
- No free-text settings (memory `ui-no-free-text`).
- Nothing is committed until the user asks; the uncommitted SMB guest-login fix ships in the same release.

## Global Constraints

- Every existing hash route keeps resolving: `#overview #library #library/<game> #selection #leftout #wanted #changes #activity #settings #system`.
- `settings.values()` keeps returning every field that is rendered anywhere (it is what Save, `dirty()` and the client test read). Fields are found by element id, so a field may live on any page.
- A field that is not rendered is not reported (existing rule: never send a guess).
- Copy: the words "Build plan", "plan" as a user action, and "Transfer page" leave the UI; the action is "Update console", the preview is "the update preview".
- `tests/test_static_js.py` must stay green (every module parses, imports resolve, no bare conditional appended to a node).

## Review Focus

1. A rule changed on Selection, then Settings → Save pressed: the rule must be saved too (one form, two pages) — covered by `values()` merging `rules.values()`.
2. Update console pressed while a plan is already running: must not start a second plan; it just opens the preview, which shows "Working out the difference…" — test in Task 3 (`updateAction`).
3. Bookmarked `#system` / `#wanted` / `#leftout` after the change: page opens, the right nav item is lit — test in Task 1.
4. Selection has unsaved rule edits and the tab is closed: the browser asks first (beforeunload uses the same unsaved check) — test in Task 2 (`changedRules`).
5. Overview with nothing wrong shows no problem list at all; with a stale plan, a full disk or a console switched off, each shows exactly one line — test in Task 4 (`problems`).

---

### Task 1: Routes with parents (nav 9 → 5)

**Files:**
- Create: `marquee/web/static/js/routes.js` (pure, no imports)
- Modify: `marquee/web/static/js/app.js:17-97` (PAGES, `route()`, `show()`, `buildNav()`)
- Modify: `marquee/web/static/index.html` (Selection/Left out tab strip)
- Modify: `marquee/web/static/app.css` (tab strip, using existing tokens)
- Test: `tests/test_static_js_logic.py` (new)

**Interfaces:**
- Produces: `PAGES` — array of `{id, label, icon, parent?}`; `NAV` — the five ids in order `['overview','library','selection','activity','settings']`; `resolve(hash: string) -> {page: string, detail: string|undefined, nav: string}` where `nav` is the lit sidebar entry; unknown names resolve to overview; `system` resolves to `{page:'activity', nav:'activity'}`.
- Labels: `wanted` → "To download", `changes` → "Update console", `leftout` → "Left out".

- [ ] **Step 1: Write the node harness and the failing tests**

`tests/test_static_js_logic.py` gets a helper `run(module, expression)` that writes a temp `.mjs` doing `import * as m from '<file URL of module>'; console.log(JSON.stringify(<expression>))`, runs node, and returns the parsed JSON (skip when node is missing, like `test_static_js.py`).

```python
def test_the_sidebar_has_five_pages():
    assert run("routes.js", "m.NAV") == ["overview", "library", "selection", "activity", "settings"]

@pytest.mark.parametrize("hash_, page, nav", [
    ("", "overview", "overview"), ("#wanted", "wanted", "overview"),
    ("#changes", "changes", "overview"), ("#leftout", "leftout", "selection"),
    ("#system", "activity", "activity"), ("#nope", "overview", "overview"),
])
def test_old_routes_still_open_under_their_new_parent(hash_, page, nav):
    got = run("routes.js", f"m.resolve({json.dumps(hash_)})")
    assert (got["page"], got["nav"]) == (page, nav)

def test_a_game_link_keeps_its_detail():
    assert run("routes.js", "m.resolve('#library/galaga')") == {"page": "library", "detail": "galaga", "nav": "library"}
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py`
Expected: FAIL — `routes.js` does not exist.

- [ ] **Step 3: Implement `routes.js` and wire it into `app.js`**

`app.js` imports `PAGES, NAV, resolve`; `buildNav()` draws only `NAV` (no group labels — five entries need none) and keeps the `activityTag` and the wanted badge (move the badge onto Overview, id `wantedTag` unchanged); `show()` lights `nav-${resolve(...).nav}`, sets the title from the page's label, and renders `about` for activity (Task 5 adds it; until then `system` shows Activity alone). `#page-selection` and `#page-leftout` each start with the same tab strip: two links, "Included" → `#selection`, "Left out" → `#leftout`, `aria-current="page"` on the open one (set in `show()`).

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py tests/test_static_js.py`
Expected: PASS.

- [ ] **Step 5: Look at it** — start the sandbox (see "Running the sandbox" at the end), open each old hash, screenshot the sidebar: five entries, correct one lit.

---

### Task 2: Rules move to Selection; Settings becomes connections + Advanced

**Files:**
- Create: `marquee/web/static/js/rules.js` (the rule fields, moved out of `settings.js`)
- Create: `marquee/web/static/js/rules-model.js` (pure: `RULE_KEYS`, `changedRules`)
- Modify: `marquee/web/static/js/settings.js` (remove the moved fields; regroup `render()`; `values()` merges `rules.values()`; `renderVersions` hands the list to `rules.renderConsoleVersions`)
- Modify: `marquee/web/static/js/app.js` (`selectionUnsaved`, `saveSelection`, `revertSelection`, `onState` version list for the selection page)
- Modify: `marquee/web/static/js/util.js` (add `more(text)`)
- Modify: `marquee/web/static/index.html` (Selection layout: rules aside + tree panel)
- Modify: `marquee/web/static/app.css` (selection two-column layout that wraps; `details.advanced`; `.more`)
- Test: `tests/test_static_js_logic.py`

**Interfaces:**
- Produces (`rules-model.js`): `RULE_KEYS = ['parents_only','preferred_regions','allow_mature','console_mame_version','cabinet_controls','max_buttons','cabinet_screen']`; `changedRules(saved: object, now: object) -> boolean` — compares only keys present in `now`; `preferred_regions` by order, `cabinet_controls` as a set, booleans by truthiness, `max_buttons` by `Number`, strings by value with `undefined`/`''` equal.
- Produces (`rules.js`): `adopt(config)`, `render(host: HTMLElement)` (draws nothing until a config is adopted, like settings), `values() -> object` (only rendered fields), `renderConsoleVersions(list)`.
- Produces (`util.js`): `more(text: string, label = 'More about this') -> HTMLElement` — a `<details class="more">` whose `<summary>` is a "?" with `aria-label=label`, holding the long hint.
- Moved to Rules (ids unchanged): `parents_only`, `preferredRegions`, `allow_mature`, `consoleVersionBox`/`console_mame_version`, `cabinetControls`, `max_buttons`, `cabinet_screen`.
- Settings `render()` sections, in order: **Where the romset is** (`rom_dir`); **The console** (`copy_path` with Test, `library_layout`, `write_gamelist`, `copy_artwork`); **Downloads · qBittorrent** (Test, `download_client`, `download_username`, `download_password`, `download_dir`); **Advanced** — a closed `<details class="advanced">` with `chd_dir`, `mameVersionBox`, `hardlink`, `mature_rom_folder`, `version_mismatch_folder`, `missing_rom_folder`, ignore list, remote path mappings. The Indexer panel leaves Settings (Task 5).
- Long hints become `more(...)`; a one-line state hint stays visible ("Off — every game is kept…", the hardlink "Right now that means…" line).

- [ ] **Step 1: Write the failing tests**

```python
def test_rules_unchanged_when_nothing_moved():
    saved = {"parents_only": False, "preferred_regions": ["World", "USA"], "cabinet_controls": ["joystick", "panel"], "max_buttons": 0}
    now = {"parents_only": False, "preferred_regions": ["World", "USA"], "cabinet_controls": ["panel", "joystick"], "max_buttons": "0"}
    assert run("rules-model.js", f"m.changedRules({json.dumps(saved)}, {json.dumps(now)})") is False

def test_region_order_is_a_change():
    assert run("rules-model.js", "m.changedRules({preferred_regions:['World','USA']}, {preferred_regions:['USA','World']})") is True

def test_a_rule_not_on_screen_is_not_a_change():
    assert run("rules-model.js", "m.changedRules({allow_mature:true}, {})") is False

def test_an_empty_console_version_equals_none():
    assert run("rules-model.js", "m.changedRules({}, {console_mame_version:''})") is False
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py -k rule`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement `rules-model.js`, then `rules.js`, then the Settings regroup and the Selection wiring**

Move `regionsField`, `cabinetField`, `CABINETS`, `renderConsoleVersions` and their module state from `settings.js` into `rules.js` unchanged in behaviour (`keepFocus` goes to `util.js` as an export, both use it). `selectionUnsaved()` becomes lists-differ **or** `changedRules(config, rules.values())`; `saveSelection()` posts `{...selection.lists(), ...rules.values()}`; `revertSelection()` also calls `rules.adopt(config); rules.render($('rulesBody'))`. `show('selection')` renders rules into `#rulesBody` when it is empty; `onState` calls `rules.renderConsoleVersions(data.versions?.data || [])` while on Selection. The Save button reads "Save" when unsaved, "Saved" otherwise.

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py tests/test_static_js.py`
Expected: PASS.

- [ ] **Step 5: Check the one-form rule by hand in the sandbox** — change a region on Selection, go to Settings, press Save, reload: the region change is kept. Change a region, reload without saving: the browser asks first. Screenshot Selection and Settings (Advanced closed and open).

---

### Task 3: One action — Update console

**Files:**
- Create: `marquee/web/static/js/status.js` (pure; this task adds `updateAction`, Task 4 adds the rest)
- Modify: `marquee/web/static/index.html` (top bar: remove `#planBtn`; `#copyBtn` text "Update console", class primary)
- Modify: `marquee/web/static/js/app.js` (`buildPlan` → `updateConsole`; `renderPlanPill` copy; `onState` button state)
- Modify: `marquee/web/static/js/changes.js` (headline sentence above the summary; empty state while planning; Start button text)
- Test: `tests/test_static_js_logic.py`

**Interfaces:**
- Produces: `updateAction({hasPlan: boolean, stale: boolean, busy: string|null}) -> 'open' | 'plan-then-open'` — `'plan-then-open'` only when not busy and (no plan or stale); `busy` is the job state (`planning`/`copying`/`checking`) or null.
- Produces: `updateHeadline(data) -> string` from the `/api/changes`-style payload `changes.js` already holds (`kinds[]` with `kind` in `new|update|move|keep|orphan|fetch` and `files`/`machines`), e.g. "782 moves on the console. Nothing is downloaded or deleted." / "12 games to copy, 3 to replace." / "Nothing to do — the console matches your selection." Deletions are mentioned only when the delete box is ticked (pass `deleting: boolean`). A non-zero `fetch` adds "N games must be downloaded first."
- `updateConsole()` in app.js: save `{...settings.values(), ...selection.lists(), ...rules.values()}` and `POST /api/plan` only for `'plan-then-open'`; then `show('changes')`.

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("args, expected", [
    ({"hasPlan": True, "stale": False, "busy": None}, "open"),
    ({"hasPlan": False, "stale": True, "busy": None}, "plan-then-open"),
    ({"hasPlan": True, "stale": True, "busy": None}, "plan-then-open"),
    ({"hasPlan": True, "stale": True, "busy": "planning"}, "open"),
    ({"hasPlan": False, "stale": True, "busy": "copying"}, "open"),
])
def test_update_console_plans_only_when_it_must(args, expected):
    assert run("status.js", f"m.updateAction({json.dumps(args)})") == expected

def test_headline_for_moves_only():
    data = {"kinds": [{"kind": "move", "files": 782, "machines": 781}, {"kind": "new", "files": 0, "machines": 0}, {"kind": "orphan", "files": 0, "machines": 0}]}
    assert run("status.js", f"m.updateHeadline({json.dumps(data)}, false)") == "782 moves on the console. Nothing is downloaded or deleted."

def test_headline_mentions_downloads_first():
    data = {"kinds": [{"kind": "new", "files": 12, "machines": 12}, {"kind": "fetch", "files": 0, "machines": 5}]}
    assert "5 games must be downloaded first" in run("status.js", f"m.updateHeadline({json.dumps(data)}, false)")
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py -k "update or headline"`
Expected: FAIL.

- [ ] **Step 3: Implement and wire** — `changes.render()` shows "Working out the difference…" when `state.data.state === 'planning'` as well as while loading; the empty state's other text says "Press Update console…"; `goPanel`'s button reads "Update console" (the delete variants keep their wording). The plan pill reads "Up to date" / "N files to move" / "X to copy" / "Selection changed — Update console to see what it means" / "Not worked out yet".

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py tests/test_static_js.py`
Expected: PASS.

- [ ] **Step 5: Sandbox check** — untick a genre (don't save), press Update console: selection saved, plan runs, preview opens and shows "Working out…" then the headline. Press it again while planning: no second plan (log shows one "Building the plan"). Do **not** press the preview's Update console button in the sandbox.

---

### Task 4: Overview as one answer

**Files:**
- Modify: `marquee/web/static/js/status.js` (move `nextStep` here from `overview.js`; add `problems`, `tiles`)
- Modify: `marquee/web/static/js/overview.js` (render hero + tiles + problems + recent runs; drop the pipeline row and the always-on Health list)
- Modify: `marquee/web/static/app.css` (hero, tiles; remove `.pipeline`/`.connector` rules once unused)
- Test: `tests/test_static_js_logic.py`

**Interfaces:**
- `nextStep(data)` keeps its return shape `{tone, title, text, action, page?, run?}`; actions that used to be `run: 'plan'` become `run: 'update'` (app.js passes `updateConsole` through `overview.onUpdate(fn)`); copy drops "plan".
- `problems(data) -> Array<{tone: 'warn'|'bad'|'info', label: string, text: string, page?: string}>` — only what needs attention: library folder missing, CHD set absent with disks to fetch, release newer than the library, console MAME filing games apart, check found stale/damaged, not enough space, Marquee update available, still-downloading partial ROMs (`plan.partial_roms`), download client unreachable (`data.queue?.error`). Healthy state → `[]`.
- `tiles(data) -> Array<{key: 'library'|'download'|'space', value: string, unit: string, page: string, tone: string, percent?: number}>` — library: `plan.library_machines` + `library_bytes_human` → `library`; download: `plan.missing_roms` + `missing_bytes_human` → `wanted`; space: `free_human`, `disk_used_percent` (tone `warn` at ≥ 90) → `settings`. No plan → values "—".

- [ ] **Step 1: Write the failing tests**

```python
HEALTHY = {"state": "idle", "config": {"rom_dir": "/d", "copy_path": "/l", "download_client": "http://q"},
           "plan": {"wanted": 10022, "missing_roms": 0, "sync": {"new": {"count": 0}, "update": {"count": 0}, "move": {"count": 0}},
                    "states": {}, "library_machines": 10022, "library_bytes_human": "295.8 GB", "free_human": "266.8 GB", "disk_used_percent": 93, "needed": 0},
           "resolution": {"destination_exists": True}, "release_watch": {"newest": "0.289", "library": "0.289", "newer": False}}

def test_a_healthy_library_has_no_problems():
    assert run("status.js", f"m.problems({json.dumps(HEALTHY)})") == []

def test_a_newer_release_is_one_problem():
    data = json.loads(json.dumps(HEALTHY)); data["release_watch"] = {"newest": "0.290", "library": "0.289", "newer": True}
    got = run("status.js", f"m.problems({json.dumps(data)})")
    assert len(got) == 1 and "0.290" in got[0]["text"] and got[0]["page"] == "wanted"

def test_tiles_send_each_number_to_its_page():
    got = run("status.js", f"m.tiles({json.dumps(HEALTHY)})")
    assert [(t["key"], t["value"], t["page"]) for t in got] == [("library", "10,022", "library"), ("download", "0", "wanted"), ("space", "266.8 GB", "settings")]
    assert got[2]["tone"] == "warn" and got[2]["percent"] == 93

def test_next_step_no_longer_says_plan():
    got = run("status.js", "m.nextStep({state:'idle', config:{rom_dir:'/d', copy_path:'/l'}, plan:null})")
    assert got["run"] == "update" and "plan" not in (got["title"] + got["action"]).lower()
```

(`count()` lives in `util.js`; `status.js` carries its own `Intl.NumberFormat('en-US')` formatter so it stays import-free.)

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py -k "problem or tiles or next_step"`
Expected: FAIL.

- [ ] **Step 3: Implement `status.js` additions and the new `overview.render`** — hero (tone mark, `nextStep` title as the big line, text, one button), the three tiles (each a `pressable` that navigates), the problems list only when non-empty, then Recent runs (newest five, "All in Activity" link). Keep the survey request (`/api/survey`) exactly as now.

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest -q tests/test_static_js_logic.py tests/test_static_js.py`
Expected: PASS.

- [ ] **Step 5: Sandbox screenshot** of Overview, at 1440 and at 390 wide.

---

### Task 5: Activity takes in System (About) and the release list

**Files:**
- Create: `marquee/web/static/js/about.js` (`renderSystem`, `libraryCheck`, `filteredOut` moved from `app.js`; `renderReleases` and the refresh hook moved from `settings.js`)
- Modify: `marquee/web/static/index.html` (`#aboutBody` after `#activityBody`; `#filteredBody` at the top of `#page-leftout`; Refresh releases button moves into About)
- Modify: `marquee/web/static/js/app.js` (calls; `pollReleases` renders when on Activity)
- Modify: `marquee/web/static/js/settings.js` (drop `renderReleases`, `onRefreshReleases`)

**Interfaces:**
- Produces: `about.render(host: HTMLElement, data: object, releases: object|null)` — panels in order: The library itself (check + deep check), Library on disk, Status (XML, catlist, machines read/kept), Releases (Pleasuredome table + Refresh), About (version, links); `about.filteredPanel(resolution) -> HTMLElement|null` for the Left out tab; `about.onRefreshReleases(fn)`.

- [ ] **Step 1:** Move the code; no behaviour change. `show('activity')` renders `activity` then `about.render($('aboutBody'), data, api.state.releases)`; `show('leftout')` fills `#filteredBody`; `onState` re-renders About when on Activity (it replaces the `page === 'system'` line).
- [ ] **Step 2: Run** `.venv/bin/python -m pytest -q tests/test_static_js.py tests/test_static_js_logic.py` — Expected: PASS (imports resolve).
- [ ] **Step 3: Sandbox** — `#system` and `#activity` both show the About section; Check the library starts a check (allowed: read-only); Refresh releases redraws the table; the Left out tab shows the filter breakdown.

---

### Task 6: Copy sweep, README, full verification

**Files:**
- Modify: every `marquee/web/static/js/*.js` and `index.html` string that says "Build plan", "build a plan", "rebuild the plan" or "Transfer page" (33 hits at planning time: `grep -rn "Transfer page\|Build plan\|build a plan\|Build a plan\|rebuild" marquee/web/static`)
- Modify: `README.md` (the web UI section's page list: five pages, Update console, Rules on Selection, About under Activity)

- [ ] **Step 1:** Replace each with the new wording ("Update console", "the update preview", "work out what is needed"); leave code comments that explain history alone unless they are now false.
- [ ] **Step 2: Run the grep again** — Expected: only comments.
- [ ] **Step 3: Full suite** — `.venv/bin/python -m pytest -q` — Expected: all pass (1,410+ plus the new logic tests).
- [ ] **Step 4: Screenshot every page** in the sandbox at 1440 and 390 and look at each one; compare with the draft canvas.
- [ ] **Step 5:** Report to the user; commit only when asked (together with the SMB fix).

---

## Running the sandbox (used by every task's look-step)

Never against the live TrueNAS instance and never press a transfer. From the repo root:

1. `export SANDBOX=<scratchpad>/marquee-sandbox; mkdir -p $SANDBOX/{config,cache,roms}`; copy `~/.cache/marquee/support` into `$SANDBOX/cache/marquee/` so the 0.289 XML and catlist are there offline.
2. Build `$SANDBOX/config/settings.ini` from the live `GET /api/state` `config` (header `X-Token`), with `rom_dir = chd_dir = $SANDBOX/roms` (empty), `download_client` blank, `copy_path` the console share (read-only use: plan and check only).
3. `XDG_CACHE_HOME=$SANDBOX/cache .venv/bin/python -m marquee.cli --config $SANDBOX/config --web --port 18999 --offline`
4. Drive it with Playwright; screenshots go under the repo's `.playwright-mcp/` (git-untracked; delete when done).
