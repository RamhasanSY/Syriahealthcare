// Shared by every platform page: language switch, API calls and small helpers.
const Shc = (() => {
    'use strict';
    let lang = 'ar';
    try { lang = localStorage.getItem('shc-lang') === 'en' ? 'en' : 'ar'; } catch (_) {}
    const $ = id => document.getElementById(id);
    const shownErrors = new Map();  // error messages, re-translated when the language changes
    const tr = (en, ar) => lang === 'ar' ? ar : en;

    // Server messages are in English; the most common ones are translated here.
    const arabic = {
        invalid_phone: 'أدخل رقم هاتف صحيحاً، مثل 0912 345 678 أو 011 234 5678.',
        too_many_codes: 'طلبت رموزاً كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.',
        too_many_codes_today: 'طلبت رموزاً كثيرة اليوم. حاول مجدداً غداً.',
        sms_failed: 'تعذر إرسال الرسالة. حاول مجدداً بعد دقيقة.',
        code_expired: 'انتهت صلاحية الرمز. اطلب رمزاً جديداً.',
        too_many_attempts: 'أدخلت رموزاً خاطئة كثيرة. اطلب رمزاً جديداً.',
        wrong_code: 'الرمز غير صحيح.',
        code_length: 'يتكون الرمز من 6 أرقام.',
        invalid_for_name: 'اكتب اسم الشخص الذي سيحضر، أو اترك الحقل فارغاً.',
        invalid_name: 'اكتب اسمك (حرفان على الأقل).',
        invalid_scope: 'يمكن للمخابر ومراكز الأشعة فقط إرسال النتائج. أزل هذا الخيار.',
        arrival_outside_window: 'اختاروا وقت وصول ضمن الفترة التي طلبها المريض.',
        visit_not_yet: 'هذه الزيارة في يوم لاحق. علّموها كمنجزة في يوم الزيارة.',
        profile_required: 'اكتب اسمك (حرفان على الأقل) ووافق على سياسة الخصوصية.',
        mail_failed: 'تعذر إرسال البريد. تحقق من العنوان وحاول مجدداً بعد دقيقة.',
        try_later: 'طلبات دخول كثيرة الآن. حاول مجدداً بعد بضع دقائق.',
        phone_signin_unavailable: 'الدخول برقم الجوال غير متاح بعد. يرجى الدخول بالبريد الإلكتروني.',
        use_password: 'هذا البريد مرتبط بحساب طبيب أو منشأة. سجّل الدخول بكلمة المرور.',
        use_sign_in: 'أُنشئ حساب بهذا البريد في هذه الأثناء. يرجى تسجيل الدخول.',
        use_email: 'هذا الرقم مرتبط بحساب طبيب أو منشأة أو موظف. سجّل الدخول بالبريد الإلكتروني.',
        disabled: 'تم إيقاف هذا الحساب. يرجى التواصل مع الدعم.',
        invalid_email: 'أدخل بريداً إلكترونياً صحيحاً.',
        invalid_name: 'أدخل اسمك الكامل.',
        weak_password: 'يجب أن تتكون كلمة المرور من 10 أحرف على الأقل.',
        consent_required: 'يرجى الموافقة على الشروط وسياسة الخصوصية.',
        email_taken: 'يوجد حساب بهذا البريد. يرجى تسجيل الدخول.',
        locked: 'محاولات فاشلة كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.',
        wrong_credentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
        signin_required: 'يرجى تسجيل الدخول.',
        rate_limited: 'طلبات كثيرة. انتظر قليلاً ثم حاول مجدداً.',
        invalid_request: 'بعض الحقول ناقصة أو غير صحيحة.',
        server_error: 'حدث خطأ. حاول مجدداً.',
        network: 'تعذر الاتصال. تحقق من الإنترنت وحاول مجدداً.',
        forbidden: 'لا تملك صلاحية الوصول إلى هذه الصفحة.',
        invalid_specialty: 'اختر اختصاصاً من القائمة.',
        invalid_governorate: 'اختر محافظة من القائمة.',
        too_long: 'أحد الحقول أطول من المسموح.',
        suspended: 'ملفك موقوف. يرجى التواصل مع الدعم.',
        own_account: 'لا يمكنك إيقاف حسابك أنت.',
        pdf_encrypted: 'ملف PDF هذا محمي أو مشفّر ولا يمكن فحصه. احفظه دون حماية أو التقط صورة له بدلاً من ذلك.',
        pdf_unsupported: 'ملف PDF هذا مبني بطريقة غير معتادة ولا يمكن فحصه. اطبعه إلى ملف PDF جديد أو التقط صورة له بدلاً من ذلك.',
        lab_not_approved: 'يجب اعتماد منشأتكم أولاً.',
        not_a_lab: 'هذه الصفحة للمخابر ومراكز الأشعة فقط.',
        invalid_test_name: 'أدخل اسم التحليل.',
        test_exists: 'هذا التحليل موجود في قائمة الأسعار مسبقاً.',
        too_many_tests: 'يمكن إضافة 300 تحليل كحد أقصى.',
        invalid_address: 'اكتب العنوان بحيث يستطيع المخبر الوصول إليك.',
        too_many_visits: 'لديك 3 زيارات منزلية مفتوحة. ألغِ واحدة أولاً.',
        file_consent_required: 'يرجى الموافقة على حفظ الملف الصحي أولاً.',
        invalid_items: 'بعض المستندات المختارة لم تعد موجودة. يرجى إعادة تحميل الصفحة.',
        second_factor_required: 'يرجى تأكيد هويتك بالرمز المرسل إلى بريدك الإلكتروني.',
        doctor_not_approved: 'يجب اعتماد ملفك أولاً.',
        already_reported: 'راجعت الإدارة هذا التقييم بعد إبلاغ سابق، ولا يمكن الإبلاغ عنه مرة أخرى.',
        busy: 'ما زال طلب آخر قيد التنفيذ. يرجى المحاولة مرة أخرى بعد لحظة.',
        share_code_invalid: 'لم يعد هذا الرمز صالحاً. اطلب من المريض عرض رمز جديد.',
        sharing_unavailable: 'المشاركة غير متاحة بعد.',
        documents_locked: 'لا يمكن تعديل الوثائق أثناء المراجعة أو بعد الاعتماد. يرجى التواصل مع الدعم.',
        too_many_documents: 'يمكنك رفع 6 وثائق كحد أقصى.',
        no_file: 'اختر ملفاً لرفعه.',
        invalid_kind: 'اختر نوع الوثيقة.',
        file_too_large: 'حجم الملف أكبر من 5 ميغابايت.',
        invalid_file_type: 'ارفع ملف PDF أو JPG أو PNG.',
        // Health file (file.html)
        active_pdf: 'يحتوي ملف PDF هذا على محتوى نشط ولا يمكن رفعه. اطبعه إلى ملف PDF جديد أو التقط صورة له بدلاً من ذلك.',
        invalid_file: 'هذا الملف تالف ولا يمكن قراءته.',
        too_many_pages: 'يمكنك رفع 10 صفحات كحد أقصى في المرة الواحدة.',
        too_many_pages_today: 'يمكنك رفع 30 صفحة كحد أقصى في اليوم. تابع غداً.',
        invalid_category: 'اختر نوع الوثيقة.',
        invalid_document_title: 'أعطِ الوثيقة اسماً قصيراً (حرفان على الأقل).',
        invalid_date: 'التاريخ غير صحيح أو خارج المدة المسموحة. تحقق منه وحاول مجدداً.',
        too_many_file_entries: 'يمكن حفظ 100 وثيقة كحد أقصى في كل ملف. احذف وثائق قديمة أولاً.',
        storage_full: 'لم تعد هناك مساحة في هذا الملف (200 ميغابايت). احذف وثائق قديمة أولاً.',
        image_unreadable: 'تعذرت قراءة هذه الصورة. استخدم صورة JPG أو PNG أو ملف PDF.',
        pages_not_ready: 'انتظر حتى تجهز كل الصفحات.',
        page_problem: 'احذف الصفحات التي فيها مشكلة أولاً.',
        consent_unticked: 'ضع علامة في المربع للموافقة أولاً.',
        restore_expired: 'لم يعد بالإمكان استعادة هذه الوثيقة.',
        not_a_child: 'ملفات الأطفال لمن هم دون 18 عاماً. أدخل تاريخ الميلاد.',
        too_many_children: 'يمكنك إضافة 10 ملفات أطفال كحد أقصى.',
        code_format: 'يتكون الرمز من 12 حرفاً ورقماً، مثل ABCD-EFGH-JKLM.',
        check_format: 'أدخل سنة الميلاد (4 أرقام) أو آخر 3 أرقام من رقم الجوال.',
        wrong_check: 'سنة الميلاد أو آخر 3 أرقام لا تطابق ما أدخله المخبر.',
        claim_locked: 'محاولات خاطئة كثيرة. اطلب ورقة جديدة من المخبر.',
        already_claimed: 'هذه النتيجة موجودة في ملف صحي آخر. إذا كانت نتيجتك فعلاً، يمكنك الإبلاغ عن ذلك.',
        invalid_birth_year: 'أدخل سنة الميلاد بأربعة أرقام، مثلاً 1985.',
        already_submitted: 'أُرسل ملفك للمراجعة مسبقاً.',
        licence_required: 'يرجى رفع ترخيص مزاولة المهنة أولاً.',
        facility_licence_required: 'يرجى رفع ترخيص المنشأة أولاً.',
        invalid_service: 'اختر الخدمات من القائمة.',
        note_required: 'يرجى كتابة سبب مختصر.',
        checks_required: 'ضع علامة على كل بنود التحقق قبل الاعتماد.',
        wrong_status: 'لا يمكن تنفيذ هذا الإجراء في حالة الملف الحالية.',
        not_found: 'غير موجود.',
        invalid_time: 'اختر وقتاً من القائمة.',
        slot_taken: 'لم يعد هذا الوقت متاحاً. يرجى اختيار وقت آخر.',
        patient_busy: 'لديك موعد آخر في هذا الوقت.',
        too_many_active: 'لديك 5 مواعيد قادمة. ألغِ أحدها قبل حجز موعد جديد.',
        too_many_with_doctor: 'لديك مواعيد قادمة مع هذا الطبيب مسبقاً.',
        too_many_bookings: 'حجوزات كثيرة في وقت قصير. حاول لاحقاً.',
        cannot_cancel: 'لم يعد بالإمكان إلغاء هذا الموعد.',
        not_started: 'يمكنك تسجيل الموعد فقط بعد بدئه.',
        reset_invalid: 'هذا الرابط غير صالح أو انتهت صلاحيته. يرجى طلب رابط جديد.',
        password_mismatch: 'كلمتا المرور غير متطابقتين.',
        invalid_patient_name: 'أدخل اسم المريض الكامل.',
        invalid_title: 'أدخل اسم التحليل، مثلاً: تعداد دم كامل.',
        code_invalid: 'هذا الرمز غير صالح. تحقق منه أو اطلب رمزاً جديداً من المخبر.',
        // Notifications (account.html)
        push_unavailable: 'الإشعارات غير متاحة بعد.',
        push_denied: 'رفض المتصفح الإشعارات. اسمح بها من إعدادات المتصفح لهذا الموقع ثم حاول مجدداً.',
        push_failed: 'تعذر تفعيل الإشعارات على هذا الجهاز. حاول مجدداً لاحقاً.',
        invalid_endpoint: 'لا يستطيع هذا المتصفح استقبال إشعارات صحة تك.',
        // Appointments: moving and waiting list
        cannot_reschedule: 'لم يعد بالإمكان نقل هذا الموعد.',
        too_many_reschedules: 'يمكن نقل الموعد 3 مرات فقط. ألغِه واحجز موعداً جديداً.',
        too_many_waitlist: 'يمكنك الانتظار لدى 3 أطباء كحد أقصى في الوقت نفسه.',
        // Blood donation (blood.html, blood-requests.html)
        not_a_blood_bank: 'نداءات التبرع لبنوك الدم والمشافي فقط.',
        facility_not_approved: 'يجب اعتماد منشأتكم أولاً.',
        // Software connections (connect.html)
        invalid_software: 'اكتبوا اسم برنامجكم.',
        already_requested: 'طلبتم ربطاً من قبل. سنتواصل معكم.',
        too_many_requests: 'يمكن فتح 10 نداءات كحد أقصى. أغلقوا نداءً أولاً.',
        donor_required: 'سجّل متبرعاً أولاً.',
        blood_type_mismatch: 'زمرتك الدموية لا تناسب هذا النداء.',
        too_many_responses: 'استجبت لنداءات كثيرة اليوم. حاول غداً.',
        choose_blood_type: 'اختر زمرة دموية واحدة على الأقل.',
        // Pharmacy duties (duties.html)
        not_a_pharmacy: 'أوقات المناوبة للصيدليات فقط.',
        invalid_duty_time: 'يجب أن تنتهي المناوبة في وقت غير وقت بدايتها.',
        too_many_duties: 'يمكن إدخال 120 مناوبة قادمة كحد أقصى.',
        duty_overlap: 'تتداخل هذه المناوبة مع مناوبة أدخلتموها مسبقاً.',
        // Lab packages (lab-packages.html)
        invalid_package_name: 'أعطِ الباقة اسماً.',
        invalid_topic: 'اختر موضوعاً من القائمة.',
        invalid_price: 'أدخل سعر الباقة بالليرة السورية.',
        too_few_tests: 'اختر تحليلين على الأقل من قائمة أسعاركم.',
        invalid_tests: 'بعض التحاليل لم تعد في قائمة أسعاركم. يرجى إعادة تحميل الصفحة.',
        package_exists: 'توجد باقة بهذا الاسم مسبقاً.',
        too_many_packages: 'يمكن إنشاء 30 باقة كحد أقصى.',
        // Medicines (medications.html)
        invalid_medicine_name: 'اكتب اسم الدواء.',
        invalid_times: 'أضف وقتاً واحداً على الأقل.',
        too_many_medicines: 'يمكن حفظ 20 دواءً كحد أقصى لكل ملف.',
        invalid_dose: 'هذا ليس أحد أوقات هذا الدواء.',
        // Reviews
        not_completed: 'يمكنك التقييم بعد أن يسجّل الطبيب الموعد منجزاً.',
        review_too_late: 'يمكن التقييم خلال 60 يوماً بعد الموعد.',
        already_reviewed: 'قيّمت هذا الموعد مسبقاً.',
        // Video consultations
        video_unavailable: 'لا يقدّم هذا الطبيب استشارات بالفيديو.',
        video_not_open: 'تُفتح المكالمة قبل الموعد بـ15 دقيقة.'
    };

    function applyLanguage() {
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        document.querySelectorAll('[data-en]').forEach(n => { n.textContent = lang === 'ar' ? n.dataset.ar : n.dataset.en; });
        document.querySelectorAll('[data-placeholder-en]').forEach(n => { n.placeholder = n.getAttribute('data-placeholder-' + lang); });
        const t = document.documentElement.dataset;
        if (t.titleEn) document.title = tr(t.titleEn, t.titleAr);
        const toggle = $('langToggle');
        if (toggle) {
            toggle.textContent = tr('العربية', 'English');
            toggle.lang = tr('ar', 'en');
        }
        shownErrors.forEach((data, id) => { if (!$(id).hidden) $(id).textContent = errorText(data); });
        document.dispatchEvent(new Event('shc:language'));
    }

    async function api(path, body) {
        let response;
        try {
            response = await fetch(path, body === undefined ? {credentials: 'same-origin'} : {
                method: 'POST', credentials: 'same-origin',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
            });
        } catch (_) {
            return {ok: false, status: 0, data: {error: 'network', message: 'Could not connect. Check your internet and try again.'}};
        }
        const data = await response.json().catch(() => ({}));
        return {ok: response.ok, status: response.status, data};
    }

    // A page can pass its own wording in both languages ({en, ar}); it follows a later language switch too.
    const errorText = data => data.en ? tr(data.en, data.ar || data.en)
        : lang === 'ar' && arabic[data.error] ? arabic[data.error] : data.message || tr('Something went wrong.', 'حدث خطأ.');

    function showError(id, data) {
        const box = $(id);
        shownErrors.set(id, data);
        box.textContent = errorText(data);
        box.hidden = false;
        box.focus?.();
    }

    function busy(button, on) {
        button.disabled = on;
        button.setAttribute('aria-busy', String(on));
    }

    document.addEventListener('DOMContentLoaded', () => {
        $('langToggle')?.addEventListener('click', () => {
            lang = lang === 'ar' ? 'en' : 'ar';
            try { localStorage.setItem('shc-lang', lang); } catch (_) {}
            applyLanguage();
        });
        applyLanguage();
        setUpInstall();
    });

    // The platform can be installed like an app. sw.js saves only page frames, never data from /api/.
    if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    function setUpInstall() {
        const box = $('installApp');
        if (!box) return;
        let prompt = null;
        const show = (button, ios) => {
            $('installButton').hidden = !button;
            $('installIos').hidden = !ios;
            box.hidden = !button && !ios;
        };
        const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
        // iPhones have no install prompt: point to Share → Add to Home Screen in Safari.
        if (!installed && /iPhone|iPod/.test(navigator.userAgent)) show(false, true);
        window.addEventListener('beforeinstallprompt', event => {
            event.preventDefault();
            prompt = event;
            show(true, false);
        });
        $('installButton').addEventListener('click', async () => {
            if (!prompt) return;
            prompt.prompt();
            await prompt.userChoice.catch(() => {});
            prompt = null;
            show(false, false);
        });
        window.addEventListener('appinstalled', () => show(false, false));
    }
    // Health file: the profile names and SyriaHC patient numbers are kept on this device, so the number shows without
    // internet. Never anything medical. Signing out removes them (account.js).
    const PROFILES_KEY = 'shc-file-profiles';
    function saveProfiles(profiles) {
        const list = profiles.map(({id, name, patient_number, relationship}) => ({id, name, patient_number, relationship}));
        try { localStorage.setItem(PROFILES_KEY, JSON.stringify(list)); } catch (_) {}
    }
    function savedProfiles() {
        try {
            const list = JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]');
            return Array.isArray(list) ? list.filter(p => p && typeof p.patient_number === 'string' && typeof p.name === 'string') : [];
        } catch (_) {
            return [];
        }
    }
    function forgetProfiles() {
        try { localStorage.removeItem(PROFILES_KEY); } catch (_) {}
    }
    // Measured values of a lab result as an accessible table: test, value, unit, reference range, flag.
    // The flag is written out (not only a colour or an arrow), so a screen reader says "high" or "low".
    const FLAGS = {HH: ['Critically high', 'مرتفع جداً'], H: ['High', 'مرتفع'], LL: ['Critically low', 'منخفض جداً'], L: ['Low', 'منخفض'],
        A: ['Abnormal', 'غير طبيعي'], AA: ['Critically abnormal', 'غير طبيعي جداً'], N: ['Normal', 'طبيعي']};
    function valuesTable(values, caption) {
        const make = (tag, text, cls) => {
            const node = document.createElement(tag);
            if (text !== undefined) node.textContent = text;
            if (cls) node.className = cls;
            return node;
        };
        const table = make('table', undefined, 'values');
        table.append(make('caption', caption));
        const head = make('tr');
        for (const [en, ar] of [['Test', 'التحليل'], ['Value', 'القيمة'], ['Normal range', 'المجال الطبيعي'], ['Result', 'التقييم']]) {
            const th = make('th', tr(en, ar));
            th.scope = 'col';
            head.append(th);
        }
        table.append(make('thead'), make('tbody'));
        table.tHead.append(head);
        for (const v of values) {
            const row = make('tr', undefined, v.flag && v.flag !== 'N' ? 'flag-' + v.flag.toLowerCase() : '');
            const name = make('th', v.name);
            name.scope = 'row';
            name.dir = 'auto';
            // Value and unit together ("240 mg/dL"), so the table fits on a phone.
            const value = make('td', undefined, 'num');
            value.dir = 'ltr';
            value.append(make('strong', v.value), v.unit ? ' ' + v.unit : '');
            const range = make('td', v.range ? v.range + (v.unit ? ' ' + v.unit : '') : '');
            range.dir = 'ltr';
            const flag = make('td', v.flag ? tr(...FLAGS[v.flag]) + (v.flag_calculated ? '*' : '') : '—');
            row.append(name, value, range, flag);
            table.tBodies[0].append(row);
        }
        if (!values.some(v => v.flag_calculated)) return table;
        // A short star in the table, the explanation once below it.
        const box = document.createDocumentFragment();
        box.append(table, make('p', tr('* Worked out from the normal range; the lab did not mark this value.', '* حُسب من المجال الطبيعي؛ لم يحدد المخبر تقييم هذه القيمة.'), 'hint'));
        return box;
    }
    // A button that loads the values from `url` once and shows or hides the table under it.
    function valuesButton(url, title) {
        const wrap = document.createElement('div');
        wrap.className = 'values-wrap';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'link-btn';
        button.setAttribute('aria-expanded', 'false');
        const label = () => { button.textContent = button.getAttribute('aria-expanded') === 'true' ? tr('Hide values', 'إخفاء القيم') : tr('Show values', 'عرض القيم'); };
        label();
        const box = document.createElement('div');
        box.className = 'values-box';
        box.hidden = true;
        let values = null;
        button.addEventListener('click', async () => {
            if (!values) {
                busy(button, true);
                const res = await api(url);
                busy(button, false);
                if (!res.ok) {
                    box.hidden = false;
                    box.textContent = errorText(res.data);
                    return;
                }
                values = res.data.values;
            }
            const open = button.getAttribute('aria-expanded') !== 'true';
            button.setAttribute('aria-expanded', String(open));
            box.hidden = !open;
            if (open) box.replaceChildren(valuesTable(values, tr(`Values: ${title}`, `القيم: ${title}`)));
            label();
        });
        document.addEventListener('shc:language', () => { label(); if (values && !box.hidden) box.replaceChildren(valuesTable(values, tr(`Values: ${title}`, `القيم: ${title}`))); });
        wrap.append(button, box);
        return wrap;
    }
    // Where to go after signing in: only a page of this site. The browser drops tabs and line breaks from addresses, so
    // "/%09/evil.example" would become "//evil.example"; such characters and backslashes are refused outright.
    function localNext(fallback = '/account') {
        const next = new URLSearchParams(window.location.search).get('next') || '';
        if (!next.startsWith('/') || /[\t\n\r\\]/.test(next)) return fallback;
        try {
            const url = new URL(next, window.location.origin);
            return url.origin === window.location.origin ? url.pathname + url.search + url.hash : fallback;
        } catch (_) {
            return fallback;
        }
    }
    // ---- Notifications on this device (Web Push, src/push.js) ----
    const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const keyBytes = text => {
        const raw = atob((text + '='.repeat((4 - text.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
        return Uint8Array.from(raw, c => c.charCodeAt(0));
    };
    async function pushSubscription() {
        if (!pushSupported()) return null;
        const registration = await navigator.serviceWorker.ready;
        return registration.pushManager.getSubscription();
    }
    // 'unsupported' (old browser, or iPhone outside the installed app), 'unavailable' (not offered yet), 'denied', 'off' or 'on'.
    async function pushState() {
        if (!pushSupported()) return 'unsupported';
        const key = await api('/api/push/key');
        if (!key.ok || !key.data.available) return 'unavailable';
        if (Notification.permission === 'denied') return 'denied';
        const subscription = await pushSubscription().catch(() => null);
        if (!subscription) return 'off';
        // Tell the server again: it may have forgotten this device, or someone else used it before.
        await api('/api/push/subscribe', subscription.toJSON());
        return 'on';
    }
    async function enablePush() {
        const key = await api('/api/push/key');
        if (!key.ok || !key.data.available) return {ok: false, data: {error: 'push_unavailable', message: 'Notifications are not available yet.'}};
        if (await Notification.requestPermission() !== 'granted') {
            return {ok: false, data: {error: 'push_denied', message: 'The browser blocked notifications. Allow them for this site in the browser settings, then try again.'}};
        }
        try {
            const registration = await navigator.serviceWorker.ready;
            const subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: keyBytes(key.data.public_key)});
            return api('/api/push/subscribe', subscription.toJSON());
        } catch (_) {
            return {ok: false, data: {error: 'push_failed', message: 'Notifications could not be turned on for this device. Please try again later.'}};
        }
    }
    // Turns notifications off for this device, on the server too (used when signing out).
    async function disablePush() {
        const subscription = await pushSubscription().catch(() => null);
        if (!subscription) return;
        await api('/api/push/unsubscribe', {endpoint: subscription.endpoint});
        await subscription.unsubscribe().catch(() => {});
    }
    // A new sign-in on this device: nothing the previous person left (saved patient numbers, cached pages, their
    // notifications) stays. Unsubscribing here makes the push service forget the device, so the server drops it too.
    const DEVICE_USER = 'shc-device-user';
    async function freshDevice(userId = null) {
        let previous = null;
        try { previous = localStorage.getItem(DEVICE_USER); } catch (_) {}
        try { userId ? localStorage.setItem(DEVICE_USER, userId) : localStorage.removeItem(DEVICE_USER); } catch (_) {}
        if (userId && previous === userId) return;  // the same person again: nothing of anyone else's is here
        forgetProfiles();
        try {
            for (const key of await caches.keys()) if (key.startsWith('shc-app-')) await caches.delete(key);
        } catch (_) {}
        try {
            const subscription = await pushSubscription();
            await subscription?.unsubscribe();
        } catch (_) {}
    }
    // Reads the part after "#" of the address; a malformed "%" must not break the page.
    function hashValue() {
        try { return decodeURIComponent(window.location.hash.slice(1)); } catch (_) { return ''; }
    }
    // Arabic and Persian keyboards type ٠١٢٣ / ۰۱۲۳; codes and numbers are checked as 0123. Everything else is dropped.
    const digits = text => String(text ?? '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x0660)
        .replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x06F0).replace(/\D/g, '');
    // A six-digit code typed on any keyboard, or an error the page can show as it is.
    const codeFrom = input => {
        const code = digits(input.value);
        return code.length === 6 ? {code} : {error: {error: 'code_length', message: 'The code has 6 digits.'}};
    };

    // Counts in sentences. English: [one, other]. Arabic: [1, 2, 3–10, 11 and more], as Arabic grammar wants
    // ("صيدلية واحدة", "صيدليتان", "3 صيدليات", "11 صيدلية"). {n} stands for the number.
    const plural = (n, en, ar) => {
        const forms = lang === 'ar' ? ar : en;
        const i = lang === 'ar' ? (n === 1 ? 0 : n === 2 ? 1 : n % 100 >= 3 && n % 100 <= 10 ? 2 : 3) : (n === 1 ? 0 : 1);
        return forms[Math.min(i, forms.length - 1)].replace('{n}', String(n));
    };
    // Dates and numbers: Syrian month names (كانون الأول) with the same digits as everywhere else on the page (0–9).
    const locale = () => lang === 'ar' ? 'ar-SY-u-nu-latn' : 'en-GB';

    return {$, tr, api, showError, busy, digits, codeFrom, plural, locale, saveProfiles, savedProfiles, forgetProfiles, valuesTable, valuesButton, localNext, freshDevice, hashValue,
        pushState, enablePush, disablePush,
        get lang() { return lang; }};
})();
