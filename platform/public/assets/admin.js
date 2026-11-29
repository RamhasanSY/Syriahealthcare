// Admin: review doctors and facilities (labs, imaging, hospitals, clinics), open their documents, approve / ask for changes / suspend.
document.addEventListener('DOMContentLoaded', async () => {
    const {$, tr, api, showError, busy} = Shc;
    // "changes" is not a status but a list: approved profiles whose new details wait for a decision.
    const STATUSES = {pending: ['Waiting for review', 'بانتظار المراجعة'], changes: ['Changes to review', 'تعديلات للمراجعة'],
        approved: ['Approved', 'معتمد'], rejected: ['Changes requested', 'مطلوب تعديلات'],
        suspended: ['Suspended', 'موقوف'], draft: ['Not sent yet', 'لم يُرسل بعد']};
    // The two groups share the review flow; they differ in endpoints, columns and fields.
    const GROUPS = {
        doctors: {
            api: '/api/admin/doctors', list: 'doctors', one: 'doctor', name: ['Doctor', 'الطبيب'], type: ['Specialty', 'الاختصاص'],
            empty: ['No doctors in this group.', 'لا يوجد أطباء في هذه الفئة.'],
            rowName: d => d.name, rowType: d => label('specialties', d.specialty),
            fields: [['email', 'Email', 'البريد الإلكتروني'], ['specialty', 'Specialty', 'الاختصاص'], ['governorate', 'Governorate', 'المحافظة'],
                ['area', 'City or area', 'المدينة أو المنطقة'], ['clinic_name', 'Clinic', 'العيادة'], ['clinic_address', 'Address', 'العنوان'],
                ['clinic_phone', 'Clinic phone', 'هاتف العيادة'], ['licence_number', 'Licence number', 'رقم الترخيص'], ['bio', 'Introduction', 'النبذة']],
            values: ({doctor, profile}) => ({...profile, email: doctor.email, specialty: label('specialties', profile.specialty), governorate: label('governorates', profile.governorate)}),
            title: ({doctor}) => doctor.name
        },
        facilities: {
            api: '/api/admin/facilities', list: 'facilities', one: 'facility', name: ['Facility', 'المنشأة'], type: ['Type', 'النوع'],
            empty: ['No facilities in this group.', 'لا توجد منشآت في هذه الفئة.'],
            rowName: f => f.facility_name || tr('(no name yet)', '(بلا اسم بعد)'), rowType: f => label('facilityKinds', f.kind),
            fields: [['kind', 'Type', 'النوع'], ['contact', 'Contact person', 'الشخص المسؤول'], ['email', 'Email', 'البريد الإلكتروني'],
                ['governorate', 'Governorate', 'المحافظة'], ['area', 'City or area', 'المدينة أو المنطقة'], ['address', 'Address', 'العنوان'],
                ['phone', 'Phone', 'الهاتف'], ['licence_number', 'Licence number', 'رقم الترخيص'], ['services', 'Services', 'الخدمات'],
                ['emergency', 'Emergency department', 'قسم إسعاف'], ['opening_hours', 'Opening hours', 'أوقات الدوام'], ['description', 'Description', 'الوصف']],
            values: ({facility, profile}) => ({...profile, contact: facility.name, email: facility.email, kind: label('facilityKinds', profile.kind),
                governorate: label('governorates', profile.governorate),
                services: profile.services.map(s => catalog?.facilityServices?.[profile.kind]?.[s] ? tr(...catalog.facilityServices[profile.kind][s]) : s).join(tr(', ', '، ')),
                emergency: ['hospital', 'clinic'].includes(profile.kind) ? (profile.emergency ? tr('Yes', 'نعم') : tr('No', 'لا')) : ''}),
            title: ({facility, profile}) => profile.facility_name || facility.name
        }
    };
    const ACTIONS = {'schedule.updated': ['Opening hours changed', 'غُيّرت أوقات الدوام'], 'records.listed': ['Patient files opened', 'فُتحت ملفات المرضى'],
        'password.reset': ['Password changed', 'غُيّرت كلمة المرور'], 'password.reset_requested': ['Password reset asked for', 'طُلبت إعادة تعيين كلمة المرور'],
        'account.deletion_requested': ['Asked to delete the account', 'طلب حذف الحساب'], 'appointments.ended_for_doctor': ['Upcoming appointments cancelled', 'أُلغيت المواعيد القادمة'],
        'account.name_changed': ['Name changed', 'غُيّر الاسم'], 'doctor.registered': ['Account created', 'إنشاء الحساب'], 'doctor.submitted': ['Sent for review', 'أُرسل للمراجعة'],
        'doctor.approved': ['Approved', 'اعتُمد'], 'doctor.rejected': ['Changes requested', 'طُلبت تعديلات'], 'doctor.suspended': ['Suspended', 'أُوقف'],
        'doctor.changed_after_approval': ['Edited after approval', 'عُدّل بعد الاعتماد'], 'document.uploaded': ['Document uploaded', 'رُفعت وثيقة'],
        'document.deleted': ['Document removed', 'حُذفت وثيقة'], 'document.viewed': ['Document opened', 'فُتحت وثيقة'],
        'facility.registered': ['Account created', 'إنشاء الحساب'], 'facility.submitted': ['Sent for review', 'أُرسل للمراجعة'],
        'facility.approved': ['Approved', 'اعتُمد'], 'facility.rejected': ['Changes requested', 'طُلبت تعديلات'], 'facility.suspended': ['Suspended', 'أُوقف'], 'account.disabled': ['Account switched off', 'أُوقف الحساب'], 'account.enabled': ['Account switched on again', 'أُعيد تفعيل الحساب'],
        'facility.changed_after_approval': ['Edited after approval', 'عُدّل بعد الاعتماد'],
        'doctor.change_pending': ['Changes sent for review', 'أُرسلت تعديلات للمراجعة'], 'doctor.change_accepted': ['Changes accepted', 'قُبلت التعديلات'],
        'doctor.change_rejected': ['Changes rejected', 'رُفضت التعديلات'], 'facility.change_pending': ['Changes sent for review', 'أُرسلت تعديلات للمراجعة'],
        'facility.change_accepted': ['Changes accepted', 'قُبلت التعديلات'], 'facility.change_rejected': ['Changes rejected', 'رُفضت التعديلات']};
    const KINDS = {licence: ['Licence', 'الترخيص'], syndicate: ['Syndicate card', 'بطاقة النقابة'], other: ['Other document', 'وثيقة أخرى']};
    let group = window.location.hash === '#facilities' ? 'facilities' : 'doctors';
    let status = 'pending', list = null, current = null, catalog = null;
    // Review checklist (src/review-checks.js): ticks belong to the profile on screen and survive a language switch.
    let ticked = new Set(), tickedFor = null;
    const G = () => GROUPS[group];

    const cat = await api('/api/catalog');
    catalog = cat.data;
    const label = (group, key) => key && catalog?.[group]?.[key] ? tr(...catalog[group][key]) : (key || '—');
    const when = iso => iso ? new Date(iso).toLocaleString(Shc.locale(), {dateStyle: 'medium', timeStyle: 'short'}) : '—';
    const el = (tag, text, cls) => Object.assign(document.createElement(tag), text !== undefined ? {textContent: text} : {}, cls ? {className: cls} : {});

    async function loadList() {
        const res = await api(`${G().api}?status=${status}`);
        if (res.status === 401) return window.location.assign('/staff?next=/admin');
        if (res.status === 403) return window.location.assign('/account');
        list = res.data;
        renderList();
    }

    function renderGroups() {
        document.querySelectorAll('#groupTabs [data-group]').forEach(b => {
            b.setAttribute('aria-selected', String(b.dataset.group === group));
            b.onclick = () => {
                if (group === b.dataset.group) return;
                group = b.dataset.group;
                history.replaceState(null, '', group === 'facilities' ? '#facilities' : '#');
                status = 'pending';
                current = null;
                list = null;
                renderGroups();
                loadList();
            };
        });
        $('colName').textContent = tr(...G().name);
        $('colType').textContent = tr(...G().type);
    }

    function renderTabs() {
        $('statusTabs').replaceChildren(...Object.keys(STATUSES).map(s => {
            const b = el('button', `${tr(...STATUSES[s])} (${list?.counts?.[s] || 0})`);
            b.type = 'button';
            b.setAttribute('role', 'tab');
            b.setAttribute('aria-selected', String(s === status));
            b.onclick = () => { status = s; current = null; loadList(); };
            return b;
        }));
    }

    function renderList() {
        renderTabs();
        $('detail').hidden = true;
        $('listPanel').hidden = false;
        renderGroups();
        const rows = list[G().list];
        $('doctorTable').hidden = !rows.length;
        $('listEmpty').hidden = rows.length > 0;
        $('listEmpty').textContent = tr(...G().empty);
        $('doctorRows').replaceChildren(...rows.map(d => {
            const tr_ = el('tr'), name = el('td'), strong = el('strong', G().rowName(d));
            strong.dir = 'auto';
            name.append(strong, el('br'), el('span', d.email, 'muted-small'));
            const open = el('button', tr('Review', 'مراجعة'), 'btn ghost');
            open.type = 'button';
            open.setAttribute('aria-label', tr('Review ', 'مراجعة ') + G().rowName(d));
            open.onclick = () => openDoctor(d.id);
            const action = el('td');
            action.append(open);
            tr_.append(name, el('td', G().rowType(d)), el('td', label('governorates', d.governorate)),
                el('td', when(d.submitted_at)), el('td', String(d.documents)), action);
            return tr_;
        }));
    }

    async function openDoctor(id) {
        const res = await api(`${G().api}/${id}`);
        if (!res.ok) return;
        current = res.data;
        renderDetail();
        $('detail').focus();
    }

    function renderDetail() {
        const {profile, documents, history} = current;
        $('listPanel').hidden = true;
        $('detail').hidden = false;
        if (!history.state?.detail) history.pushState({detail: true}, '');
        $('decisionError').hidden = true;
        $('detailName').textContent = G().title(current);
        $('detailStatus').replaceChildren(el('span', tr(...STATUSES[profile.status]), 'pill ' + (profile.status === 'approved' ? 'ok' : 'wait')));
        if (profile.review_note) $('detailStatus').append(el('span', ' ' + profile.review_note));
        const values = G().values(current);
        $('detailFields').replaceChildren(...G().fields.filter(([key]) => key !== 'emergency' || values.emergency).flatMap(([key, en, ar]) => {
            const dd = el('dd', values[key] || '—');
            dd.dir = ['email', 'clinic_phone', 'phone', 'licence_number'].includes(key) ? 'ltr' : 'auto';
            return [el('dt', tr(en, ar)), dd];
        }));
        $('detailDocs').replaceChildren(...(documents.length ? documents.map(d => {
            const li = el('li'), a = el('a', d.filename);
            a.href = '/api/admin/documents/' + d.id;
            a.target = '_blank';
            a.rel = 'noopener';
            a.dir = 'auto';
            li.append(a, el('span', `${tr(...KINDS[d.kind])} · ${Math.max(1, Math.round(d.size_bytes / 1024))} KB`, 'muted-small'));
            return li;
        }) : [el('li', tr('No documents uploaded.', 'لا توجد وثائق.'), 'empty-row')]));
        // Held changes: field, value now, proposed value. Codes (specialty, governorate) are shown with their names.
        const pending = current.pending ? Object.entries(current.pending) : [];
        const kind = current.profile?.kind;
        const shown = (key, value) => key === 'specialty' ? label('specialties', value) : key === 'governorate' ? label('governorates', value)
            : key === 'services' ? (value || []).map(s => catalog?.facilityServices?.[kind]?.[s] ? tr(...catalog.facilityServices[kind][s]) : s).join(tr(', ', '، ')) || '—'
            : typeof value === 'boolean' ? (value ? tr('Yes', 'نعم') : tr('No', 'لا')) : (value || '—');
        $('changesBox').hidden = !pending.length;
        $('changesRows').replaceChildren(...pending.map(([key, change]) => {
            const field = G().fields.find(([k]) => k === key);
            const row = el('tr'), now = el('td', shown(key, change.current)), next = el('td', shown(key, change.proposed));
            now.dir = next.dir = 'auto';
            row.append(el('td', field ? tr(field[1], field[2]) : key), now, next);
            return row;
        }));
        $('approve').hidden = !['pending', 'suspended'].includes(profile.status);
        const shownId = current[G().one].id;
        if (tickedFor !== shownId) [ticked, tickedFor] = [new Set(), shownId];
        $('reviewChecks').hidden = $('approve').hidden;
        $('reviewCheckList').replaceChildren(...Object.entries(current.review_checks || {}).map(([key, text]) => {
            const row = el('label', '', 'check'), box = el('input');
            box.type = 'checkbox';
            box.id = 'check-' + key;
            box.checked = ticked.has(key);
            box.addEventListener('change', () => {
                box.checked ? ticked.add(key) : ticked.delete(key);
                $('decisionError').hidden = true;
            });
            row.htmlFor = box.id;
            row.append(box, el('span', tr(...text)));
            return row;
        }));
        $('reject').hidden = profile.status !== 'pending';
        $('suspend').hidden = profile.status !== 'approved';
        const account = current[G().one];
        $('disableAccount').hidden = Boolean(account.disabled_at);
        $('enableAccount').hidden = !account.disabled_at;
        if (account.disabled_at) $('detailStatus').append(el('span', tr('Account switched off', 'الحساب موقوف'), 'pill wait'));
        $('history').replaceChildren(...history.map(h => {
            const li = el('li');
            li.append(el('time', when(h.created_at)), el('span', ' ' + (ACTIONS[h.action] ? tr(...ACTIONS[h.action]) : h.action) + (h.actor_name ? ' · ' + h.actor_name : '')));
            if (h.details?.checks) li.append(el('span', tr(' · every check ticked', ' · كل بنود التحقق مؤشَّرة'), 'muted-small'));
            if (h.details?.note) li.append(el('q', h.details.note));
            return li;
        }));
    }

    // action: approve, reject, suspend, or changes/accept, changes/reject (button ids acceptChanges, rejectChanges).
    async function decide(action, buttonId = action) {
        $('decisionError').hidden = true;
        if (action === 'suspend' && !window.confirm(tr('Suspend this profile? It disappears from patients, and upcoming appointments are cancelled.',
            'إيقاف هذا الملف؟ يختفي عن المرضى وتُلغى المواعيد القادمة.'))) return;
        const keys = Object.keys(current.review_checks || {});
        const unticked = keys.find(key => !ticked.has(key));
        if (action === 'approve' && unticked) {
            showError('decisionError', {error: 'checks_required', en: 'Tick every check before approving.', ar: 'ضع علامة على كل بنود التحقق قبل الاعتماد.'});
            return $('check-' + unticked).focus();
        }
        const button = $(buttonId);
        busy(button, true);
        const id = current[G().one].id;
        const res = await api(`${G().api}/${id}/${action}`, {note: $('note').value, ...(action === 'approve' ? {checks: keys} : {})});
        busy(button, false);
        if (!res.ok) return showError('decisionError', res.data);
        $('note').value = '';
        if (action === 'approve') ticked = new Set();
        await openDoctor(id);
        const refreshed = await api(`${G().api}?status=${status}`);
        if (refreshed.ok) {
            list = refreshed.data;
            renderTabs();
        }
    }
    // Switching the whole account off or on goes to /api/admin/users, for doctors and facilities alike.
    async function setAccount(disable) {
        $('decisionError').hidden = true;
        if (disable && !window.confirm(tr('Switch off this whole account? The person is signed out at once and cannot sign in.',
            'إيقاف هذا الحساب بالكامل؟ يُسجَّل خروج صاحبه فوراً ولا يستطيع الدخول.'))) return;
        const button = $(disable ? 'disableAccount' : 'enableAccount');
        busy(button, true);
        const id = current[G().one].id;
        const res = await api(`/api/admin/users/${id}/${disable ? 'disable' : 'enable'}`, {note: $('note').value});
        busy(button, false);
        if (!res.ok) return showError('decisionError', res.data);
        $('note').value = '';
        await openDoctor(id);
    }
    $('disableAccount').addEventListener('click', () => setAccount(true));
    $('enableAccount').addEventListener('click', () => setAccount(false));
    ['approve', 'reject', 'suspend'].forEach(a => $(a).addEventListener('click', () => decide(a)));
    $('acceptChanges').addEventListener('click', () => decide('changes/accept', 'acceptChanges'));
    $('rejectChanges').addEventListener('click', () => decide('changes/reject', 'rejectChanges'));
    $('backToList').addEventListener('click', () => history.state?.detail ? history.back() : (current = null, loadList()));
    window.addEventListener('popstate', () => { if (current) { current = null; loadList(); } });
    document.addEventListener('shc:language', () => { renderGroups(); current ? renderDetail() : list && renderList(); });
    renderGroups();
    loadList();
});
