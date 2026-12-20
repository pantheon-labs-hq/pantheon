"""Unit test for the Lua table reader in update_wiki_tables.py (no network). Prints one line; exits 1 on failure."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_wiki_tables as w  # noqa: E402

SAMPLE = r'''
-- a comment
return {
	["Test Lancer"] = {
		General = { Name = "Test Lancer", Planets = { "Mars", 'Venus' }, Note = [[long
string]], Lead = [[
first]], Flag = true, Missing = nil },
		Stats = {
			Health = 100, Armor = 250.5, Chance = 0075, Hex = 0x10, Neg = -3,
			--[[ block
			comment ]]
			Attacks = { { Name = "Shot", DamageDistribution = { Impact = 0.4 } } },
		},
	},
}
'''

errors = []
w.WARNINGS.clear()
table = w.read_table(SAMPLE, "return", "sample")
lancer = table.get("Test Lancer", {})
general, stats = lancer.get("General", {}), lancer.get("Stats", {})
checks = [
    (general.get("Planets") == ["Mars", "Venus"], "list of strings"),
    (general.get("Note") == "long\nstring", "long string keeps inner line breaks"),
    (general.get("Lead") == "first", "long string drops a leading newline, as Lua does"),
    (general.get("Flag") is True and general.get("Missing") is None, "booleans and nil"),
    (stats.get("Health") == 100 and stats.get("Armor") == 250.5, "integers and decimals"),
    (stats.get("Chance") == 75 and len(w.WARNINGS) == 1, "leading-zero number read as Lua does and flagged"),
    (stats.get("Hex") == 16 and stats.get("Neg") == -3, "hex and negative numbers"),
    (stats["Attacks"][0]["DamageDistribution"]["Impact"] == 0.4, "nested tables"),
]
for ok, name in checks:
    if not ok:
        errors.append(name)
try:
    w.read_table("return { x = function() end }", "return", "fn")
    errors.append("functions refused")
except w.LuaError:
    pass
# The wiki's release hints (shared by every table) and the parts of multi-body frames (owner 2026-11-23).
h = w.release_hints
frames = {
    "Sevagoth": {"id": "/Lotus/Powersuits/Wraith/Wraith"}, "Sevagoth's Shadow": {"id": "/Lotus/Powersuits/Wraith/Reaper"},
    "Sevagoth Prime": {"id": "/Lotus/Powersuits/Wraith/SevagothPrime"}, "Sevagoth Prime's Shadow": {"id": "/x"},
    "Sirius & Orion": {"id": None}, "Sirius": {"id": "/s"}, "Orion": {"id": "/o"}, "Excalibur Umbra Prime": {"id": "/e"}, "Excalibur": {"id": "/e2"},
}
w.link_frame_parts(frames)
hint_checks = [
    (h({"_IgnoreEntry": True, "Introduced": "TBA", "Passive": "Brysko passive goes here"}) == {"hidden": True, "tba": True, "placeholder": True}, "hidden, tba, placeholder"),
    (h({"Abilities": ["Brysko ability 1", "Brysko ability 2"]}) == {"placeholder": True}, "placeholder ability names in a list"),
    (h({"Name": "Ember", "Introduced": "Vanilla", "Passive": "Receive 5% Ability Strength."}) == {}, "a plain entry has no hints"),
    (h({"_IgnoreEntry": False, "Introduced": "43"}) == {} and h("not a table") == {}, "false and non-table entries"),
    (w.is_game_id("/Lotus/Weapons/X") and not w.is_game_id("Enkaus") and not w.is_game_id("") and not w.is_game_id(None), "game ids start /Lotus/"),
    (frames["Sevagoth's Shadow"].get("partOf") == "Sevagoth" and frames["Sevagoth Prime's Shadow"].get("partOf") == "Sevagoth Prime", "a possessive name is a part"),
    (frames["Sirius & Orion"].get("bodies") == ["Sirius", "Orion"] and frames["Sirius"].get("partOf") == "Sirius & Orion" and frames["Orion"].get("partOf") == "Sirius & Orion", "A & B is played as its bodies"),
    ("partOf" not in frames["Excalibur Umbra Prime"] and "partOf" not in frames["Sevagoth"], "a longer name alone is not a part"),
]
for ok, name in hint_checks:
    if not ok:
        errors.append(name)
# (2026-12-19) Which game id a wiki entry's row goes under (game_id_for), on made-up ids: with DE's export (the made-up
# map below stands for it) and without it.
g = w.game_id_for
w.WARNINGS.clear()
w._DE_IDS[:] = [{"ids": {"/Lotus/T/Wyrm": "Wyrm", "/Lotus/T/PrimeWyrm": "Wyrm Prime", "/Lotus/T/Rifle": "Bayo"},
                 "names": {"wyrm": "/Lotus/T/Wyrm", "wyrm prime": "/Lotus/T/PrimeWyrm", "bayo": "/Lotus/T/Rifle"}, "cats": {}, "build": "test"}]
claimed = {"/Lotus/T/Wyrm": "Wyrm"}
id_checks = [
    (g("Wyrm Prime", "/Lotus/T/Wyrm", claimed, "t") == "/Lotus/T/PrimeWyrm", "a Prime filed under its base's id goes under DE's id for its name"),
    (g("Wyrm", "/Lotus/T/Wyrm", {}, "t") == "/Lotus/T/Wyrm", "a right id is kept"),
    (g("Bayo (Other Half)", "/Lotus/T/Rifle", {"/Lotus/T/Rifle": "Bayo"}, "t") is None, "an id held under DE's name for it stays its holder's"),
    (g("Vinquibus (Melee)", "/Lotus/Weapons/Tenno/Bayonet/TnBayonetRifleWeapon", {}, "t") == "/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon", "Vinquibus's melee half goes under the game's own id"),
]
w._DE_IDS[:] = [None]
id_checks += [
    (g("Wyrm Prime", "/Lotus/T/Wyrm", {"/Lotus/T/Wyrm": "Wyrm"}, "t") is None, "without DE's export, a Prime under its base's held id is left out"),
    (g("Wyrm", "/Lotus/T/Wyrm", {"/Lotus/T/Wyrm": "Wyrm Prime"}, "t") == "/Lotus/T/Wyrm", "without DE's export, a base takes its id back from a Prime"),
    (len(w.WARNINGS) == 3, "each move or leaving out is warned of"),
]
w._DE_IDS[:] = []
for ok, name in id_checks:
    if not ok:
        errors.append(name)
if errors:
    print("FAIL: " + "; ".join(errors))
    sys.exit(1)
print("ok: Lua table reader (%d checks), release hints (%d checks), game ids (%d checks)" % (len(checks) + 1, len(hint_checks), len(id_checks)))
