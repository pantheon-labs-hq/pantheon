"""Developer tool: refreshes Pantheon's wiki-derived tables (damage types and enemies).

Pantheon itself never contacts the wiki: the wiki sometimes answers automated clients with an
anti-bot page, so these tables ship inside the app as snapshots. Run this by hand (Python 3, standard
library only) and commit the result:

    py -3 -I tools/data/update_wiki_tables.py

Reads:  https://wiki.warframe.com/index.php?title=Module:<name>&action=raw (plain GET, no tricks;
        if the wiki answers with a challenge page instead of Lua, the tool stops and changes nothing).
Writes: app/data/wiki/damage-types.json, app/data/wiki/enemies.json, app/data/wiki/sources.json
        (--weapons: only app/data/wiki/weapon-attacks.json and its sources.json entries;
         --slots: only app/data/wiki/weapon-slots.json and its sources.json entries;
         --market: only app/data/wiki/market.json and its sources.json entry;
         --research: only app/data/wiki/research.json and its sources.json entry;
         --abilities: only app/data/wiki/abilities.json and its sources.json entries; this one also reads each
         ability's page through api.php, 50 pages per call, one call a second;
         --extras: only app/data/wiki/weapon-extras.json (Incarnon charges, melee form length, spread, class);
         --rates: only app/data/wiki/weapon-rates.json (s53): a gun's charge time, ammo used a shot and burst, from
         Module:Weapons/data/primary, secondary and archwing;
         --melee: only app/data/wiki/weapon-melee.json (s53): each melee weapon's heavy, slide and slam damage, reach,
         combo time and wind-up from Module:Weapons/data/melee, archwing and companion;
         --stances: only app/data/wiki/stances.json (stance combos from Module:Stances/data);
         --mods: only app/data/wiki/mod-incompatible.json (mods that cannot be fitted together, Module:Mods/data);
         --arcanes: only app/data/wiki/arcanes.json (what gear each arcane goes on, Module:Arcane/data);
         --frame-slots: only app/data/wiki/frame-slots.json (each Warframe's own aura, Exilus and mod-slot
         polarities, Module:Warframes/data);
         --gear: only app/data/wiki/gear.json (s52): each companion's slot polarities and its own attacks
         (Module:Companions/data), a MOA's base numbers and what each core and gyro adds (the page MOA (Companion)),
         and the Netracell keyglyphs and Deep Archimedea deviations and risk variables (their pages' tables)).
Licence: WARFRAME Wiki content, CC BY-NC-SA 3.0. Pantheon is free and non-commercial and credits the wiki.
Refuses: anything that isn't a plain Lua data table (functions, requires), empty tables.
"""
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

WIKI = "https://wiki.warframe.com/index.php?title=Module:{}&action=raw"
FACTIONS = ["grineer", "corpus", "infestation", "orokin", "sentient", "stalker", "narmer",
            "themurmur", "techrot", "scaldra", "anarchs", "unaffiliated"]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "app", "data", "wiki")


class LuaError(ValueError):
    pass


class LuaTableReader:
    """Reads one Lua table literal: strings, numbers, booleans, nil, nested tables, comments."""

    def __init__(self, text, pos, warnings=None, label=""):
        self.s = text
        self.i = pos
        self.warnings = warnings if warnings is not None else []
        self.label = label

    def skip(self):
        s = self.s
        while self.i < len(s):
            c = s[self.i]
            if c in " \t\r\n,;":
                self.i += 1
            elif s.startswith("--[[", self.i) or s.startswith("--[=[", self.i):
                close = "]]" if s.startswith("--[[", self.i) else "]=]"
                end = s.find(close, self.i)
                if end < 0:
                    raise LuaError("unclosed block comment")
                self.i = end + len(close)
            elif s.startswith("--", self.i):
                end = s.find("\n", self.i)
                self.i = len(s) if end < 0 else end + 1
            else:
                return

    def string(self):
        s, q = self.s, self.s[self.i]
        if q == "[":
            level = 0
            j = self.i + 1
            while s[j] == "=":
                level += 1
                j += 1
            close = "]" + "=" * level + "]"
            end = s.find(close, j + 1)
            if end < 0:
                raise LuaError("unclosed long string")
            value = s[j + 1:end]
            self.i = end + len(close)
            return value[1:] if value.startswith("\n") else value
        out = []
        self.i += 1
        while True:
            if self.i >= len(s):
                raise LuaError("unclosed string")
            c = s[self.i]
            if c == q:
                self.i += 1
                return "".join(out)
            if c == "\\":
                n = s[self.i + 1]
                out.append({"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"', "'": "'"}.get(n, n))
                self.i += 2
            else:
                out.append(c)
                self.i += 1

    def value(self):
        self.skip()
        s = self.s
        c = s[self.i]
        if c == "{":
            return self.table()
        if c in "\"'" or s.startswith("[[", self.i) or s.startswith("[=", self.i):
            return self.string()
        j = self.i
        while j < len(s) and (s[j].isalnum() or s[j] in "._-+"):
            j += 1
        word = s[self.i:j]
        if not word:
            raise LuaError("unexpected character %r at %d" % (c, self.i))
        self.i = j
        if word == "true":
            return True
        if word == "false":
            return False
        if word == "nil":
            return None
        if word in ("math.huge", "-math.huge"):
            # Lua's infinity (e.g. unlimited ammo). JSON has no infinity: kept as the text "inf" / "-inf".
            return "-inf" if word.startswith("-") else "inf"
        if word == "function":
            raise LuaError("functions are not data")
        try:
            if word.lower().startswith("0x"):
                return int(word, 16)
            if word.lstrip("-").isdigit():
                if len(word.lstrip("-")) > 1 and word.lstrip("-").startswith("0"):
                    # Lua reads "0075" as 75; keep that, but flag it: it is usually a typo for 0.075.
                    line = self.s.count("\n", 0, self.i) + 1
                    self.warnings.append("%s line %d: number %s has a leading zero (read as %d, as Lua does)" % (self.label, line, word, int(word, 10)))
                return int(word, 10)
            return float(word)
        except ValueError:
            raise LuaError("not a value: %r at %d" % (word, self.i))

    def table(self):
        self.i += 1  # {
        items, keyed = [], {}
        while True:
            self.skip()
            s = self.s
            if s[self.i] == "}":
                self.i += 1
                break
            key = None
            if s[self.i] == "[" and not s.startswith("[[", self.i) and not s.startswith("[=", self.i):
                self.i += 1
                key = self.value()
                self.skip()
                if s[self.i] != "]":
                    raise LuaError("expected ] at %d" % self.i)
                self.i += 1
                self.skip()
                if s[self.i] != "=":
                    raise LuaError("expected = at %d" % self.i)
                self.i += 1
            else:
                j = self.i
                while j < len(s) and (s[j].isalnum() or s[j] == "_"):
                    j += 1
                k = j
                while k < len(s) and s[k] in " \t":
                    k += 1
                if j > self.i and k < len(s) and s[k] == "=" and s[k + 1:k + 2] != "=":
                    key = s[self.i:j]
                    self.i = k + 1
            val = self.value()
            if key is None:
                items.append(val)
            else:
                keyed[str(key)] = val
        if keyed and items:
            for n, v in enumerate(items, 1):
                keyed[str(n)] = v
            return keyed
        return keyed if keyed else items


def fetch(module):
    url = WIKI.format(module)
    req = urllib.request.Request(url, headers={"User-Agent": "pantheon-data-tool"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("utf-8")
    if "<html" in text[:2000].lower() or "please wait" in text[:2000].lower():
        raise SystemExit("The wiki answered %s with a web page (likely an anti-bot check), not data. Nothing was changed." % module)
    return url, text


WARNINGS = []


def read_table(text, anchor, label):
    pos = text.find(anchor)
    if pos < 0:
        raise LuaError("anchor %r not found" % anchor)
    pos = text.find("{", pos)
    reader = LuaTableReader(text, pos, WARNINGS, label)
    return reader.table()


PLACEHOLDER = re.compile(r"(?i)\bgoes here\b|^\s*(tba|tbd|placeholder)\s*$|\bability [1-9]\s*$")


def release_hints(record):
    """The wiki's own signs that an entry is not a released thing of its own, shared by every table this tool writes
    (stored as "_wiki" on the entry when there is one): hidden (_IgnoreEntry: the wiki leaves it out of its own lists;
    it marks unreleased entries, such as Brysko, and also parts of a released frame, such as Sevagoth's Shadow and the
    bodies of Sirius & Orion), tba (Introduced is TBA or TBD; on enemies this usually means only that the date is not
    known), placeholder (text such as "Brysko passive goes here" or "Brysko ability 1"). These are hints only: whether a
    thing is in the game is decided by DE's game data (app/js/engine/release.js, owner 2026-11-23)."""
    if not isinstance(record, dict):
        return {}
    hints = {}
    if record.get("_IgnoreEntry") is True:
        hints["hidden"] = True
    intro = record.get("Introduced")
    if isinstance(intro, str) and intro.strip().upper() in ("TBA", "TBD", "?"):
        hints["tba"] = True

    def texts(value, depth):
        if isinstance(value, str):
            yield value
        elif depth < 2 and isinstance(value, dict):
            for v in value.values():
                yield from texts(v, depth + 1)
        elif depth < 2 and isinstance(value, list):
            for v in value:
                yield from texts(v, depth + 1)

    if any(PLACEHOLDER.search(t) for t in texts(record, 0)):
        hints["placeholder"] = True
    return hints


def is_game_id(value):
    """A DE internal name ("/Lotus/..."). The wiki sometimes leaves InternalName empty or writes the name there."""
    return isinstance(value, str) and value.startswith("/Lotus/")


# (2026-12-19) Things the wiki files under another thing's game id, whose own id the game has but DE's export does not
# list: the wiki's name -> the game's id. Vinquibus's melee half: the wiki's melee table gives it the rifle's id
# (TnBayonetRifleWeapon); the game keeps it in a player's Melee list as TnBayonetMeleeWeapon (seen in an account file,
# 2026-12-19, read only; app/js/engine/account.js names it "Vinquibus (melee)").
# (Index plan step 4b) Read from app/data/aliases.json, the entries marked "wiki", by the name key the page uses
# (PantheonCodex.nameKey: accents folded, lower case, letters and digits only).
def name_key(text):
    import unicodedata
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(text or "")).lower())


def _wiki_only_ids():
    try:
        with open(os.path.join(ROOT, "app", "data", "aliases.json"), encoding="utf-8") as f:
            aliases = json.load(f).get("aliases") or {}
    except (OSError, ValueError):
        return {}
    out = {}
    for gid, entry in aliases.items():
        if isinstance(entry, dict) and entry.get("wiki") and str(gid).startswith("/Lotus/"):
            for n in entry.get("names") or []:
                if name_key(n):
                    out.setdefault(name_key(n), gid)
    return out


WIKI_ONLY_IDS = _wiki_only_ids()

_DE_IDS = []


def de_game_ids():
    """DE's own names and ids for weapons, companions and Warframes, from the Public Export Pantheon keeps on this PC
    (<PANTHEON_HOME or %LOCALAPPDATA%\\Pantheon>\\gamedata\\<the build current.json names>\\raw: ExportWeapons,
    ExportSentinels, ExportWarframes). Returns {"ids": {id: name}, "names": {lower-case name: id}, "cats": {id: DE's
    productCategory}, "build": build} or
    None when there is no such copy. Read only; nothing of it is written but the ids the wiki's rows go under."""
    if _DE_IDS:
        return _DE_IDS[0]
    home = os.environ.get("PANTHEON_HOME") or os.path.join(os.environ.get("LOCALAPPDATA", ""), "Pantheon")
    found = None
    try:
        with open(os.path.join(home, "gamedata", "current.json"), encoding="utf-8-sig") as f:
            build = json.load(f).get("build") or ""
        raw = os.path.join(home, "gamedata", build, "raw")
        ids, names, cats = {}, {}, {}
        for file in ("ExportWeapons.json", "ExportSentinels.json", "ExportWarframes.json"):
            with open(os.path.join(raw, file), encoding="utf-8") as f:
                doc = json.load(f)
            for value in doc.values():
                for x in value if isinstance(value, list) else []:
                    if isinstance(x, dict) and is_game_id(x.get("uniqueName")) and isinstance(x.get("name"), str):
                        n = x["name"].replace("<ARCHWING> ", "")
                        ids[x["uniqueName"]] = n
                        # (a weapon one can equip has a slot; a Kitgun's or a Hound's part, filed as a pistol, has none)
                        cats[x["uniqueName"]] = (x.get("productCategory") or "") if x.get("slot") is not None else ""
                        names.setdefault(n.lower(), x["uniqueName"])
        if len(ids) > 100:
            found = {"ids": ids, "names": names, "cats": cats, "build": build}
    except (OSError, ValueError, AttributeError):
        found = None
    if not found:
        print("note: no copy of DE's Public Export was found (PANTHEON_HOME or %LOCALAPPDATA%\\Pantheon\\gamedata); "
              "the wiki's game ids are checked against each other only")
    else:
        print("checking the wiki's game ids against DE's export, build " + found["build"])
    _DE_IDS.append(found)
    return found


def game_id_for(display, internal, claimed, label):
    """(2026-12-19) The game id a wiki entry's row goes under, or None to leave it out. The wiki's InternalName is not
    always the thing's own: it files Wyrm Prime under Wyrm's id and Corvas Prime under the Corvas's, and a later entry
    then took the earlier one's place (Wyrm got Wyrm Prime's numbers). So: a name the wiki files under a game id it does
    not own (WIKI_ONLY_IDS) goes under its own; a name DE's export gives another id goes under DE's id; an id another
    entry of this table already holds under DE's name for it (or, without DE's export, under the name this one is a
    Prime of) stays that entry's, and this one is left out; an entry with no game id takes DE's id for its name.
    claimed: id -> the name of the entry that holds it."""
    if name_key(display) in WIKI_ONLY_IDS:
        return WIKI_ONLY_IDS[name_key(display)]
    de = de_game_ids()
    if not is_game_id(internal):
        # (The wiki gives a few entries no InternalName, the Mandonel among them, so they had no row: DE's id for the
        # name, when DE lists the name once.)
        own = de["names"].get(str(display).lower()) if de and isinstance(display, str) else None
        if own and own not in claimed and not str(display).endswith(GROUND_SUFFIX):
            WARNINGS.append("%s: %s has no game id in the wiki; filed under DE's id for its name" % (label, display))
            return own
        return None
    if de and de["ids"].get(internal, "").lower() != str(display).lower():
        # (DE lists some names twice, a Zaw strike and its part: the wiki's id is kept when DE's name for it is the same.)
        own = de["names"].get(str(display).lower())
        if own and own != internal:
            WARNINGS.append("%s: %s has the game id of %s in the wiki; filed under DE's id for its name" % (label, display, de["ids"].get(internal, internal)))
            return own
    holder = claimed.get(internal)
    if holder is not None and holder != display:
        de_name = de["ids"].get(internal) if de else None
        if (de_name and de_name.lower() == str(holder).lower()) or (not de_name and str(display) == str(holder) + " Prime"):
            WARNINGS.append("%s: %s has the game id of %s; left out" % (label, display, holder))
            return None
    return internal


WEAPON_MODULES = ["primary", "secondary", "melee", "archwing", "modular"]
GROUND_SUFFIX = " (Atmosphere)"   # the wiki's second entry for an Arch-gun: its numbers on the ground
GROUND_INDEX = 100                # added to those attacks' index and parent, so they stay apart from the first entry's
ATTACK_FIELDS = {"CritChance": "critChance", "CritMultiplier": "critMultiplier", "StatusChance": "statusChance",
                 "FireRate": "fireRate", "Multishot": "multishot", "ShotType": "shotType", "AttackParentIndex": "parent"}


def weapon_attacks():
    """Weapons with more than one attack: which damage types belong to which attack (wiki Module:Weapons/data/*).
    Pantheon keeps DE's own numbers and uses these only to split them by attack; see app/data/wiki/README.md."""
    out, sources, claimed = {}, [], {}
    now_ms = int(time.time() * 1000)
    before = 0
    # (s54) The companion module too: a MOA's Helstrum has a hit and an explosion, which the game's Arsenal lists apart.
    for part in WEAPON_MODULES + ["companion"]:
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        # (s54) An Arch-gun has two entries under one game id: its own, and "<name> (Atmosphere)" with the numbers it has
        # on the ground and in a Necramech's hands (a Mausolon there: 35, 70 and 75 where it has 24, 46 and 50 in space;
        # read in the game, 2026-11-30). The second entry's attacks are added to the first's as further fire modes,
        # named "... (on the ground)" and marked ground; before, whichever entry came last in the module was kept.
        # Entries are paired by name: the wiki gives a Corvas Prime's own entry the Corvas's game id, and only its entry
        # for the ground the right one. The first entry keeps a game id; a later one of another name takes its ground
        # entry's id when that is free, and is left out otherwise.
        ground, placed = {}, {}
        ground_ids = {name[:-len(GROUND_SUFFIX)]: w.get("InternalName") for name, w in table.items()
                      if isinstance(name, str) and name.endswith(GROUND_SUFFIX) and isinstance(w, dict)}
        for name, w in table.items():
            attacks = w.get("Attacks") if isinstance(w, dict) else None
            internal = w.get("InternalName") if isinstance(w, dict) else None
            on_ground = isinstance(name, str) and name.endswith(GROUND_SUFFIX)
            if not isinstance(attacks, list) or (len(attacks) < 2 and part != "archwing"):
                continue
            if on_ground:
                internal = internal if is_game_id(internal) else ""   # (paired with its own entry by name below)
            else:
                internal = game_id_for(w.get("Name") or name, internal, claimed, "Weapons/" + part)
                if not internal:
                    continue
            rows = []
            for a in attacks:
                if not isinstance(a, dict) or not isinstance(a.get("Damage"), dict):
                    continue
                row = {"name": a.get("AttackName") or "Attack", "index": a.get("AttackIndex"),
                       "damage": {k: v for k, v in a["Damage"].items() if isinstance(v, (int, float))}}
                for src, dst in ATTACK_FIELDS.items():
                    if src in a:
                        row[dst] = a[src]
                if isinstance(a.get("Falloff"), dict):
                    row["falloff"] = a["Falloff"]
                rows.append(row)
            if on_ground:
                if rows:
                    ground[name[:-len(GROUND_SUFFIX)]] = (internal, rows, {k.lower(): w[k] for k in ("Reload", "Magazine") if isinstance(w.get(k), (int, float)) and w[k] > 0})
                continue
            if not rows:
                continue
            if internal in out and part == "archwing":   # elsewhere the later entry is kept, as before
                other = ground_ids.get(name)
                if not is_game_id(other) or other in out:
                    WARNINGS.append("Weapons/%s: %s has the game id of %s; left out" % (part, name, out[internal]["name"]))
                    continue
                internal = other
            out[internal] = {"name": w.get("Name") or name, "attacks": rows}
            claimed[internal] = w.get("Name") or name
            placed[name] = out[internal]
            hints = release_hints(w)
            if hints:
                out[internal]["_wiki"] = hints
        for base, (internal, rows, facts) in ground.items():
            entry = placed.get(base)
            if not entry:
                continue
            if facts:
                entry["ground"] = facts   # its reload and magazine as a heavy weapon on the ground (a Kuva Grattler 2.5 s)
            own = {r["name"]: r for r in entry["attacks"]}
            for r in rows:
                if "falloff" not in r and isinstance(own.get(r["name"], {}).get("falloff"), dict) and r.get("shotType") == "AoE":
                    r["falloff"] = own[r["name"]]["falloff"]   # the wiki gives an explosion's reach once
                r["name"] = r["name"] + " (on the ground)"
                r["ground"] = True
                for k in ("index", "parent"):
                    if isinstance(r.get(k), (int, float)):
                        r[k] = r[k] + GROUND_INDEX
                entry["attacks"].append(r)
        for internal in [k for k, v in out.items() if len(v["attacks"]) < 2]:
            del out[internal]
        kept = len(out) - before
        before = len(out)
        sources.append({"table": "weapon-attacks", "module": "Module:Weapons/data/" + part, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources, now_ms


POLARITY_CODES = {"Madurai": "AP_ATTACK", "Vazarin": "AP_DEFENSE", "Naramon": "AP_TACTIC", "Zenurik": "AP_POWER",
                  "Unairu": "AP_WARD", "Penjaga": "AP_PRECEPT", "Umbra": "AP_UMBRA", "Universal": "AP_ANY", "Aura": "AP_ANY"}


def weapon_slots():
    """Every weapon's own slot polarities (wiki Module:Weapons/data/*): the Exilus slot's, the stance slot's, and the
    list of polarities on its mod slots (the wiki gives which polarities, not which slots). DE's export has none of this."""
    out, sources, claimed = {}, [], {}
    now_ms = int(time.time() * 1000)
    # (2026-12-19) The companion module too: a Deconstructor's class (Glaive) is there, and the Thrown Melee mods ask it.
    for part in WEAPON_MODULES + ["companion"]:
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        kept = 0
        for name, w in table.items():
            internal = w.get("InternalName") if isinstance(w, dict) else None
            if not isinstance(w, dict) or (isinstance(name, str) and name.endswith(GROUND_SUFFIX)):
                continue
            internal = game_id_for(w.get("Name") or name, internal, claimed, "Weapons/" + part)
            if not internal:
                continue
            row = {}
            for src, dst in (("ExilusPolarity", "exilus"), ("StancePolarity", "stance")):
                code = POLARITY_CODES.get(w.get(src))
                if code:
                    row[dst] = code
            if isinstance(w.get("Class"), str) and 0 < len(w["Class"]) <= 40:
                row["class"] = w["Class"]  # which kind of weapon (a Warframe passive may name it: swords, dual sidearms)
            attacks = w.get("Attacks") if isinstance(w.get("Attacks"), list) else []
            first = attacks[0] if attacks and isinstance(attacks[0], dict) else {}
            if isinstance(first.get("PunchThrough"), (int, float)) and 0 < first["PunchThrough"] < 1000:
                row["punchThrough"] = first["PunchThrough"]  # metres, the weapon's own (DE's export has none)
            mods = [POLARITY_CODES[p] for p in (w.get("Polarities") or []) if p in POLARITY_CODES]
            if mods:
                row["mods"] = mods
            if row:
                hints = release_hints(w)
                if hints:
                    row["_wiki"] = hints
                out[internal] = row
                claimed[internal] = w.get("Name") or name
                kept += 1
        sources.append({"table": "weapon-slots", "module": "Module:Weapons/data/" + part, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources, now_ms


def weapon_extras():
    """What a weapon's module entry says that DE's export does not, for the build planner (plan 20, s35):
    incarnon (guns): gain = Incarnon charge per weak-point hit (IncarnonChargeGain; Angstrum and Torid charge on any
    direct hit, which the planner knows by name), charges = the form's capacity (IncarnonCharges on its first Incarnon
    attack), ammoCost = what one shot of the form spends (AmmoCost, default 1);
    incarnonSeconds (melee) = how long the Incarnon form lasts (IncarnonDuration);
    spread = [MinSpread, MaxSpread] of the first attack in degrees (pellets of a shotgun landing on several enemies);
    class = the wiki's weapon class (stance combos are listed per class)."""
    out, sources, claimed = {}, [], {}
    now_ms = int(time.time() * 1000)
    for part in ("primary", "secondary", "melee"):
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        kept = 0
        for name, w in table.items():
            internal = w.get("InternalName") if isinstance(w, dict) else None
            if not isinstance(w, dict):
                continue
            internal = game_id_for(w.get("Name") or name, internal, claimed, "Weapons/" + part)
            if not internal:
                continue
            row = {"name": w.get("Name") or name}
            attacks = [a for a in (w.get("Attacks") or []) if isinstance(a, dict)] if isinstance(w.get("Attacks"), list) else []
            if isinstance(w.get("IncarnonChargeGain"), (int, float)):
                form = next((a for a in attacks if isinstance(a.get("IncarnonCharges"), (int, float))), None)
                inc = {"gain": w["IncarnonChargeGain"]}
                if form:
                    inc["charges"] = form["IncarnonCharges"]
                    inc["attack"] = form.get("AttackName") or ""
                    inc["ammoCost"] = form["AmmoCost"] if isinstance(form.get("AmmoCost"), (int, float)) else 1
                row["incarnon"] = inc
            if isinstance(w.get("IncarnonDuration"), (int, float)):
                row["incarnonSeconds"] = w["IncarnonDuration"]
            first = attacks[0] if attacks else {}
            if isinstance(first.get("MaxSpread"), (int, float)) and first["MaxSpread"] > 0:
                row["spread"] = [first.get("MinSpread") if isinstance(first.get("MinSpread"), (int, float)) else first["MaxSpread"], first["MaxSpread"]]
            if isinstance(w.get("Class"), str) and 0 < len(w["Class"]) <= 40:
                row["class"] = w["Class"]
            if len(row) > 1:
                out[internal] = row
                claimed[internal] = row["name"]
                kept += 1
        sources.append({"table": "weapon-extras", "module": "Module:Weapons/data/" + part, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources, now_ms


STANCE_BLOCKS = ("Neutral", "Forward", "Forward Block", "Block", "Heavy", "Slide", "Aerial", "Wall", "Finisher", "Slam", "Heavy Slam")


def stance_table():
    """Stance combos (Module:Stances/data): per stance its WeaponType and, per combo with a length, the length at 1.0
    attack speed (Duration), the damage as a sum of Dmg x Hits in percent of a weapon hit (radial slam groups left out,
    as the wiki's own "Avg Dmg Multi/s" does), the hits, and the forced procs. Combos the module shares from the class
    entry (Heavy, Slide, Aerial, Wall, Finisher, Slam) are filled in Lua by a function, so only the stance's own blocks
    and the class entries are kept; the planner takes the class entry for a missing block."""
    url, text = fetch("Stances/data")
    # A proc written without quotes ({ "", Knockdown, "" } on one line in 2026-11) is nil to Lua; it is clearly the
    # proc's name, so it is read as text, with a warning.
    def quote_procs(m):
        line = m.group(0)
        fixed = re.sub(r'(?<=[{,])(\s*)([A-Z][A-Za-z]*)(\s*)(?=[,}])', lambda x: x.group(1) + '"' + x.group(2) + '"' + x.group(3), line)
        if fixed != line:
            WARNINGS.append("Module:Stances/data: a proc without quotes read as text: " + line.strip())
        return fixed
    text = re.sub(r"Procs\s*=\s*\{[^\n]*\}", quote_procs, text)
    table = read_table(text, "local StanceData", "Module:Stances/data")
    if not table or len(table) < 50:
        raise SystemExit("Stances: only %d entries; nothing changed" % len(table or {}))
    out = {}
    for key, s in table.items():
        if key.startswith("__") or not isinstance(s, dict):
            continue
        row = {"name": s.get("StanceName") or key, "class": s.get("WeaponType") or "", "combos": {}}
        for flag in ("ConclaveOnly", "StancelessStance", "UniqueToWeapon"):
            if s.get(flag):
                row[flag[0].lower() + flag[1:]] = s[flag]
        for block in STANCE_BLOCKS:
            b = s.get(block)
            if not isinstance(b, dict):
                continue
            dmg = hits = 0.0
            procs = {}
            for a in b.get("Attacks") or []:
                if not isinstance(a, dict):
                    continue
                ds, hs = a.get("Dmg") or [], a.get("Hits") or []
                types = a.get("Types") or []
                pr = a.get("Procs") or []
                for i, d in enumerate(ds):
                    if not isinstance(d, (int, float)):
                        continue
                    h = hs[i] if i < len(hs) and isinstance(hs[i], (int, float)) else 1
                    if i < len(types) and types[i] == "Slam":
                        continue
                    dmg += d * h
                    hits += h
                    p = pr[i] if i < len(pr) else ""
                    for x in (p if isinstance(p, list) else [p]):
                        if isinstance(x, str) and x:
                            procs[x] = procs.get(x, 0) + h
            combo = {"name": b.get("Name") or block, "dmg": round(dmg, 3), "hits": hits}
            if isinstance(b.get("Duration"), (int, float)) and b["Duration"] > 0:
                combo["seconds"] = b["Duration"]
            if procs:
                combo["procs"] = procs  # forced proc name -> how many hits force it
            row["combos"][block] = combo
        out[key] = row
    source = {"table": "stances", "module": "Module:Stances/data", "url": url, "readAt": int(time.time() * 1000),
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(out)}
    return out, [source], source["readAt"]


def mod_incompatible():
    """Mods the game does not let you fit together (wiki Module:Mods/data, each mod's Incompatible list, such as
    Umbral Fiber with Steel Fiber). DE's export has no such field. Written both ways (the module sometimes lists a pair
    on one side only): ids = DE internal name -> internal names, names = wiki name -> names (for mods whose internal
    name the wiki lacks, such as DE's Intermediate versions)."""
    url, text = fetch("Mods/data")
    table = read_table(text, "local modData", "Module:Mods/data")
    mods = table.get("Mods") or {}
    names, ids = {}, {}

    def add(store, a, b):
        if a != b:
            store.setdefault(a, set()).add(b)
            store.setdefault(b, set()).add(a)

    for key, row in mods.items():
        if not isinstance(row, dict):
            continue
        name = row.get("Name") or key
        for other in row.get("Incompatible") or []:
            if not isinstance(other, str):
                continue
            add(names, name, other)
            oth = mods.get(other) if isinstance(mods.get(other), dict) else None
            a, b = row.get("InternalName"), oth.get("InternalName") if oth else None
            if is_game_id(a) and is_game_id(b):
                add(ids, a, b)
    out = {"ids": {k: sorted(v) for k, v in sorted(ids.items())}, "names": {k: sorted(v) for k, v in sorted(names.items())}}
    source = {"table": "mod-incompatible", "module": "Module:Mods/data", "url": url, "readAt": int(time.time() * 1000),
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(names)}
    return out, [source], source["readAt"]


def frame_slots():
    """Every Warframe's own slot polarities (wiki Module:Warframes/data): the aura slot's (AuraPolarity; the wiki's
    "Aura" polarity fits every aura, kept as AP_ANY), the Exilus slot's, and the list of polarities on its mod slots
    (Polarities; which polarities, not which slots). Keyed by DE's internal name. DE's export has none of this."""
    url, text = fetch("Warframes/data")
    table = read_table(text, "return", "Module:Warframes/data")
    out = {}
    for group, members in table.items():
        if not isinstance(members, dict):
            continue
        for name, f in members.items():
            internal = f.get("InternalName") if isinstance(f, dict) else None
            if not is_game_id(internal):
                continue
            row = {}
            for src, dst in (("AuraPolarity", "aura"), ("ExilusPolarity", "exilus")):
                val = f.get(src)
                codes = [POLARITY_CODES[p] for p in (val if isinstance(val, list) else [val])
                         if isinstance(p, str) and p in POLARITY_CODES]
                if codes:
                    row[dst] = codes[0]
                if len(codes) > 1:
                    row[dst + "s"] = codes  # a frame with two aura slots (the planner fits one aura)
            pols = f.get("Polarities") if isinstance(f.get("Polarities"), list) else []
            mods = [POLARITY_CODES[p] for p in pols if p in POLARITY_CODES and p != "Aura"]
            if mods:
                row["mods"] = mods
            if row:
                row["name"] = f.get("Name") or name
                out[internal] = row
    source = {"table": "frame-slots", "module": "Module:Warframes/data", "url": url, "readAt": int(time.time() * 1000),
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(out)}
    return out, [source], source["readAt"]


def arcane_types():
    """What gear each arcane goes on (wiki Module:Arcane/data, each arcane's "Type": Warframe, Primary, Shotgun, Bow,
    Secondary, Melee, Kitgun, Zaw, Operator, Amp, Tektolyst Artifacts). DE's export has no such field and an arcane's
    path does not say it. `ids`: DE internal name -> type; `names`: name -> type; `tags`: name -> the wiki's
    CompatibilityTags / IncompatibilityTags where it has any (kept for reference; nothing reads them yet)."""
    url, text = fetch("Arcane/data")
    arc = (read_table(text, "return", "Module:Arcane/data") or {}).get("Arcanes") or {}
    ids, names, tags = {}, {}, {}
    for key, v in arc.items():
        if not isinstance(v, dict) or not isinstance(v.get("Type"), str) or not v["Type"]:
            continue
        name = v.get("Name") or key
        names[name] = v["Type"]
        if is_game_id(v.get("InternalName")):
            ids[v["InternalName"]] = v["Type"]
        row = {dst: [t for t in v.get(src) if isinstance(t, str)] for src, dst in
               (("CompatibilityTags", "only"), ("IncompatibilityTags", "not")) if isinstance(v.get(src), list)}
        if row:
            tags[name] = row
    out = {"ids": dict(sorted(ids.items())), "names": dict(sorted(names.items())), "tags": dict(sorted(tags.items()))}
    source = {"table": "arcanes", "module": "Module:Arcane/data", "url": url, "readAt": int(time.time() * 1000),
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(names)}
    return out, [source], source["readAt"]


def wiki_plain(text):
    """Wiki markup to plain words: links to their label, templates to their first argument, bold marks and tags off."""
    t = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    t = re.sub(r"<br\s*/?>", " ", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", t)
    for _ in range(3):
        t = re.sub(r"\{\{[A-Za-z]+\|([^{}|]*)(?:\|[^{}]*)?\}\}", r"\1", t)
    t = t.replace("'''", "").replace("''", "")
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def wiki_table_rows(section):
    """The rows of the first wiki table in a piece of page text: lists of cells as plain words."""
    start = section.find("{|")
    end = section.find("|}", start)
    if start < 0 or end < 0:
        return []
    rows = []
    for chunk in re.split(r"\n\|-[^\n]*", section[start:end]):
        cells = []
        for line in chunk.split("\n"):
            if line.startswith("|") and not line.startswith("|}") and not line.startswith("{|"):
                cells.extend(c for c in line[1:].split("||"))
        cells = [wiki_plain(c) for c in cells]
        if any(cells):
            rows.append(cells)
    return rows


def gear_table():
    """--gear (s52). What DE's export lacks about companions and two game modes:
    companions by DE's internal name: name, type, polarities (which, not which slots), attacks (a beast's own);
    moa: base health / shields / armour and the percent each core and gyro adds (the page's part galleries);
    netracell.keyglyphs and archimedea.deviations / .risks: name, effect (and the missions a deviation goes with)."""
    now_ms = int(time.time() * 1000)
    url, text = fetch("Companions/data")
    table = (read_table(text, "return", "Module:Companions/data") or {}).get("Companions") or {}
    companions, claimed = {}, {}
    for name, c in table.items():
        internal = c.get("InternalName") if isinstance(c, dict) else None
        if not isinstance(c, dict):
            continue
        # (2026-12-19) The wiki files Wyrm Prime under Wyrm's id: checked against DE's export (game_id_for).
        internal = game_id_for(c.get("Name") or name, internal, claimed, "Companions/data")
        if not internal:
            continue
        row = {"name": c.get("Name") or name, "type": c.get("Type") or ""}
        pols = [POLARITY_CODES[x] for x in (c.get("Polarities") or []) if x in POLARITY_CODES]
        if isinstance(c.get("Polarities"), list):
            row["polarities"] = pols
        attacks = []
        for a in c.get("Attacks") or []:
            dmg = {k: v for k, v in (a.get("Damage") or {}).items() if isinstance(v, (int, float)) and v > 0}
            if dmg:
                attacks.append({"name": a.get("AttackName") or "Attack", "damage": dmg, "critChance": a.get("CritChance") or 0,
                                "critMultiplier": a.get("CritMultiplier") or 1, "statusChance": a.get("StatusChance") or 0})
        if attacks:
            row["attacks"] = attacks
        for src, dst in (("Health", "health"), ("Shield", "shields"), ("Armor", "armor")):
            if isinstance(c.get(src), (int, float)):
                row[dst] = c[src]
        companions[internal] = row
        claimed[internal] = row["name"]
    sources = [{"table": "gear", "module": "Module:Companions/data", "url": url, "readAt": now_ms,
                "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(companions)}]
    time.sleep(1)
    titles = ["MOA (Companion)", "Hound (Companion)", "Netracells", "Deep Archimedea"]
    pages, missing = fetch_pages(titles)
    if missing:
        raise SystemExit("gear: the wiki has no page for %s; nothing changed" % ", ".join(missing))
    moa_text = pages["MOA (Companion)"]["content"]
    base = re.search(r"base values of a MOA companion are '''(\d+)''' \[\[Health\]\], '''(\d+)''' \[\[Armor\]\], and '''(\d+)''' \[\[Shield\]\]s", moa_text)
    moa = {"base": None, "cores": {}, "gyros": {}}
    if base:
        moa["base"] = {"health": int(base.group(1)), "armor": int(base.group(2)), "shields": int(base.group(3))}
    else:
        WARNINGS.append("MOA (Companion): the sentence with a MOA's base values was not found")
    part = re.compile(r"\[\[(Core \(Component\)|Gyro)#[^|\]]*\|([^\]]+)\]\]'''<br/>([+-][\d.]+)% Health<br/>([+-][\d.]+)% Shields<br/>([+-][\d.]+)% Armor")
    for m in part.finditer(moa_text):
        kind = "cores" if m.group(1).startswith("Core") else "gyros"
        moa[kind][m.group(2)] = {"health": float(m.group(3)) / 100, "shields": float(m.group(4)) / 100, "armor": float(m.group(5)) / 100}
    if len(moa["cores"]) < 3 or len(moa["gyros"]) < 5:
        WARNINGS.append("MOA (Companion): only %d cores and %d gyros were read" % (len(moa["cores"]), len(moa["gyros"])))

    # (s54) A Hound: its core sets its three numbers, its bracket adds or takes a share of each (the first percent is
    # the share before the Hound is gilded, as a MOA's; gilded it counts double). Read in the game, 2026-11-30: an Adlet
    # core with a Zubb bracket has 315 health, 540 shields and 454 armour.
    hound_text = pages["Hound (Companion)"]["content"]
    hound = {"cores": {}, "brackets": {}}
    for m in re.finditer(r"\[\[Core \(Component\)#[^|\]]*\|([^\]]+)\]\]'''<br/>(\d+) Base Health<br/>(\d+) Base Shields<br/>(\d+) Base Armor", hound_text):
        hound["cores"][m.group(1)] = {"health": int(m.group(2)), "shields": int(m.group(3)), "armor": int(m.group(4))}
    share = r"([+-][\d.]+)% '''\([^)]*\)''' "
    for m in re.finditer(r"\[\[Bracket#[^|\]]*\|([^\]]+)\]\]'''<br/>" + share + "Health<br/>" + share + "Shields<br/>" + share + "Armor", hound_text):
        hound["brackets"][m.group(1)] = {"health": float(m.group(2)) / 100, "shields": float(m.group(3)) / 100, "armor": float(m.group(4)) / 100}
    if len(hound["cores"]) < 3 or len(hound["brackets"]) < 3:
        WARNINGS.append("Hound (Companion): only %d cores and %d brackets were read" % (len(hound["cores"]), len(hound["brackets"])))

    def section(text_, heading):
        m = re.search(r"\n=+\s*" + re.escape(heading) + r"\s*=+\s*\n", text_)
        if not m:
            WARNINGS.append("gear: no section \"%s\"" % heading)
            return ""
        nxt = re.search(r"\n=+[^=\n]+=+\s*\n", text_[m.end():])
        return text_[m.end(): m.end() + nxt.start()] if nxt else text_[m.end():]

    net = pages["Netracells"]["content"]
    keyglyphs = [{"name": r[1], "effect": r[2]} for r in wiki_table_rows(section(net, "Keyglyph Effects")) if len(r) >= 3 and r[1] and r[1] != "Debuff"]
    da = pages["Deep Archimedea"]["content"]
    deviations = [{"name": r[0], "missions": r[1], "effect": r[2], "note": r[3] if len(r) > 3 else ""}
                  for r in wiki_table_rows(section(da, "Deviation")) if len(r) >= 3 and r[0] and r[0] != "Deviation"]
    risks = [{"name": r[0], "effect": r[1], "note": r[2] if len(r) > 2 else ""}
             for r in wiki_table_rows(section(da, "Risk Variable")) if len(r) >= 2 and r[0] and r[0] != "Risk Variable"]
    for t in titles:
        sources.append({"table": "gear", "module": "Page: " + t, "url": "https://wiki.warframe.com/w/" + urllib.parse.quote(t.replace(" ", "_")),
                        "readAt": now_ms, "sha256": hashlib.sha256(pages[t]["content"].encode("utf-8")).hexdigest(), "rev": pages[t].get("rev", ""),
                        "entries": {"MOA (Companion)": len(moa["cores"]) + len(moa["gyros"]), "Hound (Companion)": len(hound["cores"]) + len(hound["brackets"]), "Netracells": len(keyglyphs), "Deep Archimedea": len(deviations) + len(risks)}[t]})
    rows = {"names": companions, "companions": companions, "moa": moa, "hound": hound, "netracell": {"keyglyphs": keyglyphs},
            "archimedea": {"deviations": deviations, "risks": risks}}
    if len(keyglyphs) < 5 or len(deviations) < 10 or len(risks) < 10:
        raise SystemExit("gear: only %d keyglyphs, %d deviations, %d risk variables read; nothing changed" % (len(keyglyphs), len(deviations), len(risks)))
    return rows, sources, now_ms


def weapon_melee():
    """What the wiki's weapon tables say of a melee weapon beyond its normal attack (audit findings N1 and N3, s53):
    base (the normal attack's damage added up), heavy (HeavyAttack; 0 on thrown weapons, whose heavy attack is the
    throw), slide (SlideAttack; absent on a few), slam and heavySlam (their attack rows, added up) with each one's
    radius (the row's falloff end), reach (MeleeRange), comboDur, windUp, followThrough, class. Pantheon turns these
    into multiples of the normal attack; DE's own numbers are used where the wiki has none."""
    out, sources, claimed = {}, [], {}
    now_ms = int(time.time() * 1000)

    def total(a):
        return sum(v for v in (a.get("Damage") or {}).values() if isinstance(v, (int, float)))

    for part in ("melee", "archwing", "companion"):
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        kept = 0
        for name, w in table.items():
            internal = w.get("InternalName") if isinstance(w, dict) else None
            if not isinstance(w, dict) or not isinstance(w.get("MeleeRange"), (int, float)):
                continue
            internal = game_id_for(w.get("Name") or name, internal, claimed, "Weapons/" + part)
            if not internal:
                continue
            attacks = [a for a in (w.get("Attacks") or []) if isinstance(a, dict)] if isinstance(w.get("Attacks"), list) else []
            normal = next((a for a in attacks if a.get("AttackName") == "Normal Attack"), attacks[0] if attacks else None)
            if not normal or total(normal) <= 0:
                continue
            row = {"name": w.get("Name") or name, "base": total(normal), "reach": w["MeleeRange"]}
            for src, dst in (("HeavyAttack", "heavy"), ("SlideAttack", "slide"), ("ComboDur", "comboDur"), ("WindUp", "windUp"),
                             ("FollowThrough", "followThrough")):
                if isinstance(w.get(src), (int, float)):
                    row[dst] = w[src]
            for label, dst in (("Slam Attack", "slam"), ("Heavy Slam Attack", "heavySlam")):
                a = next((x for x in attacks if x.get("AttackName") == label), None)
                if a and total(a) > 0:
                    row[dst] = total(a)
                    end = (a.get("Falloff") or {}).get("EndRange") if isinstance(a.get("Falloff"), dict) else None
                    if isinstance(end, (int, float)):
                        row[dst + "Radius"] = end
            if isinstance(w.get("Class"), str) and 0 < len(w["Class"]) <= 40:
                row["class"] = w["Class"]
            out[internal] = row
            claimed[internal] = row["name"]
            kept += 1
        sources.append({"table": "weapon-melee", "module": "Module:Weapons/data/" + part, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources, now_ms


def weapon_rates():
    """What the wiki's weapon tables say about how fast a gun really fires and empties its magazine (s53, the check of
    Pantheon's damage a second against Damage/Calculation): chargeTime (seconds a charged shot must be held: the first
    "Charged Shot" attack, else the first attack that has one), ammoCost (rounds one shot or tick uses, when it is not 1), burst (count and the delay between
    its shots; kept for reference, Pantheon uses DE's own rate for bursts). Only weapons with one of these."""
    out, sources, claimed = {}, [], {}
    now_ms = int(time.time() * 1000)
    for part in ("primary", "secondary", "archwing"):
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        kept = 0
        for name, w in table.items():
            internal = w.get("InternalName") if isinstance(w, dict) else None
            attacks = [a for a in (w.get("Attacks") or []) if isinstance(a, dict)] if isinstance(w, dict) and isinstance(w.get("Attacks"), list) else []
            if not isinstance(w, dict) or not attacks or isinstance(w.get("MeleeRange"), (int, float)):
                continue
            if isinstance(name, str) and name.endswith(GROUND_SUFFIX):
                continue   # (s54) an Arch-gun's entry for the ground has the same game id; its own entry is the one kept
            internal = game_id_for(w.get("Name") or name, internal, claimed, "Weapons/" + part)
            if not internal:
                continue
            row = {"name": w.get("Name") or name}
            # (s54) The full charge, which the game's Arsenal lists as Charge Time: the attack named "Charged Shot"
            # when it has one (a Lanka 1 s; its partly charged shot's 0.33 s came first and was taken, as a Daikyu
            # Prime's quick shot's 0.25 s), else the first attack with a charge time.
            timed = [a for a in attacks if isinstance(a.get("ChargeTime"), (int, float)) and a["ChargeTime"] > 0]
            charged = next((a for a in timed if a.get("AttackName") == "Charged Shot"), timed[0] if timed else None)
            if charged:
                row["chargeTime"] = charged["ChargeTime"]
                row["chargeAttack"] = charged.get("AttackName") or ""
            first = attacks[0]
            cost = first.get("AmmoCost", first.get("Ammocost"))
            if isinstance(cost, (int, float)) and cost > 0 and cost != 1:
                row["ammoCost"] = cost
            if isinstance(first.get("BurstCount"), (int, float)) and first["BurstCount"] > 1:
                row["burst"] = {"count": first["BurstCount"], "delay": first.get("BurstDelay") if isinstance(first.get("BurstDelay"), (int, float)) else 0,
                                "rate": first.get("FireRate")}
            if len(row) > 1:
                out[internal] = row
                claimed[internal] = row["name"]
                kept += 1
        sources.append({"table": "weapon-rates", "module": "Module:Weapons/data/" + part, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources, now_ms


def modular_table():
    """--modular (s57). The parts of a Kitgun, a Zaw, a MOA and a Hound with their numbers, from Module:Modular/data
    (the module the wiki's own Kitgun and Zaw tables are worked out from; Module:Modular says how): kitgunSecondary and
    kitgunPrimary {chamber, grip, loader}, zaw {strike, grip, link}, moa {bracket, core, gyro, model}, hound {bracket,
    core, model, stabilizer}, each part by name with the module's own fields (Damage, CritChance, Magazine...)."""
    now_ms = int(time.time() * 1000)
    url, text = fetch("Modular/data")
    table = read_table(text, "return", "Module:Modular/data") or {}
    lower = lambda d: {k[:1].lower() + k[1:]: v for k, v in d.items()} if isinstance(d, dict) else {}
    rows = {}
    for src, dst in (("KitgunSecondary", "kitgunSecondary"), ("KitgunPrimary", "kitgunPrimary"), ("Zaw", "zaw"),
                     ("MOA", "moa"), ("Hound", "hound")):
        rows[dst] = lower(table.get(src))
    parts = sum(len(v) for kind in rows.values() for v in kind.values() if isinstance(v, dict))
    need = [("kitgunSecondary", "chamber", 5), ("kitgunSecondary", "loader", 15), ("kitgunPrimary", "chamber", 5),
            ("zaw", "strike", 10), ("zaw", "grip", 8), ("zaw", "link", 15), ("hound", "core", 3)]
    for kind, part, least in need:
        if len(rows[kind].get(part) or {}) < least:
            raise SystemExit("Modular: only %d %s %s parts; nothing changed" % (len(rows[kind].get(part) or {}), kind, part))
    sources = [{"table": "modular", "module": "Module:Modular/data", "url": url, "readAt": now_ms,
                "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": parts}]
    return rows, sources, now_ms


def main_table(name, builder, minimum):
    """--extras / --stances: refresh one table, keeping the others and their sources entries."""
    rows, new_sources, now_ms = builder()
    if len(rows.get("names", rows)) < minimum:
        raise SystemExit("%s: only %d entries; nothing changed" % (name, len(rows)))
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    count = len(rows.get("names", rows))
    if "names" in rows and ("companions" in rows or "guns" in rows or "quests" in rows):
        rows = {k: v for k, v in rows.items() if k != "names"}  # (gear: the companions are counted, the file has them once)
    with open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "data": rows}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != name] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": list(dict.fromkeys(old.get("warnings", []) + WARNINGS))}, f, ensure_ascii=False, indent=1)
    print("%s: %d entries; %d warnings" % (name, count, len(WARNINGS)))
    for w in WARNINGS:
        print("  warning: " + w)


def main_slots():
    """--slots: refresh weapon-slots.json only, keeping the other tables and their sources entries."""
    slots, new_sources, now_ms = weapon_slots()
    if len(slots) < 100:
        raise SystemExit("weapon slots: only %d weapons; nothing changed" % len(slots))
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    with open(os.path.join(OUT, "weapon-slots.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "data": slots}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != "weapon-slots"] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": old.get("warnings", [])}, f, ensure_ascii=False, indent=1)
    print("weapon slots: %d weapons with a slot polarity" % len(slots))
    # (2026-12-19) A weapon in DE's export with no row here gets no slot polarities and no class (the class decides which
    # kind mods fit and which stances a melee weapon takes): said here, so a lagging wiki table is seen at the refresh.
    de = de_game_ids()
    if de:
        kinds = ("LongGuns", "Pistols", "Melee", "SpaceGuns", "SpaceMelee", "SentinelWeapons")
        missing = sorted("%s (%s)" % (n, de["cats"][i]) for i, n in de["ids"].items() if de["cats"].get(i) in kinds and i not in slots and "/Doppelganger" not in i)
        print("weapons in DE's export with no row here: %d%s" % (len(missing), (": " + ", ".join(missing)) if missing else ""))
    for w in WARNINGS:
        print("  warning: " + w)


def market_prices():
    """What the in-game Market asks (wiki Module:Blueprints/data): for the thing a blueprint builds, the credits its
    blueprint costs there (BPCost) and the platinum the built thing costs there (MarketCost). Keyed by the thing's name:
    the module has no game ids. DE's export has neither price."""
    url, text = fetch("Blueprints/data")
    table = read_table(text, "return", "Module:Blueprints/data")
    out = {}

    def walk(node, depth):
        if not isinstance(node, dict) or depth > 4:
            return
        result = node.get("Result")
        if isinstance(result, str) and ("BPCost" in node or "MarketCost" in node):
            row = {}
            bp, plat = node.get("BPCost"), node.get("MarketCost")
            if isinstance(bp, (int, float)) and not isinstance(bp, bool) and 0 < bp < 100000000:
                row["bp"] = int(bp)
            if isinstance(plat, (int, float)) and not isinstance(plat, bool) and 0 < plat < 100000:
                row["plat"] = int(plat)
            if row and 0 < len(result) <= 80:
                hints = release_hints(node)
                if hints:
                    row["_wiki"] = hints
                out[result] = row
            return
        for v in node.values():
            walk(v, depth + 1)

    walk(table, 0)
    now_ms = int(time.time() * 1000)
    source = {"table": "market", "module": "Module:Blueprints/data", "url": url, "readAt": now_ms,
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(out)}
    return out, [source], now_ms


def main_market():
    """--market: refresh market.json only, keeping the other tables and their sources entries."""
    prices, new_sources, now_ms = market_prices()
    if len(prices) < 100:
        raise SystemExit("market prices: only %d things; nothing changed" % len(prices))
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    with open(os.path.join(OUT, "market.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "_keys": "by the name of what the blueprint builds: bp = credits for its blueprint in the Market, plat = platinum for the built thing in the Market",
                   "readAt": now_ms, "data": prices}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != "market"] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": old.get("warnings", [])}, f, ensure_ascii=False, indent=1)
    print("market prices: %d things with a Market price" % len(prices))


# (2026-12-27) What the game's own list of dojo research has and the wiki's module leaves out, so Pantheon said Dagath's
# blueprint is sold on the Market: warframe-public-export-plus 0.6.15, ExportDojoRecipes.json; the room's name from its
# dict.en.json (DojoDagathLabName), read 2026-12-27 [V].
RESEARCH_MISSING = {"Dagath's Hollow": ["Dagath", "Dagath Chassis", "Dagath Neuroptics", "Dagath Systems", "Dorrclave",
                                        "Dorrclave Blade", "Dorrclave Hilt", "Dorrclave Hook", "Dorrclave String"]}


def dojo_research():
    """What a clan dojo's labs research (wiki Module:Research/data): for each thing, the lab and the thing that has to
    be researched before it. Keyed by the thing's name: the module has no game ids. DE's export has none of this."""
    url, text = fetch("Research/data")
    table = read_table(text, "local Data", "Module:Research/data")
    labs = {k: v.get("Name") for k, v in (table.get("Labs") or {}).items() if isinstance(v, dict) and isinstance(v.get("Name"), str)}
    out = {}
    for name, r in (table.get("Research") or {}).items():
        if not isinstance(r, dict) or not isinstance(name, str) or not (0 < len(name) <= 80):
            continue
        row = {"lab": labs.get(r.get("Lab"), str(r.get("Lab") or ""))[:40]}
        if isinstance(r.get("Prereq"), str) and 0 < len(r["Prereq"]) <= 80:
            row["after"] = r["Prereq"]
        if row["lab"]:
            hints = release_hints(r)
            if hints:
                row["_wiki"] = hints
            out[name] = row
    for lab, names in RESEARCH_MISSING.items():
        for name in names:
            out.setdefault(name, {"lab": lab})
    now_ms = int(time.time() * 1000)
    source = {"table": "research", "module": "Module:Research/data", "url": url, "readAt": now_ms,
              "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(out)}
    return out, [source], now_ms


def main_research():
    """--research: refresh research.json only, keeping the other tables and their sources entries."""
    research, new_sources, now_ms = dojo_research()
    if len(research) < 50:
        raise SystemExit("dojo research: only %d things; nothing changed" % len(research))
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    with open(os.path.join(OUT, "research.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "_keys": "by the name of the thing researched: lab = the dojo lab, after = what has to be researched first",
                   "readAt": now_ms, "data": research}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != "research"] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": old.get("warnings", [])}, f, ensure_ascii=False, indent=1)
    print("dojo research: %d things" % len(research))


API = "https://wiki.warframe.com/api.php"
# "efficiency" is the box's own Efficiency line (what Efficiency changes besides the cost, such as Bloodletting's energy
# gain); it follows no stat here, since each ability uses it its own way (a rule in app/js/engine/ability-rules.js does).
# "damage" is read only for the Drifter and the Kaithe (Hoof Stomp's 150 damage), whose boxes keep numbers there; other
# boxes' old damage fields repeat numbers already read (Thumper, Warhead).
ABILITY_FIELDS = {"energy": "efficiency", "strength": "strength", "range": "range", "duration": "duration", "misc": None,
                  "efficiency": None, "damage": None}
BOX_FIELDS = ("energy", "strength", "range", "duration", "efficiency", "misc")
DRIFTER_FIELDS = ("energy", "strength", "damage", "range", "duration", "efficiency", "misc")
STAT_NAMES = {"ability strength": "strength", "ability range": "range", "ability duration": "duration",
              "ability efficiency": "efficiency"}
FLAG_RULES = [
    ("notAffected", re.compile(r"(?i)\b(not|n't|un)\s*affected by (mods|ability |\{\{stat\|ability )?(strength|range|duration|efficiency)")),
    ("cap", re.compile(r"(?i)\b(capped|cap of|caps at|maximum of|max of|cannot exceed|up to a maximum)\b")),
    ("stacks", re.compile(r"(?i)\bstack")),
    ("combo", re.compile(r"(?i)\bcombo\b")),
    ("helminth", re.compile(r"(?i)\bhelminth\b")),
    ("formula", re.compile(r"(?i)(calculated as|formula|=\s*'''|\bx\s*\(1 \+)")),
]
NUMBER = r"[-+]?\d[\d,]*(?:\.\d+)?"


def fetch_pages(titles):
    """Page sources by title, 50 per wiki API call (a plain GET; one call a second). Returns
    {asked title: {"title", "content", "rev"}} and the titles the wiki has no page for."""
    out, missing = {}, []
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        query = urllib.parse.urlencode({"action": "query", "prop": "revisions", "rvprop": "content|timestamp",
                                        "rvslots": "main", "format": "json", "formatversion": "2", "redirects": "1",
                                        "titles": "|".join(chunk)})
        req = urllib.request.Request(API + "?" + query, headers={"User-Agent": "pantheon-data-tool"})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode("utf-8")
        try:
            data = json.loads(raw)
        except ValueError:
            raise SystemExit("The wiki answered the page query with a web page (likely an anti-bot check), not data. Nothing was changed.")
        q = data.get("query") or {}
        alias = {}
        for step in (q.get("normalized") or []) + (q.get("redirects") or []):
            alias[step["from"]] = step["to"]
        by_title = {}
        for p in q.get("pages") or []:
            revs = p.get("revisions") or []
            if p.get("missing") or not revs:
                continue
            by_title[p["title"]] = {"title": p["title"], "content": revs[0]["slots"]["main"]["content"],
                                    "rev": revs[0].get("timestamp", "")}
        for t in chunk:
            final = t
            for _ in range(4):
                final = alias.get(final, final)
            if final in by_title:
                out[t] = by_title[final]
            else:
                missing.append(t)
        time.sleep(1)  # be gentle with the wiki
    return out, missing


def page_categories(titles):
    """Each page's visible categories by asked title (redirects followed), 50 titles a call, following the API's
    continuation (a page's categories can be split across answers). Hidden maintenance categories are left out."""
    out = {}
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        params = {"action": "query", "prop": "categories", "cllimit": "max", "clshow": "!hidden", "format": "json",
                  "formatversion": "2", "redirects": "1", "titles": "|".join(chunk)}
        alias, cats, cont = {}, {}, {}
        for _ in range(40):
            req = urllib.request.Request(API + "?" + urllib.parse.urlencode(dict(params, **cont)),
                                         headers={"User-Agent": "pantheon-data-tool"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read().decode("utf-8")
            try:
                data = json.loads(raw)
            except ValueError:
                raise SystemExit("The wiki answered the category query with a web page (likely an anti-bot check), not data. Nothing was changed.")
            q = data.get("query") or {}
            for step in (q.get("normalized") or []) + (q.get("redirects") or []):
                alias[step["from"]] = step["to"]
            for p in q.get("pages") or []:
                for c in p.get("categories") or []:
                    cats.setdefault(p["title"], []).append(re.sub(r"^Category:", "", c["title"]))
            time.sleep(1)
            if not data.get("continue"):
                break
            cont = {k: v for k, v in data["continue"].items()}
        for t in chunk:
            final = t
            for _ in range(4):
                final = alias.get(final, final)
            if final in cats:
                out[t] = sorted(set(cats[final]))
    return out


# Categories that say nothing about what an ability does (releases, maintenance, frames' own names are dropped too).
CATEGORY_NOISE = re.compile(r"^(Update \d|Closed Beta|Vanilla|Hotfix|Pages |Articles |Warframe Abilities|Archived|Updateme|"
                            r"Desc param|Mechanics|Abilities$|Helminth Abilities|.* Abilities$|.*Mods$|Community Articles|"
                            r"Focus \d|K-Drive$|Bow$|Umbra$|Helminth$|Ability with )")
KEEP_CATEGORIES = {"Channeled Abilities", "Toggled Abilities", "Stealth Abilities", "Line Of Sight Abilities", "Ability Weapons"}


def ability_lists():
    """The wiki's own ability types (the Abilities page, Types section): each list page's {{A|name}} entries,
    {type: [ability names]} for Damage, Buff & Debuff, Mobility and Perception."""
    pages, missing = fetch_pages(["Abilities/" + t for t in ABILITY_TYPES])
    if missing:
        raise SystemExit("ability type lists missing on the wiki: %s; nothing changed" % ", ".join(missing))
    out = {t: sorted(set(m.strip() for m in re.findall(r"\{\{A\|([^}|]+)", pages["Abilities/" + t]["content"])))
           for t in ABILITY_TYPES}
    digest = hashlib.sha256("".join(pages["Abilities/" + t]["content"] for t in ABILITY_TYPES).encode("utf-8")).hexdigest()
    return out, digest


ABILITY_TYPES = ["Damage", "Buff & Debuff", "Mobility", "Perception"]


def template_params(text, name):
    """The top-level parameters of the first {{name ...}} in a page: {param: value text}, or None."""
    start = text.find("{{" + name)
    if start < 0:
        return None
    i, depth, cut = start, 0, []
    while i < len(text):
        # <tabber> ... |-|Name= ... </tabber> inside a parameter: its "|" are the tabs' own, not the template's.
        # <math> ... </math> is TeX: "\sqrt{\text{Hit Damage}}" closes no template (Kinetic Plating's box ended there).
        skipped = False
        for tag in ("tabber", "math", "nowiki"):
            if text.startswith("<" + tag, i):
                close = text.find("</" + tag + ">", i)
                if close > 0:
                    i = close + len(tag) + 3
                    skipped = True
                break
        if skipped:
            continue
        two = text[i:i + 2]
        if two in ("{{", "[["):
            depth += 1
            i += 2
            continue
        if two in ("}}", "]]"):
            depth -= 1
            i += 2
            if depth == 0:
                break
            continue
        if text[i] == "|" and depth == 1:
            cut.append(i)
        i += 1
    end = i - 2
    params = {}
    bounds = cut + [end]
    for a, b in zip(bounds, bounds[1:]):
        part = text[a + 1:b]
        if "=" in part:
            k, v = part.split("=", 1)
            params[k.strip().lower()] = v.strip()
    return params


def tabber_tabs(sub):
    """The tabs of an ability box's `sub =` value: each {{AbilityU10.3/Tabber | Name | field = ...}} as (name, params).
    Abilities with versions (Elemental Ward's elements, Final Verse's stories, Quiver's arrows) keep their numbers here."""
    tabs, name, pos = [], "AbilityU10.3/Tabber", 0
    while True:
        i = sub.find("{{" + name, pos)
        if i < 0:
            return tabs
        m = re.match(r"\{\{" + re.escape(name) + r"\s*\|\s*([^|=\n{}]+)", sub[i:])
        params = template_params(sub[i:], name) or {}
        if m:
            tabs.append((plain(m.group(1)).strip(), params))
        pos = i + 2


def plain(text):
    """Wiki text without markup: {{D|Heat}} -> Heat, [[a|b]] -> b, bold/underline and tags dropped."""
    # {{Stat|Ability Strength|icon=only}} is an icon and goes; {{Stat|Health}} (Elemental Ward's "Health bonus") is a word.
    t = re.sub(r"\{\{\s*stat\|([^{}|]*)([^{}]*)\}\}", lambda m: "" if ("icon=only" in m.group(2).lower() or m.group(1).strip().lower().startswith("ability")) else m.group(1).strip(), text, flags=re.I)
    for _ in range(3):
        t = re.sub(r"\{\{([^{}|]*)\|([^{}]*)\}\}", lambda m: [p for p in m.group(2).split("|") if "=" not in p][-1:][0] if [p for p in m.group(2).split("|") if "=" not in p] else "", t)
        t = re.sub(r"\{\{[^{}]*\}\}", "", t)
    t = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"'''?|<[^>]+>", "", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def damage_types(text):
    return sorted(set(m.group(1).strip() for m in re.finditer(r"\{\{\s*D\|([^{}|]+)", text)))


def numbers_of(text):
    return [float(x.replace(",", "")) for x in re.findall(NUMBER, text)]


UNIT_WORD = re.compile(r"(?i)(%/s|m/s|e/s|ep/s|hp/s|/s|%|m|s|x|°|hp|ep|sp|ap|meters?|metres?|sec|seconds?)(?![a-z])\s*(.*)$")


def split_unit(rest):
    """Text after the numbers: a unit (m, s, %, m/s ...) and, when the page wrote no parentheses, the label."""
    rest = rest.strip()
    if not rest:
        return "", ""
    m = UNIT_WORD.match(rest)
    if m:
        return m.group(1)[:12], m.group(2).strip()
    return "", rest


def ability_segments(field, value):
    """One infobox field (energy, strength, range, duration, misc) as rows: values per rank (1 or 4, or a min-max
    range), unit, label (what the number is), damage types, and the stat it scales with by its field."""
    rows = []
    # <hr /> separates groups the way <br/> separates lines (Grenade Fan's shrapnel and shield grenades).
    for seg in re.split(r"(?i)<br\s*/?>|<hr\s*/?>|\n", value):
        if not seg.strip() or re.fullmatch(r"(?i)\s*(n/?a|none|-)\s*", plain(seg)):
            continue
        # "3 s<sup>-1</sup>" is "3 a second" (Thumper's explosion rate), not seconds with a "-1" label.
        seg = re.sub(r"(?i)\s*s\s*<sup>\s*[-−]1\s*</sup>", "/s", seg)
        types = damage_types(seg)
        text = plain(seg)
        label, head = "", text
        p = text.find("(")
        if p >= 0:
            depth, q = 0, p
            for q in range(p, len(text)):
                depth += {"(": 1, ")": -1}.get(text[q], 0)
                if depth == 0:
                    break
            label = (text[p + 1:q] + " " + text[q + 1:]).strip()
            head = text[:p].strip()
        row = {"field": field, "scalesWith": ABILITY_FIELDS[field], "text": text[:160]}
        qual = re.match(r"(?i)\s*(min\.?|minimum|max\.?|maximum|up to)\s+", head)
        if qual:
            row["qualifier"] = "min" if qual.group(1).lower().startswith("min") else "max"
            head = head[qual.end():]
        op = re.match(r"\s*([x×+])\s+(?=\d)", head)
        if op:
            row["op"] = "add" if op.group(1) == "+" else "multiply"
            head = head[op.end():]
        # "5 million (spark damage cap)" (Breach Surge): the word is part of the number.
        head = re.sub(r"(%s)\s*million\b" % NUMBER, lambda m: ("%f" % (numbers_of(m.group(1))[0] * 1e6)).rstrip("0").rstrip("."), head, flags=re.I)
        # A unit may follow each number ("6m / 7m / 7m / 8m", "10 s / 15 s", "120° / 130°"), not only % or x.
        unit_each = r"(?:\s*(?:%|x|m|s|°)(?![a-z]))?"
        # One range, a unit allowed after its low end too ("15% - 45%", Light's Sanctuary).
        rng = re.fullmatch(r"\s*(%s)(%s)\s*(-|to|–)\s*(%s)\s*(\S*)\s*" % (NUMBER, unit_each, NUMBER), head)
        # Ranges per rank, a unit after either end allowed ("14 - 70% / 16 - 80% / ...", Kinetic Plating, Redline).
        ranks = re.match(r"\s*(%s%s\s*-\s*%s%s(?:\s*/\s*%s%s\s*-\s*%s%s)+)\s*(.*)$" % ((NUMBER, unit_each) * 4), head)
        seq = re.match(r"\s*(%s)(%s)((?:\s*/\s*%s%s)*)\s*(.*)$" % (NUMBER, unit_each, NUMBER, unit_each), head)
        # A share times a count per rank: "5%×1 / 10%×2 / 15%×3 / 20%×4" (Hall of Mirrors: damage share x holograms).
        times = re.match(r"\s*((?:%s\s*%%?\s*[×x]\s*%s\s*/\s*)+%s\s*%%?\s*[×x]\s*%s)\s*(.*)$" % ((NUMBER,) * 4), head)
        if times:
            pairs = re.findall(r"(%s)\s*(%%?)\s*[×x]\s*(%s)" % (NUMBER, NUMBER), times.group(1))
            row["values"] = [numbers_of(p[0])[0] for p in pairs]
            row["times"] = [numbers_of(p[2])[0] for p in pairs]
            row["unit"] = "%" if any(p[1] for p in pairs) else ""
            if times.group(2).strip():
                label = (times.group(2).strip() + " " + label).strip()
        elif rng and "/" not in head:
            row["min"], row["max"] = numbers_of(rng.group(1))[0], numbers_of(rng.group(4))[0]
            row["unit"] = (rng.group(5) or rng.group(2).strip())[:12]
        elif ranks:
            pairs = [numbers_of(p.replace("-", " ")) for p in ranks.group(1).split("/")]
            row["values"] = [p[0] for p in pairs]
            row["maxValues"] = [p[-1] for p in pairs]
            marks_ = re.sub(NUMBER, " ", ranks.group(1))
            sym = next((u for u in ("%", "x", "°", "m", "s") if re.search(r"(?<![a-z])" + re.escape(u) + r"(?![a-z])", marks_)), "")
            unit, extra = split_unit(ranks.group(2))
            row["unit"] = (sym + unit)[:12] if sym and not unit.startswith(sym) else unit
            if extra:
                label = (extra + " " + label).strip()
        elif seq:
            row["values"] = numbers_of(seq.group(1) + " " + seq.group(3).replace("/", " "))
            marks_ = re.sub(NUMBER, " ", (seq.group(2) or "") + seq.group(3))
            sym = next((u for u in ("%", "x", "°", "m", "s") if re.search(r"(?<![a-z])" + re.escape(u) + r"(?![a-z])", marks_)), "")
            rest = seq.group(4)
            if sym in ("°", "m", "s") and not seq.group(3).strip():
                # One number: its unit is read from the rest as before ("6 m x 4.25 m Static Shield" keeps unit m).
                sym, rest = "", head[seq.end(1):]
            unit, extra = split_unit(rest)
            row["unit"] = (sym + unit)[:12]
            if extra:
                label = (extra + " " + label).strip()
        elif re.match(r"\s*(∞|infinite)", head, re.I):
            row["values"] = None
            row["infinite"] = True
        else:
            row["values"] = None
            if not re.search(r"\d", head):
                row["effect"] = True
        if label:
            row["label"] = label[:120]
        if types:
            row["damageTypes"] = types
        if re.search(r"(?i)(not|un)\s*affected by", text):
            row["scalesWith"] = None
            row["note"] = "says it is not affected by a stat"
        rows.append(row)
    return rows


def stat_marks(info):
    """{{Stat|Ability X|icon=only}}'''numbers''' in the page text: which stat the page says each number list
    follows, as {"strength": [[300, 500, 600, 800], ...], ...}."""
    marks = {}
    # The numbers end at the next quote, tag or template, so "{{Stat|Ability Strength}}10% / 15% weapon damage and
    # {{Stat|Ability Strength}}5% ..." gives [10, 15], not the next stat's numbers too.
    for m in re.finditer(r"\{\{\s*Stat\|([^{}|]+)[^{}]*\}\}\s*(?:'''|<u>)*\s*([^'<{]{1,60})", info, re.I):
        stat = STAT_NAMES.get(m.group(1).strip().lower())
        if not stat:
            continue
        vals = numbers_of(m.group(2).split("[")[0])
        if vals:
            marks.setdefault(stat, [])
            if vals not in marks[stat]:
                marks[stat].append(vals)
    return marks


def helminth_section(text):
    """An ability page's `helminth =` part: what changes when Helminth gives the ability to another frame. Returns
    {text, numbers: [{scalesWith, values, unit, label}]}: each number list the text tags with a stat, labelled with the
    words before it ("Subsumed Roar's damage bonus is reduced to {{Stat|Ability Strength}}2% / 9% ..." -> label
    "damage bonus"). Rules read these instead of carrying the numbers themselves."""
    out = {"text": plain(re.sub(r"(?m)^\s*[*:#]+\s*", "", text))[:1500]}   # the wiki's list stars go
    nums, prev = [], 0
    for m in re.finditer(r"\{\{\s*Stat\|([^{}|]+)[^{}]*\}\}\s*(?:'''|<u>)*\s*([^'<{\[]{1,60})", text, re.I):
        stat = STAT_NAMES.get(m.group(1).strip().lower())
        vals = numbers_of(re.split(r"[,;(]|\band\b", m.group(2))[0])
        if not stat or not vals:
            continue
        before = re.split(r"[.;,:\n]|\band\b", plain(text[prev:m.start()]))[-1]
        before = re.sub(r"(?i)\b(is|are|was|be)?\s*(reduced|increased|changed|lowered|raised|set)?\s*(to|by|of)?\s*$", "", before)
        before = re.sub(r"(?i)^(however|but|subsumed|infused|the)\b\s*", "", before.strip(" *:"))
        before = re.sub(r"(?i)^[\w&' -]*?'s\s+", "", before.strip()) if "'s " in before else before
        tail = re.split(r"[,;(]|\band\b", m.group(2))[0]
        unit = next((u for u in ("%", "x", "m", "s") if re.search(r"(?<=\d)\s*" + re.escape(u) + r"(?![a-z])", tail)), "")
        nums.append({"scalesWith": stat, "values": vals, "unit": unit, "label": before.strip()[:80]})
        prev = m.end()
    if nums:
        out["numbers"] = nums
    return out


EXALTED_CLASS = "Exalted Weapon"
# Abilities whose wiki data names no weapon but which give two (Razorwing's Dex Pixia and Diwata).
EXALTED_EXTRA = {"Razorwing": ["Dex Pixia", "Diwata"]}


def exalted_weapons():
    """Every Exalted Weapon in the wiki's weapon modules (Class "Exalted Weapon"): its attacks with damage by type,
    critical chance and multiplier, status chance, fire rate and multishot, as the wiki lists them."""
    out, sources = {}, []
    now_ms = int(time.time() * 1000)
    for part in WEAPON_MODULES:
        url, text = fetch("Weapons/data/" + part)
        table = read_table(text, "return", "Module:Weapons/data/" + part)
        if not table:
            raise SystemExit("Weapons/%s: empty; nothing changed" % part)
        kept = 0
        for name, w in table.items():
            if not isinstance(w, dict) or w.get("Class") != EXALTED_CLASS:
                continue
            rows = []
            for a in w.get("Attacks") or []:
                if not isinstance(a, dict) or not isinstance(a.get("Damage"), dict):
                    continue
                row = {"name": a.get("AttackName") or "Attack",
                       "damage": {k: v for k, v in a["Damage"].items() if isinstance(v, (int, float))}}
                for src, dst in ATTACK_FIELDS.items():
                    if src in a and dst != "parent":
                        row[dst] = a[src]
                rows.append(row)
            entry = {"slot": w.get("Slot") or part, "attacks": rows}
            if is_game_id(w.get("InternalName")):
                entry["id"] = w["InternalName"]
            hints = release_hints(w)
            if hints:
                entry["_wiki"] = hints
            out[w.get("Name") or name] = entry
            kept += 1
        sources.append({"table": "abilities", "module": "Module:Weapons/data/" + part + " (exalted weapons)", "url": url,
                        "readAt": now_ms, "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": kept})
        time.sleep(1)  # be gentle with the wiki
    return out, sources


def reactor_table():
    """The Railjack's battle stats come from its reactor: the wiki's Reactor page lists, per Mk (tab) and House (column),
    the Duration, Range and Strength a reactor rolls within. Returns {"Mk III": {"Lavan": {"duration": [40, 60], ...}}},
    "Reactor" being the starter Sigma reactor."""
    pages, missing = fetch_pages(["Reactor"])
    if missing:
        raise SystemExit("Reactor page missing; nothing changed")
    text = pages["Reactor"]["content"]
    out = {}
    for m in re.finditer(r"\|-\|(Reactor(?: Mk [IV]+)?)=\s*\{\|(.*?)\n\|\}", text, re.S):
        tier, body = m.group(1).replace("Reactor ", "").replace("Reactor", "starter"), m.group(2)
        houses = re.findall(r"\]\]\s*(Sigma|Lavan|Vidar|Zetki)", body)
        rows = {}
        for r in re.finditer(r"(?m)^!\s*[^|\n]*\|\s*(Duration|Range|Strength)\s*\n\|\s*(.+)$", body):
            cells = [plain(c) for c in r.group(2).split("||")]
            vals = []
            for c in cells:
                n = numbers_of(c.replace("-", " "))
                vals.append([n[0], n[-1]] if n else [0.0, 0.0])
            rows[r.group(1).lower()] = vals
        if not houses or len(rows) != 3 or any(len(v) != len(houses) for v in rows.values()):
            raise SystemExit("Reactor page: the %s table is not as the reader expects; nothing changed" % tier)
        out[tier] = {h: {stat: rows[stat][i] for stat in rows} for i, h in enumerate(houses)}
    if len(out) < 4:
        raise SystemExit("Reactor page: only %d tiers read; nothing changed" % len(out))
    # Tactical Intrinsic rank 6, "Tactical Efficiency": battle avionics cost less energy.
    time.sleep(1)
    tac, missing = fetch_pages(["Railjack/Intrinsics/Tactical"])
    m = re.search(r"\|\s*'''(\d+)'''\s*\n\|\s*'''Tactical Efficiency'''\s*\n\|.*?Battle Mods by '''(\d+)%'''",
                  tac["Railjack/Intrinsics/Tactical"]["content"] if not missing else "", re.S)
    if not m:
        raise SystemExit("Railjack/Intrinsics/Tactical: Tactical Efficiency not found as expected; nothing changed")
    return {"reactors": out, "tacticalEfficiency": {"rank": int(m.group(1)), "costCut": int(m.group(2))}}, pages["Reactor"]


RJ_STAT = {"Shield Capacity": "shield", "Shield Recharge Delay Reduction": "delayCut", "Shield Recharge per second": "recharge",
           "Engine Speed": "speed", "Engine Boost": "boost", "Hull (Health)": "hull", "Armor": "armor"}


def railjack_table():
    """(s57) The Railjack's own parts and its guns. Parts: the Shield Array, Engines and Plating pages' tier tables, per
    Mk (tab) and House (column), each stat as [least, most] (Shield Array and Plating give the Railjack's totals,
    the starter Sigma ones being its base; Engines give the part's own bonus, its "Item Stats"). Guns:
    Module:Weapons/data/railjack, every turret and ordnance by DE's path with its first attack."""
    now_ms = int(time.time() * 1000)
    sources = []
    pages, missing = fetch_pages(["Shield Array", "Engines", "Plating"])
    if missing:
        raise SystemExit("Railjack part pages missing (%s); nothing changed" % ", ".join(missing))
    parts = {}
    for page, key in (("Shield Array", "shield"), ("Engines", "engines"), ("Plating", "plating")):
        text = pages[page]["content"]
        tiers = {}
        for m in re.finditer(r"\|-\|(%s(?: Mk [IV]+)?)=\s*\{\|(.*?)\n\|\}" % re.escape(page), text, re.S):
            tier = m.group(1).replace(page, "").strip() or "starter"
            body = m.group(2).split("Equipped Stats")[0]
            houses = re.findall(r"\]\]\s*(Sigma|Lavan|Vidar|Zetki)", body)
            rows = {}
            for r in re.finditer(r"(?m)^!\s*[^|\n]*\|\s*([^\n|]+?)\s*\n\|\s*(.+)$", body):
                stat = RJ_STAT.get(plain(r.group(1)))
                if not stat:
                    continue
                vals = []
                for c in r.group(2).split("||"):
                    n = numbers_of(plain(c).replace(",", "").replace(" - ", " "))
                    vals.append([n[0], n[-1]] if n else [0.0, 0.0])
                rows[stat] = vals
            if not houses or not rows or any(len(v) != len(houses) for v in rows.values()):
                raise SystemExit("%s page: the %s table is not as the reader expects; nothing changed" % (page, tier))
            tiers[tier] = {h: {s: rows[s][i] for s in rows} for i, h in enumerate(houses)}
        if len(tiers) < 4:
            raise SystemExit("%s page: only %d tiers read; nothing changed" % (page, len(tiers)))
        parts[key] = tiers
        sources.append({"table": "railjack", "page": page, "url": "https://wiki.warframe.com/w/" + page.replace(" ", "_"), "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(tiers)})
    time.sleep(1)
    url, text = fetch("Weapons/data/railjack")
    table = read_table(text, "return", "Module:Weapons/data/railjack")
    guns = {}
    for name, w in table.items():
        path = w.get("InternalName")
        if not path or not w.get("Attacks"):
            continue
        a = w["Attacks"][0]
        mk = re.search(r"Mk (I{1,3}|IV)$", name)
        house = re.match(r"(Lavan|Vidar|Zetki|Sigma) ", name)
        guns[path] = {"name": name, "family": w.get("Family") or name, "kind": "ordnance" if "Ordnance" in str(w.get("Slot")) else "turret",
                      "house": house.group(1) if house else "Sigma", "mk": "Mk " + mk.group(1) if mk else "",
                      "damage": a.get("Damage") or {}, "crit": a.get("CritChance") or 0, "critMult": a.get("CritMultiplier") or 1,
                      "status": a.get("StatusChance") or 0, "fireRate": a.get("FireRate") or 0, "multishot": a.get("Multishot") or 1,
                      "heatPerShot": a.get("AmmoCost") or 0, "heatCap": w.get("Magazine") or 0}
        # (s59, roadmap [24]) The turret's overheat or the ordnance's reload, its munitions (ordnance: AmmoMax, the
        # Munitions it takes on a mission), its range and punch through, where the module gives them.
        g = guns[path]
        for src, key in (("Reload", "reload"), ("Range", "range"), ("PunchThrough", "punchThrough")):
            v = w.get(src) if src == "Reload" else a.get(src)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                g[key] = v
        if g["kind"] == "ordnance" and isinstance(w.get("AmmoMax"), (int, float)):
            g["munitions"] = w["AmmoMax"]
        # The Tunguska Cannon, the forward artillery every Railjack has (the Armaments page), fires Dome Charges: no seat.
        if w.get("AmmoType") == "Dome Charge":
            g["kind"] = "artillery"
            if isinstance(w.get("AmmoMax"), (int, float)):
                g["charges"] = w["AmmoMax"]
    if len(guns) < 100:
        raise SystemExit("Weapons/data/railjack: only %d guns; nothing changed" % len(guns))
    sources.append({"table": "railjack", "module": "Module:Weapons/data/railjack", "url": url, "readAt": now_ms,
                    "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(guns)})
    # (s59) The turrets' heat, from the Railjack/Armaments page's "Turret Heat" section: the heat capacity, how fast a
    # turret cools while not firing, how long it overheats, and the Gunnery Intrinsic ranks that change them.
    time.sleep(1)
    arm_page = "Railjack/Armaments"
    arm, missing = fetch_pages([arm_page])
    if missing:
        raise SystemExit("Railjack/Armaments page missing; nothing changed")
    atext = arm[arm_page]["content"]
    sec = re.search(r"===\s*Turret Heat\s*===(.*?)\n===", atext, re.S)
    sec = sec.group(1) if sec else ""
    pats = {"heatCut": r"reduced by '''(\d+)%''' by taking \[\[Gunnery Intrinsic\]\] Rank (\d+)",
            "cap": r"'''(\d+) base heat capacity'''", "cool": r"losing '''(\d+) heat per second'''",
            "overheat": r"overheats for '''([\d.]+) seconds'''", "overheatCut": r"reduced to '''([\d.]+) seconds''' with Gunnery Rank (\d+)",
            "vent": r"cooled to 0 heat in '''([\d.]+)''' seconds by manually reloading.*?Gunnery Rank (\d+)"}
    found = {k: re.search(p, sec, re.S) for k, p in pats.items()}
    lost = [k for k, m in found.items() if not m]
    if lost:
        raise SystemExit("Railjack/Armaments: Turret Heat not as the reader expects (%s); nothing changed" % ", ".join(lost))
    f = {k: m.groups() for k, m in found.items()}
    heat = {"cap": float(f["cap"][0]), "coolPerSecond": float(f["cool"][0]), "overheat": float(f["overheat"][0]),
            "gunneryHeatCut": {"rank": int(f["heatCut"][1]), "cut": int(f["heatCut"][0]) / 100},
            "gunneryOverheat": {"rank": int(f["overheatCut"][1]), "seconds": float(f["overheatCut"][0])},
            "gunneryVent": {"rank": int(f["vent"][1]), "seconds": float(f["vent"][0])}}
    sources.append({"table": "railjack", "page": arm_page, "url": "https://wiki.warframe.com/w/" + arm_page, "readAt": now_ms,
                    "sha256": hashlib.sha256(atext.encode("utf-8")).hexdigest(), "entries": 1})
    # The Railjack with nothing fitted (the Railjack page's infobox, read 2026-12-04; Sigma parts give the same).
    base = {"hull": 1050, "armor": 650, "shield": 1000, "recharge": 5.0, "delay": 5.0, "speed": 150, "boost": 1.25}
    return {"base": base, "parts": parts, "guns": guns, "heat": heat, "names": guns}, sources, now_ms


def unlock_table():
    """(s57) What unlocks what, for Ganesha's guided path. Quests: every quest the wiki's Quest page lists, each from its
    own page's QuestInfobox: the quests and junctions its `requirement` names, a Mastery Rank it asks, DE's key
    (`internalname`), the quest before it, and what it gives (`reward`; the Warframes and weapons whose blueprint it
    gives, by name). Planets: Module:Missions/data's RegionResources (the resources each planet's missions drop)."""
    now_ms = int(time.time() * 1000)
    sources = []
    pages, missing = fetch_pages(["Quest"])
    if missing:
        raise SystemExit("Quest page missing; nothing changed")
    qtext = pages["Quest"]["content"]
    titles = []
    for m in re.finditer(r"\{\{QuestBox\|[^|}]*\|([^|}]+)(?:\|[^|}]*)*\}\}", qtext):
        t = m.group(1).strip()
        if t not in titles:
            titles.append(t)
    if len(titles) < 30:
        raise SystemExit("Quest page: only %d quests listed; nothing changed" % len(titles))
    sources.append({"table": "unlocks", "page": "Quest", "url": "https://wiki.warframe.com/w/Quest", "readAt": now_ms,
                    "sha256": hashlib.sha256(qtext.encode("utf-8")).hexdigest(), "entries": len(titles)})
    time.sleep(1)
    qpages, qmissing = fetch_pages(titles)
    quests = {}
    for t in titles:
        if t not in qpages:
            WARNINGS.append("unlocks: no page for quest %s" % t)
            continue
        box = template_params(qpages[t]["content"], "QuestInfobox") or {}
        name = re.sub(r"\s*\(Quest\)$", "", plain(box.get("name") or t) or t)
        req = box.get("requirement") or ""
        # The requirement in the wiki's words: "Completed [[The Second Dream]]<br>[[Junction|Pluto Junction]]",
        # "[[Mars]] [[Junction]]", "Earth to Mars [[Junction]]". A junction is kept by the planet it opens.
        needs = [re.sub(r"\s*\(Quest\)$", "", x.strip()) for x in re.findall(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]", req)]
        flat = plain(re.sub(r"<[^>]+>", " ", req))
        junctions = sorted(set(m.group(1) for m in re.finditer(r"([A-Z][a-z]+)\s+Junction", flat)))
        mr = re.search(r"(?:Mastery Rank|MR)\s*(\d+)", flat)
        reward = box.get("reward") or ""
        lines = [plain(r) for r in re.split(r"<br\s*/?>|\n\*", reward) if plain(r)]
        gives = sorted(set(m.group(1).strip() for m in (re.match(r"^(.+?)\s+(?:[Bb]lueprint|Neuroptics|Systems?|Chassis)\b", l) for l in lines) if m))
        quests[name] = {"key": (box.get("internalname") or "").strip(), "page": t, "quests": needs,
                        "junctions": junctions, "mr": int(mr.group(1)) if mr else 0, "requirement": flat.strip(),
                        "previous": re.sub(r"\s*\(Quest\)$", "", plain(box.get("previousquest") or "")), "gives": gives,
                        "reward": lines}
        sources.append({"table": "unlocks", "page": t, "url": "https://wiki.warframe.com/w/" + t.replace(" ", "_"), "readAt": now_ms,
                        "sha256": hashlib.sha256(qpages[t]["content"].encode("utf-8")).hexdigest(), "entries": 1})
    names = set(quests)
    for q in quests.values():   # keep only names that are quests (the requirement also links places and systems)
        q["quests"] = [n for n in q["quests"] if n in names]
        for n in sorted(names):   # named without a link ("Complete both The Hex & The Old Peace")
            if n not in q["quests"] and re.search(r"(?<![\w'])" + re.escape(n) + r"(?![\w'])", q["requirement"]):
                q["quests"].append(n)
        if q["previous"] and q["previous"] not in names:
            q["previous"] = ""
    time.sleep(1)
    url, text = fetch("Missions/data")
    regions = read_table(text, '["RegionResources"]', "Module:Missions/data") or {}
    sources.append({"table": "unlocks", "module": "Module:Missions/data", "url": url, "readAt": now_ms,
                    "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(regions)})
    if len(quests) < 30 or len(regions) < 10:
        raise SystemExit("unlocks: %d quests, %d planets; nothing changed" % (len(quests), len(regions)))
    return {"quests": quests, "regionResources": regions, "names": quests}, sources, now_ms


AMP_ATTACK_FIELDS = {"AmmoCost": "ammoCost", "BurstCount": "burstCount", "Range": "range", "PunchThrough": "punchThrough"}


def operator_gear():
    """The Operator's Amp parts (Class "Amp" in Module:Weapons/data/modular: prisms, scaffolds, the Mote Amp, the Sirocco)
    with their attacks, and the Operator (Magus) and Amp (Virtuos) arcanes from Module:Arcane/data, as the wiki lists
    them (an arcane's description is its top rank's)."""
    now_ms = int(time.time() * 1000)
    url_w, text_w = fetch("Weapons/data/modular")
    table = read_table(text_w, "return", "Module:Weapons/data/modular")
    amps = {}
    for name, w in table.items():
        if not isinstance(w, dict) or w.get("Class") != "Amp":
            continue
        rows = []
        for a in w.get("Attacks") or []:
            if not isinstance(a, dict) or not isinstance(a.get("Damage"), dict):
                continue
            row = {"name": a.get("AttackName") or "Attack",
                   "damage": {k: v for k, v in a["Damage"].items() if isinstance(v, (int, float))}}
            for src, dst in ATTACK_FIELDS.items():
                if src in a and dst != "parent":
                    row[dst] = a[src]
            # (s58, roadmap [25]) What one shot takes from the Amp's energy, shots in a burst, reach and punch through.
            for src, dst in AMP_ATTACK_FIELDS.items():
                if isinstance(a.get(src), (int, float)):
                    row[dst] = a[src]
            rows.append(row)
        title = w.get("Name") or name
        part = "prism" if title.endswith("Prism") else "scaffold" if title.endswith("Scaffold") else "whole"
        entry = {"part": part, "attacks": rows}
        for src, dst in (("Magazine", "energy"), ("ReloadDelay", "rechargeDelay"), ("ReloadRate", "rechargeRate"),
                         ("Trigger", "trigger")):
            if w.get(src) not in (None, ""):
                entry[dst] = w[src]
        if is_game_id(w.get("InternalName")):
            entry["id"] = w["InternalName"]
        amps[title] = entry
    time.sleep(1)
    url_a, text_a = fetch("Arcane/data")
    arc = (read_table(text_a, "return", "Module:Arcane/data") or {}).get("Arcanes") or {}
    arcanes = {}
    for name, v in arc.items():
        if not isinstance(v, dict) or v.get("Type") not in ("Operator", "Amp"):
            continue
        text = re.sub(r"\s+", " ", str(v.get("Description") or ""))
        entry = {"type": v["Type"], "maxRank": v.get("MaxRank"), "rarity": v.get("Rarity"),
                 "description": plain(text)[:400]}
        if is_game_id(v.get("InternalName")):
            entry["id"] = v["InternalName"]
        arcanes[v.get("Name") or name] = entry
    if len(amps) < 10 or len(arcanes) < 20:
        raise SystemExit("Operator gear: only %d Amp parts and %d arcanes; nothing changed" % (len(amps), len(arcanes)))
    sources = [
        {"table": "abilities", "module": "Module:Weapons/data/modular (Amp parts)", "url": url_w, "readAt": now_ms,
         "sha256": hashlib.sha256(text_w.encode("utf-8")).hexdigest(), "entries": len(amps)},
        {"table": "abilities", "module": "Module:Arcane/data (Operator and Amp arcanes)", "url": url_a, "readAt": now_ms,
         "sha256": hashlib.sha256(text_a.encode("utf-8")).hexdigest(), "entries": len(arcanes)},
    ]
    return amps, arcanes, sources


def ability_flags(info):
    """Lines of the page text that point at a rule the plain numbers do not tell (caps, stacking, combos, Helminth
    differences, not affected by a stat, formulas). A person turns each into an engine rule (plan 11, step 3)."""
    flags = []
    for line in info.split("\n"):
        line = line.strip().lstrip("*: ")
        if not line:
            continue
        text = plain(line)
        for kind, rx in FLAG_RULES:
            if rx.search(line) or rx.search(text):
                flags.append({"kind": kind, "text": text[:240]})
                break
        if len(flags) >= 16:
            break
    return flags


# Railjack battle avionics have no ability box: their pages carry a mod-rank table (`class="emodtable"`, ranks 0..N)
# and Notes lines that say which column a stat changes ("Damage per second is affected by [[Ability Strength]]"). The
# stats are the Railjack's own battle stats (reactor, Intrinsics), not the Warframe's.
RANK_TAGS = {"str": "strength", "rng": "range", "dur": "duration", "eff": "efficiency"}
STAT_WORDS = (("strength", "strength"), ("range", "range"), ("duration", "duration"), ("efficiency", "efficiency"))
WORD_ALIAS = {"radius": "range", "lifetime": "duration", "flare": "flares", "target": "targets", "missile": "missiles"}


def column_words(text):
    """A column header or a Notes subject as a set of words ("Damage per second" and "Damage/s" match)."""
    t = plain(text).lower().replace("per second", "/s").replace("/s", " /s ")
    t = re.sub(r"\b(no\.|number|of|the|its|flares'|s')\b", " ", t)
    words = set()
    for w in re.findall(r"/s|[a-z]+", t):
        words.add(WORD_ALIAS.get(w, w))
    return words


def rank_notes(notes):
    """Notes lines about stats: [(subject words, stat or None)], None for "not affected by Reactors or Warframe mods"."""
    out = []
    for line in notes.split("\n"):
        text = plain(line.strip().lstrip("*: "))
        m = re.match(r"(?i)(.*?)\b(?:is|are)\s+(not\s+|un)?affected\s+by\s+(.*)$", text)
        if not m:
            continue
        # The stat from the raw line: plain() drops {{Stat|Ability Duration}} icons (Countermeasures' flare lifetime).
        raw = line.lower()
        tail = raw[raw.find("affected by"):] if "affected by" in raw else m.group(3).lower()
        stat = None if m.group(2) else next((s for w, s in STAT_WORDS if w in tail), None)
        if not m.group(2) and stat is None:
            continue   # "affected by Reactors": which stat is not said
        for subject in re.split(r",\s*|\s+and\s+", m.group(1)):
            subject = re.sub(r"(?i)^\s*and\s+", "", subject)
            if subject.strip():
                out.append((column_words(subject), stat))
    return out


def rank_table(content):
    """A Railjack battle avionic's page: its mod-rank table as stats rows (values per rank 0..N, or one number when every
    rank has the same), the Notes lines that point at rules as flags, and the number of ranks. None without a table."""
    m = re.search(r'\{\|\s*class="emodtable"(.*?)\n\|\}', content, re.S)
    if not m:
        return None
    body = m.group(1)
    heads = [h.strip() for h in re.findall(r"(?m)^!\s*(.*?)\s*$", body)]
    rows = []
    for line in re.findall(r"(?m)^\|\s*(\d+\s*\|\|.*)$", body):
        rows.append([c.strip() for c in line.split("||")])
    if len(heads) < 2 or not rows or any(len(r) != len(heads) for r in rows):
        return None
    notes_m = re.search(r"(?s)==\s*Notes\s*==(.*?)(?:\n==[^=]|$)", content)
    notes = notes_m.group(1) if notes_m else ""
    said = rank_notes(notes)
    stats = []
    for i, head in enumerate(heads[1:], start=1):
        cells = [r[i] for r in rows]
        tag = re.match(r"\{\{\s*(STR|RNG|DUR|EFF)\|(.*)\}\}\s*$", head, re.I)
        # {{STR|{{D|Electricity}} Damage}}: the stat tag wraps the words; read them without it.
        label = plain(tag.group(2) if tag else head)
        words = column_words(head)
        energy = "energy" in words
        stat, why = None, None
        if tag:
            stat, why = RANK_TAGS[tag.group(1).lower()], "column"
        else:
            hits = [s for subj, s in said if subj and (subj <= words or words <= subj)]
            if hits:
                stat, why = hits[0], "notes"
        if energy and stat not in (None, "efficiency"):
            stat = None   # Phoenix Blaze's drain follows Duration the other way (a rule divides it)
        values = [numbers_of(re.sub(r"[^\d.,-]", " ", plain(c)))[:1] or [None] for c in cells]
        values = [v[0] for v in values]
        if any(v is None for v in values):
            continue
        unit = ""
        for u in ("%", "m", "s", "x"):
            if all(re.search(r"\d\s*" + re.escape(u) + r"\b|\d\s*" + re.escape(u) + r"$", plain(c)) for c in cells):
                unit = u
                break
        if not unit and re.search(r"\(m\)", label):
            unit, label = "m", re.sub(r"\s*\(m\)", "", label)
        if energy and "/s" in words:
            unit = "/s"
        row = {"field": "energy" if energy else (stat if stat in ("strength", "range", "duration") else "misc"),
               "scalesWith": stat, "text": label, "label": label,
               "values": values if len(set(values)) > 1 else values[:1], "unit": unit}
        if len(set(values)) > 1:
            row["perRank"] = True
        if any(plain(c).startswith("+") for c in cells):
            row["op"] = "add"
        types = damage_types(head)
        if types:
            row["damageTypes"] = types
        if why == "notes":
            row["from"] = "page notes"
        stats.append(row)
    return {"stats": stats, "ranks": len(rows), "rankFrom": int(rows[0][0]), "flags": ability_flags(notes)}


FOCUS_SCHOOLS = ("Madurai", "Vazarin", "Naramon", "Unairu", "Zenurik")
BOLD_LIST = re.compile(r"'''\s*([+-]?\s*\d[\d.,]*(?:\s*/\s*[+-]?\s*\d[\d.,]*)*)\s*'''\s*(%|s\b|m\b|x\b)?")
LABEL_TAIL = re.compile(r"(?i)\s+\b(by|for|to|of|with|at|in|is|are|grants?|gain|deal|adds?|over|(that\s+)?(lasts|lasting))\s*$")


def focus_numbers(desc):
    """The bold number lists of a Focus node's description ("'''5 / 10 / 20 / 30'''%") as stats rows, labelled by the words
    after the number when they say what it is ("% Ability Strength"), else by the words before it ("duration by")."""
    rows, found = [], list(BOLD_LIST.finditer(desc))
    for n, m in enumerate(found):
        vals = numbers_of(m.group(1).replace(" ", ""))
        if not vals:
            continue
        # The words between this number and the next one (or the end), and between the last one and this.
        upto = found[n + 1].start() if n + 1 < len(found) else len(desc)
        since = found[n - 1].end() if n else 0
        unit = (m.group(2) or "").strip()
        tail = plain(desc[m.end():upto])
        # A unit written as a word after the bold numbers (Thara Tauron Strike's "4 / 5 / 6 / 7 seconds").
        word_unit = re.match(r"(?i)\s*(seconds?|meters?|metres?)\b\s*", tail)
        if word_unit and not unit:
            unit, tail = word_unit.group(1)[0].lower(), tail[word_unit.end():]
        after = re.split(r"[.,;(]|\band\b|\bfor\b|\bwhile\b|\bon\b|\bif\b", tail)[0].strip()
        after = " ".join(after.split()[:7])   # a long clause: its first words say what the number is
        lead = plain(desc[since:m.start()])
        before = re.split(r"[.,;:]|\band\b", lead)[-1]
        before = re.sub(r"(?i)^\s*(use your )?(first|second) ability\s+(to\s+)?", "", before)
        before = LABEL_TAIL.sub("", LABEL_TAIL.sub("", before.strip())).strip(" +")
        if unit == "s" and re.search(r"(?i)\b(for|lasting|lasts|over|within)\s*\+?$", lead.strip()):
            # "... for 5 / 10 / 15 / 20 s": how long the number before it lasts, or what the words before it say.
            what = rows[-1]["label"] if rows and rows[-1].get("label") else " ".join(before.split()[-6:])
            after = "duration" + (" (" + what + ")" if what else "")
        elif not re.match(r"[A-Za-z]", after) or (len(after.split()) == 1 and before):
            # Nothing after the number, or one word ("Create 1 / 2 / 3 / 4 spectral pages" gave "Create"): the words
            # before it, with the word after when there is one.
            after = (" ".join(before.split()[-6:]) + (" " + after if re.match(r"[A-Za-z]", after) else "")).strip()
        after = after if after.startswith("duration") else LABEL_TAIL.sub("", after)
        if not after:
            after = "value"
        row = {"field": "misc", "scalesWith": None, "text": plain(m.group(0)) + " " + after,
               "values": vals if len(set(vals)) > 1 else vals[:1], "unit": unit, "label": after[:80]}
        if m.group(1).strip().startswith("+") or desc[max(0, m.start() - 1):m.start()] == "+":
            row["op"] = "add"
        types = damage_types(desc[m.end():m.end() + 80])
        if types and re.match(r"\s*\{\{D\|", desc[m.end():m.end() + 12]):
            row["damageTypes"] = types
        rows.append(row)
    return rows


def focus_nodes():
    """Every Focus school's ways (Focus/<school> pages, template FocusNode): the Operator's school abilities (First and
    Second Ability, Tauron Strike) and passives, with their numbers per rank (4 ranks) and where they apply."""
    pages, missing = fetch_pages(["Focus/" + s for s in FOCUS_SCHOOLS])
    if missing:
        raise SystemExit("Focus pages missing: %s; nothing changed" % ", ".join(missing))
    out = {}
    for school in FOCUS_SCHOOLS:
        page = pages["Focus/" + school]
        text, pos, count = page["content"], 0, 0
        while True:
            i = text.find("{{FocusNode", pos)
            if i < 0:
                break
            pos = i + 2
            p = template_params(text[i:], "FocusNode") or {}
            name = plain(p.get("name", "")).strip()
            if not name:
                continue
            desc = p.get("desc", "")
            yes = lambda k: str(p.get(k, "")).strip().lower() in ("y", "yes", "true", "1")
            # A school's First and Second Ability are its distance-1 ways that start with them ("Use your first Ability
            # to ..." too); a farther way that starts so ("Use your first Ability inside a Wellspring") enhances one.
            base = str(p.get("distance", "")).strip() == "1"
            kind = ("first" if base and re.match(r"(?i)\s*(use your )?first ability\b", plain(desc)) else
                    "second" if base and re.match(r"(?i)\s*(use your )?second ability\b", plain(desc)) else
                    "tauron" if yes("ult") else "passive" if yes("passive") else "way")
            row = {"frame": "Operator", "school": school, "focus": kind, "page": "Focus/" + school,
                   "rev": page["rev"], "description": plain(desc)[:400], "stats": focus_numbers(desc), "marks": {},
                   "flags": ability_flags(p.get("info", "")), "ranks": 4}
            for k in ("waybound", "warframe", "operator"):
                if yes(k):
                    row[k] = True
            if str(p.get("distance", "")).strip().isdigit():
                row["distance"] = int(p["distance"])
            if p.get("tauronresource"):
                row["tauron"] = {"resource": plain(p["tauronresource"]), "cost": p.get("tauroncost", "").strip()}
            out[name] = row
            count += 1
        if count < 8:
            raise SystemExit("Focus/%s: only %d ways; nothing changed" % (school, count))
    return out, pages


# The Operator's own powers are written as prose on their pages (no box): each number is read by the words around it,
# so a reworded page stops the refresh instead of filing a wrong number. (page, label, pattern, unit, damage types)
OPERATOR_POWERS = {
    "Void Sling": [
        ("Void Sling", "energy cost", r"costs '''(\d+)''' Operator energy", "", None),
        ("Void Sling", "distance, uncharged", r"uncharged Void Sling travels '''(\d+)''' meters", "m", None),
        ("Void Sling", "distance, fully charged", r"range up to '''(\d+)''' meters", "m", None),
        ("Void Sling", "time to charge fully", r"full charge takes ~?'''([\d.]+)''' seconds", "s", None),
        ("Void Sling", "energy back per enemy struck", r"each enemy struck restores '''(\d+)''' Operator energy", "", None),
        ("Void Sling", "damage", r"Void Sling deals '*(\d+)'* \{\{D\|Void\}\} damage", "", ["Void"]),
    ],
    "Void Mode": [
        ("Void Mode", "energy drain", r"costs '''(\d+)''' void energy per second", "/s", None),
    ],
    # The Drifter's Transference Surge has no page of its own; its duration is on the Drifter pages.
    "Transference Surge": [
        ("Drifter/Gameplay", "Warframe summoned for", r"summon their Warframe to Duviri for '''(\d+)''' seconds", "s", None),
        ("Drifter/Intrinsics/Combat", "Warframe summoned for, Combat rank 8", r"duration increased to '''(\d+)''' seconds", "s", None),
    ],
    "Void Beam": [
        ("Void Beam", "beam length", r"extends up to '''(\d+)''' meters", "m", None),
        ("Void Beam", "damage per second", r"roughly '''([\d,]+)''' \{\{D\|Void\}\} damage per second", "/s", ["Void"]),
        ("Void Beam", "impact radius", r"within a '''(\d+)'''-meter radius", "m", None),
        ("Void Beam", "critical multiplier", r"'''([\d.]+)x''' multiplier on critical hits", "x", None),
    ],
}


POWER_FRAME = {"Transference Surge": "Drifter"}


def operator_powers():
    """Void Sling, Void Mode and Void Beam with the numbers their pages write in the text."""
    titles = sorted(set(r[0] for rows in OPERATOR_POWERS.values() for r in rows))
    pages, missing = fetch_pages(titles)
    if missing:
        raise SystemExit("Operator pages missing: %s; nothing changed" % ", ".join(missing))
    out = {}
    for name, specs in OPERATOR_POWERS.items():
        stats = []
        for title, label, pattern, unit, types in specs:
            m = re.search(pattern, pages[title]["content"], re.I)
            if not m:
                raise SystemExit("%s: the page no longer says '%s' the way the reader expects; nothing changed" % (title, label))
            row = {"field": "energy" if label.startswith("energy cost") or label == "energy drain" else "misc",
                   "scalesWith": None, "text": plain(m.group(0)), "values": numbers_of(m.group(1)), "unit": unit,
                   "label": label}
            if types:
                row["damageTypes"] = types
            stats.append(row)
        page = pages[specs[0][0]]
        intro = re.search(r"'''%s'''(.*?)(?:\n|$)" % re.escape(name), page["content"])
        out[name] = {"frame": POWER_FRAME.get(name, "Operator"), "page": specs[0][0], "rev": page["rev"], "stats": stats, "marks": {}, "flags": [],
                     "description": plain(name + (intro.group(1) if intro else ""))[:400]}
    return out


def link_frame_parts(frames):
    """Parts of a frame, from the wiki's own names (owner 2026-11-23: Sevagoth's Shadow and Sirius & Orion are released
    Warframes that show several bodies). "<frame>'s <part>" is a part of <frame> (Sevagoth's Shadow, reached through
    Exalted Shadow); "<A> & <B>" is played as the bodies A and B, each a part of it. Sets partOf and bodies in place."""
    for name, row in frames.items():
        m = re.match(r"^(.+?)['’]s (.+)$", name)
        if m and m.group(1) in frames:
            row["partOf"] = m.group(1)
        if " & " in name:
            bodies = [b.strip() for b in name.split(" & ")]
            if len(bodies) >= 2 and all(b in frames for b in bodies):
                row["bodies"] = bodies
                for b in bodies:
                    frames[b].setdefault("partOf", name)


def ability_table():
    """Every Warframe (and Archwing, Necramech, Helminth) ability with its numbers per rank (wiki Module:Ability/data
    for names, keys, costs, augments and DE's internal names; each ability's page, template AbilityU10.3, for the
    numbers), and each frame's abilities in order with its passive (wiki Module:Warframes/data)."""
    url_a, text_a = fetch("Ability/data")
    mod = read_table(text_a, "local AbilityData", "Module:Ability/data")
    time.sleep(1)
    url_w, text_w = fetch("Warframes/data")
    frames_mod = read_table(text_w, "return", "Module:Warframes/data")
    current = mod.get("Ability") or {}
    if len(current) < 250:
        raise SystemExit("Module:Ability/data: only %d abilities; nothing changed" % len(current))
    # The module's key names an ability where two share a name (Ash's Smoke Screen; the Drifter's "Smoke Screen (Duviri)"
    # and "Smoke Screen (Drifter)"): the table is keyed by it and the page is read by it, as the frames' lists name them.
    titles = sorted(set((v.get("Link") or (k if k != v.get("Name") else None) or v.get("Name") or k)
                        for k, v in current.items() if isinstance(v, dict)))
    pages, missing = fetch_pages(titles)
    # A name shared with a mod or an avionic leads to a list of pages: the ability's own is "<name> (Ability)".
    shared = [t for t, p in pages.items() if "{{disambig" in p["content"][:400].lower()]
    if shared:
        more, _ = fetch_pages([t + " (Ability)" for t in shared])
        for t in shared:
            if t + " (Ability)" in more:
                pages[t] = more[t + " (Ability)"]
    # What each ability does, as the wiki files it (for tags): its page's categories and the wiki's four type lists.
    time.sleep(1)
    categories = page_categories(sorted(set(p["title"] for p in pages.values())))
    type_lists, types_digest = ability_lists()
    frame_names = set()
    for members in frames_mod.values():
        if isinstance(members, dict):
            frame_names.update(f.get("Name") or n for n, f in members.items() if isinstance(f, dict))
    abilities, no_box = {}, []
    for key, v in sorted(current.items()):
        if not isinstance(v, dict) or not isinstance(v.get("Name"), str):
            continue
        title = v.get("Link") or (key if key != v["Name"] else v["Name"])
        row = {"frame": v.get("Powersuit"), "key": v.get("Key") if isinstance(v.get("Key"), (int, float)) else None,
               "id": v.get("InternalName"), "cost": v.get("Cost"), "page": title}
        for src, dst in (("CostType", "costType"), ("IsChanneled", "channelled"), ("Subsumable", "subsumable"),
                         ("Weapon", "weapon")):
            if v.get(src) not in (None, False, ""):
                row[dst] = v[src]
        if isinstance(v.get("Augments"), list):
            row["augments"] = [a for a in v["Augments"] if isinstance(a, str)]
        if isinstance(v.get("Description"), str):
            row["description"] = v["Description"][:400]
        page = pages.get(title)
        if page:
            cats = [c for c in categories.get(page["title"], []) if c not in frame_names
                    and (c in KEEP_CATEGORIES or not CATEGORY_NOISE.match(c))]
            if cats:
                row["categories"] = cats
        types = [t for t in ABILITY_TYPES if v["Name"] in type_lists[t] or key in type_lists[t]]
        if types:
            row["wikiTypes"] = types
        box = template_params(page["content"], "AbilityU10.3") if page else None
        ranked = rank_table(page["content"]) if page and box is None else None
        if ranked:
            # A Railjack battle avionic: numbers per mod rank (0..N) from the page's rank table, scaled by the Railjack's
            # own battle stats, not the Warframe's.
            row["rev"] = page["rev"]
            row["stats"] = ranked["stats"]
            row["ranks"], row["rankFrom"] = ranked["ranks"], ranked["rankFrom"]
            row["marks"], row["flags"] = {}, ranked["flags"]
            row["statsFrom"] = "railjack"
        elif box is None:
            no_box.append(v["Name"])
        else:
            row["rev"] = page["rev"]
            stats = []
            fields = DRIFTER_FIELDS if v.get("Powersuit") in ("Drifter", "Kaithe") else BOX_FIELDS
            for field in fields:
                if box.get(field):
                    stats.extend(ability_segments(field, box[field]))
            # Tabs (`sub =`): each version's numbers, tagged with the tab's name, after the box's own rows.
            for tab, params in tabber_tabs(box.get("sub", "")):
                for field in BOX_FIELDS:
                    if params.get(field):
                        for s in ability_segments(field, params[field]):
                            s["tab"] = tab
                            stats.append(s)
            for s in stats:
                if s["field"] == "efficiency":
                    s["note"] = "the page's Efficiency line"
                if v.get("Powersuit") in ("Drifter", "Kaithe"):
                    s["scalesWith"] = None   # the Drifter has no ability stats: its boxes' Range and Duration are plain numbers
            row["stats"] = stats
            info = box.get("info", "")
            row["marks"] = stat_marks(info)
            row["flags"] = ability_flags(info)
            # A number filed under misc (or under another stat) that the page text tags with one stat follows that
            # stat: the tag in the text wins over the box it was written in, when exactly one stat claims it. Only
            # four-rank lists count (one number such as 100 matches by chance) and never Efficiency (the cost).
            for s in stats:
                if not s.get("values") or s.get("note") or len(s["values"]) != 4:
                    continue
                claims = [k for k, lists in row["marks"].items() if k != "efficiency" and s["values"] in lists]
                if claims and s["scalesWith"] not in claims and len(claims) == 1:
                    s["scalesWith"], s["from"] = claims[0], "page text"
            if str(box.get("subsumable", "")).strip().lower() == "true":
                row["subsumable"] = True
            if box.get("helminth", "").strip():
                row["helminth"] = helminth_section(box["helminth"])
        hints = release_hints(v)
        if hints:
            row["_wiki"] = hints
        if key != v["Name"]:
            row["shownAs"] = v["Name"]   # the in-game name; the key tells it apart ("Smoke Screen (Duviri)")
        abilities[key] = row
    frames = {}
    for group, members in frames_mod.items():
        if not isinstance(members, dict):
            continue
        for name, f in members.items():
            if not isinstance(f, dict) or not isinstance(f.get("Abilities"), list):
                continue
            row = {"type": f.get("Type") or group, "id": f.get("InternalName") if is_game_id(f.get("InternalName")) else None,
                   "abilities": [a for a in f["Abilities"] if isinstance(a, str)]}
            hints = release_hints(f)
            if hints:
                row["_wiki"] = hints
            if isinstance(f.get("Passive"), str):
                row["passive"] = plain(f["Passive"])[:600]
            for src, dst in (("Subsumed", "subsumed"), ("Tactical", "tactical")):
                if isinstance(f.get(src), str):
                    row[dst] = f[src]
            # The wiki's playstyle words and themes for the frame (tags): Playstyle is a list, Themes a comma list.
            styles = f.get("Playstyle")
            styles = [styles] if isinstance(styles, str) else styles if isinstance(styles, list) else []
            styles = [s.strip() for s in styles if isinstance(s, str) and s.strip()]
            if styles:
                row["playstyle"] = styles
            if isinstance(f.get("Themes"), str):
                themes = [s.strip() for s in f["Themes"].split(",") if s.strip()]
                if themes:
                    row["themes"] = themes
            frames[f.get("Name") or name] = row
    link_frame_parts(frames)
    now_ms = int(time.time() * 1000)
    digest = hashlib.sha256("".join(pages[t]["content"] for t in sorted(pages)).encode("utf-8")).hexdigest()
    sources = [
        {"table": "abilities", "module": "Module:Ability/data", "url": url_a, "readAt": now_ms,
         "sha256": hashlib.sha256(text_a.encode("utf-8")).hexdigest(), "entries": len(abilities)},
        {"table": "abilities", "module": "Module:Warframes/data", "url": url_w, "readAt": now_ms,
         "sha256": hashlib.sha256(text_w.encode("utf-8")).hexdigest(), "entries": len(frames)},
        {"table": "abilities", "module": "ability pages (template AbilityU10.3)", "url": API, "readAt": now_ms,
         "sha256": digest, "entries": len(pages)},
        {"table": "abilities", "module": "ability pages' categories and the Abilities/<type> lists (tags)", "url": API,
         "readAt": now_ms, "sha256": types_digest, "entries": len(categories)},
    ]
    report = {"pages": len(pages), "missing": sorted(missing), "noInfobox": sorted(no_box)}
    return abilities, frames, report, sources, now_ms


def add_operator_and_railjack(abilities, frames, sources, now_ms):
    """The Operator's powers and Focus ways, and the Railjack's battle avionics, as abilities beside the Warframes', with
    a frame entry each (type "Operator" / "Railjack") so they are listed the same way."""
    focus, focus_pages = focus_nodes()
    time.sleep(1)
    powers = operator_powers()
    for name, row in list(powers.items()) + list(focus.items()):
        old = abilities.get(name)
        if old and old.get("frame") not in (row["frame"], None):
            key = name + " (Focus)"   # a Focus way named like another frame's ability: kept apart
            row["shownAs"] = name
        else:
            key = name
        if old and key == name:
            # Module:Ability/data lists a few (Energy Pulse): keep its id and key, take the numbers from the page.
            merged = dict(old)
            merged.update(row)
            if old.get("description"):
                merged["description"] = old["description"]   # DE's own text (Module:Ability/data) over the page's sentence
            row = merged
        abilities[key] = row
    order = {"first": 1, "second": 2, "tauron": 3}
    ways = sorted((k for k, v in abilities.items() if v.get("school")),
                  key=lambda k: (FOCUS_SCHOOLS.index(abilities[k]["school"]), order.get(abilities[k]["focus"], 4),
                                 abilities[k].get("distance", 9), k))
    frames["Operator"] = {"type": "Operator", "id": None,
                          "abilities": [k for k in OPERATOR_POWERS if POWER_FRAME.get(k, "Operator") == "Operator"]
                          + [k for k in ("Transference",) if k in abilities],
                          "focus": ways}
    # The Drifter: its Duviri abilities (the wiki's list), Transference Surge (Combat Intrinsic rank 3), the Kaithe's
    # abilities while riding, and the three it had in The New War.
    drifter = frames.get("Drifter")
    if drifter:
        listed = drifter["abilities"]
        if "Transference Surge" in abilities and "Transference Surge" not in listed:
            listed.append("Transference Surge")
        by_key = lambda f: sorted((k for k, v in abilities.items() if v.get("frame") == f and k not in listed),
                                  key=lambda k: (abilities[k].get("key") or 9, k))
        drifter["riding"] = by_key("Kaithe")
        drifter["newWar"] = by_key("Drifter")
    rail = sorted((k for k, v in abilities.items() if v.get("frame") == "Railjack"), key=lambda k: (abilities[k].get("key") or 9, k))
    frames["Railjack"] = {"type": "Railjack", "id": None, "abilities": rail}
    digest = hashlib.sha256("".join(p["content"] for p in focus_pages.values()).encode("utf-8")).hexdigest()
    sources.append({"table": "abilities", "module": "Focus school pages (template FocusNode) and Operator power pages",
                    "url": API, "readAt": now_ms, "sha256": digest, "entries": len(focus) + len(powers)})


def main_abilities():
    """--abilities: refresh abilities.json only, keeping the other tables and their sources entries."""
    abilities, frames, report, new_sources, now_ms = ability_table()
    add_operator_and_railjack(abilities, frames, new_sources, now_ms)
    weapons, weapon_sources = exalted_weapons()
    if len(weapons) < 15:
        raise SystemExit("exalted weapons: only %d; nothing changed" % len(weapons))
    amps, arcanes, gear_sources = operator_gear()
    time.sleep(1)
    railjack, reactor_page = reactor_table()
    gear_sources.append({"table": "abilities", "module": "Reactor and Railjack/Intrinsics/Tactical pages (Railjack battle stats)",
                         "url": API, "readAt": now_ms, "entries": len(railjack["reactors"]),
                         "sha256": hashlib.sha256(reactor_page["content"].encode("utf-8")).hexdigest()})
    new_sources = new_sources + weapon_sources + gear_sources
    # Each ability's exalted weapons by name ("Noctua (Weapon)" is the page name of the weapon Noctua).
    for name, a in abilities.items():
        names = [re.sub(r"\s*\(Weapon\)$", "", a["weapon"])] if isinstance(a.get("weapon"), str) else []
        names += EXALTED_EXTRA.get(name, [])
        found = [n for n in names if n in weapons]
        if found:
            a["exalted"] = found
    with_numbers = sum(1 for a in abilities.values() if a.get("stats"))
    if with_numbers < 250 or len(frames) < 100:
        raise SystemExit("abilities: only %d with numbers, %d frames; nothing changed" % (with_numbers, len(frames)))
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules and ability pages; see sources.json."
    keys = ("abilities by name: frame, key (1-4), id (DE internal name), cost, stats[{field, scalesWith, values (1 or 4 "
            "ranks) or min/max, unit, label, damageTypes}], marks (numbers the page tags with a stat), flags (rules for a "
            "person to write); frames by name: type, id (DE internal name, or null), abilities in order, passive, subsumed, "
            "partOf (the frame this is a part or body of), bodies (the frames it is played as); _wiki on any entry: the "
            "wiki's release hints (hidden, tba, placeholder), decided against DE's game data by app/js/engine/release.js; "
            "on an ability: helminth {text, numbers[{scalesWith, values, unit, label}]} (its page's Helminth part), exalted "
            "(names in weapons), times on a stats row (a count per rank: 5%x1 / 10%x2); weapons by name: the exalted weapons "
            "(slot, id, attacks[{name, damage by type, critChance, critMultiplier, statusChance, fireRate, multishot, "
            "shotType}]) from Module:Weapons/data; Railjack battle avionics (frame Railjack): ranks, rankFrom, statsFrom "
            "\"railjack\" and perRank rows (values per mod rank, from each page's rank table; their stats are the Railjack's); "
            "the Operator (frame entry with abilities and focus): Void Sling/Mode/Beam rows read from the pages' text, and "
            "every Focus way (school, focus: first|second|tauron|passive|way, waybound, warframe, operator, distance, tauron) "
            "with 4-rank rows from Focus/<school>; the Drifter's frame entry also lists riding (Kaithe) and newWar; an "
            "entry keyed apart from its in-game name carries shownAs (\"Smoke Screen (Duviri)\"); amps by name: the "
            "Operator's Amp parts (part prism|scaffold|whole, attacks as weapons plus ammoCost, burstCount, range, punchThrough, energy, recharge, trigger) from "
            "Module:Weapons/data/modular; operatorArcanes by name: Magus (type Operator) and Virtuos (type Amp) arcanes "
            "with maxRank, rarity and the top rank's description from Module:Arcane/data; railjack: reactors (per Mk and "
            "House, the Duration / Range / Strength percent a reactor rolls within, [low, high], from the Reactor page) and "
            "tacticalEfficiency (the Tactical Intrinsic rank and the battle avionics' energy cut in percent); for tags: "
            "an ability's categories (its page's categories, release and maintenance ones left out) and wikiTypes (the "
            "wiki's Abilities/<type> lists it is in: Damage, Buff & Debuff, Mobility, Perception), a frame's playstyle "
            "and themes (Module:Warframes/data)")
    with open(os.path.join(OUT, "abilities.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "_keys": keys, "readAt": now_ms, "report": report, "frames": frames,
                   "abilities": abilities, "weapons": weapons, "amps": amps, "operatorArcanes": arcanes,
                   "railjack": railjack}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != "abilities"] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": old.get("warnings", [])}, f, ensure_ascii=False, indent=1)
    print("abilities: %d (%d with numbers), %d frames, %d pages; missing %d, no infobox %d"
          % (len(abilities), with_numbers, len(frames), report["pages"], len(report["missing"]), len(report["noInfobox"])))


def main_operator():
    """--operator (s58, roadmap [25]): refresh only the Amp parts and the Operator and Amp arcanes in abilities.json
    (two wiki modules, two calls), keeping every other key of the file and every other sources entry."""
    amps, arcanes, gear_sources = operator_gear()
    path = os.path.join(OUT, "abilities.json")
    with open(path, encoding="utf-8") as f:
        table = json.load(f)
    table["amps"], table["operatorArcanes"] = amps, arcanes
    with open(path, "w", encoding="utf-8") as f:
        json.dump(table, f, ensure_ascii=False, separators=(",", ":"))
    spath = os.path.join(OUT, "sources.json")
    with open(spath, encoding="utf-8") as f:
        old = json.load(f)
    mods = set(s["module"] for s in gear_sources)
    sources = [s for s in old.get("sources", []) if s.get("module") not in mods] + gear_sources
    with open(spath, "w", encoding="utf-8") as f:
        json.dump({"_licence": old.get("_licence"), "readAt": old.get("readAt"), "sources": sources,
                   "warnings": old.get("warnings", [])}, f, ensure_ascii=False, indent=1)
    print("operator gear: %d Amp parts, %d arcanes" % (len(amps), len(arcanes)))


def main_weapons():
    """--weapons: refresh weapon-attacks.json only, keeping the other tables and their sources entries."""
    attacks, new_sources, now_ms = weapon_attacks()
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    with open(os.path.join(OUT, "weapon-attacks.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "data": attacks}, f, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(OUT, "sources.json")
    with open(path, encoding="utf-8") as f:
        old = json.load(f)
    sources = [s for s in old.get("sources", []) if s.get("table") != "weapon-attacks"] + new_sources
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": old.get("readAt", now_ms), "sources": sources,
                   "warnings": list(dict.fromkeys(old.get("warnings", []) + WARNINGS))}, f, ensure_ascii=False, indent=1)
    print("weapon attacks: %d weapons with several attacks; %d warnings" % (len(attacks), len(WARNINGS)))


def main():
    if "--weapons" in sys.argv:
        return main_weapons()
    now_ms = int(time.time() * 1000)
    sources = []

    url, text = fetch("DamageTypes/data")
    damage = read_table(text, "local DamageTypes", "Module:DamageTypes/data")
    if not damage.get("Types"):
        raise SystemExit("DamageTypes: no Types table; nothing changed")
    sources.append({"table": "damage-types", "module": "Module:DamageTypes/data", "url": url, "readAt": now_ms,
                    "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(damage["Types"])})

    enemies = {}
    for faction in FACTIONS:
        url, text = fetch("Enemies/data/" + faction)
        table = read_table(text, "return", "Module:Enemies/data/" + faction)
        if not table:
            raise SystemExit("Enemies/%s: empty; nothing changed" % faction)
        for name, record in table.items():
            record["_partition"] = faction
            hints = release_hints(record)
            if hints:
                record["_wiki"] = hints
            enemies[name] = record
        sources.append({"table": "enemies", "module": "Module:Enemies/data/" + faction, "url": url, "readAt": now_ms,
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "entries": len(table)})
        time.sleep(1)  # be gentle with the wiki

    os.makedirs(OUT, exist_ok=True)
    note = "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Converted from Lua data modules; see sources.json."
    with open(os.path.join(OUT, "damage-types.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "data": damage}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "enemies.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "data": enemies}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "sources.json"), "w", encoding="utf-8") as f:
        json.dump({"_licence": note, "readAt": now_ms, "sources": sources, "warnings": WARNINGS}, f, ensure_ascii=False, indent=1)
    print("damage types: %d; enemies: %d from %d modules; %d warnings" % (len(damage["Types"]), len(enemies), len(FACTIONS), len(WARNINGS)))
    for w in WARNINGS:
        print("  warning: " + w)


if __name__ == "__main__":
    try:
        if "--slots" in sys.argv[1:]:
            main_slots()
            sys.exit(0)
        if "--market" in sys.argv[1:]:
            main_market()
            sys.exit(0)
        if "--research" in sys.argv[1:]:
            main_research()
            sys.exit(0)
        if "--abilities" in sys.argv[1:]:
            main_abilities()
            sys.exit(0)
        if "--operator" in sys.argv[1:]:
            main_operator()
            sys.exit(0)
        if "--extras" in sys.argv[1:]:
            main_table("weapon-extras", weapon_extras, 300)
            sys.exit(0)
        if "--stances" in sys.argv[1:]:
            main_table("stances", stance_table, 50)
            sys.exit(0)
        if "--mods" in sys.argv[1:]:
            main_table("mod-incompatible", mod_incompatible, 300)
            sys.exit(0)
        if "--arcanes" in sys.argv[1:]:
            main_table("arcanes", arcane_types, 100)
            sys.exit(0)
        if "--rates" in sys.argv[1:]:
            main_table("weapon-rates", weapon_rates, 60)
            sys.exit(0)
        if "--melee" in sys.argv[1:]:
            main_table("weapon-melee", weapon_melee, 150)
            sys.exit(0)
        if "--gear" in sys.argv[1:]:
            main_table("gear", gear_table, 30)
            sys.exit(0)
        if "--unlocks" in sys.argv[1:]:
            main_table("unlocks", unlock_table, 30)
            sys.exit(0)
        if "--railjack" in sys.argv[1:]:
            main_table("railjack", railjack_table, 100)
            sys.exit(0)
        if "--modular" in sys.argv[1:]:
            main_table("modular", modular_table, 5)
            sys.exit(0)
        if "--frame-slots" in sys.argv[1:]:
            main_table("frame-slots", frame_slots, 80)
            sys.exit(0)
        main()
    except LuaError as e:
        sys.exit("Could not read a wiki module as data: %s. Nothing was changed." % e)
