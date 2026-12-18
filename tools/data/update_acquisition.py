"""Developer tool: reads how gear is got from its page on the WARFRAME Wiki, for the gear Pantheon's own data
(shops, labs, drop tables, the Market table) says nothing about, into app/data/wiki/acquisition.json.

    py -3 -I tools/data/update_acquisition.py

Reads:  https://wiki.warframe.com/api.php : the wikitext of one page an item in NAMES (about 60 requests, a third of
        a second apart; no personal data; client name "PantheonDataTool").
Writes: app/data/wiki/acquisition.json
        { _licence, readAt, data: { "<weapon>": ["<line>", ...] } }
        The first lines of the page's Acquisition section (at most 3, each at most 320 characters), as plain text.
Refuses: nothing is written when fewer than 20 items give a line (the wiki answered with something else). A page that
        gives no line keeps the line the file had for it.

NAMES is the list the weapon planner's "Getting it" line had nothing for on the 2026-10-28 game data (session s50:
every primary, secondary and melee weapon a Warframe can carry, less the ones a shop, lab, drop table or the Market
table names). Add a name here when a new one turns up.
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "app", "data", "wiki", "acquisition.json")
API = "https://wiki.warframe.com/api.php"
AGENT = "PantheonDataTool/1.0"
NAMES = ["Strun Wraith", "Strun", "Snipetron Vandal", "MK1-Braton", "Braton", "Dex Furis", "Lato", "Lato Prime", "Lex", "Sicarus",
         "Skiajati", "War", "Dex Nikana", "Dex Dakra", "Dark Split-Sword", "Skana Prime", "Latron Wraith", "Thornbak", "Dex Sybaris",
         "Aklato", "Haalvu", "Paracesis", "MK1-Strun", "MK1-Paris", "MK1-Kunai", "MK1-Furis", "MK1-Furax", "MK1-Bo",
         "Twin Vipers Wraith", "Karak Wraith", "Dera Vandal",
         # ("Any item can be a goal", 2026-12-18) gear Ganesha's goals found no way to get on the 2026-12-17 game data:
         # companion weapons no sentinel's description names, the Kubrows, Kavats, Predasites and Vulpaphylas, and the rest.
         "Akaten", "Batoten", "Lacerten", "Burst Laser", "Laser Rifle", "Prime Laser Rifle", "Prisma Burst Laser", "Stinger",
         "Sweeper", "Sweeper Prime", "Verglas", "Adarza Kavat", "Smeeta Kavat", "Vasca Kavat", "Chesa Kubrow", "Huras Kubrow",
         "Raksa Kubrow", "Sahasa Kubrow", "Sunika Kubrow", "Helminth Charger", "Medjay Predasite", "Pharaoh Predasite",
         "Vizier Predasite", "Crescent Vulpaphyla", "Panzer Vulpaphyla", "Sly Vulpaphyla", "Excalibur Prime", "Mausolon",
         "War Prime"]
# The game data's name where the wiki's page has another.
PAGE = {"MK1-Braton": "Mk1-Braton", "MK1-Strun": "Mk1-Strun", "MK1-Paris": "Mk1-Paris", "MK1-Kunai": "Mk1-Kunai", "MK1-Furis": "Mk1-Furis",
        "MK1-Furax": "Mk1-Furax", "MK1-Bo": "Mk1-Bo"}


def get(params):
    url = API + "?" + urllib.parse.urlencode(dict(params, format="json"))
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=30) as answer:
        return json.loads(answer.read().decode("utf-8"))


def clean(text):
    """Wikitext -> plain text: files, references and comments gone, links and templates as their words."""
    t = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    t = re.sub(r"<ref[^>]*/>", "", t)
    t = re.sub(r"<ref[^>]*>.*?</ref>", "", t, flags=re.S)
    t = re.sub(r"\[\[File:[^\]]*\]\]", "", t)
    t = re.sub(r"\{\{(?:cc|credits)\|([\d,]+)\}\}", r"\1 credits", t, flags=re.I)
    t = re.sub(r"\{\{(?:pc|plat|platinum)\|([\d,]+)\}\}", r"\1 platinum", t, flags=re.I)
    t = re.sub(r"\{\{ver\|([^{}|]+)\}\}", r"Update \1", t)
    for _ in range(3):
        t = re.sub(r"\{\{[A-Za-z ]+\|([^{}|]+)(?:\|([^{}|]*))?(?:\|[^{}]*)?\}\}", lambda m: (m.group(2) or m.group(1)), t)
    t = re.sub(r"\{\{[^{}]*\}\}", "", t)
    t = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"\[\[([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"\[https?://\S+\s+([^\]]+)\]", r"\1", t)
    t = re.sub(r"'{2,}", "", t)
    t = re.sub(r"<[^>]+>", "", t)
    return t


def template_text(wikitext):
    """(wave F [30]) The prose of a page's {{Acquisition|...}} template: its first unnamed parameter, braces and links
    inside it kept whole ({{Acquisition|The War's blueprint is dropped by ... {{pc|516}} ...}}; Template:Acquisition
    prints that text under an Acquisition heading, then a table of where the parts drop). '' when there is none."""
    m = re.search(r"\{\{\s*Acquisition\s*\|", wikitext)
    if not m:
        return ""
    i, depth, start, params = m.end(), 2, m.end(), []
    while i < len(wikitext):
        two = wikitext[i:i + 2]
        if two in ("{{", "[["):
            depth += 2; i += 2; continue
        if two in ("}}", "]]"):
            depth -= 2
            if depth == 0:
                params.append(wikitext[start:i]); break
            i += 2; continue
        if wikitext[i] == "|" and depth == 2:
            params.append(wikitext[start:i]); start = i + 1
        i += 1
    for p in params:
        if not re.match(r"^\s*[A-Za-z_]+\s*=", p):
            return p
    return ""


def lines_of(wikitext):
    m = re.search(r"\n==\s*Acquisition\s*==\s*\n(.*?)(?=\n==[^=]|\Z)", wikitext, flags=re.S)
    body = m.group(1) if m else ""
    # (wave F [30]) A page that writes its acquisition with the template has no section of its own; its text is read
    # from the template, also when a section holds only the template.
    if not m or not re.sub(r"\{\{[^{}]*\}\}", "", clean(body)).strip():
        body = template_text(wikitext) or body
    if not body:
        return []
    out = []
    for raw in clean(body).split("\n"):
        if raw.startswith(("{|", "|", "!", "=")):
            continue
        ln = re.sub(r"\s+", " ", re.sub(r"^[*:#]+\s*", "", raw)).strip()
        if len(ln) < 12 or not re.search(r"[a-z]", ln):
            continue
        if re.match(r"^\w+\s*=", ln) or re.search(r"\bcan be sold for\b", ln):   # a template's leftover; a selling price
            continue
        if len(ln) > 320:
            cut = ln[:320]
            ln = cut[:cut.rfind(". ") + 1] if ". " in cut[80:] else cut.rstrip() + "…"
        out.append(ln)
        if len(out) == 3:
            break
    return out


def main():
    found, missing = {}, []
    # A page that gives no line this time (moved, or the wiki answered with something else) keeps the line read before.
    try:
        with open(OUT, encoding="utf-8") as f:
            before = json.load(f).get("data", {})
    except (OSError, ValueError):
        before = {}
    for name in NAMES:
        try:
            text = get({"action": "parse", "page": PAGE.get(name, name), "prop": "wikitext", "redirects": 1}).get("parse", {}).get("wikitext", {}).get("*", "")
        except Exception as e:  # noqa: BLE001 (a page the wiki lacks is reported, not fatal)
            missing.append(name + " (" + str(e)[:60] + ")")
            continue
        got = lines_of(text)
        if got:
            found[name] = got
        elif before.get(name):
            found[name] = before[name]
            missing.append(name + " (kept the earlier line)")
        else:
            missing.append(name)
        time.sleep(0.3)
    print(len(found), "items with lines; nothing found on:", missing or "none")
    if len(found) < 20:
        print("Too few: nothing written.")
        return 1
    doc = {"_licence": "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0: the first lines of each item page's Acquisition section.",
           "readAt": int(time.time() * 1000), "data": found}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("Wrote", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
