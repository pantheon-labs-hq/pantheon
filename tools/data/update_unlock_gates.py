"""Developer tool: writes app/data/wiki/unlock-gates.json, the Guided path's table of what unlocks what (roadmap item 29).

Pantheon never contacts the wiki while it runs; this is run by hand (Python 3, standard library only) and its output
committed:

    py -3 -I tools/data/update_unlock_gates.py [--gamedata <folder holding DE's ExportKeys.json>]

Reads:  Module:Missions/data (the Star Chart's Junctions: the planet each sits on, the planet it opens, DE's node tag),
        each "<Planet> Junction" page (its task table), the page every hand-written gate in
        tools/data/unlock-gates-hand.json cites, and the wiki's own answer on whether each page linked from those
        texts exists (api.php, 50 titles a call, one call a second, User-Agent "pantheon-data-tool").
        With --gamedata: DE's ExportKeys.json from Pantheon's own game-data folder (public data), to fill in DE's key
        for the quests the wiki gives none.
Writes: app/data/wiki/unlock-gates.json only. Sends nothing anywhere else.
Refuses: to write anything when the wiki answers with a web page, when a Junction page or a cited page is missing,
         or when a gate names a quest, gate or planet the tables do not have (a broken link inside the table).
Checks (kept in the file's `checks`, and printed): quotes not found on their page (the gate is then tagged "?"),
         wiki links in the cited texts that lead to no page, quest keys that DE's export does not have.
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import update_wiki_tables as W  # noqa: E402  (fetch, fetch_pages, plain: the same polite reader)

ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "app", "data", "wiki", "unlock-gates.json")
UNLOCKS = os.path.join(ROOT, "app", "data", "wiki", "unlocks.json")
HAND = os.path.join(HERE, "unlock-gates-hand.json")
PLANETS = ["Mercury", "Venus", "Earth", "Mars", "Phobos", "Ceres", "Jupiter", "Europa", "Saturn", "Uranus", "Neptune",
           "Pluto", "Sedna", "Eris"]
NEED_KINDS = {"quest", "junction", "mr", "gate", "standing", "intrinsic", "node", "flag", "ask"}
FLAGS = {"steelPath", "helminth", "deepArchimedea", "temporalArchimedea"}


def url_of(title):
    return "https://wiki.warframe.com/w/" + urllib.parse.quote(title.replace(" ", "_"), safe="/():'")


def page_exists(titles):
    """{title: True/False}, 50 titles a call."""
    out = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        query = urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": "2", "redirects": "1",
                                        "titles": "|".join(chunk)})
        req = urllib.request.Request(W.API + "?" + query, headers={"User-Agent": "pantheon-data-tool"})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode("utf-8")
        try:
            q = json.loads(raw).get("query") or {}
        except ValueError:
            raise SystemExit("The wiki answered with a web page (likely an anti-bot check), not data. Nothing was changed.")
        alias = {}
        for step in (q.get("normalized") or []) + (q.get("redirects") or []):
            alias[step["from"]] = step["to"]
        there = {p["title"]: not p.get("missing") and not p.get("invalid") for p in q.get("pages") or []}
        for t in chunk:
            final = t
            for _ in range(4):
                final = alias.get(final, final)
            out[t] = bool(there.get(final))
        time.sleep(1)
    return out


def links_in(text):
    """The pages a wiki text links to: [[Page]] and [[Page|words]]; files, categories and section-only links left out."""
    out = []
    for m in re.finditer(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]", text):
        t = m.group(1).strip()
        if t and not re.match(r"(?i)(file|image|category|wikipedia|[a-z]{2}):", t):
            out.append(t[0].upper() + t[1:])
    return out


def junction_rows(missions_text):
    """Module:Missions/data's Junction nodes: [{ name, on (planet it sits on), opens, tag, link }]."""
    rows = []
    for line in missions_text.splitlines():
        if 'Type = "Solar Rail Junction"' not in line:
            continue
        get = lambda k: (re.search(k + r'\s*=\s*"([^"]*)"', line) or [None, ""])[1]
        tag = get("InternalName")
        m = re.match(r"^([A-Za-z]+)To([A-Za-z]+)Junction$", tag)
        if not m:
            W.WARNINGS.append("unlock-gates: a Junction with an odd node tag: %s" % tag)
            continue
        # The planet it sits on is taken from DE's tag ("CeresToJupiterJunction"): the module's Planet field files the
        # Jupiter Junction under Deimos (2026-12-18).
        if get("Planet") != m.group(1):
            W.WARNINGS.append("unlock-gates: Module:Missions/data puts %s on %s; DE's tag %s says %s" % (get("Name"), get("Planet"), tag, m.group(1)))
        rows.append({"name": get("Name"), "on": m.group(1), "opens": m.group(2), "tag": tag, "link": get("Link") or get("Name")})
    return rows


def junction_tasks(text, quest_names):
    """A Junction page's task table: ([{ text, hint, rewards: [words], quest? }], the Junction's own rewards)."""
    sec = re.search(r"==\s*Junction Tasks\s*==(.*?)(?:\n==[^=]|\Z)", text, re.S)
    if not sec:
        return None, None
    table = sec.group(1)
    table = table[table.find("{|"):table.rfind("|}")]
    tasks, own = [], []
    for chunk in re.split(r"\n\|-", table)[1:]:
        cells, cur = [], None
        for line in chunk.split("\n"):
            if line.startswith("|") and not line.startswith("|}") and not line.startswith("|-"):
                if cur is not None:
                    cells.append(cur)
                cur = line[1:]
            elif cur is not None and line.strip():
                cur += "\n" + line
        if cur is not None:
            cells.append(cur)
        cells = [c for c in cells if not re.match(r'\s*rowspan\s*=', c)]
        if not cells:
            continue
        task = cells[0].strip()
        hint = cells[1].strip() if len(cells) > 1 else ""
        rewards = [W.plain(r) for r in re.split(r"\n\*", "\n" + (cells[2] if len(cells) > 2 else "")) if W.plain(r)]
        if not task:
            continue
        if re.match(r"(?i)complete the junction", W.plain(task)):
            own = rewards
            continue
        row = {"text": W.plain(task), "hint": W.plain(hint), "rewards": rewards, "links": links_in(task)}
        for name in links_in(task):
            clean = re.sub(r"\s*\(Quest\)$", "", name)
            if clean in quest_names and re.search(r"(?i)\bcomplete", task):
                row["quest"] = clean
        tasks.append(row)
    return tasks, own


def check_need(need, where, quests, gate_ids, problems):
    kinds = [k for k in need if k in NEED_KINDS]
    if len(kinds) != 1:
        problems.append("%s: a need with %s kinds: %s" % (where, len(kinds), need))
        return
    k = kinds[0]
    if k == "quest" and need[k] not in quests:
        problems.append("%s: no quest named %s" % (where, need[k]))
    if k == "gate" and need[k] not in gate_ids:
        problems.append("%s: no gate %s" % (where, need[k]))
    if k == "junction" and need[k] not in PLANETS:
        problems.append("%s: no Junction opens %s" % (where, need[k]))
    if k == "flag" and need[k] not in FLAGS:
        problems.append("%s: no account flag %s" % (where, need[k]))
    if k in ("mr", "rank") and not isinstance(need[k], int):
        problems.append("%s: %s is not a number" % (where, k))
    if k in ("standing", "intrinsic") and not isinstance(need.get("rank"), int):
        problems.append("%s: %s without a rank" % (where, k))
    if k == "ask" and need.get("unless"):
        check_need(need["unless"], where + " (unless)", quests, gate_ids, problems)


def main():
    args = sys.argv[1:]
    gamedata = args[args.index("--gamedata") + 1] if "--gamedata" in args else None
    now_ms = int(time.time() * 1000)
    hand = json.load(open(HAND, encoding="utf-8"))
    base = json.load(open(UNLOCKS, encoding="utf-8"))["data"]["quests"]
    quests = dict(base)
    quests.update(hand.get("quests") or {})
    gates = hand["gates"]
    gate_ids = [g["id"] for g in gates]
    problems = []
    if len(set(gate_ids)) != len(gate_ids):
        problems.append("two gates share an id")
    for g in gates:
        for n in g.get("needs") or []:
            check_need(n, "gate " + g["id"], quests, set(gate_ids), problems)
        if g.get("done"):
            check_need(g["done"], "gate %s (done)" % g["id"], quests, set(gate_ids), problems)
    for name, q in (hand.get("quests") or {}).items():
        for p in q.get("quests") or []:
            if p not in quests:
                problems.append("quest %s: asks %s, which is no quest" % (name, p))
    for name, q in (hand.get("questNeeds") or {}).items():
        if name not in quests:
            problems.append("questNeeds: no quest named %s" % name)
        for n in q.get("needs") or []:
            check_need(n, "questNeeds " + name, quests, set(gate_ids), problems)
    for name in hand.get("questKeys") or {}:
        if name not in quests:
            problems.append("questKeys: no quest named %s" % name)
    if problems:
        raise SystemExit("unlock-gates: broken links inside the table; nothing changed:\n  " + "\n  ".join(problems))

    url_m, missions = W.fetch("Missions/data")
    junctions = junction_rows(missions)
    if len(junctions) < 13:
        raise SystemExit("unlock-gates: only %d Junctions in Module:Missions/data; nothing changed" % len(junctions))
    time.sleep(1)
    cited = sorted(set([j["link"] for j in junctions] + [g["page"] for g in gates] + [q["page"] for q in (hand.get("quests") or {}).values()]
                        + [q["page"] for q in (hand.get("questNeeds") or {}).values()]))
    pages, missing = W.fetch_pages(cited)
    if missing:
        raise SystemExit("unlock-gates: cited pages missing on the wiki: %s; nothing changed" % ", ".join(missing))
    sha = lambda t: hashlib.sha256(pages[t]["content"].encode("utf-8")).hexdigest()

    checks = {"quotesNotFound": [], "deadLinks": [], "keysNotInGameData": [], "junctionTasksUnread": []}
    linked = []
    out_j = []
    for j in junctions:
        tasks, own = junction_tasks(pages[j["link"]]["content"], set(quests))
        if tasks is None:
            checks["junctionTasksUnread"].append(j["link"])
            tasks, own = [], []
        for t in tasks:
            linked += t.pop("links")
        out_j.append({"name": j["name"], "on": j["on"], "opens": j["opens"], "tag": j["tag"], "tasks": tasks, "rewards": own,
                      "src": {"url": url_of(j["link"]), "rev": pages[j["link"]]["rev"], "sha256": sha(j["link"]), "readAt": now_ms,
                              "module": url_m, "tag": "V" if tasks else "?"}})
    out_g = []
    for g in gates:
        text = pages[g["page"]]["content"]
        found = g["quote"] in text
        if not found:
            checks["quotesNotFound"].append("%s: %s" % (g["id"], g["page"]))
        linked += links_in(g["quote"])
        row = {k: v for k, v in g.items() if k not in ("page", "quote")}
        row["src"] = {"url": url_of(g["page"]), "rev": pages[g["page"]]["rev"], "sha256": sha(g["page"]), "readAt": now_ms,
                      "quote": g["quote"], "tag": "V" if found else "?"}
        out_g.append(row)
    extra_q = {}
    for name, q in (hand.get("quests") or {}).items():
        found = q["quote"] in pages[q["page"]]["content"]
        if not found:
            checks["quotesNotFound"].append("quest %s: %s" % (name, q["page"]))
        extra_q[name] = {k: v for k, v in q.items() if k not in ("page", "quote")}
        extra_q[name]["src"] = {"url": url_of(q["page"]), "rev": pages[q["page"]]["rev"], "readAt": now_ms, "quote": q["quote"], "tag": "V" if found else "?"}

    extra_n = {}
    for name, q in (hand.get("questNeeds") or {}).items():
        found = q["quote"] in pages[q["page"]]["content"]
        if not found:
            checks["quotesNotFound"].append("quest needs %s: %s" % (name, q["page"]))
        linked += links_in(q["quote"])
        extra_n[name] = {"needs": q["needs"], "note": q.get("note", ""),
                         "src": {"url": url_of(q["page"]), "rev": pages[q["page"]]["rev"], "readAt": now_ms, "quote": q["quote"], "tag": "V" if found else "?"}}

    # Dead links: a page a cited text links to that the wiki does not have.
    there = page_exists(linked)
    checks["deadLinks"] = sorted(t for t, ok in there.items() if not ok)

    # Quest keys: hand-written ones (tagged in the hand file), then DE's export by the quest's name for the rest.
    keys = {}
    for name, k in (hand.get("questKeys") or {}).items():
        keys[name] = {"key": k["key"], "tag": k.get("tag", "S"), "note": k.get("note", ""), "source": "hand (tools/data/unlock-gates-hand.json)"}
    export = None
    if gamedata:
        path = os.path.join(gamedata, "ExportKeys.json")
        export = json.load(open(path, encoding="utf-8"))["ExportKeys"]
        by_name = {}
        for e in export:
            if str(e.get("uniqueName", "")).endswith(("KeyChain", "KeyChainItem")) and e.get("name"):
                by_name.setdefault(e["name"].strip().lower(), e["uniqueName"])
        for name, q in quests.items():
            if not q.get("key") and name not in keys and name.lower() in by_name:
                keys[name] = {"key": by_name[name.lower()], "tag": "V", "note": "DE's export has a quest key of this name",
                              "source": "DE Public Export, ExportKeys"}
        have = {e.get("uniqueName") for e in export}
        for name, q in list(quests.items()):
            k = (keys.get(name) or {}).get("key") or q.get("key")
            if k and k not in have:
                checks["keysNotInGameData"].append("%s: %s" % (name, k))
    no_key = sorted(n for n, q in quests.items() if not q.get("key") and n not in keys)

    data = {"junctions": out_j, "gates": out_g, "quests": extra_q, "questNeeds": extra_n, "questKeys": keys, "questsWithoutKey": no_key,
            "unknown": hand.get("unknown") or []}
    out = {"_licence": "WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0, and DE's Public Export. Written by tools/data/update_unlock_gates.py.",
           "readAt": now_ms, "data": data, "checks": checks, "warnings": W.WARNINGS}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=True, indent=1, sort_keys=False)
        f.write("\n")
    print("unlock-gates: %d Junctions (%d tasks), %d gates, %d extra quests, %d quest keys added, %d quests still without a key"
          % (len(out_j), sum(len(j["tasks"]) for j in out_j), len(out_g), len(extra_q), len(keys), len(no_key)))
    for k, v in checks.items():
        print("  %s: %d%s" % (k, len(v), (" - " + "; ".join(v[:12])) if v else ""))
    for w in W.WARNINGS:
        print("  warning: " + w)


if __name__ == "__main__":
    main()
