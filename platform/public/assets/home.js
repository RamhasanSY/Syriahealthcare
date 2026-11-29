// Start page: everyone sees the services; whoever is signed in also gets their own shortcuts instead of the sign-in cards.
document.addEventListener('DOMContentLoaded', async () => {
    const {$, tr, api} = Shc;
    const LINKS = {
        patient: [['/appointments', 'My appointments', 'مواعيدي'], ['/account', 'My account', 'حسابي']],
        doctor: [['/dashboard', 'Appointments', 'المواعيد'], ['/schedule', 'Opening hours', 'أوقات الدوام'], ['/doctor', 'My profile', 'ملفي'], ['/account', 'My account', 'حسابي']],
        facility: [['/facility', 'My facility', 'منشأتي'], ['/account', 'My account', 'حسابي']],
        admin: [['/admin', 'Administration', 'الإدارة'], ['/account', 'My account', 'حسابي']]
    };
    const me = await api('/api/me');
    // Offline: the services stay; sign-in cards only when we know nobody is signed in.
    if (me.status === 0) return;
    if (!me.ok) return;
    const user = me.data.user;
    const render = () => {
        $('greeting').textContent = tr(`Hello, ${user.name}`, `مرحباً، ${user.name}`);
        $('myLinks').replaceChildren(...(LINKS[user.role] || []).map(([href, en, ar], i) =>
            Object.assign(document.createElement('a'), {href, className: i ? 'btn ghost' : 'btn', textContent: tr(en, ar)})));
    };
    for (const attr of ['data-en', 'data-ar']) $('greeting').removeAttribute(attr);  // the greeting is ours now, not the fixed text
    $('signIn').hidden = true;
    $('signedIn').hidden = false;
    render();
    document.addEventListener('shc:language', render);
});
