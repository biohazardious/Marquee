"""Deciding which machines survive, what they are called, and where they go.

Everything here is a pure function of the parsed machine records plus a Config. It
touches no module state and prints nothing, so the same call serves the CLI, a web UI
and the tests.
"""
import configparser
import os
import re

from . import layout, sources
from .reporting import Reporter

# Descriptions look like "Foo (prototype)", "Foo (Japan, proto)", "Foo (beta 2)". The
# original pattern was r'\(proto|prototype\)|\(beta\)', whose alternation was
# unparenthesised: it read as "(proto" OR "prototype)" OR "(beta)".
PROTO_BETA_RE = re.compile(r'\([^)]*\b(?:proto|prototype|beta)\b[^)]*\)', re.IGNORECASE)
BETA_BOOTLEG_RE = re.compile(r'beta.*bootleg|bootleg.*beta', re.IGNORECASE)

# Machines the catlist says nothing about. Named so it can be excluded like any genre.
UNLISTED = "Unlisted"


def is_skipped_machine(record):
    """BIOS, device, mechanical and non-runnable sets are never playable entries."""
    return record["bios"] or record["dev"] or record["mech"] or not record["run"]


def chd_destination(record):
    """The folder name this machine's disks belong under at the destination.

    A clone whose <disk> has a `merge` attribute shares the parent's file, so it goes
    under the parent's name and MAME's parent lookup finds it; copying a multi-gigabyte
    disk twice is the only alternative. A clone without `merge` has a disk of its own
    and gets its own folder. The old code always used cloneof, which pointed the second
    case at a different disk entirely.
    """
    name, cloneof = record["n"], record["c"]
    if cloneof and any(merge for _disk, merge in record["dk"]):
        return cloneof
    return name


def derive_screenless(machines, cross_check_ini=None, reporter=None):
    """Machines with no <display>, which is exactly what screenless.ini records.

    When the user still has a screenless.ini we compare against it and report the
    difference rather than trusting either blindly.
    """
    reporter = reporter or Reporter()
    screenless = {record["n"] for record in machines if record["scr"]}

    if cross_check_ini and os.path.isfile(cross_check_ini):
        parser = configparser.ConfigParser(allow_no_value=True)
        parser.read(cross_check_ini)
        if parser.has_section("ROOT_FOLDER"):
            listed = {name for name, _ in parser.items("ROOT_FOLDER")}
            # Entries for machines this XML does not contain say nothing about the rule.
            listed &= {record["n"] for record in machines}
            only_ini = listed - screenless
            only_derived = screenless - listed
            if only_ini or only_derived:
                reporter.warn(
                    f"derived screenless list differs from {cross_check_ini} "
                    f"({len(only_ini)} only in the ini, {len(only_derived)} only derived). "
                    f"Using the derived list, which always matches this XML.")
            else:
                reporter.info(f"Derived screenless list matches "
                              f"{os.path.basename(cross_check_ini)} exactly "
                              f"({len(screenless)} machines).")
    return screenless


# What each filter is called when the page shows why a machine did not make it. The
# order is the order they are applied in, which is the order the tally reads best in.
REASONS = (
    ("blacklisted", "On your exclude list"),
    ("screenless", "No screen at all"),
    ("not-a-game", "BIOS, device, mechanical or not runnable"),
    ("proto-beta", "Prototype or beta"),
    ("beta-bootleg", "Beta bootleg"),
    ("not-working", "Driver does not work"),
    ("cabinet-controls", "Needs a control the cabinet does not have"),
    ("cabinet-buttons", "More buttons than the cabinet has"),
    ("cabinet-screen", "Screen turned the other way from the cabinet's"),
)

# The controls a cabinet can have, as a person would name them, and the MAME control
# types each covers. A game plays on a cabinet when every type it lists is covered.
CONTROL_GROUPS = (
    ("joystick", "Joystick & buttons", ("joy", "stick", "only_buttons")),
    ("twin", "Twin joysticks", ("doublejoy", "triplejoy")),
    ("wheel", "Wheel & pedals", ("paddle", "pedal", "positional")),
    ("spinner", "Spinner", ("dial",)),
    ("trackball", "Trackball", ("trackball", "mouse")),
    ("lightgun", "Light gun", ("lightgun",)),
    ("panel", "Mahjong & casino panel", ("mahjong", "hanafuda", "gambling", "keypad",
                                         "keyboard")),
)
CONTROL_GROUP_OF = {kind: key for key, _label, kinds in CONTROL_GROUPS for kind in kinds}
SCREENS = ("any", "horizontal", "vertical")


def _cabinet_misfit(record, config):
    """Why this cabinet cannot play the machine, or None when it can."""
    have = set(config.cabinet_controls or ())
    if have:
        needed = {CONTROL_GROUP_OF.get(kind, kind) for kind in record.get("ct") or ()}
        if needed - have:
            return "cabinet-controls"
    if config.max_buttons and (record.get("bt") or 0) > config.max_buttons:
        return "cabinet-buttons"
    screen = config.cabinet_screen or "any"
    if screen != "any" and record.get("dp"):
        vertical = (record["dp"].get("rotate") or 0) in (90, 270)
        if vertical != (screen == "vertical"):
            return "cabinet-screen"
    return None


def filter_machines(machines, screenless_names, config, tally=None, rejects=None):
    """Apply the romset filters to raw machine records, returning the keeper dict.

    `tally` counts why each machine was dropped and `rejects` collects them. 4,323 of
    0.289's 16,350 machines never reach the library, plus whatever the user has
    excluded by name -- and the page used to show only the two totals, so the honest
    question "where did the rest go" had no answer anywhere in the app.

    Collecting them matters more than counting them: a machine excluded by name was
    unreachable once it had been, with no way back but editing settings.ini by hand.
    """
    mame_list = {}
    blacklist = set(config.blacklist_roms)
    dropped = tally if tally is not None else {}
    current = None

    def drop(reason):
        dropped[reason] = dropped.get(reason, 0) + 1
        if rejects is not None:
            entry = _entry(current)
            entry["reason"] = reason
            rejects[current["n"]] = entry

    for record in machines:
        name = record["n"]
        current = record
        if name in blacklist:
            drop("blacklisted")
            continue
        if name in screenless_names:
            drop("screenless")
            continue
        if is_skipped_machine(record) or not record["dr"]:
            drop("not-a-game")
            continue

        description = record["d"]
        if not description or PROTO_BETA_RE.search(description):
            drop("proto-beta")
            continue
        if record["m"] and BETA_BOOTLEG_RE.search(record["m"]):
            drop("beta-bootleg")
            continue

        # MAME derives driver `status` as the worst of emulation/colour/sound/graphics,
        # so status == "good" already implies emulation == "good" and this OR is
        # effectively just "emulation is good". Kept as-is to preserve behaviour on any
        # romset whose XML does not follow that rule.
        if record["st"] != "good" and record["em"] != "good":
            drop("not-working")
            continue

        misfit = _cabinet_misfit(record, config)
        if misfit:
            drop(misfit)
            continue

        mame_list[name] = _entry(record)

    return mame_list


def _entry(record):
    """One machine as the rest of the app wants it, with no filtering decision in it."""
    disks = record["dk"]
    machine = {
        'description': record["d"],
        'chd_req': bool(disks),
        'status_good': record["st"] == "good",
        'emulation_good': record["em"] == "good",
        # How well it runs, not just that it does. Everything here has passed the
        # working filter; these are the caveats MAME attaches to it.
        'driver_status': record.get("st") or "",
        'emulation': record.get("em") or "",
        'savestate': record.get("sv") or "",
        'features': [list(entry) for entry in (record.get("ft") or [])],
        # Carried through so a list of 12,000 machines can be read by a human:
        # a row saying only "galaga" tells nobody anything.
        'year': record.get("y", ""),
        'manufacturer': record.get("m", ""),
        'display': record.get("dp"),
        'players': record.get("pl", 0),
        'controls': record.get("ct") or [],
        'buttons': record.get("bt", 0),
        'cloneof': record.get("c"),
        'signature': record.get("sig", "")}
    if disks:
        machine['chd_folder'] = chd_destination(record)
        # A merged disk is the parent's file, under the parent's name for it: eight
        # machines in 0.289 name theirs differently (konam80a's 826aaa01 is
        # konam80s/826eaa01.chd), and looking for their own name read them as
        # missing for ever. MAME finds it in the parent's folder by its hash.
        machine['chd_disks'] = [merge or disk for disk, merge in disks]
        machine['parent'] = record["c"]
    return machine


def categorize(mame_list, catlist, config, reporter=None):
    """Give every keeper its catlist category and genre, and mark the excluded ones.

    Blacklisted machines are flagged rather than dropped so the weight of each genre can
    still be measured: deciding what to leave out of a 1.2 TB set is impossible without
    seeing what each genre actually costs.
    """
    reporter = reporter or Reporter()
    categorized = set()
    blacklist = set(config.blacklist_genres)
    excluded_categories = set(config.blacklist_categories)

    # genre.ini repeats the leading component of every catlist section, so the blacklist
    # works off catlist alone.
    # UNLISTED is a genre this tool invents for machines catlist says nothing about,
    # so it is a perfectly good thing to blacklist even though no catlist section
    # names it. Warning about it sends people looking for a typo that is not there.
    known_genres = set(sources.derive_genres(catlist)) | {UNLISTED}
    unknown = [genre for genre in config.blacklist_genres if genre not in known_genres]
    if unknown:
        # One line rather than one per genre: a trimmed-down catlist can miss a dozen.
        reporter.warn(f"{len(unknown)} blacklisted genre(s) are not in this catlist and "
                      f"were skipped: {', '.join(unknown)}")

    for section in catlist.sections():
        if section in sources.CATLIST_SKIP_SECTIONS:
            continue
        # lstrip() strips a character set, not a prefix, so it would eat any leading
        # a/r/c/d/e/: of the real category name.
        category = sources.clean_category(section)
        genre = sources.genre_of(section)
        for machine_name, _ in catlist.items(section):
            machine = mame_list.get(machine_name)
            if machine is None:
                continue
            machine["category"] = category
            machine["genre"] = genre
            machine["excluded"] = genre in blacklist or category in excluded_categories
            categorized.add(machine_name)

    for unlisted in set(mame_list) - categorized:
        mame_list[unlisted]["category"] = UNLISTED
        mame_list[unlisted]["genre"] = UNLISTED
        mame_list[unlisted]["excluded"] = (UNLISTED in blacklist
                                           or UNLISTED in excluded_categories)
    return mame_list


# Regions as a machine's description names them, inside its brackets: "(US, set 1)",
# "(World 910522)", "(bootleg of Japan version)". Only the brackets: "American
# Soccer" and "U.S. Navy" are titles, not regions.
REGION_PATTERNS = (
    # Not "World Cup '90 hardware" or "Fun World", which are names, not markets.
    ("World", r"(?<!Fun )\bWorld\b(?!\s*Cup)"),
    ("USA", r"\bUSA?\b|\bU\.S\.(?:A\.)?|(?<!Latin )(?<!South )\bAmericas?\b"),
    ("Europe", r"\bEuro(?:pe|pean)?\b|\bGreece\b|\bGreek\b|\bRussian?\b|\bAustria\b"
               r"|\bSweden\b|\bSwedish\b|\bDenmark\b|\bSwitzerland\b|\bFinland\b"
               r"|\bBelgium\b|\bHolland\b|\bNetherlands\b|\bDutch\b|\bPortug(?:al|uese)\b"
               r"|\bPol(?:and|ish)\b|\bNorway\b|\bHungar(?:y|ian)\b|\bCzech\b"),
    ("Japan", r"\bJapan(?:ese)?\b|\bJPN\b"),
    ("Asia", r"\bAsia\b"),
    ("Korea", r"\bKorean?\b"),
    ("Taiwan", r"\bTaiwan(?:ese)?\b"),
    ("Hong Kong", r"\bHong Kong\b"),
    ("China", r"\bChina\b|\bChinese\b"),
    ("Brazil", r"\bBrazil\b"),
    ("Latin America", r"\bHispanic\b|\bLatin America\b|\bSouth America\b|\bMexico\b"
                      r"|\bArgentina\b|\bChile\b"),
    ("Canada", r"\bCanada\b"),
    ("Spain", r"\bSpain\b|\bSpanish\b"),
    ("Italy", r"\bItaly\b|\bItalian\b"),
    ("France", r"\bFrance\b|\bFrench\b"),
    ("Germany", r"\bGerman(?:y)?\b"),
    ("UK", r"\bUK\b"),
    ("Oceania", r"\bAustralia\b|\bNew Zealand\b|\bOceania\b"),
    # MAME's word for the overseas release of a Japanese board.
    ("Export", r"\bExport\b"),
)
REGIONS = tuple(name for name, _pattern in REGION_PATTERNS if name != "Export")
# A country's release is also its continent's: with Europe preferred, "(UK)" and
# "(German)" versions are European ones and stay. Listing the country itself still
# works, and ranks it on its own. MAME's "(Export)" is the release for everywhere but
# Japan, which is what World means.
PART_OF = {"UK": "Europe", "Germany": "Europe", "Italy": "Europe", "Spain": "Europe",
           "France": "Europe", "Hong Kong": "Asia", "Taiwan": "Asia", "Korea": "Asia",
           "China": "Asia", "Brazil": "Latin America", "Export": "World"}
_REGION_RES = tuple((name, re.compile(pattern, re.IGNORECASE))
                    for name, pattern in REGION_PATTERNS)
_BRACKETS = re.compile(r"\(([^)]*)\)")
# Not a release of the game in its own right, so never the version that makes another
# one redundant.
_NOT_THE_REAL_THING = re.compile(r"\b(?:bootleg|hack|prototype|proto)\b", re.IGNORECASE)


def regions_of(description):
    """The regions a machine's description names in its brackets, as a set."""
    found = set()
    for group in _BRACKETS.findall(description or ""):
        found.update(name for name, pattern in _REGION_RES if pattern.search(group))
    return found


def _placed(regions):
    """The regions, and the wider ones they are part of."""
    return set(regions) | {PART_OF[region] for region in regions if region in PART_OF}


def _is_proper(description):
    return not any(_NOT_THE_REAL_THING.search(group)
                   for group in _BRACKETS.findall(description or ""))


def _standing(machine, allow_mature=True):
    """Still in the running: not left out by another rule, and not an adult title
    the settings will drop later -- keeping that one would lose the whole game."""
    if machine.get("excluded"):
        return False
    return allow_mature or sources.MATURE_MARKER not in (machine.get("category") or "")


def _families(mame_list):
    families = {}
    for name, machine in mame_list.items():
        families.setdefault(machine.get("cloneof") or name, []).append(name)
    return families


def prefer_regions(mame_list, preferred, reporter=None, allow_mature=True):
    """Set aside a version from elsewhere when its family has a preferred one.

    The user's exclude list held 1,555 Japan releases by name. As a rule: in a family
    where a proper version from a preferred region survives the filters, a version
    whose brackets name only other regions is set aside. A proper version that names
    no region at all counts as one from here: Pac-Man's is "(Midway)", and without it
    `puckman` stayed although the user had excluded it by hand -- measured on 0.289,
    counting those catches 235 more of the user's own exclusions at 97% agreement.

    Nothing else is touched -- a version that names no region, a game released only in
    Japan, a family whose other version is a bootleg or has itself been left out.
    Those stay, since setting them aside would lose the game, not a duplicate of it.
    """
    reporter = reporter or Reporter()
    wanted = set(preferred or ())
    if not wanted:
        return mame_list
    set_aside = 0
    for members in _families(mame_list).values():
        if len(members) < 2:
            continue
        regions = {name: _placed(regions_of(mame_list[name].get("description")))
                   for name in members}
        if not any((regions[name] & wanted or not regions[name])
                   and _standing(mame_list[name], allow_mature)
                   and _is_proper(mame_list[name].get("description"))
                   for name in members):
            continue
        for name in members:
            machine = mame_list[name]
            if regions[name] and not regions[name] & wanted and not machine.get("excluded"):
                machine["excluded"] = True
                machine["set_aside"] = "other-region"
                set_aside += 1
    if set_aside:
        reporter.info(f"Preferred regions ({', '.join(preferred)}): {set_aside} "
                      f"version(s) from elsewhere set aside where the game has one "
                      f"from there.")
    return mame_list


def collapse_clones(mame_list, reporter=None, preferred=None, allow_mature=True):
    """One game, one ROM: keep one version of each family and set the others aside.

    `dlair` ships as four revisions at 11.5 GB each and `thayers`/`thayersa` at 16.1 GB
    each -- on this set the saving runs to tens of gigabytes, and the copies are the
    same game.

    Which one: a proper set before a bootleg or a hack, then the best-placed version
    by `preferred` region, then the parent, then the first by name -- arbitrary but
    predictable. Proper first: ranked the other way, "Wonder Boy (US bootleg)" was
    kept over Sega's own set because it said US.
    Only among the versions that survived the other rules: a parent some other rule
    left out (a region, a name on the exclude list) used to be kept anyway, and the
    clone that should have stood in for it went with the rest, losing the game.
    """
    reporter = reporter or Reporter()
    order = {region: rank for rank, region in enumerate(preferred or ())}
    last = len(order)

    def rank(name, parent):
        machine = mame_list[name]
        placed = min((order[region]
                      for region in _placed(regions_of(machine.get("description")))
                      if region in order), default=last)
        return (not _is_proper(machine.get("description")), placed, name != parent, name)

    keep = set()
    for parent, members in _families(mame_list).items():
        standing = [name for name in members if _standing(mame_list[name], allow_mature)]
        if not standing:
            continue
        if order:
            keep.add(min(standing, key=lambda name: rank(name, parent)))
        elif parent in standing:
            keep.add(parent)
        else:
            keep.add(sorted(standing)[0])

    dropped = [name for name, machine in mame_list.items()
               if name not in keep and _standing(machine, allow_mature)]
    for name in dropped:
        mame_list[name]["excluded"] = True
        mame_list[name]["set_aside"] = "another-version"

    if dropped:
        reporter.info(f"One game one ROM: {len(dropped)} alternate version(s) set "
                      f"aside, {len(keep)} kept.")
    return mame_list


_UNSAFE = re.compile(r'[<>:"\\|?*]')
_UNSAFE_SPACES = re.compile(r"\s{2,}")


def folder_name(category, mature_folder="ZZ-Adult"):
    """(destination folder, is_mature) for a catlist category."""
    is_mature = sources.MATURE_MARKER in category
    if is_mature:
        category = category.replace(sources.MATURE_MARKER, "")

    # Dots are dropped rather than only trimmed (see commit "Folder naming fix"), and
    # the mature branch follows the same rule instead of keeping them. Splitting on the
    # spaced separator keeps a genre like "Videocassette Player/Recorder" whole; the
    # slash inside it cannot survive as a path separator, so it becomes a dash.
    #
    # Characters Windows and SMB refuse in a name go too: catlist writes the TTL
    # machines under "TTL * Ball & Paddle", and '*' is a wildcard to SMB -- a share on
    # the console would not take the folder at all.
    parts = [_UNSAFE_SPACES.sub(" ", _UNSAFE.sub("", part)).replace(".", "")
             .replace("/", "-").strip()
             for part in category.split(sources.CATEGORY_SEPARATOR)]
    parts = [part for part in parts if part]
    if is_mature:
        parts.insert(0, mature_folder)

    return "/".join(parts), is_mature


def folder_namer(config):
    """The folder_name callable the planner expects, bound to a Config.

    In the flat layout every game goes to the library's top -- but an adult title
    still goes to the adult folder, which is what keeps it out of a frontend's sight.
    """
    flat = getattr(config, "library_layout", layout.CATEGORISED) == layout.FLAT

    def namer(category):
        folder, is_mature = folder_name(category, config.mature_rom_folder)
        if flat:
            folder = config.mature_rom_folder if is_mature else ""
        return folder, is_mature
    return namer
