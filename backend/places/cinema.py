"""Today's (and, when published, tomorrow's) movie showtimes in Bali cinemas, from 21cineplex.com.

Cinema XXI (with its Premiere and IMAX halls) runs most cinemas in Bali. Its theater pages are plain
HTML: name and address in the meta tags, the map position in an embedded Google Maps link, and each
showtime as a booking string "THEATERCODE|MOVIECODE|?|PRICE|DD-MM-YYYY|HH:MM|".

The result is kept in memory for CACHE_SECONDS so the site is asked at most a few times an hour.
"""
import html
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen

CITY_URL = 'https://21cineplex.com/theaters/daftar-bioskop-21-di-denpasar,56.htm'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
CACHE_SECONDS = 30 * 60
WITA = timezone(timedelta(hours=8))  # Bali time

# Pages without a map link: positions of the malls (OpenStreetMap)
KNOWN_POSITIONS = {
    'beachwalk': (-8.716588, 115.169001),
    'galeria': (-8.7247, 115.1873),
    'icon 21 denpasar': (-8.66986, 115.21432),  # Level 21 Mall
    'icon bali sanur': (-8.68678, 115.26384),
    'living world denpasar': (-8.63438, 115.23210),
    'park 23': (-8.737148, 115.175666),
    'tsm': (-8.70196, 115.18318),  # Trans Studio Mall Bali
}

_cache = {'at': 0.0, 'data': None}
_lock = threading.Lock()


def _get(url):
    with urlopen(Request(url, headers={'User-Agent': UA, 'Accept-Language': 'en'}), timeout=20) as r:
        return r.read().decode('utf-8', 'ignore')


def _hall(name):
    n = name.upper()
    return 'IMAX' if 'IMAX' in n else 'Premiere' if 'PREMIERE' in n else 'XXI'


def _place_key(name):
    """'ICON BALI SANUR IMAX (LASER)' -> 'icon bali sanur' (one map marker per mall)."""
    n = re.sub(r'\s+(XXI|PREMIERE|IMAX.*)$', '', name.strip(), flags=re.I)
    return n.lower().strip()


def _film_key(title):
    """Same film in different formats: 'X (IMAX 2D)' -> 'X'."""
    return re.sub(r'\s*\((IMAX|2D|3D|4DX|DOLBY|ATMOS|SCREENX)[^)]*\)\s*$', '', title, flags=re.I).strip()


def _theater_links():
    page = _get(CITY_URL)
    links = re.findall(r'href="(https://21cineplex\.com/(?:imax/)?theater/[^"]+\.htm)"[^>]*>\s*([^<]+?)\s*<', page)
    seen = {}
    for url, name in links:
        seen.setdefault(url, html.unescape(name).strip())
    return list(seen.items())


def _parse_theater(url, name):
    s = _get(url)
    title = re.search(r'<meta property="og:title" content="([^"]+)"', s)
    name = html.unescape(title.group(1)).replace(' - CINEMA 21', '').strip() if title else name
    addr = re.search(r'<meta name="description" content="([^"]*)"', s)
    address = re.sub(r'\s*\n\s*', ', ', html.unescape(addr.group(1)).strip()) if addr else ''
    address = re.sub(r'(\s*,\s*)+', ', ', address).strip(' ,')  # 'Sanur,, Denpasar' -> 'Sanur, Denpasar'
    ll = re.search(r'll=(-?\d+\.\d+),(-?\d+\.\d+)', s)

    movies = {}
    for block in s.split('<div class="list-movie">')[1:]:
        code = re.search(r'<img src="([^"]+)" alt="([^"]+)"', block)
        t = re.search(r'<h3>([^<]+)</h3>', block)
        if not code or not t:
            continue
        dur = re.search(r'(\d+)\s*Minutes', block)
        age = re.search(r'icons/labels/[^"]+" alt="([^"]+)"', block)
        movies[code.group(2)] = {
            'code': code.group(2), 'title': html.unescape(t.group(1)).strip(), 'poster': code.group(1),
            'minutes': int(dur.group(1)) if dur else None, 'age': age.group(1).title() if age else '',
        }

    shows = []
    for b in set(re.findall(r'booking=([^"]+)"', s)):
        parts = b.split('|')
        if len(parts) < 6 or parts[1] not in movies:
            continue
        theater, movie, _, price, date, hhmm = parts[:6]
        d, m, y = date.split('-')
        shows.append({'theater': theater, 'movie': movie, 'price': int(price) if price.isdigit() else None,
                      'date': f'{y}-{m}-{d}', 'time': hhmm})
    return {'url': url, 'name': name, 'address': address,
            'pos': (float(ll.group(1)), float(ll.group(2))) if ll else None, 'movies': movies, 'shows': shows}


def _hall_of_code(code, page_name):
    if code.startswith('DPRIX'):
        return 'IMAX'
    if code.startswith('DPRPR'):
        return 'Premiere'
    return _hall(page_name)


def fetch_schedule():
    links = _theater_links()
    with ThreadPoolExecutor(max_workers=6) as pool:
        pages = list(pool.map(lambda a: _try(_parse_theater, *a), links))
    pages = [p for p in pages if p]
    if not pages:
        raise RuntimeError('no theater page could be read')

    cinemas = {}
    films = {}
    seen = set()
    for p in pages:
        key = _place_key(p['name'])
        c = cinemas.setdefault(key, {
            'id': re.sub(r'[^a-z0-9]+', '-', key).strip('-'),
            'name': ' '.join(w.capitalize() if not w.isupper() or len(w) > 3 else w for w in key.upper().split()) ,
            'address': p['address'], 'lat': None, 'lng': None, 'halls': set(), 'url': p['url'],
        })
        if p['pos'] and c['lat'] is None:
            c['lat'], c['lng'] = p['pos']
        if _hall(p['name']) == 'XXI':
            c['url'], c['address'] = p['url'], p['address'] or c['address']
        for sh in p['shows']:
            sig = (sh['theater'], sh['movie'], sh['date'], sh['time'])
            if sig in seen:
                continue
            seen.add(sig)
            mv = p['movies'][sh['movie']]
            fk = _film_key(mv['title'])
            f = films.setdefault(fk.lower(), {
                'id': re.sub(r'[^a-z0-9]+', '-', fk.lower()).strip('-'), 'title': fk, 'poster': mv['poster'],
                'minutes': mv['minutes'], 'age': mv['age'], 'shows': [],
            })
            hall = _hall_of_code(sh['theater'], p['name'])
            c['halls'].add(hall)
            f['shows'].append({'cinema': c['id'], 'hall': hall, 'date': sh['date'], 'time': sh['time'],
                               'price': sh['price'], 'format': mv['title'][len(fk):].strip(' ()') or None})

    out_cinemas = []
    for key, c in cinemas.items():
        if c['lat'] is None and key in KNOWN_POSITIONS:
            c['lat'], c['lng'] = KNOWN_POSITIONS[key]
        if c['lat'] is None:
            continue
        c['halls'] = sorted(c['halls'], key=['XXI', 'Premiere', 'IMAX'].index)
        out_cinemas.append(c)
    for f in films.values():
        f['shows'].sort(key=lambda x: (x['date'], x['time']))
    movies = sorted(films.values(), key=lambda f: -len(f['shows']))  # most screenings first = what's hot
    dates = sorted({s['date'] for f in movies for s in f['shows']})
    return {
        'source': '21cineplex.com (Cinema XXI · Premiere · IMAX)',
        'updated': datetime.now(WITA).isoformat(timespec='minutes'),
        'today': datetime.now(WITA).date().isoformat(),
        'dates': dates, 'cinemas': out_cinemas, 'movies': movies,
    }


def _try(fn, *a):
    try:
        return fn(*a)
    except Exception:  # one unreachable page must not hide the others
        return None


def get_schedule(force=False):
    with _lock:
        fresh = _cache['data'] and time.time() - _cache['at'] < CACHE_SECONDS
        today = datetime.now(WITA).date().isoformat()
        if fresh and not force and _cache['data']['today'] == today:
            return _cache['data']
        try:
            data = fetch_schedule()
        except Exception:
            if _cache['data']:
                return _cache['data']  # serve the last good copy
            raise
        _cache.update(at=time.time(), data=data)
        return data
