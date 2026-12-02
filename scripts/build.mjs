import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));

// syriahc.com, SyriaHC (صحة تك): doctors, dentists, hospitals, pharmacies, labs, blood banks, emergency numbers,
// pregnancy planning and online booking. Its sister site syriahealthcare.com (jobs and news) has its own repository,
// RamhasanSY/syriahealthcare-news, and reads the directory names from syriahc.com/data/*.json.
const HC = 'https://syriahc.com/', NEWS = 'https://syriahealthcare.com/', PLATFORM = 'https://app.syriahc.com/';
// SyriaHC's directories. The installed app saves them all for use without internet.
const DIRECTORIES = ['doctors.json', 'dentists.json', 'labs.json', 'hospitals.json', 'pharmacies.json', 'blood-banks.json'];

const page = (name, label, title, description, options = {}) => ({name, nav: true, label, title, description, ...options});
const notFound = brand => page('404', ['Page not found', 'الصفحة غير موجودة'], [`Page not found — ${brand[0]}`, `الصفحة غير موجودة — ${brand[1]}`],
  ['This page could not be found.', 'تعذر العثور على هذه الصفحة.'], {nav: false, footer: false, sitemap: false});
// Shown by the installed app (sw.js) when a page was never opened before and there is no connection.
const offline = brand => page('offline', ['Offline', 'دون اتصال'], [`You are offline — ${brand[0]}`, `أنت غير متصل — ${brand[1]}`],
  ['This page needs an internet connection.', 'تحتاج هذه الصفحة إلى اتصال بالإنترنت.'], {nav: false, footer: false, sitemap: false});
const escape = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const menuLink = (href, label) => `<a href="${href}" data-en="${escape(label[0])}" data-ar="${escape(label[1])}">${escape(label[0])}</a>`;

const sites = [{
  out: 'dist', url: HC, key: 'syriahc', brand: ['SyriaHC', 'صحة تك'], themeColor: '#1a3a5c', faviconVersion: 3,
  wordmark: '<span class="wordmark-en">SyriaHC</span><span class="wordmark-ar" lang="ar">صحة تك</span>',
  footerWordmark: 'SyriaHC',
  ogAlt: 'SyriaHC · صحة تك: doctors, labs and hospitals in Syria, with the square Kufic صحة تك logo in a gold ring.',
  utility: `<span data-en="An independent guide to healthcare in Syria" data-ar="دليل مستقل للرعاية الصحية في سوريا">An independent guide to healthcare in Syria</span><a href="${PLATFORM}"><span class="dot"></span><span data-en="Book a doctor online" data-ar="احجز موعداً مع طبيب">Book a doctor online</span></a>`,
  // The other website, at the end of the menus.
  elsewhere: menuLink(NEWS, ['Jobs & news ↗', 'الوظائف والأخبار ↖']),
  feeds: '',
  offlineNote: ['This page has not been saved on your phone yet. Emergency numbers, hospitals, pharmacies, labs and doctors, and every page you opened before, still work without internet:',
    'لم تُحفظ هذه الصفحة على هاتفك بعد. أرقام الطوارئ والمشافي والصيدليات والمخابر والأطباء وكل صفحة فتحتها سابقاً تعمل دون إنترنت:'],
  files: ['manifest.webmanifest', 'assets'],
  data: DIRECTORIES,
  pages: [
    page('index', ['Home', 'الرئيسية'], ['SyriaHC — doctors, labs and hospitals in Syria', 'صحة تك — أطباء ومخابر ومشافٍ في سوريا'],
      ['Find doctors, dentists, pharmacies, labs and hospitals in Syria, the emergency numbers, online booking with verified doctors and pregnancy planning — in English and Arabic.',
        'ابحث عن أطباء وأطباء أسنان وصيدليات ومخابر ومشافٍ في سوريا، وأرقام الطوارئ، واحجز موعداً عبر الإنترنت مع أطباء موثقين، وخطط لحملك — بالعربية والإنجليزية.'], {nav: false}),
    page('doctors', ['Doctors', 'الأطباء'], ['Find a doctor in Syria — SyriaHC', 'ابحث عن طبيب في سوريا — صحة تك'],
      ['Search doctors in Syria by name, specialty and city.', 'ابحث عن الأطباء في سوريا حسب الاسم والاختصاص والمدينة.']),
    // Dentists and blood banks are in the footer, on the home page and linked from related pages, so the menu stays short on phones.
    page('dentists', ['Dentists', 'أطباء الأسنان'], ['Find a dentist in Syria — SyriaHC', 'ابحث عن طبيب أسنان في سوريا — صحة تك'],
      ['Dentists and dental clinics in Syria with their location in Google Maps, and verified dentists you can book online.',
        'أطباء وعيادات أسنان في سوريا مع مواقعهم على خرائط Google، وأطباء أسنان موثَّقون يمكنك الحجز لديهم عبر الإنترنت.'], {nav: false}),
    page('hospitals', ['Hospitals', 'المشافي'], ['Hospitals in Syria with directions — SyriaHC', 'المشافي في سوريا مع الاتجاهات — صحة تك'],
      ['Hospitals in every Syrian governorate, in English and Arabic, with phone numbers where known and Google Maps directions.', 'مشافٍ في كل المحافظات السورية بالعربية والإنجليزية، مع أرقام الهاتف المتوفرة واتجاهات خرائط Google.']),
    page('pharmacies', ['Pharmacies', 'الصيدليات'], ['Pharmacies in Syria with directions — SyriaHC', 'الصيدليات في سوريا مع الاتجاهات — صحة تك'],
      ['Pharmacies in Syria by governorate, in English and Arabic, with phone numbers where known and Google Maps directions.',
        'صيدليات في سوريا حسب المحافظة بالعربية والإنجليزية، مع أرقام الهاتف المتوفرة واتجاهات خرائط Google.']),
    page('labs', ['Labs', 'المخابر'], ['Medical labs in Syria — SyriaHC', 'المخابر الطبية في سوريا — صحة تك'],
      ['Find medical laboratories in Syria and the tests they offer, with address and contact details.', 'ابحث عن المخابر الطبية في سوريا والتحاليل التي تقدمها، مع العنوان ووسائل التواصل.']),
    page('blood-banks', ['Blood banks', 'بنوك الدم'], ['Blood banks and blood donation in Syria — SyriaHC', 'بنوك الدم والتبرع بالدم في سوريا — صحة تك'],
      ['Where to give blood or ask for blood in Syria: blood banks and donation centres with directions.',
        'أين تتبرع بالدم أو تطلبه في سوريا: بنوك الدم ومراكز التبرع مع الاتجاهات.'], {nav: false}),
    page('emergency', ['Emergency numbers', 'أرقام الطوارئ'], ['Emergency numbers in Syria: ambulance, police, fire — SyriaHC', 'أرقام الطوارئ في سوريا: الإسعاف والشرطة والإطفاء — صحة تك'],
      ['Ambulance 110, police 112 and fire 113 in Syria, with tap-to-call links and the sources we checked.',
        'الإسعاف 110 والشرطة 112 والإطفاء 113 في سوريا، مع إمكانية الاتصال بلمسة والمصادر التي تحققنا منها.']),
    page('pregnancy', ['Pregnancy', 'الحمل'], ['Pregnancy planning: due date and checkups — SyriaHC', 'التخطيط للحمل: موعد الولادة والزيارات — صحة تك'],
      ['A step-by-step pregnancy guide based on WHO recommendations, a due-date and checkup planner, warning signs and a birth checklist.', 'دليل للحمل خطوة بخطوة مبني على توصيات منظمة الصحة العالمية، ومخطط لموعد الولادة والزيارات، وعلامات الخطر وقائمة الاستعداد للولادة.']),
    notFound(['SyriaHC', 'صحة تك']), offline(['SyriaHC', 'صحة تك'])
  ]
}];

const href = page => page.name === 'index' ? './' : page.name + '.html';
const menu = (current, list) => list.map(p => `<a href="${href(p)}"${p === current ? ' aria-current="page"' : ''} data-en="${escape(p.label[0])}" data-ar="${escape(p.label[1])}">${escape(p.label[0])}</a>`).join('');

// Validate feed syntax before producing a deployable copy of the static sites.
for (const file of DIRECTORIES.map(file => 'data/' + file)) {
  JSON.parse(await readFile(path.join(root, file), 'utf8'));
}
const layout = await readFile(path.join(root, 'pages', '_layout.html'), 'utf8');
const worker = await readFile(path.join(root, 'scripts', 'sw.js'), 'utf8');

// Where dist/ goes: the project by default. The server builds from a read-only copy into an empty folder of
// its own (BUILD_OUT, see platform/server/update-website.sh), so the build can change nothing but its output.
const outRoot = process.env.BUILD_OUT ? path.resolve(process.env.BUILD_OUT) : root;
for (const site of sites) {
  const output = path.join(outRoot, site.out);
  if (path.dirname(output) !== path.resolve(outRoot) || site.out !== 'dist') throw new Error('Build output must be dist in the output folder.');
  await rm(output, { recursive: true, force: true });
  await mkdir(path.join(output, 'data'), { recursive: true });
  for (const file of site.files) {
    await cp(path.join(root, file), path.join(output, file), { recursive: true, filter: source => !source.endsWith('syriahc-logo.png') });
  }
  for (const file of site.data) await cp(path.join(root, 'data', file), path.join(output, 'data', file));
  // syriahc.com is the Android app's second site: the same Digital Asset Links file as app.syriahc.com.
  if (site.out === 'dist') await cp(path.join(root, 'platform', 'public', '.well-known'), path.join(output, '.well-known'), { recursive: true });
  const css = await readFile(path.join(root, 'assets', 'style.css'), 'utf8');

  // Cache-busting version from this site's CSS and the shared JS, so browsers fetch them again after every change.
  const version = createHash('sha256').update(await readFile(path.join(root, 'assets', 'app.js'))).update(css).digest('hex').slice(0, 10);
  const shellHash = createHash('sha256');
  for (const page of site.pages) {
    const body = await readFile(path.join(root, 'pages', (page.source || page.name) + '.html'), 'utf8');
    const fields = {
      title: escape(page.title[0]), title_ar: escape(page.title[1]),
      description: escape(page.description[0]), description_ar: escape(page.description[1]),
      url: site.url + (page.name === 'index' ? '' : page.name + '.html'), site_url: site.url, version,
      site: site.key, brand: escape(site.brand[0]), theme_color: site.themeColor, favicon_version: String(site.faviconVersion),
      og_alt: escape(site.ogAlt), feeds: site.feeds, wordmark: site.wordmark, footer_wordmark: site.footerWordmark, utility: site.utility,
      offline_note: escape(site.offlineNote[0]), offline_note_ar: escape(site.offlineNote[1]),
      nav: menu(page, site.pages.filter(p => p.nav)) + site.elsewhere,
      footer_nav: menu(page, site.pages.filter(p => p.footer !== false)) + site.elsewhere
    };
    const html = layout.replace('{{content}}', () => body.trim()).replace(/\{\{(\w+)\}\}/g, (match, key) => {
      if (!(key in fields)) throw new Error(`Unknown placeholder ${match} in ${page.name}`);
      return fields[key];
    });
    await writeFile(path.join(output, page.name + '.html'), html);
    shellHash.update(html);
  }
  // The installed app saves every page, the style and script, and (on SyriaHC) the directories for offline use.
  // Its version follows every page and asset, so phones pick up each release.
  const shell = [...site.pages.filter(p => p.name !== '404').map(href),
    `assets/style.css?v=${version}`, `assets/app.js?v=${version}`, 'assets/logo.svg', `assets/favicon.svg?v=${site.faviconVersion}`, 'assets/icon-192.png',
    'manifest.webmanifest', ...site.data.filter(file => DIRECTORIES.includes(file)).map(file => 'data/' + file)];
  shellHash.update(version + worker + await readFile(path.join(output, 'manifest.webmanifest'), 'utf8'));
  await writeFile(path.join(output, 'sw.js'), `const VERSION = '${shellHash.digest('hex').slice(0, 10)}', SHELL = ${JSON.stringify(shell)};
${worker}`);
  const urls = site.pages.filter(p => p.sitemap !== false).map(p => `  <url><loc>${site.url}${p.name === 'index' ? '' : p.name + '.html'}</loc></url>`);
  await writeFile(path.join(output, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
  await writeFile(path.join(output, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site.url}sitemap.xml\n`);
  console.log(`Built ${site.url} with ${site.pages.length} pages in ${site.out}/ (assets v${version}, sitemap, app manifest and service worker).`);
}
