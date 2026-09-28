import configparser
import os
import sys

import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures")
sys.path.insert(0, PROJECT_ROOT)

from marquee import fetch, sources  # noqa: E402
from marquee.config import Config  # noqa: E402
from marquee.errors import SourceNotFoundError  # noqa: E402
from marquee.reporting import CollectingReporter  # noqa: E402



# What a finished file looks like to the plan: a zip ends with its end-of-archive
# record, a CHD starts with its magic. Still 300 bytes a ROM, so every size the tests
# assert holds; but a torrent client's pre-allocated placeholder would not pass.
ROM_BYTES = b"rom" * 90 + b"PK\x05\x06" + b"\x00" * 26
assert len(ROM_BYTES) == 300


def chd_bytes(size):
    return b"MComprHD" + b"c" * (size - 8)

@pytest.fixture(autouse=True)
def isolated_cache(tmp_path, monkeypatch):
    """Keep every test out of the user's real ~/.cache/marquee."""
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path / "cache"))


def pytest_configure(config):
    config.addinivalue_line(
        "markers", "real_fetch: let fetch.fetch_support_file run for bestgames.ini")


@pytest.fixture(autouse=True)
def no_rating_downloads(monkeypatch, request):
    """Every plan asks GitHub for bestgames.ini; a test suite must not.

    Ratings are optional, so a plan that cannot get them is unchanged apart from the
    ratings -- which is what every test that is not about them should see. The ones
    that are opt out with @pytest.mark.real_fetch, or patch the fetch themselves.
    """
    if request.node.get_closest_marker("real_fetch"):
        return
    real = fetch.fetch_support_file

    def guarded(name, *args, **kwargs):
        if name == "bestgames.ini":
            raise SourceNotFoundError("no downloads in the test suite")
        return real(name, *args, **kwargs)

    monkeypatch.setattr(fetch, "fetch_support_file", guarded)


@pytest.fixture
def isolated_search(monkeypatch, tmp_path):
    """Keep discovery tests off whatever MAME files the host machine happens to have."""
    monkeypatch.setattr(sources, "SUPPORT_DIRS", ())
    monkeypatch.setattr(sources, "XML_EXTRA_DIRS", ())
    monkeypatch.chdir(tmp_path)


@pytest.fixture
def reporter():
    return CollectingReporter()


@pytest.fixture
def xml_path():
    return os.path.join(FIXTURES, "mame.xml")


@pytest.fixture
def catlist_path():
    return os.path.join(FIXTURES, "catlist.ini")


@pytest.fixture
def screenless_path():
    return os.path.join(FIXTURES, "screenless.ini")


@pytest.fixture
def machines(xml_path):
    return sources.extract_machines(xml_path)["machines"]


@pytest.fixture
def catlist(catlist_path):
    parser = configparser.ConfigParser(allow_no_value=True)
    parser.read(catlist_path)
    return parser


@pytest.fixture
def config():
    return Config(allow_mature=False,
                  blacklist_genres=["Board Game"],
                  blacklist_roms=["blockedgame"],
                  rom_dir="/nonexistent/roms",
                  chd_dir="/nonexistent/chds",
                  copy_path="/nonexistent/out",
                  # Pinned: these tests write into library files to stand for a changed
                  # file, and the romset and the library share tmp_path -- automatic
                  # would link them, and the write would land in the source too.
                  hardlink=False)


@pytest.fixture
def romset(tmp_path, config):
    """A tiny on-disk romset, with the Config pointed at it."""
    rom_dir = tmp_path / "roms"
    chd_dir = tmp_path / "chds"
    out_dir = tmp_path / "out"
    for directory in (rom_dir, chd_dir, out_dir):
        directory.mkdir()

    # boardgame1 is present but blacklisted by genre: its weight still has to be
    # measurable so the Selection tab can show what excluding it saves.
    for name in ("goodgame", "impgame", "dotgame", "maturegame", "nocat", "boardgame1",
                 "twodisk", "parentchd", "clonemerged", "cloneown", "clonestray"):
        (rom_dir / f"{name}.zip").write_bytes(ROM_BYTES)

    (chd_dir / "twodisk").mkdir()
    (chd_dir / "twodisk" / "ok.chd").write_bytes(chd_bytes(600))
    (chd_dir / "parentchd").mkdir()
    (chd_dir / "parentchd" / "pdisk.chd").write_bytes(chd_bytes(600))
    (chd_dir / "cloneown").mkdir()
    (chd_dir / "cloneown" / "odisk.chd").write_bytes(chd_bytes(900))
    # clonestray has a disk of its own, but the collection keeps it in the parent's
    # folder -- which is what real CHD sets do.
    (chd_dir / "parentchd" / "sdisk.chd").write_bytes(chd_bytes(1200))

    config.rom_dir = str(rom_dir)
    config.chd_dir = str(chd_dir)
    config.copy_path = str(out_dir) + os.sep
    return {"rom_dir": rom_dir, "chd_dir": chd_dir, "out_dir": out_dir}


@pytest.fixture
def categorised(machines, catlist, config):
    """The keeper dict, filtered and categorised, ready to plan from."""
    from marquee import catalog
    screenless = catalog.derive_screenless(machines)
    kept = catalog.filter_machines(machines, screenless, config)
    return catalog.categorize(kept, catlist, config)
