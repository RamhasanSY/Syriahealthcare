// Fixes from the end-user test on phones before the Android app (branch app-ready): what people saw go wrong.
import {after, beforeEach, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {approvedDoctor, cookieOf, pool, setup, signIn, signInPatientByEmail, teardown, registerStaff} from './helpers.js';
import {sha256} from '../src/security.js';
import {addDays, localDate} from '../src/slots.js';

let app, mail, post;
beforeEach(async () => {
    await app?.close();
    ({app, mail, post} = await setup());
});
after(() => teardown(app));

const get = (url, cookie, headers = {}) => app.inject({url, headers: {...(cookie && {cookie}), ...headers}});
const tomorrow = () => addDays(localDate(Date.now(), 'Asia/Damascus'), 1);

async function booked(doctorEmail = 'dr@example.org') {
    const doctor = await approvedDoctor(post, doctorEmail, 'Dr. Sara Haddad');
    const patient = await signInPatientByEmail(post, mail, 'lina@example.org', 'Lina Haddad');
    const [slot] = (await get(`/api/doctors/${doctor.id}/slots?from=${tomorrow()}&days=1`)).json().slots;
    const res = await post('/api/appointments', {doctor_id: doctor.id, starts_at: slot.starts_at, for_name: 'Omar (son, 6)'}, {cookie: patient});
    assert.equal(res.statusCode, 201);
    return {doctor, patient, slot, id: res.json().appointment.id};
}

describe('pages people mistype', () => {
    test('a missing page is a page with a way back; obvious variants lead to the page; machines keep JSON', async () => {
        const html = {accept: 'text/html'};
        const missing = await get('/nope-xyz', null, html);
        assert.equal(missing.statusCode, 404);
        assert.match(missing.headers['content-type'], /text\/html/);
        assert.match(missing.body, /href="\/doctors"/);
        assert.equal((await get('/Login', null, html)).headers.location, '/login');
        assert.equal((await get('/appointments/?x=1', null, html)).headers.location, '/appointments?x=1');
        assert.match((await get('/api/nope', null, html)).headers['content-type'], /json/);
        assert.match((await get('/nope-xyz')).headers['content-type'], /json/, 'without Accept: text/html it stays JSON');
    });
});

describe('doctors and their appointments', () => {
    test('the doctor gets an email for a new request and sees who comes', async () => {
        mail.sent.length = 0;
        const {doctor} = await booked();
        assert.ok(mail.sent.some(m => m.to === 'dr@example.org' && /طلب موعد جديد|New appointment request/.test(m.subject)), 'email next to the push');
        const list = (await get('/api/doctor/appointments?scope=requests', doctor.cookie)).json();
        assert.equal(list.appointments[0].for_name, 'Omar (son, 6)');
        assert.equal(list.appointments[0].reschedule_count, 0);
    });

    test('suspending a doctor ends their upcoming appointments and tells each patient', async () => {
        const {doctor, patient, id} = await booked();
        const admin = await signIn(post, 'admin', 'admin@example.org');
        mail.sent.length = 0;
        const res = await post(`/api/admin/doctors/${doctor.id}/suspend`, {note: 'Licence expired'}, {cookie: admin});
        assert.equal(res.statusCode, 200);
        assert.equal(res.json().appointments_ended, 1);
        const mine = (await get('/api/appointments/mine', patient)).json().appointments;
        assert.equal(mine.find(a => a.id === id).status, 'declined');
        assert.ok(mail.sent.some(m => m.to === 'lina@example.org'), 'the patient is told');
    });

    test('a day off over booked appointments is saved and says how many are booked', async () => {
        const {doctor} = await booked();
        const res = await post('/api/doctor/time-off', {starts_on: tomorrow(), ends_on: tomorrow()}, {cookie: doctor.cookie});
        assert.equal(res.statusCode, 201);
        assert.equal(res.json().booked_on_days_off, 1);
    });

    test('a switched-off doctor who knows the password is told why; a wrong password says nothing more', async () => {
        await approvedDoctor(post, 'dr@example.org', 'Dr. Sara Haddad');
        await pool.query("UPDATE users SET disabled_at = now() WHERE email = 'dr@example.org'");
        const right = await post('/api/auth/login', {email: 'dr@example.org', password: 'doctor password 123'});
        assert.equal(right.json().error, 'disabled');
        const wrong = await post('/api/auth/login', {email: 'dr@example.org', password: 'not the password 1'});
        assert.equal(wrong.json().error, 'wrong_credentials');
    });

    test('words naming a specialty or a governorate find those doctors', async () => {
        await approvedDoctor(post, 'dr@example.org', 'Dr. Sara Haddad');
        await pool.query("UPDATE doctor_profiles SET governorate = 'aleppo', specialty = 'cardiology'");
        for (const q of ['حلب', 'Aleppo', 'قلب', 'cardio']) {
            assert.equal((await get('/api/doctors?q=' + encodeURIComponent(q))).json().doctors.length, 1, q);
        }
        assert.equal((await get('/api/doctors?q=' + encodeURIComponent('حمص'))).json().doctors.length, 0);
    });
});

describe('patients', () => {
    test('patients correct their name and set the language; doctors cannot rename themselves here', async () => {
        const patient = await signInPatientByEmail(post, mail, 'lina@example.org', 'Lnia');
        const res = await post('/api/account/profile', {name: '  Lina   Haddad ', language: 'en'}, {cookie: patient});
        assert.deepEqual([res.json().user.name, res.json().user.language], ['Lina Haddad', 'en']);
        assert.equal((await post('/api/account/profile', {name: 'L'}, {cookie: patient})).json().error, 'invalid_name');
        const doctor = await signIn(post, 'doctor', 'dr@example.org');
        assert.equal((await post('/api/account/profile', {name: 'Someone Else'}, {cookie: doctor})).statusCode, 403);
        assert.equal((await post('/api/account/profile', {language: 'en'}, {cookie: doctor})).json().user.language, 'en');
    });

    test('a patient who keeps using the app stays signed in: a session past half its time gets a new end', async () => {
        const patient = await signInPatientByEmail(post, mail, 'lina@example.org');
        const hash = sha256(patient.split('=')[1]);
        await pool.query("UPDATE sessions SET expires_at = now() + interval '3 days' WHERE token_hash = $1", [hash]);
        const res = await get('/api/me', patient);
        assert.equal(res.statusCode, 200);
        assert.ok(cookieOf(res), 'the cookie is sent again with a new lifetime');
        const {rows: [s]} = await pool.query('SELECT expires_at FROM sessions WHERE token_hash = $1', [hash]);
        assert.ok(new Date(s.expires_at) - Date.now() > 29 * 86400_000);
    });
});

describe('facilities', () => {
    async function approvedFacility(kind, services, extra = {}) {
        const cookie = cookieOf(await registerStaff(post, 'facility', {name: 'Contact', email: `${kind}@example.org`, password: 'facility password 1', consent: true, kind}));
        await pool.query(`UPDATE facility_profiles SET status = 'approved', facility_name = 'Al Amal', governorate = 'damascus', area = 'Mezzeh',
            address = 'Street 1', phone = '+963112345678', licence_number = 'L-1', services = $2, emergency = $3
            WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [`${kind}@example.org`, services, extra.emergency ?? false]);
        return cookie;
    }

    test('withdrawing a promise applies at once; a new one waits for the team', async () => {
        const cookie = await approvedFacility('hospital', ['surgery', 'maternity'], {emergency: true});
        const res = await post('/api/facility/profile', {services: ['surgery'], emergency: false}, {cookie});
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.json().pending, []);
        assert.deepEqual([res.json().profile.services, res.json().profile.emergency], [['surgery'], false]);
        const added = await post('/api/facility/profile', {services: ['surgery', 'maternity'], emergency: true}, {cookie});
        assert.deepEqual(added.json().pending.sort(), ['emergency', 'services']);
        assert.deepEqual(added.json().profile.services, ['surgery'], 'still the old list until accepted');
        assert.deepEqual(added.json().profile.pending_changes.services, ['surgery', 'maternity']);
    });

    test('a package that loses tests below two is hidden from the public, and the lab is told', async () => {
        const cookie = await approvedFacility('lab', ['blood_count']);
        const t1 = (await post('/api/facility/tests', {name: 'CBC', price_syp: 10000}, {cookie})).json().test;
        const t2 = (await post('/api/facility/tests', {name: 'TSH', price_syp: 20000}, {cookie})).json().test;
        const pack = await post('/api/facility/packages', {name: 'Check-up', price_syp: 25000, test_ids: [t1.id, t2.id]}, {cookie});
        assert.equal(pack.statusCode, 201, pack.body);
        const {rows: [lab]} = await pool.query("SELECT id FROM users WHERE email = 'lab@example.org'");
        const removed = await post(`/api/facility/tests/${t2.id}/delete`, {}, {cookie});
        assert.deepEqual(removed.json().hidden_packages, ['Check-up']);
        const page = (await get(`/api/labs/${lab.id}`)).json();
        assert.equal((page.packages || []).length, 0, 'not shown with one test');
    });
});

