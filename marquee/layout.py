"""How the library is laid out on disk.

Two layouts. "categorised" files every game under Genre/Category/, the way a Batocera
box is browsed. "flat" puts every game at the library's top, which is what MAME
itself, RetroArch and most frontends read: none of them look inside subfolders. The
adult, needs-a-newer-MAME and missing-ROM folders stay folders in both -- in the flat
layout that keeps those games out of a frontend's sight, which is what they are for.

Moving between the two is a transfer of renames: the diff matches a game's files by
name, so a game whose folder changed is moved, never fetched or copied again.
"""

CATEGORISED = "categorised"
FLAT = "flat"
LAYOUTS = (CATEGORISED, FLAT)


def library_path(*parts):
    """A path in the library from its parts, with empty ones left out.

    In the flat layout a game's folder is "" -- the library's top -- and the paths
    used to be built as f"{folder}/{name}.zip", which made that "/mslug.zip".
    """
    return "/".join(part.strip("/") for part in parts if part and part.strip("/"))
