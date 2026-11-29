import {ensureSelfProfile} from './access.js';
import {facilityKinds} from './catalog.js';
import {audit, transaction} from './db.js';
import {phoneSignInAvailable, sendCode} from './messaging.js';
import {accountExistsEmail, emailCodeEmail, passwordChangedEmail, resetEmail, sendEmail, signupCodeEmail, staffAddressEmail, staffCodeEmail, confirmCodeEmail, welcomeEmail} from './notify.js';
import {clientAddress, clientNetwork, dummyPasswordHash, hashPassword, newOtp, newToken, normalizeEmail, normalizePhone, otpHash, passwordProblem, rateLimitKey, sameHash, sha256, verifyPassword} from './security.js';

// In production "__Host-shc_session": browsers accept it only from this exact host over HTTPS, so no other site on
// syriahc.com could plant a session cookie. Locally (http) the plain name, which tests also use.
export const SESSION_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-shc_session' : 'shc_session';
const OTP_MINUTES = 5, OTP_PER_PHONE = 3, OTP_WINDOW_MINUTES = 15, OTP_MAX_ATTEMPTS = 5;
// Email is slower than SMS, so its codes last longer. Per address: 3 codes per 15 minutes and 10 per day.
const EMAIL_CODE_MINUTES = 15, EMAIL_CODES_PER_DAY = 10;
// Codes for addresses and numbers without an account (new sign-ups, or made-up ones) are capped per hour: 20 from one
// network, and in all 500 emails (to protect the sending mailbox) or 200 phone messages (each one costs money).
// People who already have an account never count against these totals, so nobody can lock patients out of signing in
// by asking for codes for invented addresses.
const NEW_CODES_PER_NETWORK_HOUR = 20, EMAIL_CODES_PER_HOUR_TOTAL = 500, PHONE_CODES_PER_HOUR_TOTAL = 200;
// Wrong passwords: 5 in 15 minutes lock out the network they came from; 50 in an hour from all networks together lock
// the account for everyone except a remembered device. One network alone (at most 20 an hour) therefore cannot lock
// the owner out from somewhere else.
const LOGIN_MAX_FAILURES = 5, LOGIN_WINDOW_MINUTES = 15, LOGIN_MAX_FAILURES_HOUR = 50;
const RESET_MINUTES = 30, RESET_PER_HOUR = 3;
// Administrators: second factor by email code after the password (10 minutes, 5 tries per code, 5 codes per 15 minutes).
// Admin and doctor codes together: at most 10 a day per account, and none once its codes were tried 30 times that day,
// so someone who knows the password gets at most 30 guesses a day at a 6-digit code.
const STAFF_CODE_MINUTES = 10, STAFF_CODE_ATTEMPTS = 5, STAFF_CODES_PER_WINDOW = 5, STAFF_CODES_PER_DAY = 10, STAFF_CODE_TRIES_PER_DAY = 30;
// Doctors confirm again after 12 hours, so an unattended or stolen session does not keep health data open for its
// whole 7 days. A remembered device confirms again by itself.
export const STEP_UP_HOURS = 12;
// Doctors and facilities confirm their email before the account exists: a code valid for 30 minutes, 3 forms per
// address per 15 minutes and 10 per day, 5 tries in all.
const SIGNUP_CODE_MINUTES = 30, SIGNUPS_PER_DAY = 10;
export const SECOND_FACTOR_ROLES = new Set(['admin']);
// Doctors confirm with an emailed code before opening shared health files (stage 2c); a device can be remembered.
export const DEVICE_COOKIE = 'shc_device';
const TRUSTED_DEVICE_DAYS = 30;
const STAFF = "role IN ('doctor', 'facility', 'admin')";

// "a.sahada@example.org" -> "a••••••@example.org": enough to recognise the mailbox, not enough to learn it.
const maskEmail = email => email.replace(/^(.)[^@]*/, (_, first) => first + '•'.repeat(6));

const publicUser = u => ({id: u.id, role: u.role, name: u.name, phone: u.phone, email: u.email, language: u.language});

class HttpError extends Error {
    constructor(statusCode, code, message) {
        super(message);
        Object.assign(this, {statusCode, code});
    }
}

export async function startSession(app, request, reply, user, {secondFactor = false} = {}) {
    const token = newToken(), days = app.config.sessionDays[user.role];
    // A doctor on a remembered device (stage 2c) starts with the second factor already done.
    if (!secondFactor && user.role === 'doctor') secondFactor = await trustedDevice(app, request, user);
    await app.pg.query(`INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip, second_factor_at)
         VALUES ($1, $2, now() + make_interval(days => $3), $4, $5, ${secondFactor ? 'now()' : 'NULL'})`,
        [sha256(token), user.id, days, String(request.headers['user-agent'] || '').slice(0, 300), request.ip]);
    reply.setCookie(SESSION_COOKIE, token, {
        path: '/', httpOnly: true, sameSite: 'lax', secure: app.config.production, maxAge: days * 86400
    });
    // Every patient gets an own profile with a SyriaHC patient number at sign-in (stage 2b). A failure here must never
    // stop the sign-in; the profile is created again on the next need.
    if (user.role === 'patient') await ensureSelfProfile(app.pg, user).catch(error => request.log.error({err: error}, 'Own profile not created'));
}

async function trustedDevice(app, request, user) {
    const device = request.cookies?.[DEVICE_COOKIE];
    if (!device || device.length > 100) return false;
    const {rows: [row]} = await app.pg.query('SELECT 1 FROM trusted_devices WHERE token_hash = $1 AND user_id = $2 AND expires_at > now()',
        [sha256(device), user.id]);
    return Boolean(row);
}

// Loads the signed-in user (if any) on every request. A doctor's confirmation older than STEP_UP_HOURS counts as missing.
export async function loadSession(request, reply) {
    request.user = null;
    const token = request.cookies[SESSION_COOKIE];
    if (!token || token.length > 100) return;
    const {rows: [user]} = await this.pg.query(
        `UPDATE sessions s SET last_seen = now() FROM users u
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id AND u.disabled_at IS NULL
         RETURNING u.*, s.token_hash, s.expires_at AS session_expires_at, CASE WHEN u.role = 'doctor' AND s.second_factor_at < now() - make_interval(hours => $2)
             THEN NULL ELSE s.second_factor_at END AS second_factor_at`, [sha256(token), STEP_UP_HOURS]);
    if (!user) return;
    const days = this.config.sessionDays.patient;
    if (user.role === 'patient' && reply && new Date(user.session_expires_at).getTime() - Date.now() < days * 43_200_000) {
        await this.pg.query('UPDATE sessions SET expires_at = now() + make_interval(days => $2) WHERE token_hash = $1', [user.token_hash, days]);
        reply.setCookie(SESSION_COOKIE, token, {path: '/', httpOnly: true, sameSite: 'lax', secure: this.config.production, maxAge: days * 86400});
    }
    if (user.role === 'doctor' && !user.second_factor_at && await trustedDevice(this, request, user)) {
        const {rows: [session]} = await this.pg.query('UPDATE sessions SET second_factor_at = now() WHERE token_hash = $1 RETURNING second_factor_at',
            [user.token_hash]);
        user.second_factor_at = session.second_factor_at;
    }
    request.user = user;
}

// Removed with the attributes it was set with: browsers ignore a "__Host-" cookie that comes without Secure.
export const clearSessionCookie = (app, reply) =>
    reply.clearCookie(SESSION_COOKIE, {path: '/', httpOnly: true, sameSite: 'lax', secure: app.config.production});

export function requireRole(...roles) {
    const guard = async request => {
        if (!request.user) throw new HttpError(401, 'signin_required', 'Please sign in.');
        if (!roles.includes(request.user.role)) throw new HttpError(403, 'forbidden', 'You do not have access to this page.');
    };
    guard.roles = roles;  // read by src/openapi.js, so the published description always matches the code
    return guard;
}

// Per network address. Mobile carriers often share one address among many customers, so these are generous;
// the per-phone and per-account limits above do the real protection.
const ipLimit = max => ({rateLimit: {max, timeWindow: '15 minutes', keyGenerator: request => rateLimitKey(request.ip)}});

// Hourly caps on codes for an address or number without an account (see NEW_CODES_PER_NETWORK_HOUR). Rows whose
// address has become an account no longer count, so finished sign-ups never use up the budget.
async function newDestinationLimits(db, request, column, total) {
    const {rows: [counts]} = await db.query(
        `SELECT count(*)::int AS hour, count(*) FILTER (WHERE o.ip <<= $1::inet)::int AS here FROM otp_codes o
         WHERE o.${column} IS NOT NULL AND o.created_at > now() - interval '1 hour'
           AND NOT EXISTS (SELECT 1 FROM users u WHERE u.${column} = o.${column})`, [clientNetwork(request.ip)]);
    if (counts.here >= NEW_CODES_PER_NETWORK_HOUR) {
        throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
    }
    if (counts.hour >= total) {
        request.log.error({channel: column}, 'Hourly limit of sign-in codes for new addresses reached');
        throw new HttpError(503, 'try_later', 'Too many sign-in requests right now. Please try again in a few minutes.');
    }
}

export default async function authRoutes(app) {
    // A remembered device of the account (stage 2c) still gets in while the account is locked for everyone else.
    async function rememberedDevice(request, email) {
        const device = request.cookies?.[DEVICE_COOKIE];
        if (!device || device.length > 100) return false;
        const {rows: [row]} = await app.pg.query(
            'SELECT 1 FROM trusted_devices t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND u.email = $2 AND t.expires_at > now()',
            [sha256(device), email]);
        return Boolean(row);
    }

    // Admin sign-in codes ('staff') and doctor confirmation codes ('step-up'), with the limits above. One request per
    // account at a time, so parallel requests cannot all pass the count.
    async function newStaffCode(request, user, purpose) {
        const challenge = newToken(), code = newOtp();
        const row = await transaction(app.pg, async db => {
            const {rows: [lock]} = await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', ['staff-code:' + user.id]);
            if (!lock.ok) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [counts]} = await db.query(
                `SELECT count(*) FILTER (WHERE created_at > now() - make_interval(mins => $2))::int AS recent, count(*)::int AS today,
                        COALESCE(sum(attempts), 0)::int AS tries
                 FROM staff_login_codes WHERE user_id = $1 AND created_at > now() - interval '1 day'`, [user.id, OTP_WINDOW_MINUTES]);
            if (counts.today >= STAFF_CODES_PER_DAY || counts.tries >= STAFF_CODE_TRIES_PER_DAY) {
                request.log.error({userId: user.id, codes: counts.today, tries: counts.tries}, 'Daily limit of confirmation codes reached');
                throw new HttpError(429, 'too_many_codes_today', 'Too many codes requested today. Please try again tomorrow.');
            }
            if (counts.recent >= STAFF_CODES_PER_WINDOW) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [inserted]} = await db.query(
                `INSERT INTO staff_login_codes (user_id, token_hash, code_hash, expires_at, ip)
                 VALUES ($1, $2, $3, now() + make_interval(mins => $4), $5) RETURNING id`,
                [user.id, sha256(challenge), otpHash(app.config.otpSecret, `${purpose}:${user.id}`, code), STAFF_CODE_MINUTES, request.ip]);
            return inserted;
        });
        return {row, challenge, code};
    }

    // Patients: request a sign-in code, by WhatsApp or Telegram where possible, otherwise by SMS.
    app.post('/api/auth/otp/request', {
        config: ipLimit(30),
        schema: {body: {type: 'object', required: ['phone'], properties: {
            phone: {type: 'string', maxLength: 30}, language: {enum: ['ar', 'en']}, channel: {enum: ['whatsapp', 'sms']}
        }}}
    }, async (request, reply) => {
        if (!phoneSignInAvailable(app)) throw new HttpError(503, 'phone_signin_unavailable', 'Sign-in by mobile number is not available yet. Please sign in with your email.');
        const phone = normalizePhone(request.body.phone);
        if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number, for example 0912 345 678.');
        const code = newOtp();
        // One request per number at a time, so parallel requests cannot all pass the count (as for email below).
        const otp = await transaction(app.pg, async db => {
            const {rows: [lock]} = await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', ['otp-phone:' + phone]);
            if (!lock.ok) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [counts]} = await db.query(
                `SELECT count(*) FILTER (WHERE created_at > now() - make_interval(mins => $2))::int AS recent, count(*)::int AS today
                 FROM otp_codes WHERE phone = $1 AND created_at > now() - interval '1 day'`, [phone, OTP_WINDOW_MINUTES]);
            if (counts.recent >= OTP_PER_PHONE) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            // At most 10 codes a day per number (each with 5 tries): guessing stays hopeless and nobody can run up message costs.
            if (counts.today >= 10) throw new HttpError(429, 'too_many_codes_today', 'Too many codes requested today. Please try again tomorrow.');
            const {rows: [known]} = await db.query('SELECT 1 FROM users WHERE phone = $1', [phone]);
            if (!known) await newDestinationLimits(db, request, 'phone', PHONE_CODES_PER_HOUR_TOTAL);
            const {rows: [row]} = await db.query(
                'INSERT INTO otp_codes (phone, code_hash, expires_at, ip) VALUES ($1, $2, now() + make_interval(mins => $3), $4) RETURNING id',
                [phone, otpHash(app.config.otpSecret, phone, code), OTP_MINUTES, clientAddress(request.ip)]);
            return row;
        });
        let channel;
        try {
            const {rows: [known]} = await app.pg.query('SELECT language FROM users WHERE phone = $1', [phone]);
            channel = await sendCode(app, request, phone, code,
                {language: known?.language || request.body.language || 'ar', minutes: OTP_MINUTES, channel: request.body.channel});
        } catch (error) {
            request.log.error({err: error}, 'SMS delivery failed');
            await app.pg.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
            throw new HttpError(502, 'sms_failed', 'We could not send the SMS. Please try again in a minute.');
        }
        reply.code(202);
        // Local preview only: SMS_PROVIDER=console (refused in production) shows the code on screen.
        const preview = app.config.smsProvider === 'console' && !app.config.production ? {previewCode: code} : {};
        return {sent: true, phone, channel, expiresInMinutes: OTP_MINUTES, ...preview};
    });

    // Patients: verify the code. New patients also send their name and consent.
    app.post('/api/auth/otp/verify', {
        config: ipLimit(60),
        schema: {body: {type: 'object', required: ['phone', 'code'], properties: {
            phone: {type: 'string', maxLength: 30}, code: {type: 'string', pattern: '^[0-9]{6}$'},
            name: {type: 'string', maxLength: 120}, consent: {type: 'boolean'}, language: {enum: ['ar', 'en']}
        }}}
    }, async (request, reply) => {
        const phone = normalizePhone(request.body.phone);
        if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number.');
        // Every attempt is counted immediately (outside any transaction), so guessing stops after five tries.
        const {rows: [otp]} = await app.pg.query(
            `UPDATE otp_codes SET attempts = attempts + 1 WHERE id = (
                SELECT id FROM otp_codes WHERE phone = $1 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1)
             RETURNING *`, [phone]);
        if (!otp) throw new HttpError(400, 'code_expired', 'This code has expired. Please request a new one.');
        if (otp.attempts > OTP_MAX_ATTEMPTS) {
            await app.pg.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
            throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Please request a new one.');
        }
        if (!sameHash(otp.code_hash, otpHash(app.config.otpSecret, phone, request.body.code))) {
            throw new HttpError(400, 'wrong_code', 'That code is not correct.');
        }
        const user = await transaction(app.pg, async db => {
            let {rows: [account]} = await db.query('SELECT * FROM users WHERE phone = $1', [phone]);
            if (account && account.role !== 'patient') throw new HttpError(403, 'use_email', 'This number belongs to a staff account. Please sign in with your email.');
            if (account?.disabled_at) throw new HttpError(403, 'disabled', 'This account has been disabled. Please contact support.');
            if (!account) {
                const name = String(request.body.name || '').trim();
                // The code stays valid so the patient can resend it together with name and consent.
                if (name.length < 2 || request.body.consent !== true) throw new HttpError(409, 'profile_required', 'Please enter your name and accept the privacy policy.');
                ({rows: [account]} = await db.query(
                    "INSERT INTO users (role, name, phone, language, consented_at) VALUES ('patient', $1, $2, $3, now()) RETURNING *",
                    [name, phone, request.body.language || 'ar']));
                await audit(db, {actorId: account.id, action: 'patient.registered', targetId: account.id, ip: request.ip});
            }
            // Single use: if a parallel request already used this code, this one fails.
            const used = await db.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL', [otp.id]);
            if (!used.rowCount) throw new HttpError(400, 'code_expired', 'This code has already been used. Please request a new one.');
            return account;
        });
        await startSession(app, request, reply, user);
        return {user: publicUser(user)};
    });

    // Which ways patients can sign in right now. The sign-in page hides "mobile number" while no phone channel exists.
    app.get('/api/auth/methods', async () => ({email: true, phone: phoneSignInAvailable(app)}));

    // Patients: request a sign-in code by email. The answer is the same for every address — new, patient or staff —
    // so nobody can find out who is registered. A staff address gets a hint to use its password instead of a code.
    app.post('/api/auth/email/request', {
        config: ipLimit(30),
        schema: {body: {type: 'object', required: ['email'], properties: {
            email: {type: 'string', maxLength: 254}, language: {enum: ['ar', 'en']}
        }}}
    }, async (request, reply) => {
        const email = normalizeEmail(request.body.email);
        if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
        const code = newOtp();
        // One request per address at a time, so parallel requests cannot all pass the count. A request that finds the
        // address busy is refused rather than kept waiting, which would hold one of the few database connections.
        const {account, staff, otp} = await transaction(app.pg, async db => {
            const {rows: [lock]} = await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', ['otp-email:' + email]);
            if (!lock.ok) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [counts]} = await db.query(
                `SELECT count(*) FILTER (WHERE created_at > now() - make_interval(mins => $2))::int AS recent, count(*)::int AS today
                 FROM otp_codes WHERE email = $1 AND created_at > now() - interval '1 day'`, [email, OTP_WINDOW_MINUTES]);
            if (counts.today >= EMAIL_CODES_PER_DAY) {
                throw new HttpError(429, 'too_many_codes_today', 'Too many codes requested today. Please try again tomorrow.');
            }
            if (counts.recent >= OTP_PER_PHONE) {
                throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            }
            const {rows: [account]} = await db.query('SELECT * FROM users WHERE email = $1', [email]);
            if (!account) await newDestinationLimits(db, request, 'email', EMAIL_CODES_PER_HOUR_TOTAL);
            const staff = Boolean(account) && account.role !== 'patient';
            // Staff addresses get a row too, so the same limits stop anyone flooding their inbox. Its hash is of a random
            // value that is never sent and cannot match a 6-digit code, so verifying answers exactly as for any address.
            const {rows: [otp]} = await db.query(
                `INSERT INTO otp_codes (email, code_hash, expires_at, ip) VALUES ($1, $2, now() + make_interval(mins => $3), $4) RETURNING id`,
                [email, otpHash(app.config.otpSecret, 'email:' + email, staff ? newToken() : code), EMAIL_CODE_MINUTES, clientAddress(request.ip)]);
            return {account, staff, otp};
        });
        try {
            // Sent directly rather than through sendEmail(), which only logs failures: the patient must know when no code is coming.
            await app.mail.send({to: email, ...(staff ? staffAddressEmail(account, app.config.appOrigin)
                : emailCodeEmail(account?.language || request.body.language || 'ar', code, EMAIL_CODE_MINUTES))});
        } catch (error) {
            request.log.error({err: error}, 'Sign-in email failed');
            await app.pg.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
            throw new HttpError(502, 'mail_failed', 'We could not send the email. Please check the address and try again in a minute.');
        }
        reply.code(202);
        // Local preview only: MAIL_PROVIDER=console (refused in production) shows the code on screen.
        const preview = app.config.mailProvider === 'console' && !app.config.production && !staff ? {previewCode: code} : {};
        return {sent: true, email, expiresInMinutes: EMAIL_CODE_MINUTES, ...preview};
    });

    // Patients: verify an emailed code. New patients also send their name and consent, as with phone sign-in.
    app.post('/api/auth/email/verify', {
        config: ipLimit(60),
        schema: {body: {type: 'object', required: ['email', 'code'], properties: {
            email: {type: 'string', maxLength: 254}, code: {type: 'string', pattern: '^[0-9]{6}$'},
            name: {type: 'string', maxLength: 120}, consent: {type: 'boolean'}, language: {enum: ['ar', 'en']}
        }}}
    }, async (request, reply) => {
        const email = normalizeEmail(request.body.email);
        if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
        // Every attempt counts at once against all open codes of the address (outside any transaction): a late email
        // with an older code still works, but asking for more codes gives no extra guesses.
        const {rows: open} = await app.pg.query(
            'UPDATE otp_codes SET attempts = attempts + 1 WHERE email = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *', [email]);
        if (!open.length) throw new HttpError(400, 'code_expired', 'This code has expired. Please request a new one.');
        if (open.some(otp => otp.attempts > OTP_MAX_ATTEMPTS)) {
            await app.pg.query('UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL', [email]);
            throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Please request a new one.');
        }
        const hash = otpHash(app.config.otpSecret, 'email:' + email, request.body.code);
        const match = open.find(otp => sameHash(otp.code_hash, hash));
        if (!match) throw new HttpError(400, 'wrong_code', 'That code is not correct.');
        const user = await transaction(app.pg, async db => {
            let {rows: [account]} = await db.query('SELECT * FROM users WHERE email = $1', [email]);
            if (account && account.role !== 'patient') throw new HttpError(403, 'use_password', 'This email belongs to a doctor or facility account. Please sign in with your password.');
            if (account?.disabled_at) throw new HttpError(403, 'disabled', 'This account has been disabled. Please contact support.');
            if (!account) {
                const name = String(request.body.name || '').trim();
                // The code stays valid so the patient can send it again together with name and consent.
                if (name.length < 2 || request.body.consent !== true) throw new HttpError(409, 'profile_required', 'Please enter your name and accept the privacy policy.');
                ({rows: [account]} = await db.query(
                    `INSERT INTO users (role, name, email, email_verified_at, language, consented_at) VALUES ('patient', $1, $2, now(), $3, now())
                     ON CONFLICT (email) DO NOTHING RETURNING *`, [name, email, request.body.language || 'ar']));
                if (!account) throw new HttpError(400, 'code_expired', 'This code has already been used. Please request a new one.');
                await audit(db, {actorId: account.id, action: 'patient.registered', targetId: account.id, details: {via: 'email'}, ip: request.ip});
            } else if (!account.email_verified_at) {
                ({rows: [account]} = await db.query('UPDATE users SET email_verified_at = now() WHERE id = $1 RETURNING *', [account.id]));
            }
            // Single use: if a parallel request already used this code, this one fails. The address's other codes end too.
            const used = await db.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL', [match.id]);
            if (!used.rowCount) throw new HttpError(400, 'code_expired', 'This code has already been used. Please request a new one.');
            await db.query('UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL', [email]);
            return account;
        });
        await startSession(app, request, reply, user);
        return {user: publicUser(user)};
    });

    // Doctors and facilities (labs, imaging centres, hospitals, clinics) create their own accounts in two steps: the
    // form, then the 6-digit code that went to the address. The answer to the form is the same whether or not the
    // address already has an account (its owner gets an email saying so instead of a code), so nobody learns who is
    // registered, and every account starts with a confirmed address. Approval is still needed before they are listed.
    const registerSchema = extra => ({
        config: ipLimit(20),
        schema: {body: {type: 'object', required: ['name', 'email', 'password', 'consent', ...Object.keys(extra)], properties: {
            name: {type: 'string', maxLength: 120}, email: {type: 'string', maxLength: 254}, password: {type: 'string', maxLength: 200},
            consent: {type: 'boolean'}, language: {enum: ['ar', 'en']}, ...extra
        }}}
    });

    async function register(request, reply, role, kind = null) {
        const email = normalizeEmail(request.body.email), name = request.body.name.trim(), language = request.body.language || 'ar';
        if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
        if (name.length < 2) throw new HttpError(400, 'invalid_name', 'Enter your full name.');
        const problem = passwordProblem(request.body.password);
        if (problem) throw new HttpError(400, 'weak_password', problem);
        if (request.body.consent !== true) throw new HttpError(400, 'consent_required', 'Please accept the terms and privacy policy.');
        // Hashed before the address is looked up, so both answers take the same time.
        const hash = await hashPassword(request.body.password), code = newOtp();
        const {account, signup} = await transaction(app.pg, async db => {
            const {rows: [lock]} = await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', ['signup:' + email]);
            if (!lock.ok) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [counts]} = await db.query(
                `SELECT count(*) FILTER (WHERE created_at > now() - make_interval(mins => $2))::int AS recent, count(*)::int AS today
                 FROM staff_signups WHERE email = $1 AND created_at > now() - interval '1 day'`, [email, OTP_WINDOW_MINUTES]);
            if (counts.today >= SIGNUPS_PER_DAY) throw new HttpError(429, 'too_many_codes_today', 'Too many codes requested today. Please try again tomorrow.');
            if (counts.recent >= OTP_PER_PHONE) throw new HttpError(429, 'too_many_codes', 'Too many codes requested. Please wait 15 minutes and try again.');
            const {rows: [account]} = await db.query('SELECT id, role, name, language FROM users WHERE email = $1', [email]);
            // An existing address gets a row too (for the same limits), whose hash is of a value that is never sent.
            const {rows: [signup]} = await db.query(
                `INSERT INTO staff_signups (email, role, kind, name, password_hash, language, code_hash, expires_at, ip)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(mins => $8), $9) RETURNING id`,
                [email, role, kind, name, account ? null : hash, language,
                    otpHash(app.config.otpSecret, 'signup:' + email, account ? newToken() : code), SIGNUP_CODE_MINUTES, request.ip]);
            return {account, signup};
        });
        try {
            // Sent directly rather than through sendEmail(), which only logs failures: the person must know when no code is coming.
            await app.mail.send({to: email, ...(account ? accountExistsEmail(account, app.config.appOrigin)
                : signupCodeEmail(language, code, SIGNUP_CODE_MINUTES))});
        } catch (error) {
            request.log.error({err: error}, 'Sign-up email failed');
            await app.pg.query('UPDATE staff_signups SET consumed_at = now() WHERE id = $1', [signup.id]);
            throw new HttpError(502, 'mail_failed', 'We could not send the email. Please check the address and try again in a minute.');
        }
        reply.code(202);
        return {confirm: true, email, expires_in_minutes: SIGNUP_CODE_MINUTES};
    }

    app.post('/api/auth/doctor/register', registerSchema({}), (request, reply) => register(request, reply, 'doctor'));
    // The account holder is the facility's contact person; the facility's own name is part of its profile.
    app.post('/api/auth/facility/register', registerSchema({kind: {enum: Object.keys(facilityKinds)}}), (request, reply) =>
        register(request, reply, 'facility', request.body.kind));

    // Step 2: the code from the email creates the account, with the details of the form that code belongs to.
    app.post('/api/auth/register/verify', {
        config: ipLimit(60),
        schema: {body: {type: 'object', required: ['email', 'code'], properties: {
            email: {type: 'string', maxLength: 254}, code: {type: 'string', pattern: '^[0-9]{6}$'}
        }}}
    }, async (request, reply) => {
        const email = normalizeEmail(request.body.email);
        if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
        // Every attempt counts at once against all open forms of the address (outside any transaction), so sending the
        // form again gives no extra guesses.
        const {rows: open} = await app.pg.query(
            'UPDATE staff_signups SET attempts = attempts + 1 WHERE email = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *', [email]);
        if (!open.length) throw new HttpError(400, 'code_expired', 'This code has expired. Please send the form again.');
        if (open.some(row => row.attempts > OTP_MAX_ATTEMPTS)) {
            await app.pg.query('UPDATE staff_signups SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL', [email]);
            throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Please send the form again.');
        }
        const hash = otpHash(app.config.otpSecret, 'signup:' + email, request.body.code);
        const match = open.find(row => sameHash(row.code_hash, hash));
        if (!match?.password_hash) throw new HttpError(400, 'wrong_code', 'That code is not correct.');
        const user = await transaction(app.pg, async db => {
            const used = await db.query('UPDATE staff_signups SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL', [match.id]);
            if (!used.rowCount) throw new HttpError(400, 'code_expired', 'This code has already been used. Please sign in.');
            await db.query('UPDATE staff_signups SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL', [email]);
            // Consent was given on the form, when the code was asked for.
            const {rows: [created]} = await db.query(
                `INSERT INTO users (role, name, email, password_hash, language, consented_at, email_verified_at) VALUES ($1, $2, $3, $4, $5, $6, now())
                 ON CONFLICT (email) DO NOTHING RETURNING *`, [match.role, match.name, email, match.password_hash, match.language, match.created_at]);
            if (!created) throw new HttpError(409, 'use_sign_in', 'An account with this email was created in the meantime. Please sign in.');
            if (match.role === 'doctor') await db.query('INSERT INTO doctor_profiles (user_id) VALUES ($1)', [created.id]);
            else await db.query('INSERT INTO facility_profiles (user_id, kind) VALUES ($1, $2)', [created.id, match.kind]);
            await audit(db, {actorId: created.id, action: `${match.role}.registered`, targetId: created.id, details: {email_confirmed: true}, ip: request.ip});
            return created;
        });
        await startSession(app, request, reply, user);
        await sendEmail(app, user.email, welcomeEmail(user, app.config.appOrigin));
        reply.code(201);
        return {user: publicUser(user)};
    });

    // Doctors, facilities and admins: email and password.
    app.post('/api/auth/login', {
        config: ipLimit(30),
        schema: {body: {type: 'object', required: ['email', 'password'], properties: {
            email: {type: 'string', maxLength: 254}, password: {type: 'string', maxLength: 200}
        }}}
    }, async (request, reply) => {
        const email = normalizeEmail(request.body.email) || '';
        const {rows: [failures]} = await app.pg.query(
            `SELECT count(*) FILTER (WHERE ip <<= $3::inet AND created_at > now() - make_interval(mins => $2))::int AS here, count(*)::int AS hour
             FROM login_failures WHERE email = $1 AND created_at > now() - interval '1 hour'`, [email, LOGIN_WINDOW_MINUTES, clientNetwork(request.ip)]);
        if (failures.here >= LOGIN_MAX_FAILURES || (failures.hour >= LOGIN_MAX_FAILURES_HOUR && !await rememberedDevice(request, email))) {
            throw new HttpError(429, 'locked', 'Too many failed attempts. Please wait 15 minutes and try again.');
        }
        const {rows: [user]} = await app.pg.query(`SELECT * FROM users WHERE email = $1 AND ${STAFF}`, [email]);
        const valid = await verifyPassword(request.body.password, user?.password_hash || dummyPasswordHash);
        if (!user || !valid) {
            await app.pg.query('INSERT INTO login_failures (email, ip) VALUES ($1, $2)', [email, clientAddress(request.ip)]);
            throw new HttpError(401, 'wrong_credentials', 'Email or password is not correct.');
        }
        if (user.disabled_at) throw new HttpError(403, 'disabled', 'This account has been switched off. Please contact support.');
        await app.pg.query('DELETE FROM login_failures WHERE email = $1', [email]);
        if (!SECOND_FACTOR_ROLES.has(user.role)) {
            await startSession(app, request, reply, user);
            return {user: publicUser(user)};
        }
        // Administrators: no session yet. A code goes to the account's email; the browser keeps the challenge token.
        const {row, challenge, code} = await newStaffCode(request, user, 'staff');
        try {
            // Sent directly: the administrator must know at once when no code is coming.
            await app.mail.send({to: user.email, ...staffCodeEmail(user, code, STAFF_CODE_MINUTES)});
        } catch (error) {
            request.log.error({err: error}, 'Admin sign-in code email failed');
            await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1', [row.id]);
            throw new HttpError(502, 'mail_failed', 'We could not send the email. Please try again in a minute.');
        }
        await audit(app.pg, {actorId: user.id, action: 'login.code_sent', targetId: user.id, ip: request.ip});
        reply.code(202);
        return {second_factor: 'email_code', challenge, email_hint: maskEmail(user.email), expires_in_minutes: STAFF_CODE_MINUTES};
    });

    // Administrators, step 2: the emailed code together with the challenge from step 1.
    app.post('/api/auth/login/verify', {
        config: ipLimit(30),
        schema: {body: {type: 'object', required: ['challenge', 'code'], properties: {
            challenge: {type: 'string', pattern: '^[A-Za-z0-9_-]{43}$'}, code: {type: 'string', pattern: '^[0-9]{6}$'}
        }}}
    }, async (request, reply) => {
        // Every attempt counts at once, outside any transaction, so parallel guesses cannot exceed the limit.
        const {rows: [row]} = await app.pg.query(
            `UPDATE staff_login_codes SET attempts = attempts + 1
             WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *`, [sha256(request.body.challenge)]);
        if (!row) throw new HttpError(400, 'code_expired', 'This code has expired. Please sign in again.');
        if (row.attempts > STAFF_CODE_ATTEMPTS) {
            await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1', [row.id]);
            throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Please sign in again.');
        }
        if (!sameHash(row.code_hash, otpHash(app.config.otpSecret, 'staff:' + row.user_id, request.body.code))) {
            throw new HttpError(400, 'wrong_code', 'That code is not correct.');
        }
        const used = await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL', [row.id]);
        if (!used.rowCount) throw new HttpError(400, 'code_expired', 'This code has already been used. Please sign in again.');
        const {rows: [user]} = await app.pg.query(`SELECT * FROM users WHERE id = $1 AND ${STAFF} AND disabled_at IS NULL`, [row.user_id]);
        if (!user) throw new HttpError(400, 'code_expired', 'This code has expired. Please sign in again.');
        await audit(app.pg, {actorId: user.id, action: 'login.second_factor', targetId: user.id, ip: request.ip});
        await startSession(app, request, reply, user, {secondFactor: true});
        return {user: publicUser(user)};
    });

    // Doctors, facilities and admins: "forgot password". The answer is the same whether or not the email has an
    // account, so nobody can find out who is registered. The link goes only to the account's own email address.
    // ---- Doctors: confirm it is you before opening shared health files (stage 2c) ----
    // A code goes to the doctor's email (this also confirms the address). With "remember this device", a device cookie
    // lets the next sign-ins on this device skip the code for 30 days.

    app.post('/api/auth/step-up/request', {preHandler: requireRole('doctor'), config: ipLimit(30)}, async (request, reply) => {
        const user = request.user;
        const {row, challenge, code} = await newStaffCode(request, user, 'step-up');
        try {
            await app.mail.send({to: user.email, ...confirmCodeEmail(user, code, STAFF_CODE_MINUTES)});
        } catch (error) {
            request.log.error({err: error}, 'Doctor confirmation code email failed');
            await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1', [row.id]);
            throw new HttpError(502, 'mail_failed', 'We could not send the email. Please try again in a minute.');
        }
        await audit(app.pg, {actorId: user.id, action: 'login.code_sent', targetId: user.id, details: {step_up: true}, ip: request.ip});
        reply.code(202);
        return {challenge, email_hint: maskEmail(user.email), expires_in_minutes: STAFF_CODE_MINUTES};
    });

    app.post('/api/auth/step-up/verify', {preHandler: requireRole('doctor'), config: ipLimit(30), schema: {body: {type: 'object',
        required: ['challenge', 'code'], additionalProperties: false, properties: {
            challenge: {type: 'string', pattern: '^[A-Za-z0-9_-]{43}$'}, code: {type: 'string', pattern: '^[0-9]{6}$'}, remember: {type: 'boolean'}
        }}}}, async (request, reply) => {
        const {rows: [row]} = await app.pg.query(
            `UPDATE staff_login_codes SET attempts = attempts + 1
             WHERE token_hash = $1 AND user_id = $2 AND consumed_at IS NULL AND expires_at > now() RETURNING *`, [sha256(request.body.challenge), request.user.id]);
        if (!row) throw new HttpError(400, 'code_expired', 'This code has expired. Please ask for a new one.');
        if (row.attempts > STAFF_CODE_ATTEMPTS) {
            await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1', [row.id]);
            throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Please ask for a new one.');
        }
        if (!sameHash(row.code_hash, otpHash(app.config.otpSecret, 'step-up:' + row.user_id, request.body.code))) {
            throw new HttpError(400, 'wrong_code', 'That code is not correct.');
        }
        await app.pg.query('UPDATE staff_login_codes SET consumed_at = now() WHERE id = $1', [row.id]);
        await app.pg.query('UPDATE sessions SET second_factor_at = now() WHERE token_hash = $1', [request.user.token_hash]);
        await app.pg.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [request.user.id]);
        if (request.body.remember) {
            const device = newToken();
            await app.pg.query(`INSERT INTO trusted_devices (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${TRUSTED_DEVICE_DAYS} days')`,
                [sha256(device), request.user.id]);
            reply.setCookie(DEVICE_COOKIE, device, {path: '/', httpOnly: true, sameSite: 'lax', secure: app.config.production, maxAge: TRUSTED_DEVICE_DAYS * 86400});
        }
        await audit(app.pg, {actorId: request.user.id, action: 'login.second_factor', targetId: request.user.id, details: {step_up: true, remember: Boolean(request.body.remember)}, ip: request.ip});
        return {second_factor: true};
    });

    app.post('/api/auth/password/forgot', {
        config: ipLimit(20),
        schema: {body: {type: 'object', required: ['email'], properties: {email: {type: 'string', maxLength: 254}}}}
    }, async (request, reply) => {
        const email = normalizeEmail(request.body.email);
        if (!email) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
        const {rows: [user]} = await app.pg.query(`SELECT * FROM users WHERE email = $1 AND ${STAFF} AND disabled_at IS NULL`, [email]);
        if (user) {
            const {rows: [recent]} = await app.pg.query(
                "SELECT count(*)::int AS n FROM password_resets WHERE user_id = $1 AND created_at > now() - interval '1 hour'", [user.id]);
            if (recent.n < RESET_PER_HOUR) {
                const token = newToken();
                await transaction(app.pg, async db => {
                    // Only the newest link works.
                    await db.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
                    await db.query('INSERT INTO password_resets (token_hash, user_id, expires_at, ip) VALUES ($1, $2, now() + make_interval(mins => $3), $4)',
                        [sha256(token), user.id, RESET_MINUTES, request.ip]);
                    await audit(db, {actorId: user.id, action: 'password.reset_requested', targetId: user.id, ip: request.ip});
                });
                // Not awaited: waiting for the mail server would reveal that the account exists.
                // The token is in the #fragment, which browsers never send to servers or in Referer headers.
                void sendEmail(app, user.email, resetEmail(user, `${app.config.appOrigin}/reset#${token}`, RESET_MINUTES));
            }
        }
        reply.code(202);
        return {sent: true};
    });

    // Sets the new password from the emailed link, signs out every device and signs in here.
    app.post('/api/auth/password/reset', {
        config: ipLimit(30),
        schema: {body: {type: 'object', required: ['token', 'password'], properties: {
            token: {type: 'string', pattern: '^[A-Za-z0-9_-]{43}$'}, password: {type: 'string', maxLength: 200}
        }}}
    }, async (request, reply) => {
        const problem = passwordProblem(request.body.password);
        if (problem) throw new HttpError(400, 'weak_password', problem);
        // The link is checked first (cheap), so unknown links cannot make the server compute password hashes.
        const {rows: [open]} = await app.pg.query(
            'SELECT 1 FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha256(request.body.token)]);
        if (!open) throw new HttpError(400, 'reset_invalid', 'This link is invalid or has expired. Please request a new one.');
        const hash = await hashPassword(request.body.password);
        const user = await transaction(app.pg, async db => {
            // Single use: a second request with the same link finds it already used.
            const {rows: [account]} = await db.query(
                `UPDATE password_resets r SET used_at = now() FROM users u
                 WHERE r.token_hash = $1 AND r.used_at IS NULL AND r.expires_at > now() AND u.id = r.user_id AND u.disabled_at IS NULL AND u.${STAFF}
                 RETURNING u.*`, [sha256(request.body.token)]);
            if (!account) throw new HttpError(400, 'reset_invalid', 'This link is invalid or has expired. Please request a new one.');
            await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [account.id, hash]);
            await db.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [account.id]);
            await db.query('DELETE FROM sessions WHERE user_id = $1', [account.id]);
            await db.query('DELETE FROM trusted_devices WHERE user_id = $1', [account.id]);
            await db.query('DELETE FROM login_failures WHERE email = $1', [account.email]);
            await audit(db, {actorId: account.id, action: 'password.reset', targetId: account.id, ip: request.ip});
            return account;
        });
        await sendEmail(app, user.email, passwordChangedEmail(user, app.config.appOrigin));
        // Administrators sign in again with password and email code: the reset link alone must not open an admin session.
        if (SECOND_FACTOR_ROLES.has(user.role)) return {user: publicUser(user), sign_in_required: true};
        await startSession(app, request, reply, user);
        return {user: publicUser(user)};
    });

    app.post('/api/auth/logout', async (request, reply) => {
        if (request.user) await app.pg.query('DELETE FROM sessions WHERE token_hash = $1', [request.user.token_hash]);
        clearSessionCookie(app, reply);
        return {signedOut: true};
    });

    app.get('/api/me', {preHandler: requireRole('patient', 'doctor', 'facility', 'admin')}, async request => ({user: publicUser(request.user),
        second_factor: Boolean(request.user.second_factor_at), features: {health_file: app.config.healthFile}}));

    // Own details: patients correct their name (doctors and facilities change names through review); everyone sets the
    // language of emails and notifications, which otherwise stays what it was at sign-up.
    app.post('/api/account/profile', {preHandler: requireRole('patient', 'doctor', 'facility', 'admin'), config: {rateLimit: {max: 20, timeWindow: '15 minutes'}},
        schema: {body: {type: 'object', additionalProperties: false, properties: {name: {type: 'string', maxLength: 120}, language: {enum: ['ar', 'en']}}}}},
    async request => {
        const sets = [], values = [request.user.id];
        if (request.body.name !== undefined) {
            if (request.user.role !== 'patient') throw new HttpError(403, 'name_by_review', 'Doctors and facilities change their name in their profile.');
            const name = request.body.name.trim().replace(/\s+/g, ' ');
            if (name.length < 2) throw new HttpError(400, 'invalid_name', 'Please enter your name (at least 2 letters).');
            sets.push(`name = $${values.push(name)}`);
        }
        if (request.body.language) sets.push(`language = $${values.push(request.body.language)}`);
        if (!sets.length) return {user: publicUser(request.user)};
        const {rows: [user]} = await app.pg.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, values);
        if (request.body.name !== undefined) await audit(app.pg, {actorId: user.id, action: 'account.name_changed', targetId: user.id, ip: request.ip});
        return {user: publicUser(user)};
    });
}

export {HttpError};
