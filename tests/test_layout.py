"""The library's layout: Genre/Category folders, or every game in one folder.

One folder is what MAME itself, RetroArch and most frontends read -- none of them
look inside subfolders. The adult and console folders stay folders in both layouts.
Moving between the two is a transfer of renames: nothing is copied again.
"""
import os
import xml.etree.ElementTree as ET

import pytest

from marquee import catalog, gamelist, pipeline, sync
from marquee.config import Config, read_settings_file, write_settings_file
from marquee.errors import ConfigError
from marquee.layout import library_path


@pytest.mark.parametrize("parts, path", [
    (("", "mslug.zip"), "mslug.zip"),
    (("Maze/Collect", "pacman.zip"), "Maze/Collect/pacman.zip"),
    (("", "dlair", "dlair.chd"), "dlair/dlair.chd"),
    (("ZZ-Version-Mismatch", ""), "ZZ-Version-Mismatch"),
    (("ZZ-Missing-ROM", "Maze/Collect"), "ZZ-Missing-ROM/Maze/Collect"),
])
def test_a_path_never_starts_or_ends_with_a_slash(parts, path):
    assert library_path(*parts) == path


class TestFolders:
    def test_categorised_is_genre_and_category(self):
        namer = catalog.folder_namer(Config())
        assert namer("Maze / Collect") == ("Maze/Collect", False)

    def test_flat_puts_a_game_at_the_top(self):
        namer = catalog.folder_namer(Config(library_layout="flat"))
        assert namer("Maze / Collect") == ("", False)

    def test_flat_keeps_the_adult_folder(self):
        namer = catalog.folder_namer(Config(library_layout="flat"))
        assert namer("Tabletop / Mahjong * Mature *") == ("ZZ-Adult", True)


def plan_for(config, xml_path, catlist_path, layout):
    config.mame_xml, config.catlist_ini = xml_path, catlist_path
    config.library_layout = layout
    built, _resolution = pipeline.build_plan(config)
    return built


class TestAFlatPlan:
    def test_zips_at_the_top_and_disks_in_their_machines_folder(
            self, config, romset, xml_path, catlist_path):
        built = plan_for(config, xml_path, catlist_path, "flat")
        paths = {relpath for item in built.wanted for relpath in item.wanted_paths()}
        assert "goodgame.zip" in paths
        assert "twodisk/ok.chd" in paths
        assert not any(path.startswith("/") for path in paths)

    def test_the_same_files_as_categorised_without_the_category(
            self, config, romset, xml_path, catlist_path):
        # Only the folder changes: every disk keeps the machine folder it had.
        def paths(layout):
            built = plan_for(config, xml_path, catlist_path, layout)
            return {item.name: sorted(item.wanted_paths()) for item in built.wanted}
        categorised, flat = paths("categorised"), paths("flat")
        assert set(categorised) == set(flat)
        folders = {name: item_folder for name, item_folder in
                   ((item.name, item.folder) for item in
                    plan_for(config, xml_path, catlist_path, "categorised").wanted)}
        for name, their_paths in categorised.items():
            stripped = [path[len(folders[name]) + 1:] for path in their_paths]
            assert stripped == flat[name], name

    def test_the_gamelist_points_at_the_top(self, config, romset, xml_path, catlist_path):
        built = plan_for(config, xml_path, catlist_path, "flat")
        item = next(item for item in built.wanted if item.name == "goodgame")
        assert gamelist.entry(item).findtext("path") == "./goodgame.zip"


def files_under(root):
    return sorted(os.path.relpath(os.path.join(here, name), root).replace(os.sep, "/")
                  for here, _dirs, names in os.walk(root) for name in names
                  if name.endswith((".zip", ".chd")))


class TestSwitching:
    """Categorised to flat and back, on a real folder: renames only, every time."""

    def test_there_and_back_moves_and_never_copies(self, config, romset, xml_path,
                                                    catlist_path):
        out = romset["out_dir"]
        built = plan_for(config, xml_path, catlist_path, "categorised")
        pipeline.execute(built, config)
        categorised = files_under(out)
        zips = [path for path in categorised if path.endswith(".zip")]
        assert zips and all("/" in path for path in zips)

        flat = plan_for(config, xml_path, catlist_path, "flat")
        counts = flat.sync.counts
        assert counts[sync.NEW] == 0 and counts[sync.UPDATE] == 0
        assert counts[sync.MOVE] == len(categorised)
        pipeline.execute(flat, config)
        now = files_under(out)
        assert len(now) == len(categorised)
        assert all("/" not in path for path in now if path.endswith(".zip"))
        # The emptied Genre/Category folders go with the transfer.
        assert not [name for name in os.listdir(out) if os.path.isdir(out / name)
                    and not os.listdir(out / name)]

        back = plan_for(config, xml_path, catlist_path, "categorised")
        assert back.sync.counts[sync.NEW] == 0
        assert back.sync.counts[sync.MOVE] == len(categorised)
        pipeline.execute(back, config)
        assert files_under(out) == categorised

    def test_the_gamelist_follows_the_move(self, config, romset, xml_path, catlist_path):
        out = romset["out_dir"]
        pipeline.execute(plan_for(config, xml_path, catlist_path, "categorised"), config)
        pipeline.execute(plan_for(config, xml_path, catlist_path, "flat"), config)
        paths = {game.findtext("path")
                 for game in ET.parse(out / gamelist.NAME).getroot().findall("game")}
        assert "./goodgame.zip" in paths
        assert not any(path.count("/") > 1 and path.endswith("goodgame.zip") for path in paths)


class TestTheSetting:
    def test_saved_and_read_back(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config(library_layout="flat"))
        assert read_settings_file(path).library_layout == "flat"

    def test_categorised_by_default(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config())
        assert read_settings_file(path).library_layout == "categorised"

    def test_an_unknown_layout_in_the_file_stops_with_the_choices(self, tmp_path):
        path = tmp_path / "settings.ini"
        path.write_text("[config]\nlibrary_layout = spiral\n")
        with pytest.raises(ConfigError, match="flat"):
            read_settings_file(str(path))


def test_a_plan_says_which_layout_it_was_built_for():
    # What the page compares with the form: without it, changing the layout never
    # said the plan was out of date.
    from marquee.web.views import built_from
    assert built_from(Config(library_layout="flat"))["library_layout"] == "flat"
    assert built_from(Config())["library_layout"] == "categorised"
