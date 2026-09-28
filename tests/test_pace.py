"""How long a fetch will take, from how fast downloads have really been arriving.

"What would it cost" gave bytes only. The client's speed right now is no help before
anything has started -- it is zero -- so the rate is the one Marquee saw on its own
downloads, remembered across restarts, and said to be that.
"""
import pytest

from marquee.web import pace


@pytest.fixture
def clock(monkeypatch):
    now = {"t": 1_000_000.0}
    monkeypatch.setattr(pace.time, "time", lambda: now["t"])
    return now


def test_nothing_seen_means_no_estimate(clock):
    assert pace.Pace().estimate(10**9) is None


def test_the_rate_is_a_running_average_of_what_was_seen(clock):
    seen = pace.Pace()
    for speed in (10_000_000, 10_000_000, 20_000_000):
        seen.observe(speed)
    rate = seen.rate()
    assert 10_000_000 < rate["bytes_per_second"] < 20_000_000


def test_idle_samples_do_not_drag_it_down(clock):
    seen = pace.Pace()
    seen.observe(10_000_000)
    seen.observe(0)
    assert seen.rate()["bytes_per_second"] == 10_000_000


def test_an_estimate_is_bytes_over_the_rate(clock):
    seen = pace.Pace()
    seen.observe(10_000_000)
    guess = seen.estimate(36_000_000_000)
    assert guess["seconds"] == 3600
    assert guess["rate_human"].endswith("/s") and guess["seen_at"] == clock["t"]


def test_it_is_remembered_across_restarts(clock):
    first = pace.Pace()
    first.observe(8_000_000)
    first.save(force=True)
    assert pace.Pace().rate()["bytes_per_second"] == 8_000_000


def test_a_file_that_cannot_be_read_is_no_rate(clock, tmp_path, monkeypatch):
    monkeypatch.setattr(pace, "_path", lambda: str(tmp_path / "pace.json"))
    (tmp_path / "pace.json").write_text("{not json")
    assert pace.Pace().rate() is None


@pytest.mark.parametrize("body", ['{"bytes_per_second": NaN, "at": 1}',
                                  '{"bytes_per_second": -5, "at": 1}',
                                  '{"bytes_per_second": Infinity, "at": 1}'])
def test_a_nonsense_rate_on_disk_is_no_rate(clock, tmp_path, monkeypatch, body):
    # A rate of NaN made every price answer a 500.
    monkeypatch.setattr(pace, "_path", lambda: str(tmp_path / "pace.json"))
    (tmp_path / "pace.json").write_text(body)
    assert pace.Pace().estimate(10**9) is None
