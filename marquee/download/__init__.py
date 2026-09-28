"""Download clients.

A client's whole job is: take a release and a set of wanted files, and get exactly
those bytes onto disk. Nothing here knows what a MAME machine is.

`DownloadClient` is the whole of what Marquee asks of one -- every method the
acquisition code and the web layer call, and nothing else. tests/test_download_client
fails when a call site uses a method this class does not declare, so a second client
(Transmission and Deluge both select files and set priorities over RPC) is written
against this list, not against whatever qBittorrent happens to offer.

The one rule every client keeps: on a torrent it did not fetch, file priorities are
only ever *raised*. Lowering one stops somebody seeding it.
"""
from ..errors import ConfigError


class DownloadClient:
    """The interface the acquisition pipeline relies on.

    Torrents are named by lowercase hex infohash; a file by its index in the
    torrent's file list. Failures raise MarqueeError (or a subclass).
    """

    # -- the client ---------------------------------------------------------- #

    def test(self):
        """Prove the client is reachable and signed in.

        {app_version, api_version, save_path}: `save_path` is the client's default
        download folder, as the client names it.
        """
        raise NotImplementedError

    def categories(self):
        """{name: {"savePath": folder or ""}} for every category the client has."""
        raise NotImplementedError

    def ensure_category(self, name, save_path=None):
        """Create the category if it is missing; never move an existing one."""
        raise NotImplementedError

    def set_category_path(self, name, save_path=""):
        """Point a category at a folder, or "" for the client's default."""
        raise NotImplementedError

    def recent_errors(self):
        """{torrent name: the last error the client logged for it}. Optional: a
        client that keeps no such log returns {}."""
        return {}

    # -- torrents ------------------------------------------------------------ #

    def add(self, source, save_path=None, category=None, tags=None, stopped=True,
            sequential=False):
        """Add a magnet URI or .torrent bytes, fetching no content. Returns the
        infohash."""
        raise NotImplementedError

    def wait_for_metadata(self, infohash, timeout=None, on_wait=None, interval=2):
        """Block until the torrent's file list is known (a magnet has none at first)."""
        raise NotImplementedError

    def status(self, infohashes=None, category=None):
        """[{hash, name, state, phase, progress, downloaded, size, total_size, speed,
        eta, save_path, content_path, category, seeds, peers, ratio, seeding_time}].

        `phase` is one of downloading, complete, stopped, failed; `size` is the
        selected bytes and `total_size` the whole torrent's.
        """
        raise NotImplementedError

    def one(self, infohash):
        """status() for one torrent, or None when the client does not have it."""
        found = self.status([infohash])
        return found[0] if found else None

    def properties(self, infohash):
        """{"piece_size": bytes, ...} -- the piece size is what prices a selection."""
        raise NotImplementedError

    def piece_hashes(self, infohash):
        """The SHA-1 of every piece, lowercase hex, in order; [] if not offered."""
        raise NotImplementedError

    def files(self, infohash):
        """[{index, path, size, priority, piece_range, progress}] for one torrent."""
        raise NotImplementedError

    def include(self, infohash, indices):
        """Raise these files to normal priority and lower nothing. The only change
        made to a torrent Marquee did not add."""
        raise NotImplementedError

    def narrow(self, infohash, indices):
        """Fetch these files, keep whatever is complete, skip the rest. Only ever on a
        torrent in Marquee's own category."""
        raise NotImplementedError

    def start(self, infohash):
        raise NotImplementedError

    def delete(self, infohash, delete_files=False):
        raise NotImplementedError


def for_url(url, **kwargs):
    if not url:
        raise ConfigError("No download client is configured.")
    from .qbittorrent import QBittorrent
    return QBittorrent(url, **kwargs)
