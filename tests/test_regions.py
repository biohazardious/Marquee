"""Preferred regions: the Japanese version goes when a western one is kept.

The user's own exclude list held 1,824 names, 1,555 of them Japan releases, typed in
by hand. A family's parent is whichever set MAME's developers made the parent -- for
Pac-Man that is `puckman`, Namco's Japanese board -- so "keep the parent" is not the
same as "keep the one I want". With World, USA and Europe preferred, a version from
elsewhere is set aside when the family has a proper preferred one; a game released
only in Japan stays.
"""
import pytest

from marquee import catalog
from marquee.config import Config, read_settings_file, write_settings_file

WEST = ["World", "USA", "Europe"]


@pytest.mark.parametrize("description, regions", [
    ("Street Fighter II: The World Warrior (World 910522)", {"World"}),
    ("Final Fight (US, set 1)", {"USA"}),
    ("Final Fight (Japan)", {"Japan"}),
    ("Double Dragon (Japan, Rev A)", {"Japan"}),
    ("Gradius III (Euro, version R)", {"Europe"}),
    ("Pac-Man (Midway)", set()),
    ("Puck Man (Japan set 1)", {"Japan"}),
    ("Rastan (US, Japan)", {"USA", "Japan"}),
    ("Street Fighter II (bootleg of Japan version)", {"Japan"}),
    ("Tetris (Asia, set 2)", {"Asia"}),
    ("Kick Off (Japan)", {"Japan"}),
    ("American Soccer (Japan)", {"Japan"}),
    ("U.S. Navy (US)", {"USA"}),
])
def test_regions_come_from_the_parenthesised_tags(description, regions):
    assert catalog.regions_of(description) == regions


def family(**members):
    """name=(cloneof, description)"""
    return {name: dict(description=description, cloneof=parent)
            for name, (parent, description) in members.items()}


def kept(mame_list):
    return sorted(name for name, machine in mame_list.items()
                  if not machine.get("excluded"))


class TestTheRule:
    def test_the_japanese_parent_goes_when_a_western_clone_is_kept(self):
        result = catalog.prefer_regions(family(
            puckman=(None, "Puck Man (Japan set 1)"),
            pacman=("puckman", "Pac-Man (Midway)"),
            pacmanus=("puckman", "Pac-Man (US)")), WEST)
        assert kept(result) == ["pacman", "pacmanus"]
        assert result["puckman"]["set_aside"] == "other-region"

    def test_a_version_naming_no_region_stands_in_too(self):
        # Pac-Man's own is "(Midway)": nothing in brackets says where it is from.
        result = catalog.prefer_regions(family(
            puckman=(None, "Puck Man (Japan set 1)"),
            pacman=("puckman", "Pac-Man (Midway)")), WEST)
        assert kept(result) == ["pacman"]

    def test_a_game_released_only_in_japan_stays(self):
        result = catalog.prefer_regions(family(
            akazukin=(None, "Akazukin (Japan)"),
            akazukina=("akazukin", "Akazukin (Japan, set 2)")), WEST)
        assert kept(result) == ["akazukin", "akazukina"]

    def test_a_version_with_no_region_is_never_set_aside(self):
        # "(Midway)", "(set 2)": nothing says where it is from.
        result = catalog.prefer_regions(family(
            sf2=(None, "Street Fighter II (World 910522)"),
            sf2b=("sf2", "Street Fighter II (set 2)")), WEST)
        assert kept(result) == ["sf2", "sf2b"]

    def test_a_bootleg_does_not_stand_in_for_the_real_thing(self):
        result = catalog.prefer_regions(family(
            ffightj=(None, "Final Fight (Japan)"),
            ffightbl=("ffightj", "Final Fight (US, bootleg)")), WEST)
        assert "ffightj" in kept(result)

    def test_a_bootleg_with_no_region_does_not_stand_in_either(self):
        result = catalog.prefer_regions(family(
            ffightj=(None, "Final Fight (Japan)"),
            ffightbl=("ffightj", "Final Fight (bootleg)")), WEST)
        assert "ffightj" in kept(result)

    def test_a_western_version_left_out_already_does_not_count(self):
        # Excluded by name or by genre: the Japanese one is then the only copy.
        machines = family(ffight=(None, "Final Fight (World)"),
                          ffightj=("ffight", "Final Fight (Japan)"))
        machines["ffight"]["excluded"] = True
        assert kept(catalog.prefer_regions(machines, WEST)) == ["ffightj"]

    def test_other_regions_go_too_when_they_are_not_preferred(self):
        machines = lambda: family(tetris=(None, "Tetris (World)"),  # noqa: E731
                                  tetrisa=("tetris", "Tetris (Asia, set 2)"),
                                  tetrisk=("tetris", "Tetris (Korea)"))
        assert kept(catalog.prefer_regions(machines(), WEST)) == ["tetris"]
        # Korea is part of Asia, so preferring Asia keeps it.
        assert kept(catalog.prefer_regions(machines(), WEST + ["Asia"])) == [
            "tetris", "tetrisa", "tetrisk"]

    def test_a_countrys_release_counts_as_its_continents(self):
        machines = lambda: family(tetris=(None, "Tetris (World)"),  # noqa: E731
                                  tetrisuk=("tetris", "Tetris (UK)"),
                                  tetrisg=("tetris", "Tetris (Germany)"))
        assert kept(catalog.prefer_regions(machines(), WEST)) == [
            "tetris", "tetrisg", "tetrisuk"]
        assert kept(catalog.prefer_regions(machines(), ["World", "USA"])) == ["tetris"]

    def test_no_preference_changes_nothing(self):
        machines = family(puckman=(None, "Puck Man (Japan set 1)"),
                          pacman=("puckman", "Pac-Man (US)"))
        assert kept(catalog.prefer_regions(machines, [])) == ["pacman", "puckman"]

    def test_it_says_how_many_it_set_aside(self, reporter):
        catalog.prefer_regions(family(
            ffight=(None, "Final Fight (World)"),
            ffightj=("ffight", "Final Fight (Japan)")), WEST, reporter)
        assert any("1 version" in text and "World, USA, Europe" in text
                   for text in reporter.messages)


class TestOneGameOneRom:
    def test_the_preferred_region_wins_over_the_parent(self):
        result = catalog.collapse_clones(family(
            puckman=(None, "Puck Man (Japan set 1)"),
            pacmanj2=("puckman", "Puck Man (Japan set 2)"),
            pacmanus=("puckman", "Pac-Man (US)")), preferred=WEST)
        assert kept(result) == ["pacmanus"]

    def test_the_order_of_the_list_decides(self):
        machines = family(sf2=(None, "Street Fighter II (World 910522)"),
                          sf2ua=("sf2", "Street Fighter II (US 910206)"))
        assert kept(catalog.collapse_clones(dict(machines), preferred=WEST)) == ["sf2"]
        machines = family(sf2=(None, "Street Fighter II (World 910522)"),
                          sf2ua=("sf2", "Street Fighter II (US 910206)"))
        assert kept(catalog.collapse_clones(machines, preferred=["USA", "World"])) \
            == ["sf2ua"]

    def test_without_a_preference_the_parent_still_wins(self):
        result = catalog.collapse_clones(family(
            puckman=(None, "Puck Man (Japan set 1)"),
            pacmanus=("puckman", "Pac-Man (US)")))
        assert kept(result) == ["puckman"]

    def test_a_parent_left_out_by_another_rule_does_not_take_the_game_with_it(self):
        # The region rule set the Japanese parent aside; keeping it "because it is the
        # parent" would drop the US clone too and lose Pac-Man altogether.
        machines = family(puckman=(None, "Puck Man (Japan set 1)"),
                          pacmanus=("puckman", "Pac-Man (US)"))
        machines["puckman"]["excluded"] = True
        assert kept(catalog.collapse_clones(machines)) == ["pacmanus"]


class TestTheSetting:
    def test_it_is_saved_and_read_back_in_order(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config(preferred_regions=["USA", "World", "Europe"]))
        assert read_settings_file(path).preferred_regions == ["USA", "World", "Europe"]

    def test_it_is_off_by_default(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config())
        assert read_settings_file(path).preferred_regions == []
