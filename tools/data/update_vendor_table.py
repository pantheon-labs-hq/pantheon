#!/usr/bin/env python3
"""Developer tool: makes app/data/wiki/vendors.json, the "where is it sold, for what, at which rank" table.

It is made from Pantheon's own shop table (app/data/wiki/shops.json, which tools/Build-ShopTable.ps1 reads from the
wiki's syndicate and vendor pages and links to game ids): only wares that are linked to a game id, and only what a goal
needs (who sells it, the price, the currency, the rank, whether it is always sold). Run it after every new shops.json:
until 2026-12-27 it was made from another tool's file, and it fell a month behind (Aspirant Zorba's wares, Follie's
blueprints among them, were in the shop but not in the goals).

    python3 -I tools/data/update_vendor_table.py            write vendors.json and its entry in sources.json
    python3 -I tools/data/update_vendor_table.py --check    write nothing; exit code 1 when vendors.json is out of date
    python3 -I tools/data/update_vendor_table.py FILE       from another file of the same form

Nothing is fetched. Content: WARFRAME Wiki, CC BY-NC-SA 3.0 (the same licence as the other tables here).
"""
import hashlib
import io
import json
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'app', 'data', 'wiki', 'vendors.json')
SOURCES = os.path.join(ROOT, 'app', 'data', 'wiki', 'sources.json')
DEFAULT_IN = os.path.join(ROOT, 'app', 'data', 'wiki', 'shops.json')
ROTATIONS = {'permanent': '', 'baro': 'baro', 'event': 'event', 'unknown': 'rotating', 'acrithis': 'rotating', 'steelpath': 'rotating'}


# (2026-12-19) The two currencies every reader asks about by name are written one way, lowercase, whatever the shop
# page wrote ("Standing" at Bird 3, "Credits" at Roathe): goals.js and purchases.js compare 'standing' and 'credits'.
# Every other currency keeps the page's name (Orokin Ducats, Vosfor).
# (normalise) The rule is the shared vocabulary's: a currency marked spelledAsCode in app/data/vocab.json is written as
# its code, matched by its code, name or an alias with case and spaces ignored; every other keeps the page's name.
with open(os.path.join(ROOT, 'app', 'data', 'vocab.json'), encoding='utf-8') as _vf:
    _VOCAB_CURRENCY = json.load(_vf)['currency']


def _fold(text):
    return ''.join(ch for ch in str(text).lower() if ch.isalnum())


CANONICAL_CURRENCIES = {}
for _c in _VOCAB_CURRENCY:
    if _c.get('spelledAsCode'):
        for _w in [_c['code'], _c['name']] + list(_c.get('aliases') or []):
            CANONICAL_CURRENCIES.setdefault(_fold(_w), _c['code'])


def canonical_currency(name):
    text = str(name or '').strip()
    return CANONICAL_CURRENCIES.get(_fold(text), text) if text else text


def plain(item_id):
    return str(item_id or '').replace('/Lotus/StoreItems/', '/Lotus/').replace('/Lotus/Types/StoreItems/', '/Lotus/Types/')


def convert(details):
    shops, wares, skipped = {}, [], 0
    for tag, shop in details.items():
        if not isinstance(shop, dict) or not isinstance(shop.get('wares'), list):
            continue
        shops[tag] = {'name': str(shop.get('name') or tag)}
        for w in shop['wares']:
            listed = w.get('types') if isinstance(w.get('types'), list) else []
            ids = [i for i in listed if isinstance(i, str) and i.startswith('/Lotus/')]
            product = w.get('product') if isinstance(w.get('product'), str) and w['product'].startswith('/Lotus/') else None
            cost = w.get('cost')
            if not ids and not product:
                skipped += 1
                continue
            row = {'s': tag, 'n': str(w.get('name') or ''), 'ids': ids}
            if product:
                row['p'] = product
            if isinstance(cost, (int, float)) and not isinstance(cost, bool):
                row['c'] = cost
            if w.get('currency'):
                row['u'] = canonical_currency(w['currency'])
            if isinstance(w.get('rank'), int) and w['rank'] > 0:
                row['r'] = w['rank']
                if w.get('rankTitle'):
                    row['t'] = str(w['rankTitle'])
            if w.get('vendor'):
                row['v'] = str(w['vendor'])
            rot = ROTATIONS.get(str(w.get('rotation')), 'rotating' if w.get('rotation') else '')
            if rot:
                row['o'] = rot
            if isinstance(w.get('extra'), str) and w['extra'].strip():
                row['x'] = w['extra'].strip()[:160]
            # A set (armour set, bundle): the ware is every one of its ids together, not any one of them.
            if w.get('allTypes') and len(ids) > 1:
                row['a'] = 1
            if isinstance(w.get('mr'), int) and w['mr'] > 0:
                row['m'] = w['mr']
            wares.append(row)
    return shops, wares, skipped


def main():
    args = [x for x in sys.argv[1:] if x != '--check']
    src = args[0] if args else DEFAULT_IN
    if not os.path.isfile(src):
        print('Input not found: ' + src)
        return 2
    raw = io.open(src, 'rb').read()
    details = json.loads(raw.decode('utf-8-sig'))
    shops, wares, skipped = convert(details.get('shops') if isinstance(details.get('shops'), dict) else details)
    if len(wares) < 500:
        print('Only %d linked wares: refusing to replace the table (the input looks wrong).' % len(wares))
        return 3
    if '--check' in sys.argv:
        kept = json.loads(io.open(OUT, encoding='utf-8').read())['data']
        if kept == {'shops': shops, 'wares': wares}:
            print('vendors.json agrees with the shop table: %d wares' % len(wares))
            return 0
        print('vendors.json is out of date: run tools/data/update_vendor_table.py')
        return 1
    now = int(details.get('readAt') or time.time() * 1000)
    table = {
        '_licence': 'WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Shop and vendor pages, taken from the shop table shops.json; see sources.json.',
        '_source': str(details.get('_source') or ''),
        '_keys': 's shop, n name, ids game ids, a 1 = a set of all its ids, p what a blueprint builds, c cost, u currency, r rank needed, t rank title, v vendor, o baro / event / rotating (absent = always sold), x note, m mastery rank',
        'readAt': now,
        'data': {'shops': shops, 'wares': wares},
    }
    with io.open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(table, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    # The entry in sources.json (replaced on each run).
    sources = json.loads(io.open(SOURCES, encoding='utf-8-sig').read())
    entry = {'table': 'vendors', 'module': 'Syndicate and vendor shop pages (via shops.json)',
             'url': 'https://wiki.warframe.com/w/Syndicates', 'readAt': now, 'sha256': hashlib.sha256(raw).hexdigest(), 'entries': len(wares)}
    sources['sources'] = [s for s in sources.get('sources', []) if s.get('table') != 'vendors'] + [entry]
    with io.open(SOURCES, 'w', encoding='utf-8', newline='\r\n') as f:
        json.dump(sources, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('%d shops, %d linked wares written (%d without a game id left out), %d bytes' % (len(shops), len(wares), skipped, os.path.getsize(OUT)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
