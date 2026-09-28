"""The download client interface is the whole of what Marquee asks of a client.

It had drifted: the base class listed six methods, one of them (`select_only`) called
nowhere, while the pipeline called sixteen, and QBittorrent did not inherit from it.
These tests keep the two in step, so a second client can be written against the list.
"""
import inspect
import os
import re

from marquee import download
from marquee.download.qbittorrent import QBittorrent

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "marquee")
# Where a download client is used. The SFTP backend has a `client` of its own
# (paramiko's), which is not this one.
CALLERS = ("acquisition.py", os.path.join("web", "downloads.py"),
           os.path.join("web", "fetches.py"), os.path.join("web", "reclaim.py"))
CALL = re.compile(r"\bclient\.([a-z_]+)\(")


def interface():
    return {name for name, member in vars(download.DownloadClient).items()
            if callable(member) and not name.startswith("_")}


def test_every_method_called_on_a_client_is_in_the_interface():
    called = set()
    for relative in CALLERS:
        with open(os.path.join(ROOT, relative), encoding="utf-8") as handle:
            called.update(CALL.findall(handle.read()))
    assert called, "the scan found no calls at all -- the pattern is wrong"
    assert called <= interface(), f"not in DownloadClient: {sorted(called - interface())}"


def test_qbittorrent_is_one_and_implements_all_of_it():
    assert issubclass(QBittorrent, download.DownloadClient)
    optional = {"recent_errors", "one"}          # have working defaults
    missing = [name for name in interface() - optional
               if getattr(QBittorrent, name) is getattr(download.DownloadClient, name)]
    assert missing == []


def test_the_signatures_agree():
    for name in interface():
        ours = inspect.signature(getattr(download.DownloadClient, name))
        theirs = inspect.signature(getattr(QBittorrent, name))
        assert list(ours.parameters)[:len(theirs.parameters)] == list(theirs.parameters) \
            or list(theirs.parameters)[:len(ours.parameters)] == list(ours.parameters), name


def test_a_client_that_keeps_no_error_log_says_nothing():
    assert download.DownloadClient().recent_errors() == {}
