"""What the cabinet can play: controls, buttons and screen.

A game that needs a light gun, a trackball or a spinner is a file on the console that
nobody can play with a pad. MAME's XML names every machine's controls, buttons and
screen, and on 0.289 1,650 of the machines Marquee plans need a paddle, pedal, dial,
light gun, trackball or positional control.
"""
import copy

import pytest

from marquee import catalog
from marquee.config import Config, read_settings_file, write_settings_file


@pytest.fixture
def game(machines):
    base = next(record for record in machines if record["n"] == "goodgame")

    def make(name, controls=("joy",), buttons=2, rotate=0):
        record = copy.deepcopy(base)
        record.update(n=name, d=f"{name} (World)", ct=sorted(controls), bt=buttons)
        record["dp"] = dict(record.get("dp") or {}, rotate=rotate)
        return record
    return make


def kept(records, **settings):
    rejects = {}
    result = catalog.filter_machines(records, frozenset(), Config(**settings),
                                     rejects=rejects)
    return sorted(result), {name: entry["reason"] for name, entry in rejects.items()}


class TestControls:
    def test_off_keeps_everything(self, game):
        names, _ = kept([game("sf2"), game("duckhunt", ["lightgun"])])
        assert names == ["duckhunt", "sf2"]

    def test_a_game_needing_a_control_the_cabinet_lacks_is_left_out(self, game):
        names, why = kept([game("sf2"), game("duckhunt", ["lightgun"]),
                           game("marble", ["trackball"])], cabinet_controls=["joystick"])
        assert names == ["sf2"]
        assert why == {"duckhunt": "cabinet-controls", "marble": "cabinet-controls"}

    def test_every_control_a_game_uses_has_to_be_there(self, game):
        # Moved with a joystick, aimed with a gun: a joystick alone is not enough.
        names, _ = kept([game("both", ["joy", "lightgun"])], cabinet_controls=["joystick"])
        assert names == []
        names, _ = kept([game("both", ["joy", "lightgun"])],
                        cabinet_controls=["joystick", "lightgun"])
        assert names == ["both"]

    def test_a_driving_game_needs_the_wheel_group(self, game):
        records = [game("outrun", ["paddle", "pedal"])]
        assert kept(records, cabinet_controls=["joystick"])[0] == []
        assert kept(records, cabinet_controls=["joystick", "wheel"])[0] == ["outrun"]

    def test_a_game_with_no_controls_listed_stays(self, game):
        assert kept([game("demo", [])], cabinet_controls=["joystick"])[0] == ["demo"]

    def test_every_mame_control_type_belongs_to_a_group(self):
        seen = {"joy", "doublejoy", "triplejoy", "stick", "only_buttons", "paddle",
                "pedal", "positional", "dial", "trackball", "mouse", "lightgun",
                "mahjong", "hanafuda", "gambling", "keypad", "keyboard"}
        assert seen <= set(catalog.CONTROL_GROUP_OF)


class TestButtonsAndScreen:
    def test_more_buttons_than_the_cabinet_has(self, game):
        names, why = kept([game("sf2", buttons=6), game("pacman", buttons=0)],
                          max_buttons=4)
        assert names == ["pacman"] and why == {"sf2": "cabinet-buttons"}

    def test_a_vertical_screen_on_a_horizontal_cabinet(self, game):
        names, why = kept([game("sf2"), game("galaga", rotate=90),
                           game("tate", rotate=270)], cabinet_screen="horizontal")
        assert names == ["sf2"]
        assert set(why.values()) == {"cabinet-screen"}

    def test_a_vertical_cabinet(self, game):
        names, _ = kept([game("sf2"), game("galaga", rotate=90)], cabinet_screen="vertical")
        assert names == ["galaga"]

    def test_the_reasons_have_labels(self):
        labels = dict(catalog.REASONS)
        for reason in ("cabinet-controls", "cabinet-buttons", "cabinet-screen"):
            assert labels[reason]


class TestTheSetting:
    def test_saved_and_read_back(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config(cabinet_controls=["joystick", "wheel"],
                                         max_buttons=6, cabinet_screen="horizontal"))
        config = read_settings_file(path)
        assert config.cabinet_controls == ["joystick", "wheel"]
        assert config.max_buttons == 6
        assert config.cabinet_screen == "horizontal"

    def test_a_capital_letter_in_the_file_is_forgiven(self, tmp_path):
        # "['Joystick']" matched no group and left 25 of 12,027 games in the plan.
        path = tmp_path / "settings.ini"
        path.write_text("[config]\ncabinet_controls = ['Joystick', 'WHEEL']\n")
        assert read_settings_file(str(path)).cabinet_controls == ["joystick", "wheel"]

    @pytest.mark.parametrize("line", ["cabinet_controls = ['jetpack']",
                                      "cabinet_screen = portrait",
                                      "max_buttons = six",
                                      "remote_path_mappings = /downloads ->"])
    def test_nonsense_in_the_file_stops_with_a_reason(self, tmp_path, line):
        from marquee.errors import ConfigError
        path = tmp_path / "settings.ini"
        path.write_text(f"[config]\n{line}\n")
        with pytest.raises(ConfigError):
            read_settings_file(str(path))

    def test_off_by_default(self, tmp_path):
        path = str(tmp_path / "settings.ini")
        write_settings_file(path, Config())
        config = read_settings_file(path)
        assert (config.cabinet_controls, config.max_buttons, config.cabinet_screen) == (
            [], 0, "any")
