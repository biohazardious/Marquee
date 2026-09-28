"""How fast Marquee's downloads have really been arriving.

"What would it cost" answered in bytes, and "how long" is the next question anybody
asks. The client's speed at that moment is no answer -- before a fetch starts it is
zero -- so this remembers the rate seen while Marquee's own torrents were downloading,
as a running average, and keeps it across restarts. An estimate always says which
rate it came from and when that was seen; with nothing seen there is no estimate.
"""
import json
import math
import os
import threading
import time

from .. import atomic, sources
from ..plan import human_bytes

PACE_FILE = "download-pace.json"
# Each new sample moves the average a fifth of the way: steady enough that one slow
# minute does not halve the estimate, quick enough to follow a faster connection.
WEIGHT = 0.2
# The queue is polled every few seconds; the file only needs to follow it now and then.
SAVE_EVERY = 60


def _path():
    return os.path.join(sources.cache_dir(), PACE_FILE)


class Pace:
    def __init__(self):
        self._rate, self._at, self._saved_at = None, None, 0.0
        # Every open tab polls the queue; two samples at once must not interleave the
        # running average, or write one half-file over another.
        self._lock = threading.Lock()
        try:
            with open(_path(), encoding="utf-8") as handle:
                stored = json.load(handle)
            rate, at = float(stored["bytes_per_second"]), float(stored["at"])
        except (OSError, ValueError, KeyError, TypeError):
            return
        # JSON will carry NaN and Infinity, and a rate of NaN made every price a 500.
        if math.isfinite(rate) and rate > 0 and math.isfinite(at):
            self._rate, self._at = rate, at

    def observe(self, speed):
        """One sample of the combined speed of Marquee's downloading torrents."""
        if not speed or speed <= 0:
            return
        with self._lock:
            self._rate = speed if self._rate is None else (
                self._rate + WEIGHT * (speed - self._rate))
            self._at = time.time()
        self.save()

    def save(self, force=False):
        """Written at most once a minute while downloads run -- and on the way out,
        with `force`, so a restart does not lose the last minute of them."""
        with self._lock:
            if self._rate is None or (not force
                                      and time.time() - self._saved_at < SAVE_EVERY):
                return
            try:
                atomic.write_json(_path(), {"bytes_per_second": self._rate, "at": self._at})
                self._saved_at = time.time()
            except OSError:
                pass

    def rate(self):
        if self._rate is None:
            return None
        return {"bytes_per_second": self._rate, "at": self._at}

    def estimate(self, size):
        """{seconds, rate_human, seen_at} for `size` bytes, or None with no rate."""
        if self._rate is None or not size:
            return None
        return {"seconds": int(round(size / self._rate)),
                "rate_human": human_bytes(self._rate) + "/s",
                "seen_at": self._at}
