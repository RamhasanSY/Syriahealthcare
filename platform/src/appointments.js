// Public doctor directory and patient booking.
import {HttpError, requireRole} from './auth.js';
import {ensureSelfProfile, patientFor} from './access.js';
import {shareForAppointment} from './sharing.js';
import {governorates, specialties} from './catalog.js';
import {audit, transaction, tryLock} from './db.js';
import {slotsFor} from './schedule.js';
import {localDate} from './slots.js';
import {pushToUser} from './push.js';
import {doctorAlertEmail, sendEmail} from './notify.js';
import {smsTime} from './dashboard.js';
import {notifyWaitlist} from './appointment-comfort.js';
import {ratingSummaries} from './reviews.js';

const MAX_ACTIVE = 5;             // upcoming requested/confirmed appointments per patient
const MAX_ACTIVE_PER_DOCTOR = 2;  // ...of which with the same doctor
const MAX_REQUESTS_PER_HOUR = 10;
const ACTIVE = "('requested', 'confirmed')";

// Only reviewed, public details: never email, licence number or documents.
const PUBLIC_DOCTOR = `u.id, u.name, p.specialty, p.governorate, p.area, p.clinic_name, p.clinic_address, p.clinic_phone, p.bio`;
const APPROVED = `p.status = 'approved' AND u.disabled_at IS NULL`;

const uuidParam = {params: {type: 'object', properties: {id: {type: 'string', format: 'uuid'}}}};

export default async function appointmentRoutes(app) {
    const patientOnly = requireRole('patient');

    // Public directory lists may be kept for a minute (src/app.js reads config.cache).
    app.get('/api/doctors', {config: {cache: 'public, max-age=60'}, schema: {querystring: {type: 'object', properties: {
        specialty: {type: 'string', maxLength: 40}, governorate: {type: 'string', maxLength: 40}, q: {type: 'string', maxLength: 80}
    }}}}, async request => {
        const {specialty, governorate, q} = request.query;
        const where = [APPROVED], args = [];
        if (specialty && Object.hasOwn(specialties, specialty)) where.push(`p.specialty = $${args.push(specialty)}`);
        if (governorate && Object.hasOwn(governorates, governorate)) where.push(`p.governorate = $${args.push(governorate)}`);
        // Arabic spelling variants match: shc_fold (migration 031) treats أ/إ/ا, ة/ه and ى/ي alike.
        if (q?.trim()) {
            const fold = text => String(text).toLowerCase().replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
            const words = fold(q.trim());
            const named = list => Object.entries(list).filter(([key, labels]) => words.length >= 3 && [key, ...labels].some(l => fold(l).includes(words))).map(([key]) => key);
            const specialtyKeys = named(specialties), governorateKeys = named(governorates);
            const text = `shc_fold(u.name) LIKE shc_fold($${args.push('%' + q.trim().replace(/[%_\\]/g, '\\$&') + '%')}) OR shc_fold(p.clinic_name) LIKE shc_fold($${args.length}) OR shc_fold(p.area) LIKE shc_fold($${args.length})`;
            const extra = [specialtyKeys.length && `p.specialty = ANY($${args.push(specialtyKeys)})`, governorateKeys.length && `p.governorate = ANY($${args.push(governorateKeys)})`].filter(Boolean);
            where.push(`(${[text, ...extra].join(' OR ')})`);
        }
        const {rows} = await app.pg.query(
            `SELECT ${PUBLIC_DOCTOR} FROM users u JOIN doctor_profiles p ON p.user_id = u.id WHERE ${where.join(' AND ')} ORDER BY u.name LIMIT 200`, args);
        const ratings = await ratingSummaries(app.pg, rows.map(d => d.id));
        return {doctors: rows.map(d => ({...d, rating: ratings.get(d.id) || {count: 0, average: null}}))};
    });

    app.get('/api/doctors/:id', {config: {cache: 'public, max-age=60'}, schema: uuidParam}, async request => {
        const {rows: [doctor]} = await app.pg.query(
            `SELECT ${PUBLIC_DOCTOR}, COALESCE(s.slot_minutes, 20) AS slot_minutes, p.video_enabled
             FROM users u JOIN doctor_profiles p ON p.user_id = u.id LEFT JOIN doctor_schedules s ON s.doctor_id = u.id
             WHERE u.id = $1 AND ${APPROVED}`, [request.params.id]);
        if (!doctor) throw new HttpError(404, 'not_found', 'Doctor not found.');
        const rating = (await ratingSummaries(app.pg, [doctor.id])).get(doctor.id) || {count: 0, average: null};
        const {video_enabled: video, ...rest} = doctor;
        return {doctor: {...rest, rating, video: Boolean(app.config.video?.enabled && video)}};
    });

    app.post('/api/appointments', {
        preHandler: patientOnly,
        config: {rateLimit: {max: 30, timeWindow: '15 minutes'}},
        schema: {body: {type: 'object', required: ['doctor_id', 'starts_at'], additionalProperties: false, properties: {
            doctor_id: {type: 'string', format: 'uuid'}, starts_at: {type: 'string', format: 'date-time'}, reason: {type: 'string', maxLength: 300},
            mode: {enum: ['in_person', 'video']},
            // The person who comes, when it is not the account holder (for example a child).
            for_name: {type: 'string', maxLength: 80},
            subject_id: {type: 'string', format: 'uuid'},
            // Entries of the health file to share with the doctor until 30 days after the appointment (stage 2c).
            share_item_ids: {type: 'array', maxItems: 100, uniqueItems: true, items: {type: 'string', format: 'uuid'}}
        }}}
    }, async (request, reply) => {
        const forName = request.body.for_name?.trim() || null;
        if (forName && forName.length < 2) throw new HttpError(400, 'invalid_for_name', 'Write the name of the person who comes, or leave it empty.');
        const patientId = request.user.id, doctorId = request.body.doctor_id;
        const start = new Date(request.body.starts_at);
        if (Number.isNaN(start.getTime())) throw new HttpError(400, 'invalid_time', 'Choose a time from the list.');

        const {rows: [doctor]} = await app.pg.query(
            `SELECT u.id, p.video_enabled FROM users u JOIN doctor_profiles p ON p.user_id = u.id WHERE u.id = $1 AND ${APPROVED}`, [doctorId]);
        if (!doctor) throw new HttpError(404, 'not_found', 'Doctor not found.');
        // Video consultations: only where the platform offers them and this doctor switched them on (src/video.js).
        const mode = request.body.mode || 'in_person';
        if (mode === 'video' && !(app.config.video?.enabled && doctor.video_enabled)) throw new HttpError(400, 'video_unavailable', 'This doctor does not offer video consultations.');
        // For whom: the own profile, or (with subject_id) a child's profile of this login (stage 2b).
        const subject = request.body.subject_id ? await patientFor(app.pg, request.user, request.body.subject_id) : await ensureSelfProfile(app.pg, request.user);

        // The limits are counted and the booking is written under one lock per patient, so many bookings sent at once
        // cannot all pass the counts and block a doctor's free times.
        const appointment = await transaction(app.pg, async db => {
            if (!await tryLock(db, 'booking:' + patientId)) throw new HttpError(429, 'too_many_bookings', 'Too many bookings in a short time. Please try again later.');
            const {rows: [counts]} = await db.query(
                `SELECT count(*) FILTER (WHERE status IN ${ACTIVE} AND ends_at > now())::int AS active,
                        count(*) FILTER (WHERE status IN ${ACTIVE} AND ends_at > now() AND doctor_id = $2)::int AS with_doctor,
                        count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS last_hour
                 FROM appointments WHERE patient_id = $1`, [patientId, doctorId]);
            if (counts.last_hour >= MAX_REQUESTS_PER_HOUR) throw new HttpError(429, 'too_many_bookings', 'Too many bookings in a short time. Please try again later.');
            if (counts.active >= MAX_ACTIVE) throw new HttpError(409, 'too_many_active', `You already have ${MAX_ACTIVE} upcoming appointments. Cancel one before booking another.`);
            if (counts.with_doctor >= MAX_ACTIVE_PER_DOCTOR) throw new HttpError(409, 'too_many_with_doctor', 'You already have upcoming appointments with this doctor.');

            // The time must be one of the doctor's free slots right now (opening hours, notice, window, days off, bookings).
            const available = await slotsFor(db, doctorId, {from: localDate(start.getTime(), 'Asia/Damascus'), days: 1});
            const slot = available.slots.find(s => s.starts_at === start.toISOString());
            if (!slot) throw new HttpError(409, 'slot_taken', 'This time is no longer available. Please choose another.');

            try {
                const {rows: [row]} = await db.query(
                    `INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at, reason, subject_id, mode, for_name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                    [doctorId, patientId, slot.starts_at, slot.ends_at, request.body.reason?.trim() || null, subject.id, mode, forName]);
                return row;
            } catch (error) {
                // Someone else booked it a moment earlier, or the patient already has something at that time.
                if (error.code === '23P01' && error.constraint === 'no_double_booking_patient') throw new HttpError(409, 'patient_busy', 'You already have an appointment at this time.');
                if (error.code === '23P01') throw new HttpError(409, 'slot_taken', 'This time is no longer available. Please choose another.');
                throw error;
            }
        });
        await audit(app.pg, {actorId: patientId, action: 'appointment.requested', targetId: appointment.id, details: {doctor_id: doctorId}, ip: request.ip});
        await app.pg.query('DELETE FROM waitlist_entries WHERE patient_id = $1 AND doctor_id = $2', [patientId, doctorId]);
        await pushToUser(app, doctorId, {title: ['New appointment request', 'طلب موعد جديد'], body: ['Open your appointments to confirm or decline.', 'افتح المواعيد للتأكيد أو الاعتذار.'],
            url: '/dashboard', tag: 'requests'});
        await emailDoctor(app, doctorId, 'requested', appointment.starts_at);
        if (request.body.share_item_ids?.length) {
            try {
                await shareForAppointment(app, request, {subjectId: subject.id, doctorId, appointment, ids: request.body.share_item_ids});
            } catch (error) {
                // Nothing half-done: without the share the booking is withdrawn and the patient sees why.
                await app.pg.query('DELETE FROM appointments WHERE id = $1', [appointment.id]);
                throw error;
            }
        }
        reply.code(201);
        return {appointment: {id: appointment.id, status: appointment.status, starts_at: appointment.starts_at, ends_at: appointment.ends_at, mode: appointment.mode}};
    });

    app.get('/api/appointments/mine', {preHandler: patientOnly}, async request => {
        const {rows} = await app.pg.query(
            `SELECT a.id, a.status, a.starts_at, a.ends_at, a.reason, a.status_note, a.created_at, a.reschedule_count, a.mode, a.for_name,
                    u.id AS doctor_id, u.name AS doctor_name, p.specialty, p.clinic_name, p.clinic_address, p.clinic_phone, p.area, p.governorate
             FROM appointments a JOIN users u ON u.id = a.doctor_id JOIN doctor_profiles p ON p.user_id = a.doctor_id
             WHERE a.patient_id = $1 ORDER BY a.starts_at DESC LIMIT 100`, [request.user.id]);
        return {appointments: rows};
    });

    app.post('/api/appointments/:id/cancel', {preHandler: patientOnly, schema: {...uuidParam,
        body: {type: 'object', additionalProperties: false, properties: {note: {type: 'string', maxLength: 300}}}}}, async request => {
        const {rows: [appointment]} = await app.pg.query(
            `UPDATE appointments SET status = 'cancelled_by_patient', status_note = $3, updated_at = now()
             WHERE id = $1 AND patient_id = $2 AND status IN ${ACTIVE} AND starts_at > now() RETURNING id, status, doctor_id, starts_at`,
            [request.params.id, request.user.id, request.body?.note?.trim() || null]);
        if (!appointment) {
            const {rows: [exists]} = await app.pg.query('SELECT 1 FROM appointments WHERE id = $1 AND patient_id = $2', [request.params.id, request.user.id]);
            if (!exists) throw new HttpError(404, 'not_found', 'Appointment not found.');
            throw new HttpError(409, 'cannot_cancel', 'This appointment can no longer be cancelled.');
        }
        await audit(app.pg, {actorId: request.user.id, action: 'appointment.cancelled_by_patient', targetId: appointment.id, ip: request.ip});
        await pushToUser(app, appointment.doctor_id, {title: ['Appointment cancelled by the patient', 'ألغى مريض موعده'], body: ['The time is free again.', 'أصبح الوقت متاحاً من جديد.'],
            url: '/dashboard', tag: `appointment-${appointment.id}`});
        await emailDoctor(app, appointment.doctor_id, 'cancelled', appointment.starts_at);
        await app.pg.query('UPDATE access_grants SET revoked_at = COALESCE(revoked_at, now()) WHERE appointment_id = $1', [appointment.id]);
        await notifyWaitlist(app, appointment.doctor_id, appointment.starts_at);
        return {appointment: {id: appointment.id, status: appointment.status}};
    });
}

// Email to the doctor next to the push (see doctorAlertEmail). A failed email never undoes the booking.
export async function emailDoctor(app, doctorId, kind, startsAt, from = null) {
    const {rows: [doctor]} = await app.pg.query('SELECT name, email, language FROM users WHERE id = $1', [doctorId]);
    if (!doctor?.email) return;
    await sendEmail(app, doctor.email, doctorAlertEmail(doctor, kind, smsTime(new Date(startsAt)), app.config.appOrigin, from && smsTime(new Date(from))));
}
