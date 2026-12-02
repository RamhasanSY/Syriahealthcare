#!/usr/bin/env python3
"""Collect SyriaHC's directories (syriahc.com): OpenStreetMap places and the booking platform's approved doctors and facilities.

News and jobs for syriahealthcare.com are collected in their own repository, RamhasanSY/syriahealthcare-news."""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime, format_datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode, urljoin, quote
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / 'sources.json'
DATA = ROOT / 'data'
VERSION = 2
USER_AGENT = 'SyriaHealthcareBot/2.0 (+https://syriahealthcare.com)'
MAX_NEWS_DAYS = 45
CACHE_HOURS = 72
SYRIA = re.compile(r'\b(?:syria|syrian|damascus|aleppo|idlib|homs|hama|daraa|dar.a|raqqa|hasakah|azaz|deir\s+(?:ez[ -]?zor|ezzor|alzoor|azzur))\b|سوري[اة]|دمشق|حلب|إدلب|ادلب|حمص|حماة|درعا|الرقة|دير الزور|أعزاز', re.I)
HEALTH = re.compile(r'\b(?:health(?:care)?|medical|medicine|hospital|clinic|cardiac|cardiology|surgery|surgeries|surgical|nurs\w*|doctor|physician|patient|cancer|cholera|vaccin\w*|dialysis|nutrition|malnutrition|physiotherapy|midwi\w*|pharmac\w*|paediatri\w*|pediatri\w*|premature|disease|ambulance|outbreak|measles|polio|mental health|ureter|sight|blindness)\b|صح[ية]|طب[يية]|مشفى|مشاف|مستشف|تمريض|ممرض|صيدل|لقاح|تغذي|سرطان|أطفال|اطفال', re.I)


def now():
    return datetime.now(timezone.utc)


def parse_date(raw):
    if isinstance(raw, datetime):
        return raw.replace(tzinfo=raw.tzinfo or timezone.utc).astimezone(timezone.utc)
    if not isinstance(raw, str) or not raw.strip():
        return None
    raw = raw.strip()
    try:
        d = datetime.fromisoformat(raw.replace('Z', '+00:00'))
    except ValueError:
        try:
            d = parsedate_to_datetime(raw)
        except (ValueError, TypeError, OverflowError):
            d = None
            for fmt in ('%B %d, %Y', '%b %d, %Y', '%d %b %Y', '%d %B %Y'):
                try:
                    d = datetime.strptime(raw, fmt)
                    break
                except ValueError:
                    pass
            if d is None:
                return None
    return d.replace(tzinfo=d.tzinfo or timezone.utc).astimezone(timezone.utc)


def canonical_url(raw):
    try:
        p = urlsplit(raw.strip())
        if p.scheme not in ('https', 'http') or not p.hostname or p.username or p.password:
            return ''
        query = [(k, v) for k, v in parse_qsl(p.query) if not k.lower().startswith('utm_') and k.lower() not in ('fbclid', 'gclid')]
        return urlunsplit((p.scheme, p.netloc.lower(), p.path.rstrip('/'), urlencode(sorted(query)), ''))
    except (ValueError, AttributeError):
        return ''


MAX_UNPACKED = 4_000_000


# A compressed answer is unpacked to at most 4 MB: a small "gzip bomb" from a broken or hostile source cannot fill the memory.
def gunzip_limited(content, limit=MAX_UNPACKED):
    inflater = zlib.decompressobj(31)
    data = inflater.decompress(content, limit + 1)
    if len(data) > limit or inflater.unconsumed_tail:
        raise ValueError('Source exceeded the maximum response size after unpacking')
    return data


def fetch(url, timeout=25, payload=None, attempts=3):
    headers = {'User-Agent': USER_AGENT, 'Accept': 'application/rss+xml, application/json, text/html, */*'}
    body = None
    if payload is not None:
        body = json.dumps(payload).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=body, headers=headers)
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as response:
                content = response.read(4_000_001)
                if len(content) > 4_000_000:
                    raise ValueError('Source exceeded the maximum response size')
                if not content:
                    raise ValueError(f'Empty response (HTTP {response.status})')
                return gunzip_limited(content) if content.startswith(b'\x1f\x8b') else content
        except (urllib.error.URLError, OSError, ValueError):
            if attempt == attempts - 1:
                raise
            time.sleep(attempt + 1)


class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.ignore = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.ignore += 1
        elif tag in ('p', 'div', 'li', 'br', 'h1', 'h2', 'h3'):
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.ignore = max(0, self.ignore - 1)
        self.parts.append(' ')

    def handle_data(self, data):
        if not self.ignore:
            self.parts.append(data)


def strip_html(raw):
    parser = TextOnly()
    parser.feed(raw or '')
    return re.sub(r'\s+', ' ', html.unescape(''.join(parser.parts))).strip()


def clean_body(raw):
    text = strip_html(raw)
    return re.split(r'\bThe post\b|\bRead Full Article\b', text, maxsplit=1)[0].strip()


OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
OVERPASS_QUERY = '''[out:json][timeout:180];
area["ISO3166-1"="SY"]["admin_level"="2"]->.sy;
rel(area.sy)["admin_level"="4"]["boundary"="administrative"];
map_to_area->.govs;
foreach.govs->.g(.g out tags; nwr(area.g)["amenity"="hospital"]; out tags;);'''
ARABIC = re.compile(r'[؀-ۿ]')
# Governorate names as on the booking platform (platform/src/catalog.js), by ISO 3166-2 code, so OpenStreetMap and
# platform entries share one governorate filter. Areas without a known code keep their OpenStreetMap name.
GOVERNORATES = {
    'SY-DI': ('Damascus', 'دمشق'), 'SY-RD': ('Rif Dimashq', 'ريف دمشق'), 'SY-HL': ('Aleppo', 'حلب'), 'SY-HI': ('Homs', 'حمص'),
    'SY-HM': ('Hama', 'حماة'), 'SY-LA': ('Latakia', 'اللاذقية'), 'SY-TA': ('Tartus', 'طرطوس'), 'SY-ID': ('Idlib', 'إدلب'),
    'SY-DR': ('Daraa', 'درعا'), 'SY-SU': ('As-Suwayda', 'السويداء'), 'SY-QU': ('Quneitra', 'القنيطرة'),
    'SY-DY': ('Deir ez-Zor', 'دير الزور'), 'SY-RA': ('Raqqa', 'الرقة'), 'SY-HA': ('Al-Hasakah', 'الحسكة')
}


def osm_governorate(tags):
    if tags.get('ISO3166-2') in GOVERNORATES:
        city, city_ar = GOVERNORATES[tags['ISO3166-2']]
        return {'city': city, 'city_ar': city_ar}
    return {'city': re.sub(r'\s+Governorate$', '', tags.get('name:en') or tags.get('name', '')),
            'city_ar': re.sub(r'^محافظة\s+', '', tags.get('name:ar') or tags.get('name', ''))}


def osm_names(tags):
    """English and Arabic name: name:en / name:ar, else the plain name in whichever script it is written."""
    name = (tags.get('name') or '').strip()
    name_en = (tags.get('name:en') or ('' if ARABIC.search(name) else name)).strip()
    name_ar = (tags.get('name:ar') or (name if ARABIC.search(name) else '')).strip()
    return name_en, name_ar


def osm_address(tags):
    street = ' '.join(x for x in (tags.get('addr:street'), tags.get('addr:housenumber')) if x)
    return ', '.join(dict.fromkeys(x for x in (street, tags.get('addr:suburb') or tags.get('addr:district'), tags.get('addr:city')) if x))


def osm_hospitals(elements):
    governorate, seen, result = {}, set(), []
    for e in elements:
        tags = e.get('tags', {})
        if e.get('type') == 'area':
            governorate = osm_governorate(tags)
            continue
        key = f"{e.get('type')}/{e.get('id')}"
        name_en, name_ar = osm_names(tags)
        same = (re.sub(r'\W+', '', (name_en or name_ar).casefold()), governorate.get('city'))
        if key in seen or same in seen or not (name_en or name_ar) or not governorate.get('city') or e.get('type') not in ('node', 'way', 'relation'):
            continue
        seen.update((key, same))
        record = {'name': name_en or name_ar, 'name_ar': name_ar or name_en, **governorate, 'address': osm_address(tags),
                  'phone': (tags.get('phone') or tags.get('contact:phone') or '').split(';')[0].strip(),
                  'emergency': tags.get('emergency') == 'yes', 'osm': True,
                  'source_url': f"https://www.openstreetmap.org/{key}"}
        result.append(record)
    result.sort(key=lambda h: (h['city'], h['name'].casefold()))
    return result


def update_hospitals():
    path = DATA / 'hospitals.json'
    old = read(path, {})
    manual = [h for h in old.get('items', []) if isinstance(h, dict) and not h.get('osm')]
    payload = json.loads(fetch(OVERPASS_URL + '?' + urlencode({'data': OVERPASS_QUERY}), timeout=200))
    hospitals = osm_hospitals(payload.get('elements', []))
    if len(hospitals) < 100:
        raise ValueError(f'OpenStreetMap returned only {len(hospitals)} hospitals')
    # Platform hospitals and the platform address are kept; they are refreshed by update_platform_facilities.
    write(path, {**old, 'updated': now().isoformat(timespec='seconds'), 'source': 'OpenStreetMap contributors (ODbL)',
                 'items': manual + hospitals})
    return len(hospitals)


# Pharmacies, dentists and blood banks from OpenStreetMap (ODbL), in one request for all three. Few of these places have
# a street address, so each keeps its map position (the centre of the building) for an exact Google Maps link.
# Exact tag matches only: they keep this request at about a minute, as Overpass is often busy.
OVERPASS_DIRECTORIES_QUERY = '''[out:json][timeout:240];
area["ISO3166-1"="SY"]["admin_level"="2"]->.sy;
rel(area.sy)["admin_level"="4"]["boundary"="administrative"];
map_to_area->.govs;
foreach.govs->.g(.g out tags; (
nwr(area.g)["amenity"="pharmacy"]; nwr(area.g)["healthcare"="pharmacy"];
nwr(area.g)["amenity"="dentist"]; nwr(area.g)["healthcare"="dentist"];
nwr(area.g)["healthcare"="blood_donation"]; nwr(area.g)["healthcare"="blood_bank"];
nwr(area.g)["amenity"="blood_donation"]; nwr(area.g)["amenity"="blood_bank"];
); out tags center;);'''
# A run that returns fewer entries than this keeps the previous file: OpenStreetMap had about 1,900 named pharmacies,
# 80 dentists and 4 blood banks in Syria in November 2026, so a much smaller result means Overpass answered only in part.
OSM_DIRECTORY_MINIMUM = {'pharmacies': 1000, 'dentists': 40, 'blood-banks': 1}
# Some blood banks are mapped as hospitals; they are taken from data/hospitals.json by their name.
BLOOD_BANK_NAME = re.compile(r'بنك\s*(?:ال)?دم|نقل\s*(?:ال)?دم|\bblood\b', re.I)
SAME_PLACE_DEGREES = 0.0015  # about 150 m: two entries with the same name this close are one place mapped twice


def osm_directory(tags):
    """Which directory an OpenStreetMap feature belongs to: pharmacies, dentists, blood-banks, or None."""
    kinds = (tags.get('amenity'), tags.get('healthcare'))
    if any(k in ('blood_donation', 'blood_bank') for k in kinds):
        return 'blood-banks'
    if 'pharmacy' in kinds:
        return 'pharmacies'
    if 'dentist' in kinds:
        return 'dentists'
    return None


def osm_position(e):
    point = e.get('center') or e
    try:
        lat, lon = float(point['lat']), float(point['lon'])
    except (KeyError, TypeError, ValueError):
        return None
    return (round(lat, 5), round(lon, 5)) if 32 <= lat <= 38 and 35 <= lon <= 43 else None  # inside Syria's bounding box


def same_place(a, b):
    """a and b are map positions (lat, lon) or, for features without one, address texts."""
    if isinstance(a, tuple) and isinstance(b, tuple):
        return abs(a[0] - b[0]) < SAME_PLACE_DEGREES and abs(a[1] - b[1]) < SAME_PLACE_DEGREES
    return a == b


def osm_directories(elements):
    """Named pharmacies, dentists and blood banks by governorate. Empty fields are left out to keep the files small."""
    governorate, seen, places = {}, set(), {}
    result = {name: [] for name in OSM_DIRECTORY_MINIMUM}
    for e in elements:
        tags = e.get('tags', {})
        if e.get('type') == 'area':
            governorate = osm_governorate(tags)
            continue
        directory, key = osm_directory(tags), f"{e.get('type')}/{e.get('id')}"
        name_en, name_ar = osm_names(tags)
        if not directory or key in seen or not (name_en or name_ar) or not governorate.get('city') or e.get('type') not in ('node', 'way', 'relation'):
            continue
        seen.add(key)
        position, address = osm_position(e), osm_address(tags)
        # The same English or Arabic name nearby (or, without a position, at the same address) is one place mapped twice.
        names = {re.sub(r'\W+', '', n.casefold()) for n in (name_en, name_ar)} - {''}
        where, others = position or address, places.setdefault((directory, governorate['city']), [])
        if any(names & other_names and same_place(where, other_where) for other_names, other_where in others):
            continue
        others.append((names, where))
        record = {'name': name_en or name_ar}
        if name_ar and name_ar != record['name']:
            record['name_ar'] = name_ar
        record.update(governorate)
        phone = (tags.get('phone') or tags.get('contact:phone') or tags.get('mobile') or tags.get('contact:mobile') or '').split(';')[0].strip()
        hours = (tags.get('opening_hours') or '').strip()[:100]
        for field, text in (('address', address), ('phone', phone), ('hours', hours)):
            if text:
                record[field] = text
        if position:
            record['lat'], record['lon'] = position
        record.update(osm=True, source_url=f'https://www.openstreetmap.org/{key}')
        result[directory].append(record)
    for rows in result.values():
        rows.sort(key=lambda r: (r['city'], r['name'].casefold()))
    return result


def blood_banks_from_hospitals(hospitals, known):
    """OpenStreetMap hospitals named as blood banks ("بنك الدم", "Central Blood Bank"), except those already in known."""
    result = []
    for h in hospitals:
        if not isinstance(h, dict) or not h.get('osm') or h.get('source_url') in known or not h.get('name') or not h.get('city'):
            continue
        if not BLOOD_BANK_NAME.search(f"{h['name']} {h.get('name_ar', '')}"):
            continue
        record = {k: h[k] for k in ('name', 'name_ar', 'city', 'city_ar', 'address', 'phone') if h.get(k)}
        if record.get('name_ar') == record['name']:
            del record['name_ar']
        result.append({**record, 'osm': True, 'source_url': h['source_url']})
    return result


def update_osm_directories():
    """Refresh pharmacies.json, dentists.json and blood-banks.json; hand-added and platform entries stay in front.
    Returns the accepted count per file and the files that were left unchanged because the result was too small.
    Runs after update_hospitals. One attempt only: if Overpass is busy, the next run (twelve hours later) tries again,
    and the collection stays well inside the workflow's time limit."""
    payload = json.loads(fetch(OVERPASS_URL + '?' + urlencode({'data': OVERPASS_DIRECTORIES_QUERY}), timeout=260, attempts=1))
    if 'error' in str(payload.get('remark', '')).lower():
        raise ValueError('Overpass stopped early: ' + str(payload['remark'])[:200])
    found, counts, refused = osm_directories(payload.get('elements', [])), {}, []
    blood = found['blood-banks']
    blood += blood_banks_from_hospitals(read(DATA / 'hospitals.json', {}).get('items', []), {b['source_url'] for b in blood})
    blood.sort(key=lambda r: (r['city'], r['name'].casefold()))
    for name, minimum in OSM_DIRECTORY_MINIMUM.items():
        rows = found[name]
        if len(rows) < minimum:
            refused.append(f'OpenStreetMap returned only {len(rows)} {name}; the previous list was kept')
            continue
        path = DATA / f'{name}.json'
        old = read(path, {})
        kept = [x for x in old.get('items', []) if isinstance(x, dict) and not x.get('osm')]
        write(path, {**old, 'updated': now().isoformat(timespec='seconds'), 'source': 'OpenStreetMap contributors (ODbL)',
                     'items': kept + rows})
        counts[name] = len(rows)
    return counts, refused


# Approved doctors from the booking platform (app.syriahc.com), with a link to book each one.
# Runs only when PLATFORM_URL is set, so the website never links to a platform that is not online yet.
def platform_doctors(platform_url, catalog, doctors):
    base = platform_url.rstrip('/')
    specialties, governorates = catalog.get('specialties', {}), catalog.get('governorates', {})
    result = []
    for d in doctors:
        doctor_id = str(d.get('id', ''))
        if not re.fullmatch(r'[0-9a-f-]{36}', doctor_id) or not d.get('name') or d.get('specialty') not in specialties or d.get('governorate') not in governorates:
            continue
        specialty, governorate = specialties[d['specialty']], governorates[d['governorate']]
        record = {'name': d['name'], 'specialty': specialty[0], 'specialty_ar': specialty[1], 'city': governorate[0], 'city_ar': governorate[1],
                  'address': ', '.join(x for x in (d.get('clinic_name'), d.get('clinic_address'), d.get('area')) if x),
                  'phone': d.get('clinic_phone') or '', 'booking_url': f'{base}/book?doctor={doctor_id}', 'platform': True}
        if d.get('bio'):
            record['hours'] = d['bio'][:300]  # shown as a short line under the doctor's name
        result.append(record)
    result.sort(key=lambda r: (r['city'], r['name'].casefold()))
    return result


def platform_base_url():
    platform_url = os.environ.get('PLATFORM_URL', '').strip().rstrip('/')
    if platform_url and urlsplit(platform_url).scheme != 'https' and urlsplit(platform_url).hostname != '127.0.0.1':
        raise ValueError('PLATFORM_URL must use https')
    return platform_url


def replace_platform_entries(name, platform_url, rows):
    """Platform entries in data/<name>.json are replaced; hand-added and OpenStreetMap entries are kept after them."""
    path = DATA / f'{name}.json'
    old = read(path, {})
    kept = [x for x in old.get('items', []) if isinstance(x, dict) and not x.get('platform')]
    write(path, {**old, 'platform_url': platform_url, 'items': rows + kept})


def update_platform_doctors():
    platform_url = platform_base_url()
    if not platform_url:
        return None
    catalog = json.loads(fetch(platform_url + '/api/catalog'))
    payload = json.loads(fetch(platform_url + '/api/doctors'))
    if not isinstance(payload.get('doctors'), list):
        raise ValueError('Platform doctor list has changed')
    path = DATA / 'doctors.json'
    manual = [d for d in read(path, {}).get('items', []) if isinstance(d, dict) and not d.get('platform')]
    doctors = platform_doctors(platform_url, catalog, payload['doctors'])
    write(path, {'updated': now().isoformat(timespec='seconds'), 'platform_url': platform_url, 'items': manual + doctors})
    # Dentists stay on the Doctors page and are also listed on the Dentists page, next to those mapped in OpenStreetMap.
    dentists = platform_doctors(platform_url, catalog, [d for d in payload['doctors'] if d.get('specialty') == 'dentistry'])
    replace_platform_entries('dentists', platform_url, dentists)
    return len(doctors), len(dentists)


# Approved facilities from the platform, each marked as verified, on the page for their kind. Only public fields are copied.
FACILITY_PAGES = {'lab': 'labs', 'imaging': 'labs', 'hospital': 'hospitals', 'clinic': 'hospitals',
                  'pharmacy': 'pharmacies', 'blood_bank': 'blood-banks'}


def platform_facilities(catalog, facilities, platform_url=''):
    kinds, governorates, services = catalog.get('facilityKinds', {}), catalog.get('governorates', {}), catalog.get('facilityServices', {})
    pages = {name: [] for name in dict.fromkeys(FACILITY_PAGES.values())}
    for f in facilities:
        kind = f.get('kind')
        if (not re.fullmatch(r'[0-9a-f-]{36}', str(f.get('id', ''))) or kind not in kinds or kind not in FACILITY_PAGES
                or f.get('governorate') not in governorates or not f.get('facility_name')):
            continue
        governorate, offered = governorates[f['governorate']], [services.get(kind, {}).get(s) for s in f.get('services') or []]
        offered = [s for s in offered if s]
        record = {'name': f['facility_name'], 'city': governorate[0], 'city_ar': governorate[1],
                  'address': ', '.join(x for x in (f.get('address'), f.get('area')) if x), 'phone': f.get('phone') or '',
                  'type': kinds[kind][0], 'type_ar': kinds[kind][1], 'platform': True}
        if f.get('opening_hours'):
            record['hours'] = f['opening_hours'][:200]
        page = FACILITY_PAGES[kind]
        if page == 'labs':
            record.update(tests=[s[0] for s in offered], tests_ar=[s[1] for s in offered])
            # The lab's own page on the platform: price list and/or a request for sample collection at home.
            prices, home = int(f.get('tests_count') or 0) > 0, 'home_collection' in (f.get('services') or [])
            if platform_url and (prices or home):
                record.update(lab_url=f"{platform_url.rstrip('/')}/lab?id={f['id']}", prices=prices, home_collection=home)
        else:
            if page == 'hospitals':
                record['emergency'] = f.get('emergency') is True
            record.update(services=[s[0] for s in offered], services_ar=[s[1] for s in offered])
        pages[page].append(record)
    for rows in pages.values():
        rows.sort(key=lambda r: (r['city'], r['name'].casefold()))
    return pages


def update_platform_facilities():
    platform_url = platform_base_url()
    if not platform_url:
        return None
    catalog = json.loads(fetch(platform_url + '/api/catalog'))
    payload = json.loads(fetch(platform_url + '/api/facilities'))
    if not isinstance(payload.get('facilities'), list):
        raise ValueError('Platform facility list has changed')
    pages = platform_facilities(catalog, payload['facilities'], platform_url)
    for name, rows in pages.items():
        replace_platform_entries(name, platform_url, rows)
    return {name: len(rows) for name, rows in pages.items()}


def read(path, default):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8-sig'))
    except (FileNotFoundError, ValueError):
        return default


def write(path, payload):
    path = Path(path)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(temporary, path)


def main():
    """Directories for syriahc.com. A failing source keeps its previous list; nothing here blocks the others."""
    failed = False
    try:
        print(f'openstreetmap-hospitals: ok, {update_hospitals()} accepted', flush=True)
    except Exception as error:
        failed = True
        print(f'::warning::openstreetmap-hospitals: {error}', flush=True)
    try:
        counts, refused = update_osm_directories()
        print('openstreetmap-directories: ok, ' + (', '.join(f'{n} {name}' for name, n in counts.items()) or 'nothing accepted'), flush=True)
        for problem in refused:
            print(f'::warning::openstreetmap-directories: {problem}', flush=True)
    except Exception as error:
        failed = True
        print(f'::warning::openstreetmap-directories: {error}', flush=True)
    try:
        counts = update_platform_doctors()
        print('platform-doctors: ' + ('not configured (PLATFORM_URL is empty)' if counts is None else f'ok, {counts[0]} accepted, {counts[1]} of them dentists'), flush=True)
    except Exception as error:  # Keep the previous doctor list when the platform is unreachable.
        failed = True
        print(f'::warning::platform-doctors: {error}', flush=True)
    try:
        counts = update_platform_facilities()
        print('platform-facilities: ' + ('not configured (PLATFORM_URL is empty)' if counts is None else 'ok, ' + ', '.join(f'{n} for {name}' for name, n in counts.items())), flush=True)
    except Exception as error:  # Keep the previous lists when the platform is unreachable.
        failed = True
        print(f'::warning::platform-facilities: {error}', flush=True)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
