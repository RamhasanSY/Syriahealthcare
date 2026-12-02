import gzip
import io
import json
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from scripts import update as u


class CollectorTests(unittest.TestCase):
    def news(self, **fields):
        return {'title': 'New cardiac services in Syria', 'url': 'https://example.org/clinic', 'published': u.now().isoformat(), 'raw_summary': 'Hospital teams in Damascus provide cardiac care.', **fields}

    def job(self, **fields):
        return {'title': 'Nurse', 'url': 'https://example.org/job', 'published': u.now().isoformat(), 'deadline': (u.now() + timedelta(days=2)).date().isoformat(), 'location': 'Syria / Aleppo', **fields}

    def verified(self, item, kind='news'):
        return {**item, 'verification_version': 2, 'source_id': 'example', 'verified_at': u.now().isoformat()}

    def test_platform_doctors_keep_public_fields_and_link_to_booking(self):
        catalog = {'specialties': {'cardiology': ['Cardiology', 'أمراض القلب']}, 'governorates': {'aleppo': ['Aleppo', 'حلب']}}
        doctor = {'id': '0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'name': 'Dr. Omar Khalil', 'specialty': 'cardiology', 'governorate': 'aleppo',
                  'area': 'Al Furqan', 'clinic_name': 'Heart Clinic', 'clinic_address': 'Street 4', 'clinic_phone': '+963210000002',
                  'bio': 'Adult cardiology.', 'email': 'private@example.org'}
        rows = u.platform_doctors('https://app.syriahc.com/', catalog, [doctor, {**doctor, 'specialty': 'unknown'}, {**doctor, 'id': '../evil'}])
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row['specialty'], row['specialty_ar'], row['city_ar']), ('Cardiology', 'أمراض القلب', 'حلب'))
        self.assertEqual(row['booking_url'], 'https://app.syriahc.com/book?doctor=0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d')
        self.assertEqual(row['address'], 'Heart Clinic, Street 4, Al Furqan')
        self.assertNotIn('email', row)
        self.assertTrue(row['platform'])

    def test_platform_facilities_split_into_labs_and_hospitals(self):
        catalog = {'governorates': {'aleppo': ['Aleppo', 'حلب']},
                   'facilityKinds': {'lab': ['Medical laboratory', 'مخبر تحاليل طبية'], 'hospital': ['Hospital', 'مشفى']},
                   'facilityServices': {'lab': {'hormones': ['Hormones', 'هرمونات']}, 'hospital': {'surgery': ['Surgery', 'جراحة']}}}
        lab = {'id': '0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'lab', 'facility_name': 'Al Shifa Lab', 'governorate': 'aleppo',
               'area': 'Al Furqan', 'address': 'Street 9', 'phone': '+963210000010', 'services': ['hormones', 'unknown'],
               'opening_hours': 'Sat–Thu 08:00–20:00', 'licence_number': 'LAB-1', 'email': 'private@example.org'}
        hospital = {**lab, 'id': '1b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'hospital', 'facility_name': 'Al Amal Hospital',
                    'services': ['surgery'], 'emergency': True}
        pages = u.platform_facilities(catalog, [lab, hospital, {**lab, 'kind': 'pharmacy'}, {**lab, 'id': '../x'}, {**lab, 'facility_name': ''}])
        labs, hospitals = pages['labs'], pages['hospitals']
        self.assertEqual((len(labs), len(hospitals), pages['pharmacies']), (1, 1, []), 'pharmacy is not in this catalog')
        self.assertEqual((labs[0]['tests'], labs[0]['tests_ar'], labs[0]['type']), (['Hormones'], ['هرمونات'], 'Medical laboratory'))
        self.assertEqual((labs[0]['address'], labs[0]['city_ar'], labs[0]['hours']), ('Street 9, Al Furqan', 'حلب', 'Sat–Thu 08:00–20:00'))
        self.assertTrue(labs[0]['platform'] and hospitals[0]['emergency'])
        self.assertEqual(hospitals[0]['services_ar'], ['جراحة'])
        for secret in ('email', 'licence_number', 'id'):
            self.assertNotIn(secret, labs[0])
        self.assertNotIn('lab_url', labs[0], 'no link without a price list or home collection')

    def test_gzip_bomb_is_refused_and_normal_gzip_unpacks(self):
        import gzip as gz
        self.assertEqual(u.gunzip_limited(gz.compress(b'hello')), b'hello')
        bomb = gz.compress(bytes(u.MAX_UNPACKED + 10))
        self.assertLess(len(bomb), 10_000)
        with self.assertRaises(ValueError):
            u.gunzip_limited(bomb)

    def test_platform_labs_link_to_their_price_list_and_home_collection(self):
        catalog = {'governorates': {'aleppo': ['Aleppo', 'حلب']}, 'facilityKinds': {'lab': ['Medical laboratory', 'مخبر تحاليل طبية']},
                   'facilityServices': {'lab': {'home_collection': ['Home sample collection', 'سحب العينات من المنزل']}}}
        lab = {'id': '0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'lab', 'facility_name': 'Al Shifa Lab', 'governorate': 'aleppo',
               'address': 'Street 9', 'services': ['home_collection'], 'tests_count': 12}
        row = u.platform_facilities(catalog, [lab], 'https://app.syriahc.com/')['labs'][0]
        self.assertEqual(row['lab_url'], 'https://app.syriahc.com/lab?id=0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d')
        self.assertTrue(row['prices'] and row['home_collection'])
        only_prices = u.platform_facilities(catalog, [{**lab, 'services': []}], 'https://app.syriahc.com')['labs'][0]
        self.assertEqual((only_prices['prices'], only_prices['home_collection']), (True, False))
        self.assertNotIn('lab_url', u.platform_facilities(catalog, [{**lab, 'services': [], 'tests_count': 0}], 'https://app.syriahc.com')['labs'][0])

    def test_platform_facilities_replace_only_platform_entries(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(u, 'DATA', Path(folder)), \
                patch.dict(u.os.environ, {'PLATFORM_URL': 'https://app.example.org'}):
            osm = {'name': 'Mouasat Hospital', 'city': 'Damascus', 'osm': True}
            u.write(Path(folder) / 'hospitals.json', {'updated': 'x', 'source': 'OSM', 'items': [{'name': 'Old platform', 'city': 'Aleppo', 'platform': True}, osm]})
            catalog = {'governorates': {'aleppo': ['Aleppo', 'حلب']}, 'facilityKinds': {'hospital': ['Hospital', 'مشفى']}, 'facilityServices': {}}
            facility = {'id': '1b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'hospital', 'facility_name': 'Al Amal Hospital', 'governorate': 'aleppo'}
            replies = {'https://app.example.org/api/catalog': catalog, 'https://app.example.org/api/facilities': {'facilities': [facility]}}
            with patch.object(u, 'fetch', side_effect=lambda url, **_: json.dumps(replies[url])):
                self.assertEqual(u.update_platform_facilities(), {'labs': 0, 'hospitals': 1, 'pharmacies': 0, 'blood-banks': 0})
            saved = u.read(Path(folder) / 'hospitals.json', {})
            self.assertEqual([h['name'] for h in saved['items']], ['Al Amal Hospital', 'Mouasat Hospital'])
            self.assertEqual((saved['source'], saved['platform_url']), ('OSM', 'https://app.example.org'))
            self.assertEqual(u.read(Path(folder) / 'labs.json', {})['items'], [])

    def test_platform_pharmacies_and_blood_banks_get_their_own_pages(self):
        catalog = {'governorates': {'homs': ['Homs', 'حمص']},
                   'facilityKinds': {'pharmacy': ['Pharmacy', 'صيدلية'], 'blood_bank': ['Blood bank', 'بنك دم'], 'clinic': ['Clinic', 'مستوصف'],
                                     'veterinary': ['Veterinary clinic', 'عيادة بيطرية']},
                   'facilityServices': {'pharmacy': {'delivery': ['Home delivery', 'توصيل إلى المنزل']}, 'blood_bank': {'donation': ['Blood donation', 'التبرع بالدم']}}}
        base = {'governorate': 'homs', 'area': 'Al Waer', 'address': 'Street 1', 'phone': '+963310000001', 'emergency': True, 'licence_number': 'X-1'}
        rows = [{**base, 'id': '0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'pharmacy', 'facility_name': 'Al Shifa Pharmacy', 'services': ['delivery', 'donation']},
                {**base, 'id': '1b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'blood_bank', 'facility_name': 'Homs Blood Bank', 'services': ['donation']},
                {**base, 'id': '2b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'clinic', 'facility_name': 'Al Waer Clinic', 'services': []},
                {**base, 'id': '3b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'kind': 'veterinary', 'facility_name': 'Unknown kind', 'services': []}]
        pages = u.platform_facilities(catalog, rows)
        pharmacy, blood_bank = pages['pharmacies'][0], pages['blood-banks'][0]
        self.assertEqual([len(pages[name]) for name in ('labs', 'hospitals', 'pharmacies', 'blood-banks')], [0, 1, 1, 1])
        self.assertEqual((pharmacy['type_ar'], pharmacy['services'], pharmacy['services_ar']), ('صيدلية', ['Home delivery'], ['توصيل إلى المنزل']))
        self.assertEqual((blood_bank['name'], blood_bank['services_ar'], blood_bank['address']), ('Homs Blood Bank', ['التبرع بالدم'], 'Street 1, Al Waer'))
        self.assertNotIn('emergency', pharmacy, 'only hospitals and clinics have an emergency department')
        self.assertTrue(pages['hospitals'][0]['emergency'])
        self.assertNotIn('licence_number', blood_bank)

    def test_platform_dentists_are_also_listed_with_mapped_dentists(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(u, 'DATA', Path(folder)), \
                patch.dict(u.os.environ, {'PLATFORM_URL': 'https://app.example.org'}):
            mapped = {'name': 'Smile Dental Clinic', 'city': 'Damascus', 'osm': True}
            u.write(Path(folder) / 'dentists.json', {'updated': 'x', 'source': 'OSM', 'items': [{'name': 'Old', 'city': 'Homs', 'platform': True}, mapped]})
            catalog = {'specialties': {'dentistry': ['Dentistry', 'طب الأسنان'], 'cardiology': ['Cardiology', 'أمراض القلب']},
                       'governorates': {'damascus': ['Damascus', 'دمشق']}}
            dentist = {'id': '0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'name': 'Dr. Lina Haddad', 'specialty': 'dentistry', 'governorate': 'damascus'}
            cardiologist = {**dentist, 'id': '1b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d', 'name': 'Dr. Omar Khalil', 'specialty': 'cardiology'}
            replies = {'https://app.example.org/api/catalog': catalog, 'https://app.example.org/api/doctors': {'doctors': [dentist, cardiologist]}}
            with patch.object(u, 'fetch', side_effect=lambda url, **_: json.dumps(replies[url])):
                self.assertEqual(u.update_platform_doctors(), (2, 1))
            saved = u.read(Path(folder) / 'dentists.json', {})
            self.assertEqual([d['name'] for d in saved['items']], ['Dr. Lina Haddad', 'Smile Dental Clinic'])
            self.assertEqual(saved['items'][0]['booking_url'], 'https://app.example.org/book?doctor=0b6f1d1e-3c55-4a43-9f6e-5d3c2a1b0c9d')
            self.assertEqual((saved['source'], saved['platform_url']), ('OSM', 'https://app.example.org'))
            self.assertEqual(len(u.read(Path(folder) / 'doctors.json', {})['items']), 2, 'dentists stay on the Doctors page')

    def test_osm_directory_by_tags(self):
        for tags, expected in [({'amenity': 'pharmacy'}, 'pharmacies'), ({'healthcare': 'pharmacy', 'shop': 'chemist'}, 'pharmacies'),
                               ({'amenity': 'dentist'}, 'dentists'), ({'healthcare': 'dentist'}, 'dentists'),
                               ({'healthcare': 'blood_donation'}, 'blood-banks'), ({'amenity': 'blood_bank'}, 'blood-banks'),
                               ({'amenity': 'hospital', 'healthcare': 'blood_donation'}, 'blood-banks'),
                               ({'amenity': 'hospital', 'name': 'مشفى دمشق'}, None), ({'amenity': 'clinic'}, None)]:
            with self.subTest(tags=tags):
                self.assertEqual(u.osm_directory(tags), expected)

    def test_blood_banks_mapped_as_hospitals_are_found_by_name(self):
        hospitals = [{'name': 'Central Blood Bank', 'name_ar': 'بنك الدم المركزي', 'city': 'Damascus', 'city_ar': 'دمشق', 'address': '', 'phone': '',
                      'emergency': False, 'osm': True, 'source_url': 'https://www.openstreetmap.org/node/9'},
                     {'name': 'بنك الدم', 'name_ar': 'بنك الدم', 'city': 'Homs', 'osm': True, 'source_url': 'https://www.openstreetmap.org/node/8'},
                     {'name': 'Damascus Hospital', 'name_ar': 'مشفى دمشق', 'city': 'Damascus', 'osm': True, 'source_url': 'https://www.openstreetmap.org/node/7'},
                     {'name': 'Blood Bank (hand-added)', 'city': 'Damascus'}]
        rows = u.blood_banks_from_hospitals(hospitals, known={'https://www.openstreetmap.org/node/8'})
        self.assertEqual(rows, [{'name': 'Central Blood Bank', 'name_ar': 'بنك الدم المركزي', 'city': 'Damascus', 'city_ar': 'دمشق',
                                 'osm': True, 'source_url': 'https://www.openstreetmap.org/node/9'}])

    def test_fetch_can_be_limited_to_one_attempt(self):
        with patch.object(u.urllib.request, 'urlopen', side_effect=u.urllib.error.URLError('busy')) as urlopen, \
                patch.object(u.time, 'sleep') as sleep, self.assertRaises(u.urllib.error.URLError):
            u.fetch('https://overpass.example.org/api', attempts=1)
        self.assertEqual((urlopen.call_count, sleep.call_count), (1, 0))

    def osm_elements(self):
        return [{'type': 'area', 'tags': {'ISO3166-2': 'SY-ID', 'name': 'محافظة إدلب', 'name:en': 'Idleb Governorate'}},
                {'type': 'node', 'id': 1, 'lat': 35.93, 'lon': 36.63, 'tags': {'amenity': 'pharmacy', 'name': 'صيدلية الشفاء', 'name:en': 'Al Shifa Pharmacy',
                                                                              'phone': '+963 23 1; +963 23 2', 'opening_hours': 'Mo-Sa 08:00-22:00', 'addr:street': 'Main Street'}},
                # The same pharmacy mapped again as a building 50 m away, and the same name in another town.
                {'type': 'way', 'id': 2, 'center': {'lat': 35.9304, 'lon': 36.6303}, 'tags': {'amenity': 'pharmacy', 'name': 'صيدلية الشفاء'}},
                {'type': 'node', 'id': 3, 'lat': 36.21, 'lon': 36.52, 'tags': {'amenity': 'pharmacy', 'name': 'صيدلية الشفاء'}},
                {'type': 'node', 'id': 4, 'lat': 35.9, 'lon': 36.6, 'tags': {'amenity': 'pharmacy'}},
                {'type': 'node', 'id': 5, 'lat': 35.9, 'lon': 36.6, 'tags': {'amenity': 'dentist', 'name': 'Smile Dental', 'mobile': '+963 944 000 000'}},
                {'type': 'node', 'id': 6, 'lat': 99, 'lon': 99, 'tags': {'healthcare': 'blood_donation', 'name': 'بنك الدم'}},
                {'type': 'node', 'id': 7, 'lat': 35.9, 'lon': 36.6, 'tags': {'amenity': 'hospital', 'name': 'مشفى إدلب'}},
                {'type': 'node', 'id': 1, 'lat': 35.93, 'lon': 36.63, 'tags': {'amenity': 'pharmacy', 'name': 'صيدلية الشفاء'}}]

    def test_osm_directories_use_platform_governorates_and_skip_duplicates(self):
        found = u.osm_directories(self.osm_elements())
        pharmacies, dentists, blood = found['pharmacies'], found['dentists'], found['blood-banks']
        self.assertEqual([p['source_url'] for p in pharmacies], ['https://www.openstreetmap.org/node/1', 'https://www.openstreetmap.org/node/3'])
        first = pharmacies[0]
        self.assertEqual((first['name'], first['name_ar'], first['city'], first['city_ar']), ('Al Shifa Pharmacy', 'صيدلية الشفاء', 'Idlib', 'إدلب'))
        self.assertEqual((first['phone'], first['hours'], first['address'], first['lat'], first['lon']), ('+963 23 1', 'Mo-Sa 08:00-22:00', 'Main Street', 35.93, 36.63))
        self.assertTrue(first['osm'])
        second = pharmacies[1]
        self.assertEqual(second['name'], 'صيدلية الشفاء')
        for empty in ('name_ar', 'address', 'phone', 'hours'):
            self.assertNotIn(empty, second, 'empty and repeated fields are left out')
        self.assertEqual((dentists[0]['name'], dentists[0]['phone']), ('Smile Dental', '+963 944 000 000'))
        self.assertEqual(blood[0]['name'], 'بنك الدم')
        self.assertNotIn('lat', blood[0], 'a position outside Syria is dropped')

    def test_osm_directories_keep_other_entries_and_refuse_small_results(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(u, 'DATA', Path(folder)), \
                patch.dict(u.OSM_DIRECTORY_MINIMUM, {'pharmacies': 2, 'dentists': 2, 'blood-banks': 1}):
            manual = {'name': 'Hand-added pharmacy', 'city': 'Idlib'}
            platform = {'name': 'Verified pharmacy', 'city': 'Idlib', 'platform': True}
            u.write(Path(folder) / 'pharmacies.json', {'platform_url': 'https://app.example.org', 'items': [platform, manual, {'name': 'Old', 'osm': True}]})
            u.write(Path(folder) / 'dentists.json', {'updated': 'before', 'items': [{'name': 'Kept dentist', 'osm': True}]})
            u.write(Path(folder) / 'hospitals.json', {'items': [{'name': 'Central Blood Bank', 'city': 'Damascus', 'osm': True,
                                                                  'source_url': 'https://www.openstreetmap.org/node/9'}]})
            with patch.object(u, 'fetch', return_value=json.dumps({'elements': self.osm_elements()}).encode()):
                counts, refused = u.update_osm_directories()
            self.assertEqual(counts, {'pharmacies': 2, 'blood-banks': 2})
            self.assertEqual([b['name'] for b in u.read(Path(folder) / 'blood-banks.json', {})['items']], ['Central Blood Bank', 'بنك الدم'])
            self.assertEqual(len(refused), 1)
            self.assertIn('dentists', refused[0])
            saved = u.read(Path(folder) / 'pharmacies.json', {})
            self.assertEqual([p['name'] for p in saved['items']], ['Verified pharmacy', 'Hand-added pharmacy', 'Al Shifa Pharmacy', 'صيدلية الشفاء'])
            self.assertEqual((saved['source'], saved['platform_url']), ('OpenStreetMap contributors (ODbL)', 'https://app.example.org'))
            self.assertEqual(u.read(Path(folder) / 'dentists.json', {}), {'updated': 'before', 'items': [{'name': 'Kept dentist', 'osm': True}]})

    def test_osm_directories_stop_when_overpass_reports_an_error(self):
        payload = {'remark': 'runtime error: Query timed out in "query" at line 6 after 181 seconds.', 'elements': self.osm_elements()}
        with tempfile.TemporaryDirectory() as folder, patch.object(u, 'DATA', Path(folder)), \
                patch.object(u, 'fetch', return_value=json.dumps(payload).encode()):
            with self.assertRaises(ValueError):
                u.update_osm_directories()
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_hospitals_use_platform_governorate_names(self):
        rows = u.osm_hospitals([{'type': 'area', 'tags': {'ISO3166-2': 'SY-HA', 'name': 'محافظة الحسكة', 'name:en': 'Al-Hasaka Governorate'}},
                                {'type': 'node', 'id': 1, 'tags': {'amenity': 'hospital', 'name': 'مشفى الرازي'}}])
        self.assertEqual((rows[0]['city'], rows[0]['city_ar']), ('Al-Hasakah', 'الحسكة'))

    def test_platform_doctors_skipped_until_configured(self):
        with patch.dict(u.os.environ, {'PLATFORM_URL': ''}), patch.object(u, 'fetch') as fetch:
            self.assertIsNone(u.update_platform_doctors())
            fetch.assert_not_called()
        with patch.dict(u.os.environ, {'PLATFORM_URL': 'http://app.example.org'}), self.assertRaises(ValueError):
            u.update_platform_doctors()

    def test_osm_hospitals_use_governorate_and_skip_unnamed(self):
        elements = [{'type': 'area', 'tags': {'name': 'محافظة دمشق', 'name:en': 'Damascus Governorate', 'name:ar': 'محافظة دمشق'}},
                    {'type': 'node', 'id': 1, 'tags': {'amenity': 'hospital', 'name': 'مشفى المواساة', 'name:en': 'Mouasat Hospital', 'phone': '+963 11 1; +963 11 2', 'emergency': 'yes'}},
                    {'type': 'node', 'id': 2, 'tags': {'amenity': 'hospital'}},
                    {'type': 'node', 'id': 1, 'tags': {'amenity': 'hospital', 'name': 'Duplicate'}}]
        rows = u.osm_hospitals(elements)
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]['name'], rows[0]['name_ar'], rows[0]['city'], rows[0]['city_ar']), ('Mouasat Hospital', 'مشفى المواساة', 'Damascus', 'دمشق'))
        self.assertEqual((rows[0]['phone'], rows[0]['emergency'], rows[0]['source_url']), ('+963 11 1', True, 'https://www.openstreetmap.org/node/1'))

    def ministry_card(self, title='خدمات صحية جديدة في دمشق', published=None, href='/news/خبر', lead='رعاية طبية في دمشق'):
        return f'<a href="{href}"><article><h3>{title}</h3><p>{lead}</p><span>{published or u.now().date().isoformat()}</span></article></a>'

    def test_unsafe_urls_are_rejected(self):
        for url in ['javascript:alert(1)', 'https://user:password@example.org', 'not-a-url']:
            self.assertFalse(u.canonical_url(url))

    def test_atomic_json_is_valid_unicode(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/'data.json'
            u.write(path, {'items':[{'title':'ممرض'}]})
            self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['items'][0]['title'],'ممرض')
            self.assertFalse(path.with_suffix('.tmp').exists())

if __name__ == '__main__':
    unittest.main()
