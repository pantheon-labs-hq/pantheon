#!/usr/bin/env python3
"""Compare the tables Pantheon ships with the game's own files, and name what a game update made outdated (developer tool).

What it is for: Pantheon ships facts read from the wiki and by hand (app/data/wiki/). A game update can make them wrong
without a sign. This compares each table with the game's files and lists what is new since a person last looked, and
which things the update added to the game. It never runs on a player's PC: no release holds the tools folder.

What it reads: the shipped tables, tools/data/game-data-known.json (the differences a person has looked at), and
warframe-public-export-plus (MIT), a package made from the game's own files after each update. That package comes from
registry.npmjs.org, its SHA-512 checked against the registry's, and is only read as data, never run.
What it sends: nothing but those downloads.
What it changes: nothing, unless --accept or --fix is given. It never decides which side is right: a person does, and
writes the correction into tools/data/game-fixes.json.

  python3 -I tools/data/check_game_data.py                    compare, list what is new; exit code 1 when anything is
  python3 -I tools/data/check_game_data.py --all              list the differences already looked at too
  python3 -I tools/data/check_game_data.py --table shops      only one table (names: --tables)
  python3 -I tools/data/check_game_data.py --fix              put tools/data/game-fixes.json into the shipped tables (no download)
  python3 -I tools/data/check_game_data.py --accept           keep what was found as looked at
  python3 -I tools/data/check_game_data.py --package DIR      use an unpacked package instead of downloading
  python3 -I tools/data/check_game_data.py --report FILE      also write the list as Markdown
  python3 -I tools/data/check_game_data.py --self-test        check the tool itself on made-up tables

After an update: run it, correct the tables that are wrong (read them afresh with the update_*.py tools; where the wiki
itself is wrong, an entry in game-fixes.json and --fix; enemies in corrections.json), run update_vendor_table.py when
shops.json changed, run it again, then --accept what is left and say in the pull request why it was left.
"""
import argparse
import base64
import hashlib
import io
import json
import os
import re
import sys
import tarfile
import unicodedata
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
WIKI = os.path.join(ROOT, 'app', 'data', 'wiki')
FIXES = os.path.join(HERE, 'game-fixes.json')
KNOWN = os.path.join(HERE, 'game-data-known.json')
PACKAGE = 'https://registry.npmjs.org/warframe-public-export-plus'
AGENT = 'PantheonDataTool/1.0'
DAMAGE = ['Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Radiation', 'Gas', 'Magnetic',
          'Viral', 'Corrosive', 'Void', 'Tau']


# ---------- reading ----------

def read_json(path):
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT}), timeout=120) as answer:
        return answer.read()


def download(version=None):
    """The package's JSON files, as { name: data }, and its version and day. Refuses a file whose checksum is not the registry's."""
    info = json.loads(get(PACKAGE).decode('utf-8'))
    version = version or info['dist-tags']['latest']
    if version not in info['versions']:
        raise SystemExit('The registry has no version ' + version)
    dist = info['versions'][version]['dist']
    if not dist['tarball'].startswith('https://registry.npmjs.org/'):
        raise SystemExit('Unexpected address for the package: ' + dist['tarball'])
    raw = get(dist['tarball'])
    kind, _, want = dist['integrity'].partition('-')
    if kind != 'sha512' or base64.b64encode(hashlib.sha512(raw).digest()).decode() != want:
        raise SystemExit('The package does not match its checksum: nothing was compared')
    files = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as tar:
        for m in tar:
            hit = re.match(r'^package/(Export\w+|dict\.en)\.json$', m.name)
            if hit and m.isfile():
                files[hit.group(1)] = json.loads(tar.extractfile(m).read().decode('utf-8'))
    return files, version, info['time'][version][:10]


def from_folder(folder):
    files = {}
    for name in os.listdir(folder):
        hit = re.match(r'^(Export\w+|dict\.en)\.json$', name)
        if hit:
            files[hit.group(1)] = read_json(os.path.join(folder, name))
    about = os.path.join(folder, 'package.json')
    return files, (read_json(about).get('version') if os.path.exists(about) else '?'), '?'


class Game:
    """The game's files, with names looked up."""

    def __init__(self, files):
        self.files = files
        self.words = files.get('dict.en') or {}
        self._names = None

    def get(self, name):
        return self.files.get(name) or {}

    def text(self, key):
        """A text in English without its icons and colour marks."""
        s = self.words.get(key, key) if isinstance(key, str) else ''
        s = re.sub(r'<[^>]+>', '', s)
        s = re.sub(r'\|(COLOR|NO_COLOR|OPEN_COLOR|CLOSE_COLOR)\|', '', s)
        return re.sub(r'\s+', ' ', s).strip()

    def names(self):
        """{ game id: name } over every export; a recipe is named after what it builds."""
        if self._names is None:
            out = {}
            for file, rows in self.files.items():
                if file == 'dict.en' or not isinstance(rows, dict):
                    continue
                for key, row in rows.items():
                    if key.startswith('/Lotus/') and isinstance(row, dict) and row.get('name') and key not in out:
                        out[key] = self.text(row['name'])
            for key, row in self.get('ExportRecipes').items():
                built = out.get(plain_id(row.get('resultType')))
                if built and key not in out:
                    out[key] = built + ' Blueprint'
            self._names = out
        return self._names


def table(name):
    data = read_json(os.path.join(WIKI, name + '.json'))
    return data['data'] if isinstance(data, dict) and 'data' in data else data


def plain_id(key):
    return re.sub(r'^/Lotus/StoreItems/', '/Lotus/', str(key or ''))


def norm(name):
    s = unicodedata.normalize('NFKD', str(name or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '', s.lower())


def same(a, b):
    """The tables round: a difference below 1 percent or 0.011 is not one."""
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= max(0.011, 0.01 * abs(b))
    return norm(a) == norm(b)


def number(x):
    return round(x, 3) if isinstance(x, float) else x


# ---------- the comparisons ----------
# Each takes the game and yields (what, field, Pantheon's value, the game's value). A value of None: that side has nothing.

def weapon_damage(row):
    return {DAMAGE[i]: v for i, v in enumerate(row.get('damagePerShot') or []) if i < len(DAMAGE) and v > 0.005}


def is_weapon(row):
    return bool(row.get('behaviours')) and not row.get('excludeFromCodex') and (row.get('totalDamage') or 0) > 0


def check_weapons(game):
    """weapon-slots.json: which weapons are missing. weapon-attacks.json: the attack nearest to the game's own numbers."""
    # (weapon-attacks.json holds only weapons with several attacks, so a weapon is missing only when it has no slots)
    ours, slots, rows = table('weapon-attacks'), table('weapon-slots'), game.get('ExportWeapons')
    for key, row in rows.items():
        name = game.text(row['name'])
        if key not in slots and is_weapon(row):
            yield name, 'missing', None, 'in the game'
        if key not in ours:
            continue
        want, total = weapon_damage(row), row.get('totalDamage') or 0
        if total <= 0:
            continue
        best = None
        attacks = ours[key].get('attacks') or []
        pairs = [(a.get('damage') or {}, a) for a in attacks]
        # (the game's figure adds an explosion to its impact; the wiki lists them apart)
        pairs += [({t: (a.get('damage') or {}).get(t, 0) + (b.get('damage') or {}).get(t, 0) for t in DAMAGE}, a)
                  for i, a in enumerate(attacks) for b in attacks[i + 1:]]
        for damage, a in pairs:
            for times in {1, a.get('multishot') or 1, 1 / (a.get('multishot') or 1)}:
                off = sum(abs(want.get(t, 0) - damage.get(t, 0) * times) for t in DAMAGE)
                if best is None or off < best[0] - 1e-6:
                    best = (off, a, sum(damage.values()) * times)
        if best is None:
            continue
        if best[0] > max(0.6, 0.02 * total):
            yield name, 'damage', number(best[2]), number(total)
        for field, theirs in (('critChance', 'criticalChance'), ('critMultiplier', 'criticalMultiplier'), ('statusChance', 'procChance')):
            values = [a[field] for a in attacks if isinstance(a.get(field), (int, float))]
            if values and theirs in row and not any(same(v, row[theirs]) for v in values):
                yield name, field, number(best[1].get(field)), number(row[theirs])


def check_melee(game):
    """weapon-melee.json: heavy, slide and slam damage, reach and times."""
    fields = [('base', 'totalDamage'), ('reach', 'range'), ('heavy', 'heavyAttackDamage'), ('slide', 'slideAttack'),
              ('comboDur', 'comboDuration'), ('windUp', 'windUp'), ('followThrough', 'followThrough'), ('slam', 'slamRadialDamage'),
              ('slamRadius', 'slamRadius'), ('heavySlam', 'heavySlamRadialDamage'), ('heavySlamRadius', 'heavySlamRadius')]
    ours, rows = table('weapon-melee'), game.get('ExportWeapons')
    for key, mine in ours.items():
        row = rows.get(key)
        if not row:
            continue
        for a, b in fields:
            if a in mine and b in row and not same(mine[a], row[b]):
                yield mine['name'], a, mine[a], number(row[b])
    for key, row in rows.items():
        if key not in ours and is_weapon(row) and row.get('heavyAttackDamage'):
            yield game.text(row['name']), 'missing', None, 'in the game'


def check_railjack(game):
    """railjack.json: the guns."""
    rows = game.get('ExportRailjackWeapons')
    ours = table('railjack')['guns']
    for key, mine in ours.items():
        row = rows.get(key)
        if not row:
            yield mine['name'], 'missing', 'listed', None
            continue
        total = sum((mine.get('damage') or {}).values())
        if row.get('totalDamage') and not same(total, row['totalDamage']) and not same(total * (mine.get('multishot') or 1), row['totalDamage']):
            yield mine['name'], 'damage', number(total), number(row['totalDamage'])
        for a, b in (('crit', 'criticalChance'), ('critMult', 'criticalMultiplier'), ('status', 'procChance')):
            if a in mine and b in row and not same(mine[a], row[b]):
                yield mine['name'], a, mine[a], number(row[b])


def check_companions(game):
    """gear.json: health, shields and armor of companions."""
    ours, rows = table('gear')['companions'], game.get('ExportSentinels')
    for key, mine in ours.items():
        row = rows.get(key)
        if not row:
            continue
        for a, b in (('health', 'health'), ('shields', 'shield'), ('armor', 'armor')):
            if a in mine and b in row and not same(mine[a], row[b]):
                yield mine['name'], a, mine[a], row[b]
    for key, row in rows.items():
        if key not in ours and row.get('health') and not row.get('excludeFromCodex'):
            yield game.text(row['name']), 'missing', None, 'in the game'


def check_abilities(game):
    """abilities.json: which Warframe has which ability, and its energy cost."""
    data = table('abilities')
    ours, frames = data['abilities'], data['frames']
    by_id = {a['id']: (n, a) for n, a in ours.items() if a.get('id')}
    by_name = {norm(n): (n, a) for n, a in ours.items()}
    seen = set()
    for key, row in game.get('ExportWarframes').items():
        frame = game.text(row['name'])
        if frame not in frames and not frame.endswith(' Prime') and not frame.endswith(' Umbra'):
            yield frame, 'missing', None, 'in the game'
        for a in row.get('abilities') or []:
            name = game.text(a['name'])
            if a['uniqueName'] in seen:
                continue
            seen.add(a['uniqueName'])
            hit = by_id.get(a['uniqueName']) or by_name.get(norm(name))
            if not hit:
                yield frame + ': ' + name, 'missing', None, 'in the game'
                continue
            if norm(hit[0]) != norm(name):
                yield frame + ': ' + hit[0], 'name', hit[0], name
            cost, real = hit[1].get('cost'), a.get('energyRequiredToActivate')
            # (0 in the game's files: the ability works its cost out itself, as a drain or by heat, shields or stacks)
            if isinstance(cost, (int, float)) and real and not same(cost, real):
                yield frame + ': ' + name, 'energy', cost, real


def check_operator_arcanes(game):
    """abilities.json: the Operator's arcanes: ranks and the numbers in their text at the highest rank."""
    rows = game.get('ExportArcanes')
    for name, mine in table('abilities')['operatorArcanes'].items():
        row = rows.get(mine.get('id'))
        if not row:
            continue
        if mine.get('maxRank') != row.get('fusionLimit'):
            yield name, 'highest rank', mine.get('maxRank'), row.get('fusionLimit')
        if norm(mine.get('rarity')) != norm(row.get('rarity')):
            yield name, 'rarity', mine.get('rarity'), row.get('rarity', '').title()
        levels = row.get('levelStats') or []
        if levels:
            game_numbers = sorted(set(re.findall(r'\d+(?:\.\d+)?', told(game, levels[-1]))), key=float)
            mine_numbers = set(re.findall(r'\d+(?:\.\d+)?', mine.get('description', '')))
            lost = [n for n in game_numbers if not any(float(n) == float(m) for m in mine_numbers)]
            if lost:
                yield name, 'text', mine.get('description'), told(game, levels[-1])


def told(game, part):
    """A text made of a template and what goes into it, as the game writes it."""
    if isinstance(part, list):
        return ' '.join(told(game, p) for p in part)
    if isinstance(part, dict):
        s = game.text(part.get('tag', ''))
        for k, v in (part.get('sub') or {}).items():
            s = s.replace('|' + k + '|', told(game, v))
        return s
    return game.text(str(part))


def check_modular(game):
    """modular.json: every Kitgun and Zaw part by name."""
    kinds = {'LWPT_GUN_BARREL': 'chamber', 'LWPT_GUN_CLIP': 'loader', 'LWPT_GUN_PRIMARY_HANDLE': 'grip',
             'LWPT_GUN_SECONDARY_HANDLE': 'grip', 'LWPT_BLADE': 'strike', 'LWPT_HILT': 'grip', 'LWPT_HILT_WEIGHT': 'link'}
    data = table('modular')
    mine = {}
    for group in data.values():
        for kind, parts in group.items():
            for name, part in parts.items():
                mine.setdefault(norm(name), []).append((name, kind, part))
    seen = set()
    for key, row in game.get('ExportWeapons').items():
        if row.get('partType') not in kinds or 'PvP' in key or row.get('excludeFromCodex'):
            continue
        name = game.text(row['name'])
        if norm(name) in seen:
            continue
        seen.add(norm(name))
        if norm(name) not in mine:
            yield name, 'missing', None, 'in the game'


def check_helminth(game):
    """helminth-feed.json: what the Helminth takes, how much of it, and for which secretion."""
    ours = {}
    data = table('helminth-feed')
    for kind, rows in data['secretions'].items():
        for r in rows:
            ours[(norm(kind), norm(r['name']))] = (r['name'], r['amount'])
    for r in data['sentient']:
        ours[('sentientappetite', norm(r['name']))] = (r['name'], r['amount'])
    seen = set()
    for key, row in game.get('ExportResources').items():
        snack = row.get('helminthSnack')
        if not snack:
            continue
        kind = re.sub(r'.*/Helminth', '', snack['type'])
        kind = 'sentientappetite' if kind == 'AppetiteCooldownReducer' else norm(kind)
        name = game.text(row['name'])
        seen.add((kind, norm(name)))
        mine = ours.get((kind, norm(name)))
        if not mine:
            yield name, 'missing', None, '%s for %s' % (snack['count'], kind)
        elif mine[1] != snack['count']:
            yield name, 'amount', mine[1], snack['count']
    for key, (name, amount) in ours.items():
        if key not in seen:
            yield name, 'not taken', '%s for %s' % (amount, key[0]), None


def check_standing(game):
    """standing.json: rank bands, medallions, fish and other trade-ins."""
    data, resources, names = table('standing'), game.get('ExportResources'), game.names()
    flexible = {f['type']: f for f in data['flexible']}
    tags = {f['tag']: f for f in data['factions']}
    for tag, row in game.get('ExportSyndicates').items():
        if tag.startswith('RadioLegion'):
            continue
        name, mine = game.text(row['name']), tags.get(tag)
        if not mine:
            yield name, 'missing', None, 'in the game'
            continue
        if mine.get('noStanding'):
            continue
        titles = row.get('titles') or []
        top = max([t['level'] for t in titles] or [0])
        if top != mine.get('maxRank'):
            yield name, 'highest rank', mine.get('maxRank'), top
        bands = mine.get('rankMax') or data['rankMaxStanding']
        for t in titles:
            if t['level'] > 0 and str(t['level']) in bands and bands[str(t['level'])] != t['maxStanding'] - t['minStanding']:
                yield name, 'rank %d' % t['level'], bands[str(t['level'])], t['maxStanding'] - t['minStanding']
        items = {i['type']: i.get('standing') for i in mine.get('items') or []}
        for m in row.get('medallions') or []:
            if '/Items/Fish/' in m['itemType'] or m['itemType'].endswith('/KelaEventDogTag'):
                continue   # (fish are priced by their own standing, below; the Rathuum event's coordinates are gone)
            key, what = m['itemType'], names.get(m['itemType'], m['itemType'].split('/')[-1])
            value = items.get(key)
            if value is None and key in flexible and tag in flexible[key]['accepts']:
                value = flexible[key]['standing']
            if value is None and mine.get('medallions'):
                for tier in data['medallionTiers']:
                    if key.split('/')[-1] == mine['medallions'] + tier['suffix']:
                        value = tier['standing']
            if value != m['standing']:
                yield name + ': ' + what, 'standing', value, m['standing']
    for folder, fish in data['fishValues'].items():
        path = data['fishFolders'][folder]
        real = {}
        for key, row in resources.items():
            if key.startswith(path) and row.get('standingBonus'):
                size = 2 if re.search(r'Large(Item)?$', key) else 1 if re.search(r'Medium(Item)?$', key) else 0
                real.setdefault(norm(re.sub(r'^(Large|Medium|Small|Adorned|Magnificent|Basic) ', '', game.text(row['name']))), {})[size] = row['standingBonus']
        for name, sizes in fish.items():
            for i, value in enumerate(sizes):
                got = (real.get(norm(name)) or {}).get(i)
                if got is not None and got != value:
                    yield name, ['small', 'medium', 'large'][i], value, got
        for name in real:
            if name not in {norm(f) for f in fish}:
                yield name, 'missing', None, 'worth standing'


def check_shops(game):
    """vendors.json: price and rank of each ware the game's fixed offers list."""
    names, wares = game.names(), {}
    for w in table('vendors')['wares']:
        for key in w.get('ids') or []:
            wares.setdefault(plain_id(key), []).append(w)
        if w.get('p'):
            wares.setdefault('builds ' + plain_id(w['p']), []).append(w)
    recipes = game.get('ExportRecipes')

    def mine(key):
        found = wares.get(key)
        if not found and key in recipes:
            found = wares.get('builds ' + plain_id(recipes[key].get('resultType')))
        return found or []

    for tag, row in game.get('ExportSyndicates').items():
        for f in row.get('favours') or []:
            key = plain_id(f['storeItem'])
            here = [w for w in mine(key) if w['s'] == tag]
            what = game.text(row['name']) + ': ' + names.get(key, key.split('/')[-1])
            if not here:
                if key in names:
                    yield what, 'missing', None, '%s standing' % f['standingCost']
                continue
            if f['standingCost'] and not any(w['c'] == f['standingCost'] for w in here):
                yield what, 'price', here[0]['c'], f['standingCost']
            if f.get('requiredLevel') and not any((w.get('r') or 0) == f['requiredLevel'] for w in here):
                yield what, 'rank', here[0].get('r') or 0, f['requiredLevel']
    for path, shop in game.get('ExportVendors').items():
        if '/Events/' in path or 'Dummy' in path or 'Commisions' in path:
            continue
        label = re.sub(r'(Vendor|Products|Shop|Manifest)+$', '', path.split('/')[-1])
        for item in shop['items']:
            key, price = plain_id(item['storeItem']), item.get('itemPrices') or []
            if not item.get('alwaysOffered') or len(price) != 1 or key not in names:
                continue
            unit = names.get(plain_id(price[0]['ItemType']), '')
            here = mine(key)
            if not here:
                yield label + ': ' + names[key], 'missing', None, '%s %s' % (price[0]['ItemCount'], unit)
            else:
                paid = [w for w in here if norm(w['u']).rstrip('s') == norm(unit).rstrip('s')]
                if paid and not any(w['c'] == price[0]['ItemCount'] for w in paid):
                    yield label + ': ' + names[key], 'price', paid[0]['c'], price[0]['ItemCount']


def trade_flags(game):
    """{ game id: whether players can trade it }, for mods, arcanes, weapons and cosmetics (the other files have no flag)."""
    return {key: row['tradable'] for file in ('ExportUpgrades', 'ExportArcanes', 'ExportWeapons', 'ExportCustoms')
            for key, row in game.get(file).items() if 'tradable' in row}


def check_trade(game):
    """shops.json: the Tradeable mark of each ware, against the game's own flag."""
    flags = trade_flags(game)
    data = table('shops')['shops']
    for tag, shop in data.items():
        for w in (shop.get('wares') or []) if isinstance(shop, dict) else []:
            marks = [flags.get(plain_id(k)) for k in w.get('types') or []]
            if not marks or None in marks:
                continue
            real = all(marks) if w.get('allTypes') else any(marks)
            if real != bool(w.get('trade')):
                yield tag + ': ' + w['name'], 'can be traded', bool(w.get('trade')), real


def check_market(game):
    """market.json: platinum and credit prices of Warframes and weapons in the Market."""
    ours = {norm(k): (k, v) for k, v in table('market').items()}
    for file in ('ExportWarframes', 'ExportWeapons', 'ExportSentinels'):
        for key, row in game.get(file).items():
            name = game.text(row['name'])
            hit = ours.get(norm(name))
            if row.get('excludeFromMarket') or row.get('partType') or not hit:
                continue
            if row.get('platinumCost') and hit[1].get('plat') and hit[1]['plat'] != row['platinumCost']:
                yield name, 'platinum', hit[1]['plat'], row['platinumCost']


def check_research(game):
    """research.json: what the dojo's labs research."""
    ours = {norm(k) for k in table('research')}
    names = game.names()
    for key, row in (game.get('ExportDojoRecipes').get('research') or {}).items():
        made = plain_id(row.get('resultType') or key)
        if re.search(r'/(CrewShip|Railjack)', made + key):
            continue   # (the dry dock's Railjack parts are in railjack.json)
        name = names.get(made)
        if name:
            name = re.sub(r' Blueprint$', '', name)
            if norm(name) not in ours and norm(name + ' Blueprint') not in ours:
                yield name, 'missing', None, 'researched'


def check_enemies(game):
    """enemies.json with corrections.json: health, armor and shields."""
    data, rows = table('enemies'), game.get('ExportEnemies')
    avatars, agents, control = rows.get('avatars') or {}, rows.get('agents') or {}, rows.get('damageControllers') or {}
    fixed = json.dumps(read_json(os.path.join(WIKI, 'corrections.json')))
    known = set()
    for name, row in data.items():
        known.add(norm(name))
        key = (row.get('General') or {}).get('InternalName')
        known.add(norm((row.get('General') or {}).get('Name')))
        if not key:
            continue
        stem = re.sub(r'(Agent|Avatar)$', '', key)
        agent = agents.get(key) or agents.get(stem + 'Agent') or {}
        kinds = agent.get('avatarTypes') or {}
        avatar = None
        for c in (kinds.get('STANDARD') or (list(kinds.values()) or [None])[0], key, stem + 'Avatar', stem):
            if c in avatars:
                avatar = avatars[c]
                break
        if not avatar or json.dumps(name) in fixed:
            continue
        body, stats = control.get(avatar.get('damageController')) or {}, row.get('Stats') or {}
        for a, b in (('Health', avatar.get('health')), ('Armor', body.get('armor') or 0), ('Shield', body.get('shield') or 0)):
            if a in stats and isinstance(stats[a], (int, float)) and not same(stats[a], b):
                yield name, a.lower(), stats[a], number(b)
    for key, row in avatars.items():
        name = game.text(row.get('name'))
        if name and not name.startswith('/') and '?' not in name and norm(name) not in known and not row.get('isFrivolous') and not row.get('excludeFromSimulacrum'):
            known.add(norm(name))
            yield name, 'missing', None, 'in the game'


def check_quests(game):
    """unlocks.json and unlock-gates.json: every quest, and each Junction's tasks."""
    ours = {norm(re.sub(r'^The ', '', n)) for n in table('unlocks')['quests' if 'quests' in table('unlocks') else 'data']}
    gates = table('unlock-gates')
    keys = {q.get('key') for q in list(table('unlocks')['quests'].values()) + list(gates['quests'].values()) + list(gates['questKeys'].values())}
    for key, row in game.get('ExportKeys').items():
        if row.get('chainStages') and key not in keys and norm(re.sub(r'^The ', '', game.text(row['name']))) not in ours:
            yield game.text(row['name']) + ' (' + key.split('/')[-1] + ')', 'missing', None, 'a quest'
    regions, challenges = game.get('ExportRegions'), game.get('ExportChallenges')
    for j in gates['junctions']:
        row = regions.get(j['tag'])
        if not row:
            yield j['name'], 'missing', 'listed', None
            continue
        real = [c for c in row.get('challenges') or [] if c in challenges]
        if len(real) != len(j['tasks']):
            yield j['name'], 'tasks', len(j['tasks']), len(real)
        for c, task in zip(real, j['tasks']):
            said = game.text(challenges[c].get('description') or challenges[c].get('name'))
            # (the hints name the same things in other words: only the proper names and numbers are compared)
            words = lambda s: {w.lower() for w in re.findall(r"\b(?:[A-Z][\w']+|\d+)\b", s)}
            if words(said) and len(words(said) & words(task['text'])) * 2 < len(words(said)):
                yield j['name'], 'task', task['text'], said


def check_places(game):
    """The star chart's places, mission types and factions have a name in Pantheon."""
    labels = read_json(os.path.join(ROOT, 'app', 'data', 'labels.json'))['names']
    vocab = {m['code']: m['name'] for m in read_json(os.path.join(ROOT, 'app', 'data', 'vocab.json'))['missionType']}
    for code, row in game.get('ExportMissionTypes').items():
        name = game.text(row.get('name') or '')
        if name and not name.startswith('/') and code not in vocab:
            yield code, 'missing', None, name
        elif name and code in vocab and norm(vocab[code]) != norm(name):
            yield code, 'name', vocab[code], name
    for code, row in game.get('ExportRegions').items():
        name = game.text(row.get('name') or '')
        if code in labels and name and norm(labels[code]['name']) != norm(name):
            yield code, 'name', labels[code]['name'], name


def check_nightwave(game):
    """nightwave-acts.json and nightwave.json: this season's acts, their targets and standing, and the season itself."""
    season, acts = game.get('ExportNightwave'), table('nightwave-acts')['byPath']
    for key, row in (season.get('challenges') or {}).items():
        mine, name = acts.get(key.split('/')[-1].lower()), game.text(row['name'])
        if not mine:
            yield name, 'missing', None, 'an act'
            continue
        for a, b in (('name', name), ('standing', row.get('standing')), ('required', row.get('required'))):
            if mine.get(a) is not None and b is not None and not same(mine[a], b):
                yield name, a, mine[a], b
    tag = season.get('affiliationTag')
    if tag and tag not in table('nightwave')['seasons']:
        yield tag, 'missing', None, 'the running season'
    if tag and table('standing')['nightwave']['current'] != tag:
        yield 'Running season', 'tag', table('standing')['nightwave']['current'], tag


def check_calendar(game):
    """calendar.json: the 1999 calendar's challenges."""
    ours = {k.lower(): v for k, v in table('calendar')['challenges'].items()}
    for key, row in game.get('ExportChallenges').items():
        last = key.split('/')[-1]
        if '/Calendar1999/' not in key or not game.text(row.get('name') or '') or last.endswith('Base'):
            continue
        mine, said = ours.get(last.lower()), game.text(row.get('description') or '').replace('|COUNT|', str(row.get('requiredCount') or 1))
        if not mine:
            yield game.text(row['name']) + ' (' + last + ')', 'missing', None, said
        elif re.findall(r'\d+', mine['task'].replace(',', '')) != re.findall(r'\d+', said):
            yield mine['name'] + ' (' + last + ')', 'task', mine['task'], said


CHECKS = {'weapons': check_weapons, 'melee': check_melee, 'railjack': check_railjack, 'companions': check_companions,
          'abilities': check_abilities, 'operator arcanes': check_operator_arcanes, 'modular': check_modular, 'helminth': check_helminth,
          'standing': check_standing, 'shops': check_shops, 'trade': check_trade, 'market': check_market, 'research': check_research, 'enemies': check_enemies,
          'quests': check_quests, 'places': check_places, 'nightwave': check_nightwave, 'calendar': check_calendar}


# ---------- corrections ----------

def step(data, part):
    """One step into a table: a key, a place in a list, or { field: value } for the first row of a list that says so. None: not there."""
    if isinstance(part, dict):
        return next((r for r in data if all(r.get(k) == v for k, v in part.items())), None)
    if isinstance(data, list):
        return data[part] if part < len(data) else None
    return data.get(part)


def correct(data, fix):
    """Puts one correction into a table: 'changed', 'already right', or what the table says instead."""
    at = data
    for part in fix['at'][:-1]:
        at = step(at, part)
        if at is None:
            return 'nothing there any more'
    last, now = fix['at'][-1], fix['now']
    have = step(at, last)
    if have == now:
        return 'already right'
    if have != fix['was']:
        return 'says %s, not %s' % (json.dumps(have, ensure_ascii=False), json.dumps(fix['was'], ensure_ascii=False))
    if isinstance(last, dict):
        if have is None:
            at.append(now)
        else:
            at[at.index(have)] = now
    elif now is None:
        del at[last]
    else:
        at[last] = now
    return 'changed'


def writers():
    """The ways the shipped tables are written; the one that gives a file back unchanged is used for it."""
    for ascii_only in (False, True):
        for quoted in (False, True):
            def write(data, end, ascii_only=ascii_only, quoted=quoted):
                s = json.dumps(data, ensure_ascii=ascii_only, separators=(',', ':'))
                if quoted:   # (PowerShell's writer)
                    for mark in "'&<>":
                        s = s.replace(mark, '\\u%04x' % ord(mark))
                return s + end
            yield write


def put_fixes(fixes, folder):
    """Puts the corrections into the tables of a folder. Gives the number of those that no longer fit."""
    odd, tables = 0, {}
    for fix in fixes:
        tables.setdefault(fix['table'], []).append(fix)
    for name, rows in tables.items():
        path = os.path.join(folder, name + '.json')
        with open(path, 'r', encoding='utf-8', newline='') as f:
            text = f.read()
        data, end = json.loads(text), text[len(text.rstrip()):]
        write = next((w for w in writers() if w(data, end) == text), None)
        if not write:
            raise SystemExit(name + '.json is written in a way this tool does not know: left as it is')
        done = [(fix, correct(data, fix)) for fix in rows]
        for fix, what in done:
            if what not in ('changed', 'already right'):
                odd += 1
                print('LOOK: %s, %s %s: the table %s' % (name, fix['name'], fix['at'][-1] if isinstance(fix['at'][-1], str) else '', what))
        changed = sum(1 for _, what in done if what == 'changed')
        if changed:
            with open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(write(data, end))
        print('%s: %d of %d corrections put in, %d already there' % (name, changed, len(done), sum(1 for _, what in done if what == 'already right')))
    return odd


# ---------- what is new ----------

def run(game, only=None):
    """{ check: { "what | field": [Pantheon's, the game's] } }"""
    out = {}
    for name, check in CHECKS.items():
        if only and name != only:
            continue
        rows = {}
        for what, field, mine, theirs in check(game):
            key, n = '%s | %s' % (what, field), 1
            while key in rows and rows[key] != [mine, theirs]:
                n += 1
                key = '%s | %s | %d' % (what, field, n)
            rows[key] = [mine, theirs]
        out[name] = dict(sorted(rows.items()))
    return out


def against_known(found, known):
    """(new or changed, gone), each { check: { key: values } }"""
    new, gone = {}, {}
    for name, rows in found.items():
        before = known.get(name) or {}
        fresh = {k: v for k, v in rows.items() if before.get(k) != v}
        lost = {k: v for k, v in before.items() if k not in rows}
        if fresh:
            new[name] = fresh
        if lost:
            gone[name] = lost
    return new, gone


def added(before, after):
    """What a game update brought: { export: [names] } of ids only the newer files have."""
    out = {}
    for file, rows in sorted(after.files.items()):
        old = before.files.get(file)
        if file in ('dict.en', 'ExportImages', 'ExportTextIcons', 'ExportCodex') or not isinstance(rows, dict) or not isinstance(old, dict):
            continue
        names = sorted({after.text(r['name']) for k, r in rows.items() if k not in old and isinstance(r, dict) and r.get('name')})
        if names:
            out[file.replace('Export', '')] = names
    return out


def shown(value):
    return 'nothing' if value is None else str(value)


def report(title, groups):
    lines = ['## ' + title, '']
    for name, rows in groups.items():
        lines += ['### %s (%d)' % (name.capitalize(), len(rows)), '']
        lines += ['- %s: Pantheon %s, game %s' % (k.replace(' | ', ', '), shown(v[0]), shown(v[1])) for k, v in rows.items()] + ['']
    return lines


def self_test():
    game = Game({'dict.en': {'/A': 'Braton', '/T': 'Deal |VAL| <DT_HEAT> |COLOR|Heat|NO_COLOR|'}, 'ExportWeapons': {'/Lotus/W': {'name': '/A'}},
                 'ExportRecipes': {'/Lotus/R': {'resultType': '/Lotus/W'}}})
    wants = [
        (game.names(), {'/Lotus/W': 'Braton', '/Lotus/R': 'Braton Blueprint'}),
        (told(game, [{'tag': '/T', 'sub': {'VAL': '+5%'}}]), 'Deal +5% Heat'),
        (same(33.6, 33.59), True), (same(0.2, 0.3), False), (same('Höllvania', 'Hollvania'), True),
        (plain_id('/Lotus/StoreItems/X'), '/Lotus/X'),
        (against_known({'a': {'x | y': [1, 2], 'z | y': [1, 3]}}, {'a': {'x | y': [1, 2], 'z | y': [1, 2], 'q | y': [0, 1]}}),
         ({'a': {'z | y': [1, 3]}}, {'a': {'q | y': [0, 1]}})),
        (added(Game({'ExportGear': {}}), Game({'dict.en': {'/N': 'New'}, 'ExportGear': {'/Lotus/G': {'name': '/N'}}})), {'Gear': ['New']}),
    ]
    row = {'d': {'a': 1}, 'l': [{'name': 'x', 'n': 2}], 's': [5, 6]}
    for at, was, now, want in ((['d', 'a'], 1, 3, 'changed'), (['d', 'a'], 1, 3, 'already right'), (['d', 'a'], 1, 4, 'says 3, not 1'),
                               (['l', {'name': 'x'}, 'n'], 2, None, 'changed'), (['l', {'name': 'y'}], None, {'name': 'y'}, 'changed'),
                               (['s', 1], 6, 7, 'changed'), (['q', 'a'], 1, 2, 'nothing there any more')):
        wants.append((correct(row, {'at': at, 'was': was, 'now': now}), want))
    wants.append((row, {'d': {'a': 3}, 'l': [{'name': 'x'}, {'name': 'y'}], 's': [5, 7]}))
    bad = [(got, want) for got, want in wants if got != want]
    for got, want in bad:
        print('FAIL: got', got, 'wanted', want)
    print('self-test: %d of %d passed' % (len(wants) - len(bad), len(wants)))
    return 1 if bad else 0


def main():
    p = argparse.ArgumentParser(description='Compare the tables Pantheon ships with the game\'s own files.')
    p.add_argument('--package')
    p.add_argument('--version')
    p.add_argument('--table', choices=sorted(CHECKS))
    p.add_argument('--tables', action='store_true')
    p.add_argument('--all', action='store_true')
    p.add_argument('--fix', action='store_true')
    p.add_argument('--accept', action='store_true')
    p.add_argument('--report')
    p.add_argument('--self-test', action='store_true')
    a = p.parse_args()
    if a.self_test:
        return self_test()
    if a.tables:
        for name, check in CHECKS.items():
            print('%-17s %s' % (name, check.__doc__))
        return 0
    if a.fix:
        return 1 if put_fixes(read_json(FIXES)['fixes'], WIKI) else 0
    files, version, day = from_folder(a.package) if a.package else download(a.version)
    game = Game(files)
    known = read_json(KNOWN) if os.path.exists(KNOWN) else {'version': None, 'differences': {}}
    found = run(game, a.table)
    new, gone = against_known(found, {} if a.all else known['differences'])
    lines = ['# Pantheon\'s tables against the game\'s files', '', 'Game files: warframe-public-export-plus %s (%s). Last looked at: %s.' % (version, day, known['version'] or 'never'), '']
    if known['version'] and known['version'] != version and not a.package:
        news = added(Game(download(known['version'])[0]), game)
        if news:
            lines += ['## New in the game since %s' % known['version'], '']
            lines += ['- %s: %s' % (k, ', '.join(v[:40]) + (' and %d more' % (len(v) - 40) if len(v) > 40 else '')) for k, v in news.items()] + ['']
    total = sum(len(v) for v in new.values())
    lines += report('All differences' if a.all else 'New differences', new) if new else ['Nothing new: %d differences, all looked at before.' % sum(len(v) for v in found.values()), '']
    if gone:
        lines += report('No longer different', gone)
    text = '\n'.join(lines)
    print(text)
    if a.report:
        with open(a.report, 'w', encoding='utf-8', newline='\n') as f:
            f.write(text)
    if a.accept:
        known['version'] = version
        known.setdefault('_about', 'Differences between Pantheon\'s tables and the game\'s files that a person has looked at: [Pantheon\'s, the game\'s]. '
                                   'Written by tools/data/check_game_data.py --accept.')
        known['differences'] = dict(known['differences'], **found) if a.table else found
        with open(KNOWN, 'w', encoding='utf-8', newline='\n') as f:
            json.dump({k: known[k] for k in ('_about', 'version', 'differences')}, f, ensure_ascii=False, indent=1)
            f.write('\n')
        print('Kept as looked at: tools/data/game-data-known.json')
        return 0
    return 1 if total and not a.all else 0


if __name__ == '__main__':
    sys.exit(main())
