# SyriaHC

The bilingual (English and Arabic) health website **https://syriahc.com/ (SyriaHC, صحة تك)**, the booking platform at **app.syriahc.com** (`platform/`, own README) and the Android app (`android/`, own README). Doctors, dentists, hospitals, pharmacies, labs and blood banks in Syria, emergency numbers, pregnancy planning and online booking. Everything runs on the company's own server.

The sister site **https://syriahealthcare.com/ (Syria Healthcare)** — healthcare news, healthcare and NGO jobs, and a list of SyriaHC's doctors, labs, hospitals and clinics — has its own repository, RamhasanSY/syriahealthcare-news, and is published on GitHub Pages. It only reads SyriaHC's public directory files (`https://syriahc.com/data/*.json`). Old links still work: syriahc.com/jobs, /news and /about are forwarded to syriahealthcare.com by the server, and syriahealthcare.com/doctors opens syriahc.com/doctors. A link from syriahealthcare.com such as `syriahc.com/hospitals.html?q=<name>` opens the list already searched for that name.

## Automation and deployment

`.github/workflows/update.yml` ("Update directory") runs twice daily at 06:17 and 18:17 UTC, and supports manual dispatch on `main`. `scripts/update.py` refreshes the directories in `data/` from OpenStreetMap and from the booking platform (approved doctors and facilities, with `PLATFORM_URL` set), with bounded retries and timeouts; a source that fails keeps its previous list. The workflow commits the changed files and pushes them to `main`.

syriahc.com is not hosted on GitHub: the company server checks for new commits on `main` every 10 minutes, rebuilds the pages and serves them (`platform/server/update-website.sh`, set up as described in `platform/README.md`). `.github/workflows/website.yml` checks that the collector tests pass and the pages build, on every push and pull request.

## Pages and editing

SyriaHC has Home (`pages/index.html`), Doctors, Dentists, Hospitals, Pharmacies, Labs, Blood banks, Emergency numbers and Pregnancy, plus a "page not found" and an offline page. Each page's content is in `pages/<name>.html`; the shared head, header, menu and footer are in `pages/_layout.html`. Titles, descriptions and menu labels (English and Arabic) are listed at the top of `scripts/build.mjs`. The build stitches them together into `dist/`, copies the directory data, adds `sitemap.xml`, `robots.txt` and the app's `/.well-known/assetlinks.json`, and versions the CSS and JavaScript automatically.

**Install as an app.** Phones and computers can add the site to the home screen (`manifest.webmanifest`). The installed site keeps working without internet: `scripts/sw.js` (built to `dist/sw.js`) tries the network first and falls back to the saved copy; all pages and the directories are saved on install. The icons are rendered from `assets/logo.svg` with `python scripts/app_icons.py`.

## Preview and tests

The website is plain HTML, CSS and JavaScript; no npm dependencies are needed.

```sh
npm run build      # validates the directory JSON and builds dist/
npm run lint
npm test           # collector tests
npm run dev        # build and serve dist/ at http://127.0.0.1:8000
```

Run `python scripts/update.py` to refresh the directories locally. It writes public JSON files and makes no Git commits itself.

## Doctor, lab and hospital directories

`data/doctors.json`, `data/labs.json` and `data/hospitals.json` are edited by hand and start empty. Add only entries you have verified; the site shows a "No verified entries yet" state until then. Each file is `{"updated": "YYYY-MM-DD", "items": [...]}`. Fields ending in `_ar` are optional Arabic versions; `phone` and `source_url` are optional everywhere.

- Doctor: `name`, `specialty`, `city`, `availability` (`accepting`, `limited` or `not_accepting`), optional `hours`, `address`.
- Lab: `name`, `city`, `address`, optional `tests` (list of test names, with `tests_ar` in the same order).
- Hospital: `name`, `city`, optional `address`, `emergency` (true/false), `country` (defaults to Syria). The "Open in Google Maps" link is a plain search URL built from these fields — no API key or coordinates.
- Pharmacy (`data/pharmacies.json`), blood bank (`data/blood-banks.json`) and dentist (`data/dentists.json`): `name`, `city` (the governorate), optional `address`, `hours`, `lat` and `lon`. With `lat`/`lon` the Google Maps link opens that exact position.

Hospitals are refreshed automatically from OpenStreetMap (© OpenStreetMap contributors, ODbL) on every collection run; entries you add by hand (without `"osm": true`) are kept in front of them. If OpenStreetMap is unreachable the previous list stays. Pharmacies (`amenity=pharmacy`), dentists (`amenity=dentist`) and blood banks (`healthcare=blood_donation`, and hospitals named as blood banks) are refreshed the same way, in one Overpass request. A run that returns far fewer entries than usual (under 1,000 pharmacies, 40 dentists or 1 blood bank) keeps the previous file. Governorate names follow the booking platform's list, so both kinds of entry share one filter.

The emergency numbers on `emergency.html` are written into the page by hand. Each number is listed only when at least two reliable sources agree; the sources are linked at the bottom of the page. Check them again before changing a number.

### Booking platform doctors, labs and hospitals

The booking platform (`platform/`, at app.syriahc.com) has its own README. Once it is online, add a repository variable `PLATFORM_URL` (for example `https://app.syriahc.com`) under GitHub Settings → Secrets and variables → Actions → Variables. From then on, every collection run copies the platform's approved doctors (public details only) into `data/doctors.json` with a "Book online" link for each, and the Doctors page shows a "Book online with verified doctors" banner. Until `PLATFORM_URL` is set, nothing is fetched and the site never links to the platform. Hand-added entries in `data/doctors.json` (without `"platform": true`) are kept.

Labs, imaging centres, hospitals, clinics, pharmacies and blood banks register on the same platform and are reviewed there. With `PLATFORM_URL` set, approved labs and imaging centres are copied into `data/labs.json`, approved hospitals and clinics into `data/hospitals.json`, pharmacies into `data/pharmacies.json` and blood banks into `data/blood-banks.json` (next to the OpenStreetMap entries), each marked "Verified licence". Approved dentists (specialty Dentistry) stay in `data/doctors.json` and are also copied into `data/dentists.json`. The directory pages then also show a short invitation to list yourself for free.
