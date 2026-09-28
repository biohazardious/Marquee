"""A rating on the console: bestgames.ini's score, written into gamelist.xml.

AntoPISA's bestgames.ini rates about a quarter of the set, in bands of ten. As a
filter it would drop three unrated games in four; as <rating> EmulationStation shows
it as stars and sorts by it, and an unrated game simply has none.
"""
import xml.etree.ElementTree as ET

import pytest

from marquee import fetch, gamelist, pipeline, sources
from marquee.errors import SourceNotFoundError
from marquee.plan import PlannedItem
from marquee.reporting import CollectingReporter

BESTGAMES = """\
;; bestgames.ini 0.280 / 09-Sep-25 / MAME 0.280 ;;

[FOLDER_SETTINGS]
RootFolderIcon mame
SubFolderIcon folder

[ROOT_FOLDER]

[0 to 10 (Worst)]
awful

[70 to 80 (Good)]
goodgame
impgame

[90 to 100 (Best Games)]
mslug
"""


@pytest.fixture
def bestgames(tmp_path):
    path = tmp_path / "bestgames.ini"
    path.write_text(BESTGAMES, encoding="utf-8")
    return str(path)


class TestReading:
    def test_each_game_gets_the_top_of_its_band(self, bestgames):
        assert sources.read_ratings(bestgames) == {
            "awful": 10, "goodgame": 80, "impgame": 80, "mslug": 100}

    def test_the_folder_sections_are_not_games(self, bestgames):
        ratings = sources.read_ratings(bestgames)
        assert not {"RootFolderIcon mame", "SubFolderIcon folder"} & set(ratings)

    def test_a_file_that_is_not_there_rates_nothing(self, tmp_path):
        assert sources.read_ratings(str(tmp_path / "missing.ini")) == {}


def machine(**overrides):
    fields = dict(name="mslug", description="Metal Slug", category="Platform / Run Gun",
                  genre="Platform", folder="Platform/Run Gun", rom_source="/x/mslug.zip",
                  rom_bytes=1000)
    fields.update(overrides)
    return PlannedItem(**fields)


def rating_of(game):
    found = game.find("rating")
    return found.text if found is not None else None


class TestTheGamelist:
    def test_a_rating_is_written_as_emulationstations_fraction(self):
        assert rating_of(gamelist.entry(machine(rating=100))) == "1.0"
        assert rating_of(gamelist.entry(machine(rating=70))) == "0.7"

    def test_an_unrated_game_has_no_rating(self):
        assert rating_of(gamelist.entry(machine())) is None

    def test_one_the_player_set_is_kept(self):
        # Rated by hand in EmulationStation, or by a scraper: theirs, not ours.
        existing = ET.fromstring(
            "<gameList><game><path>./Platform/Run Gun/mslug.zip</path>"
            "<rating>0.4</rating><favorite>true</favorite></game></gameList>")
        fresh = gamelist.document([machine(rating=100)])
        merged = gamelist.merge(existing, fresh)
        games = merged.findall("game")
        assert len(games) == 1
        assert [child.text for child in games[0].findall("rating")] == ["0.4"]
        assert games[0].findtext("favorite") == "true"

    def test_a_scrapers_zero_is_no_rating(self):
        # "0" is what a scraper writes for a game it found no score for.
        existing = ET.fromstring(
            "<gameList><game><path>./Platform/Run Gun/mslug.zip</path>"
            "<rating>0</rating></game></gameList>")
        merged = gamelist.merge(existing, gamelist.document([machine(rating=100)]))
        assert [child.text for child in merged.find("game").findall("rating")] == ["1.0"]

    def test_one_is_filled_in_where_there_was_none(self):
        existing = ET.fromstring(
            "<gameList><game><path>./Platform/Run Gun/mslug.zip</path>"
            "<favorite>true</favorite></game></gameList>")
        merged = gamelist.merge(existing, gamelist.document([machine(rating=100)]))
        assert rating_of(merged.find("game")) == "1.0"


@pytest.mark.real_fetch
class TestFetching:
    def test_a_file_revised_for_an_older_release_is_still_used(self, monkeypatch):
        # bestgames.ini is revised every few releases (0.280 is the newest), so its
        # header naming another release is expected, not a wrong download.
        monkeypatch.setattr(fetch, "_ref_for_version", lambda version, timeout=30: "abc")
        monkeypatch.setattr(fetch, "_request",
                            lambda url, timeout: BESTGAMES.encode("utf-8"))
        path = fetch.fetch_support_file("bestgames.ini", "0.289")
        assert sources.read_ratings(path)["mslug"] == 100

    def test_the_catlist_is_still_held_to_its_release(self, monkeypatch):
        monkeypatch.setattr(fetch, "_ref_for_version", lambda version, timeout=30: "abc")
        monkeypatch.setattr(fetch, "_request", lambda url, timeout: (
            b";; catlist.ini 0.288 / 01-Aug-26 / MAME 0.288 ;;\n"))
        with pytest.raises(SourceNotFoundError, match="0.288"):
            fetch.fetch_support_file("catlist.ini", "0.289")


class TestAPlan:
    def test_planned_games_carry_their_rating(self, config, romset, xml_path,
                                              catlist_path, bestgames, monkeypatch):
        config.mame_xml, config.catlist_ini = xml_path, catlist_path
        monkeypatch.setattr(pipeline.fetch, "fetch_support_file",
                            lambda name, *_a, **_k: bestgames)
        built, _resolution = pipeline.build_plan(config)
        items = {item.name: item for item in built.wanted}
        assert items["goodgame"].rating == 80
        assert all(item.rating == 0 for name, item in items.items()
                   if name not in ("goodgame", "impgame"))

    def test_no_ratings_to_be_had_is_not_a_failed_plan(self, config, romset, xml_path,
                                                       catlist_path, monkeypatch):
        config.mame_xml, config.catlist_ini = xml_path, catlist_path

        def unreachable(*_args, **_kwargs):
            raise SourceNotFoundError("Could not reach github")

        monkeypatch.setattr(pipeline.fetch, "fetch_support_file", unreachable)
        reporter = CollectingReporter()
        built, _resolution = pipeline.build_plan(config, reporter=reporter)
        assert built.wanted and not any(item.rating for item in built.wanted)
        assert not reporter.warnings


class TestRatingsNeverFailAPlan:
    def test_even_an_unexpected_error_fetching_them(self, config, romset, xml_path,
                                                    catlist_path, monkeypatch):
        config.mame_xml, config.catlist_ini = xml_path, catlist_path

        def garbled(*_args, **_kwargs):
            raise ValueError("Expecting value: line 1 column 1 (char 0)")

        monkeypatch.setattr(pipeline.fetch, "fetch_support_file", garbled)
        built, _resolution = pipeline.build_plan(config)
        assert built.wanted

    def test_offline_uses_the_copy_fetched_before(self, config, romset, xml_path,
                                                  catlist_path, bestgames, monkeypatch):
        import os
        import shutil
        config.mame_xml, config.catlist_ini = xml_path, catlist_path
        from marquee import sources as msources
        version = msources.read_xml_build(xml_path)
        cached = pipeline.fetch.cached_support_file("bestgames.ini", version)
        os.makedirs(os.path.dirname(cached), exist_ok=True)
        shutil.copy(bestgames, cached)
        built, _resolution = pipeline.build_plan(
            config, pipeline.SourceOptions(offline=True))
        assert {item.name: item.rating for item in built.wanted}["goodgame"] == 80


class TestTheLibrary:
    def test_rated_games_sort_first_either_way(self, config, romset, xml_path,
                                               catlist_path, bestgames, monkeypatch):
        from marquee.web import views
        config.mame_xml, config.catlist_ini = xml_path, catlist_path
        monkeypatch.setattr(pipeline.fetch, "fetch_support_file",
                            lambda name, *_a, **_k: bestgames)
        built, _resolution = pipeline.build_plan(config)
        for descending in (True, False):
            rows = views.machine_rows(built, sort="rating", descending=descending)["rows"]
            ratings = [row["rating"] for row in rows]
            rated = [value for value in ratings if value]
            assert rated and ratings[:len(rated)] == rated, ratings
