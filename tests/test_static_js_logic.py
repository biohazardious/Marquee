"""The front end's decisions, run in node.

The modules tested here import nothing and touch no DOM, so node can load them as
they are: which page a link opens, whether a rule on screen differs from the saved
one, what the Overview says. The rest of the front end is checked by looking at it.
"""
import json
import os
import pathlib
import shutil
import subprocess

import pytest

JS = pathlib.Path(__file__).resolve().parent.parent / "marquee" / "web" / "static" / "js"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def run(module, expression, locale="en-US"):
    """Import `module` as `m`, evaluate `expression`, return it decoded from JSON.

    Node takes its default locale from the environment, as a browser does from its
    settings; it is pinned so a figure reads the same on every machine running this."""
    url = (JS / module).as_uri()
    script = f"import * as m from {json.dumps(url)};\nconsole.log(JSON.stringify({expression}));\n"
    env = {**os.environ, "LC_ALL": locale.replace("-", "_") + ".UTF-8", "LANG": locale.replace("-", "_") + ".UTF-8"}
    result = subprocess.run(["node", "--input-type=module", "-e", script],
                            capture_output=True, text=True, env=env)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


# ---------------------------------------------------------------- routes


def test_the_sidebar_has_five_pages():
    assert run("routes.js", "m.NAV") == ["overview", "library", "selection", "activity", "settings"]


@pytest.mark.parametrize("hash_, page, nav", [
    ("", "overview", "overview"),
    ("#wanted", "wanted", "overview"),
    ("#changes", "changes", "overview"),
    ("#leftout", "leftout", "selection"),
    ("#system", "activity", "activity"),
    ("#nope", "overview", "overview"),
])
def test_old_routes_still_open_under_their_new_parent(hash_, page, nav):
    got = run("routes.js", f"m.resolve({json.dumps(hash_)})")
    assert (got["page"], got["nav"]) == (page, nav)


def test_a_game_link_keeps_its_detail():
    assert run("routes.js", "m.resolve('#library/galaga')") == {
        "page": "library", "detail": "galaga", "nav": "library"}


def test_every_page_has_a_label():
    pages = run("routes.js", "m.PAGES")
    labels = {page["id"]: page["label"] for page in pages}
    assert labels["changes"] == "Update console"
    assert labels["wanted"] == "To download"
    assert all(labels.values())


# ---------------------------------------------------------------- rules


def test_rules_unchanged_when_nothing_moved():
    saved = {"parents_only": False, "preferred_regions": ["World", "USA"],
             "cabinet_controls": ["joystick", "panel"], "max_buttons": 0}
    now = {"parents_only": False, "preferred_regions": ["World", "USA"],
           "cabinet_controls": ["panel", "joystick"], "max_buttons": "0"}
    assert run("rules-model.js", f"m.changedRules({json.dumps(saved)}, {json.dumps(now)})") is False


def test_region_order_is_a_change():
    assert run("rules-model.js",
               "m.changedRules({preferred_regions:['World','USA']}, {preferred_regions:['USA','World']})") is True


def test_a_rule_not_on_screen_is_not_a_change():
    assert run("rules-model.js", "m.changedRules({allow_mature:true}, {})") is False


def test_an_empty_console_version_equals_none():
    assert run("rules-model.js", "m.changedRules({}, {console_mame_version:''})") is False


def test_a_ticked_box_is_a_change():
    assert run("rules-model.js", "m.changedRules({allow_mature:false}, {allow_mature:true})") is True


def test_the_rule_keys_are_the_ones_selection_owns():
    assert run("rules-model.js", "m.RULE_KEYS") == [
        "parents_only", "preferred_regions", "allow_mature", "console_mame_version",
        "cabinet_controls", "max_buttons", "cabinet_screen"]


# ---------------------------------------------------------------- update console


@pytest.mark.parametrize("args, expected", [
    ({"hasPlan": True, "stale": False, "busy": None}, "open"),
    ({"hasPlan": False, "stale": True, "busy": None}, "plan-then-open"),
    ({"hasPlan": True, "stale": True, "busy": None}, "plan-then-open"),
    ({"hasPlan": True, "stale": True, "busy": "planning"}, "open"),
    ({"hasPlan": False, "stale": True, "busy": "copying"}, "open"),
])
def test_update_console_plans_only_when_it_must(args, expected):
    assert run("status.js", f"m.updateAction({json.dumps(args)})") == expected


def kinds(**files):
    """A preview payload: kind=(files, machines)."""
    return {"kinds": [{"kind": kind, "files": f, "machines": m} for kind, (f, m) in files.items()]}


def test_headline_for_moves_only():
    data = kinds(move=(782, 781), new=(0, 0), orphan=(0, 0))
    assert run("status.js", f"m.updateHeadline({json.dumps(data)}, false)") == \
        "782 moves on the console. Nothing is downloaded or deleted."


def test_headline_mentions_downloads_first():
    data = kinds(new=(12, 12), fetch=(0, 5))
    assert "5 games must be downloaded first" in run(
        "status.js", f"m.updateHeadline({json.dumps(data)}, false)")


def test_headline_when_nothing_to_do():
    data = kinds(new=(0, 0), update=(0, 0), move=(0, 0), keep=(10022, 10022))
    assert run("status.js", f"m.updateHeadline({json.dumps(data)}, false)") == \
        "Nothing to do — the console matches your selection."


def test_headline_names_deletions_only_when_ticked():
    data = kinds(new=(3, 3), orphan=(40, 0))
    unticked = run("status.js", f"m.updateHeadline({json.dumps(data)}, false)")
    assert "40" not in unticked and "Nothing is deleted." in unticked
    assert "40 files deleted" in run("status.js", f"m.updateHeadline({json.dumps(data)}, true)")


def test_headline_does_not_claim_a_match_while_unwanted_files_stay():
    """Seen in the sandbox: a genre unticked left 15 files nothing wants, and the
    headline still said the console matched the selection."""
    data = kinds(new=(0, 0), move=(0, 0), orphan=(15, 0))
    text = run("status.js", f"m.updateHeadline({json.dumps(data)}, false)")
    assert "matches" not in text
    assert "15 files nothing wants stay" in text


# ---------------------------------------------------------------- overview

HEALTHY = {
    "state": "idle",
    "config": {"rom_dir": "/d", "copy_path": "/l", "download_client": "http://q"},
    "plan": {"wanted": 10022, "missing_roms": 0,
             "sync": {"new": {"count": 0}, "update": {"count": 0}, "move": {"count": 0}},
             "states": {}, "library_machines": 10022, "library_bytes_human": "295.8 GB",
             "free_human": "266.8 GB", "disk_used_percent": 93, "needed": 0},
    "resolution": {"destination_exists": True},
    "release_watch": {"newest": "0.289", "library": "0.289", "newer": False},
}


def with_(**changes):
    data = json.loads(json.dumps(HEALTHY))
    for path, value in changes.items():
        node = data
        *parents, leaf = path.split("__")
        for key in parents:
            node = node.setdefault(key, {})
        node[leaf] = value
    return data


def problems(data):
    return run("status.js", f"m.problems({json.dumps(data)})")


def test_a_healthy_library_has_no_problems():
    assert problems(HEALTHY) == []


def test_a_newer_release_is_one_problem():
    got = problems(with_(release_watch={"newest": "0.290", "library": "0.289", "newer": True}))
    assert len(got) == 1 and "0.290" in got[0]["text"] and got[0]["page"] == "wanted"


def test_a_missing_library_folder_is_one_problem():
    got = problems(with_(resolution__destination_exists=False))
    assert [p["label"] for p in got] == ["Library folder"]


def test_too_little_space_is_bad():
    got = problems(with_(plan__fits=False, plan__short_human="12 GB"))
    assert len(got) == 1 and got[0]["tone"] == "bad" and "12 GB" in got[0]["text"]


def test_an_unreachable_client_is_one_problem():
    data = with_()
    data["queue"] = {"configured": True, "error": "connection refused"}
    got = problems(data)
    assert len(got) == 1 and got[0]["page"] == "settings"


def test_games_still_downloading_are_mentioned():
    got = problems(with_(plan__partial_roms=7))
    assert len(got) == 1 and "7" in got[0]["text"] and got[0]["tone"] == "info"


def test_tiles_send_each_number_to_its_page():
    got = run("status.js", f"m.tiles({json.dumps(HEALTHY)})")
    assert [(t["key"], t["value"], t["page"]) for t in got] == [
        ("library", "10,022", "library"), ("download", "0", "wanted"), ("space", "266.8 GB", "settings")]
    assert got[2]["tone"] == "warn" and got[2]["percent"] == 93


def test_tiles_without_a_plan_say_so():
    got = run("status.js", f"m.tiles({json.dumps(with_(plan=None))})")
    assert [t["value"] for t in got] == ["—", "—", "—"]


def test_next_step_no_longer_says_plan():
    got = run("status.js", "m.nextStep({state:'idle', config:{rom_dir:'/d', copy_path:'/l'}, plan:null})")
    assert got["run"] == "update"
    assert "plan" not in (got["title"] + got["action"]).lower()


def test_next_step_when_up_to_date():
    got = run("status.js", f"m.nextStep({json.dumps(HEALTHY)})")
    assert got["tone"] == "good" and "plan" not in got["text"].lower()


# ---------------------------------------------------------------- final review fixes


@pytest.mark.parametrize("args, expected", [
    ({"hasPlan": True, "stale": False, "busy": None, "arrived": True}, "plan-then-open"),
    ({"hasPlan": True, "stale": False, "busy": None, "again": True}, "plan-then-open"),
    ({"hasPlan": True, "stale": False, "busy": "copying", "arrived": True}, "open"),
])
def test_finished_downloads_are_worked_out_again(args, expected):
    """Review: with an unchanged selection Update console never re-planned, so
    games that finished downloading could never reach the console."""
    assert run("status.js", f"m.updateAction({json.dumps(args)})") == expected


def test_a_failed_run_is_one_problem():
    data = with_(state="error", error="The library at smb://x could not be read (refused).")
    data["plan"] = None
    got = problems(data)
    assert len(got) == 1 and got[0]["page"] == "activity" and "could not be read" in got[0]["text"]


def test_next_step_after_a_failed_run_says_why():
    got = run("status.js", "m.nextStep({state:'error', error:'The library at smb://x could not be read.', "
                           "config:{rom_dir:'/d', copy_path:'/l'}, plan:null})")
    assert got["tone"] == "warn" and "did not" in got["title"].lower() and got["page"] == "activity"


def test_figures_follow_the_browsers_locale_like_the_sidebar():
    """Review: the Overview read 10,022 while the sidebar (toLocaleString) read 10.022
    in a German browser."""
    got = run("status.js", f"m.tiles({json.dumps(HEALTHY)})", locale="de-DE")
    assert got[0]["value"] == "10.022"


@pytest.mark.parametrize("hash_, canonical", [
    ("#system", "#activity"), ("#nope", "#overview"), ("", "#overview"),
    ("#library/galaga", "#library/galaga"), ("#wanted", "#wanted"),
])
def test_an_old_name_has_one_canonical_hash(hash_, canonical):
    """Review: #system was replaced by pushing #activity, so Back landed on #system
    -- the same page -- and needed a second press."""
    assert run("routes.js", f"m.canonical({json.dumps(hash_)})") == canonical
