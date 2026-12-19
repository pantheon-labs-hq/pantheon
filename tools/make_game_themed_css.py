"""Developer tool: the re-created game screens in Pantheon's own theme (s57, the owner: "Make an option in settings
for all of the re-created menus to match Pantheon's themes").

The game's screens Pantheon draws (Kairos's Helminth, Archon Shards and Nightwave, Muninn's Foundry and Void Relics, the 1999
calendar with its Overrides and POM-2 windows, the Spiral Forecast, the Focus tree, the Plexus, the upgrade bench, its mod tray and the
REMOVE ALL question) are styled in the game's own colours in app/css/pantheon.css and app/css/parts.css. This tool
writes app/css/game-themed.css: every declaration of those screens that names a colour, again, with each colour
swapped for the theme's own (its panels, lines, text and accent), under html[data-game-look="theme"], which the
Settings switch "Re-created game screens: Pantheon's theme" sets. With the switch off nothing in it applies.

How a colour is swapped (by what it is and where it is used):
  - shadows, greens and true reds are kept (shadows give depth; greens mean "enough" and "up", reds "over" and "down");
  - text: dark or light, it becomes the theme's text; a middle grey its dim text; a strong colour its accent;
  - backgrounds and fills: light or dark surfaces become the theme's panels, a strong colour its accent;
  - borders and lines: greys become the theme's line, a strong colour its accent;
  - a colour with transparency keeps it (color-mix with transparent).

Some rules are written by hand instead (the relics screen's filters, s59; the Spiral Forecast's, plan 47; each picked
over what the swap would give): they are in tools/game_themed_hand.css, and the tool leaves out any selector they name
and adds them, as they are, after its own. Rivens keep their violet (a Riven marks itself as a rarity marks a mod), so
a selector naming a Riven, or the Riven card (gm-rc), is left out too.

Run by hand after changing those screens' styles, and commit the result (Python 3, standard library only):

    py -3 -I tools/make_game_themed_css.py

With --check it writes nothing: it says whether app/css/game-themed.css is what the tool makes, byte for byte (line
ends aside, as git may check it out with CRLF), and ends with 1 when it is not (tools/Test-Pantheon.ps1 runs that).
"""
import colorsys
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = os.path.join(ROOT, "app", "css")
SOURCES = ["pantheon.css", "parts.css"]
OUT = os.path.join(CSS, "game-themed.css")
HAND = os.path.join(ROOT, "tools", "game_themed_hand.css")
THEMED = 'html[data-game-look="theme"] '
# The class prefixes of the re-created screens (a selector naming any of them is one of theirs).
PREFIXES = ["gm", "gh", "gn", "gsf", "gsr", "gs", "cal", "ovw", "pom", "gc", "game-confirm", "stat", "ft", "plexus", "shard",
            "bg", "bench", "tray", "drag", "sf"]
PREFIX_RE = re.compile(r"\.(?:" + "|".join(re.escape(p) for p in PREFIXES) + r")(?:-|\b)")
COLOUR_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)")
# Left in the game's own colours, by choice (the tool would swap them): the Spiral Forecast's words on a mood's colour,
# its green "not owned" marks, and a Spiral's own screen, which keeps its mood's colours in either look (plan 47); the
# relics screen's buttons as they hover, take focus or are on, and its era dot (s59).
KEEP_GAME = {
    ".sf-arch-pic", ".sf-arch.unowned .sf-arch-pic", ".sf-banner", ".sf-banner-sp", ".sf-banner-when", ".sf-col",
    ".sf-col:focus-visible", ".sf-dvs", ".sf-dvs .sf-mist::after", ".sf-dvs-back:hover", ".sf-frame", ".sf-ini",
    ".sf-label", ".sf-label::before", ".sf-new", ".sf-noown", ".sf-ring", ".sf-row-mood", ".sf-runs .sf-med",
    ".sf-seg-hit-n", ".sf-seg-mood", ".sf-seg-time", ".sf-strip-n.hit", ".sf-sub", ".sf-tag-new", ".sf-tip",
    ".sf-tip-dim", ".sf-tog", ".sf-tog.on", ".sf-toggle-label",
    ".gsr-btn:hover", ".gsr-btn:focus-visible", ".gsr-btn.on", ".gsr-era-dot",
}
RIVEN_CARD_RE = re.compile(r"\.gm-rc(?:-|\b)")
KEEP_PROPS = re.compile(r"^(box-shadow|text-shadow|filter|-webkit-filter|drop-shadow)$")


def rgb_of(text):
    t = text.strip().lower()
    if t.startswith("#"):
        h = t[1:]
        if len(h) in (3, 4):
            h = "".join(c * 2 for c in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return r, g, b, a
    nums = [float(x) for x in re.findall(r"-?\d*\.?\d+", t)]
    r, g, b = nums[:3]
    a = nums[3] if len(nums) > 3 else 1.0
    return r, g, b, a


def role(colour, prop):
    """The theme variable for one colour in one property, or None to keep it."""
    r, g, b, a = rgb_of(colour)
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    hue = h * 360
    strong = s >= 0.25 and 0.12 <= l <= 0.92
    if strong and 80 <= hue <= 170:
        return None   # green: "enough", "up"
    if strong and s >= 0.5 and (hue < 8 or hue > 345):
        return None   # true red: "over capacity", "went down" (the game's red-orange highlight, about 12 degrees, is the accent)
    if prop == "color" or prop.endswith("-color") and prop in ("caret-color", "text-decoration-color"):
        if strong:
            return "--accent-hot" if l > 0.55 else "--accent"
        return "--text-dim" if 0.42 <= l <= 0.7 else "--text"
    if prop.startswith("border") or prop.startswith("outline") or prop == "column-rule":
        if strong:
            return "--accent"
        return "--line"
    # backgrounds, fills, strokes and the rest
    if prop in ("stroke",):
        return "--accent" if strong else "--line"
    if strong and l >= 0.35:
        return "--accent-hot" if l > 0.6 else "--accent"
    if l > 0.6:
        return "--panel-solid"
    if l > 0.3:
        return "--panel-2"
    return "--panel-solid"


def swap(value, prop):
    changed = False

    def one(m):
        nonlocal changed
        r = role(m.group(0), prop)
        if not r:
            return m.group(0)
        changed = True
        a = rgb_of(m.group(0))[3]
        # A see-through dark surface (a tile on a panel) is the theme's inner panel tint, already see-through: as the
        # panel itself it would vanish into the panel it sits on.
        if r == "--panel-solid" and a < 0.999 and not prop.startswith("border"):
            return "var(--panel-2)"
        if a >= 0.999:
            return "var(" + r + ")"
        return "color-mix(in srgb, var(" + r + ") " + str(round(a * 100, 1)).rstrip("0").rstrip(".") + "%, transparent)"
    out = COLOUR_RE.sub(one, value)
    return out, changed


def rules(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel = m.group(1).strip()
        if sel.startswith("@") or not sel:
            continue
        # A rule opened inside @media keeps only its own selector here (the colour swap holds whatever the media).
        sel = re.sub(r"^@[^{]*$", "", sel).strip()
        yield sel, m.group(2)


def hand_rules():
    """The hand-written rules (their text as it is) and every selector they name, without the theme's prefix."""
    with open(HAND, encoding="utf-8", newline="") as f:
        text = f.read().replace("\r\n", "\n")   # (as git may check it out with CRLF)
    named = set()
    for sel, _ in rules(text):
        for s in sel.split(","):
            s = s.strip()
            named.add(s[len(THEMED):] if s.startswith(THEMED) else s)
    return text, named


def make():
    """The whole of app/css/game-themed.css, as text, and how many rules the tool made."""
    hand, named = hand_rules()
    out = ["/* Generated by tools/make_game_themed_css.py from " + ", ".join(SOURCES) + " and tools/game_themed_hand.css: the",
           "   re-created game screens in the theme's own colours while Settings > Look > \"Re-created game screens\" is set to",
           "   Pantheon's theme (html[data-game-look=\"theme\"]). Do not edit by hand: change those screens' styles (or the hand",
           "   file) and run the tool. */", ""]
    count = 0
    for name in SOURCES:
        with open(os.path.join(CSS, name), encoding="utf-8") as f:
            text = f.read()
        for sel, body in rules(text):
            parts = [s.strip() for s in sel.split(",") if s.strip()]
            # (Rivens keep their violet: it marks a Riven as a rarity marks a mod.)
            mine = [s for s in parts if PREFIX_RE.search(s) and "riven" not in s and not RIVEN_CARD_RE.search(s) and s not in named and s not in KEEP_GAME]
            if not mine:
                continue
            decls = []
            for d in body.split(";"):
                if ":" not in d:
                    continue
                prop, value = d.split(":", 1)
                prop = prop.strip().lower()
                if not COLOUR_RE.search(value) or KEEP_PROPS.match(prop) or prop.startswith("--"):
                    continue
                # (a mask icon's background is its ink, as a text colour is: "-icon" selectors drawn with mask-image)
                as_prop = "color" if prop in ("background", "background-color") and all(re.search(r"-icon(?![\w-])", x) for x in mine) else prop
                new, changed = swap(value.strip(), as_prop)
                if changed:
                    decls.append(prop + ": " + new)
            if decls:
                selector = ", ".join(THEMED + s for s in mine)
                out.append(selector + " { " + "; ".join(decls) + "; }")
                count += 1
    return "\n".join(out) + "\n" + hand, count


def main():
    text, count = make()
    if "--check" in sys.argv[1:]:
        with open(OUT, "rb") as f:
            # (line ends aside: git may check the file out with CRLF; it keeps it with LF, as the tool writes it)
            same = f.read().replace(b"\r\n", b"\n") == text.encode("utf-8")
        print("game-themed.css is what the tool makes" if same else "game-themed.css differs from what the tool makes: run py -3 -I tools/make_game_themed_css.py")
        return 0 if same else 1
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(count, "rules ->", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
