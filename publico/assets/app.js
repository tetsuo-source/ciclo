'use strict';

const API_URL = 'api.php';
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');

const phaseNames = [
    'Diagnóstico y énfasis', 'Propuesta de actividades', 'Selección de actividades',
    'Organización de actividades', 'Diseño y preparación', 'Realización y evaluación'
];
const phaseHelp = [
    'Registra cómo se recogieron las opiniones y dónde quedó aprobado el énfasis.',
    'Registra la metodología, los equipos que participaron y las propuestas obtenidas.',
    'Registra los criterios, el resultado del juego democrático y el acuerdo de Asamblea.',
    'Registra el equilibrio entre actividades fijas y variables y la aprobación del calendario.',
    'Registra la revisión de las Hojas de Ruta, responsables y medidas de seguridad.',
    'Registra los resultados educativos, evidencias y mejoras para el próximo ciclo.'
];
const sections = {
    overview: ['◫', 'Resumen'],
    phases: ['◈', 'Etapas del ciclo'],
    activities: ['✦', 'Actividades'],
    calendar: ['▦', 'Calendario'],
    progression: ['◇', 'Progresión personal'],
    plan: ['☷', 'Plan de acción'],
    history: ['◷', 'Bitácora']
};
const phases = {pending: 'Pendiente', active: 'En curso', done: 'Completada'};
const activities = {
    proposed: 'Propuesta', selected: 'Seleccionada', scheduled: 'Calendarizada', prepared: 'Preparada',
    done: 'Realizada', evaluated: 'Evaluada', rejected: 'No seleccionada', cancelled: 'Cancelada'
};
const types = {fixed: 'Fija', variable: 'Variable'};
const roleLabels = {admin: 'Administrador', editor: 'Editor', viewer: 'Solo lectura'};
const eventNames = {cycle: 'Ciclo', phase: 'Etapa', activity: 'Actividad', commitment: 'Compromiso', progression: 'Progresión', note: 'Nota'};

const store = {
    session: null,
    cycles: [],
    data: null,
    users: [],
    tokens: [],
    lastToken: null,
    page: 'overview',
    month: '',
    scope: '',
    status: ''
};
let noticeTimer;
let selectionVersion = 0;

const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const isAdmin = () => store.session?.user?.role === 'admin';
const canEdit = () => ['admin', 'editor'].includes(store.session?.user?.role);
const isClosed = () => Boolean(store.data?.cycle.closed_at);
const isReadOnly = () => isClosed() || !canEdit();
const same = (a, b) => String(a) === String(b);
const find = (list, id, key = 'id') => list.find(item => same(item[key], id));

const monthFormat = new Intl.DateTimeFormat('es-CL', {month:'long', year:'numeric'});
const dateFormat = new Intl.DateTimeFormat('es-CL', {day:'numeric', month:'short', year:'numeric'});
const shortFormat = new Intl.DateTimeFormat('es-CL', {day:'numeric', month:'short'});
const timeFormat = new Intl.DateTimeFormat('es-CL', {dateStyle:'medium', timeStyle:'short', timeZone:'America/Santiago'});
const localDate = value => new Date(value + 'T12:00:00');
const dayLabel = value => value ? dateFormat.format(localDate(value)) : 'Sin fecha';
const timeLabel = value => value ? timeFormat.format(new Date(value.replace(' ', 'T') + 'Z')) : 'Nunca';
const rangeLabel = (start, end) => start && end ? dayLabel(start) + ' a ' + dayLabel(end)
    : start ? 'Inicio ' + dayLabel(start) : end ? 'Cierre previsto ' + dayLabel(end) : 'Periodo por definir';

const empty = message => '<p class="empty">' + h(message) + '</p>';
const progress = (n, label) => '<progress class="track" value="' + n + '" max="100" aria-label="' + h(label) + '"></progress>';
const badge = (label, tone = '') => '<span class="badge ' + tone + '">' + h(label) + '</span>';
const tone = status => ['done','evaluated'].includes(status) ? 'good' :
    ['active','selected','scheduled','prepared'].includes(status) ? 'active' : 'muted';
const roleTone = role => role === 'admin' ? 'active' : role === 'editor' ? 'good' : 'muted';
const phaseBadge = status => badge(phases[status], tone(status));
const activityBadge = status => badge(activities[status], tone(status));

const action = (label, name, id = '', style = '') => '<button type="button" class="button ' + style +
    (name === 'month-prev' ? '" aria-label="Mes anterior' : name === 'month-next' ? '" aria-label="Mes siguiente' : '') +
    '" data-action="' + name + '" data-id="' + h(id) + '">' + h(label) + '</button>';
const linked = value => value && /^https:\/\//i.test(value)
    ? '<a href="' + h(value) + '" target="_blank" rel="noopener noreferrer">Ver evidencia ↗</a>' : '';
const panelTitle = (title, text = '', extra = '') => '<div class="panel-head"><div><h2>' + h(title) + '</h2>' +
    (text ? '<p>' + h(text) + '</p>' : '') + '</div>' + extra + '</div>';
const pageTitle = (name, text = '', extra = '') => '<header class="section-head"><div><h1>' + h(name) + '</h1>' +
    (text ? '<p>' + h(text) + '</p>' : '') + '</div>' + extra + '</header>';

async function api(route, {id, body} = {}) {
    const query = new URLSearchParams({action: route});
    if (id !== undefined) query.set('id', id);
    const options = {headers: {'Accept': 'application/json'}, cache: 'no-store'};
    if (body !== undefined) {
        options.method = 'POST';
        options.headers['Content-Type'] = 'application/json';
        if (store.session?.csrf) {
            options.headers['X-CSRF-Token'] = store.session.csrf;
        }
        options.body = JSON.stringify(body);
    }
    const response = await fetch(API_URL + '?' + query, options);
    const result = await response.json().catch(() => null);
    if (!response.ok || result === null) {
        const error = new Error(result?.error || 'No se pudo conectar con la API del servidor (HTTP ' + response.status + ').');
        error.status = response.status;
        throw error;
    }
    return result;
}

function announce(message) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 6000);
}

function field(name, label, value = '', opts = {}) {
    const {type = 'text', required = false, full = false, placeholder = '', choices, max, min, autocomplete} = opts;
    const attributes = ' name="' + name + '"' + (required ? ' required' : '') +
        (placeholder ? ' placeholder="' + h(placeholder) + '"' : '') +
        (autocomplete ? ' autocomplete="' + autocomplete + '"' : '');
    let input;
    if (type === 'textarea') {
        input = '<textarea' + attributes + '>' + h(value) + '</textarea>';
    } else if (choices) {
        input = '<select' + attributes + '>' + Object.entries(choices).map(([key, text]) =>
            '<option value="' + h(key) + '"' + (same(value, key) ? ' selected' : '') + '>' + h(text) + '</option>').join('') + '</select>';
    } else {
        input = '<input type="' + type + '"' + attributes + ' value="' + h(value) + '"' +
            (max === undefined ? '' : ' max="' + max + '"') + (min === undefined ? '' : ' min="' + min + '"') + '>';
    }
    return '<label class="field' + (full ? ' full' : '') + '"><span>' + h(label) + '</span>' + input + '</label>';
}

function formError(form, message) {
    const target = form.querySelector('.error');
    target.hidden = !message;
    target.textContent = message;
}

function values(form) {
    const data = Object.fromEntries(new FormData(form).entries());
    form.querySelectorAll('input[type="checkbox"]').forEach(box => {
        data[box.name] = box.checked;
    });
    return data;
}

function formBind(form, handler) {
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type=submit]');
        if (button.disabled) return;
        button.disabled = true;
        formError(form, '');
        try {
            await handler(values(form));
        } catch (error) {
            if (error.status === 401 && store.session?.user) {
                if (dialog.open) dialog.close();
                await boot();
                announce('Tu sesión terminó. Inicia sesión nuevamente.');
            } else {
                formError(form, error.message);
            }
        } finally {
            button.disabled = false;
        }
    });
}

const errorBox = '<p class="error" role="alert" hidden></p>';
const brand = '<div class="brand"><span class="emblem" aria-hidden="true">✦</span><span>Ciclo de Programa<small>Gestión de Unidad</small></span></div>';

function authScreen(installed) {
    const title = installed ? 'Iniciar sesión' : 'Instalación inicial';
    const installFields = !installed
        ? field('key', 'Clave de instalación (config.php)', '', {type: 'password', required: true, autocomplete: 'off', placeholder: 'Valor de install_key en config.php'}) +
          field('display_name', 'Nombre completo del administrador', '', {required: true, placeholder: 'Ej. María González'})
        : '';
    app.innerHTML = '<main class="auth"><section class="panel">' + brand + '<h1>' + title + '</h1>' +
        (!installed ? '<p class="muted">Crea la cuenta administradora inicial. Luego podrás agregar más usuarios desde el panel.</p>' : '') +
        '<form>' + errorBox + installFields +
        field('username', installed ? 'Usuario' : 'Usuario administrador', '', {required: true, autocomplete: 'username'}) +
        field('password', installed ? 'Contraseña' : 'Contraseña (mín. 12 caracteres)', '',
            {type: 'password', required: true, autocomplete: installed ? 'current-password' : 'new-password'}) +
        (!installed ? '<small>Usa al menos 12 caracteres.</small>' : '') +
        '<button class="button primary" type="submit">' + (installed ? 'Ingresar' : 'Instalar y abrir dashboard') + '</button></form></section></main>';
    const form = app.querySelector('form');
    formBind(form, async data => {
        store.session = await api(installed ? 'login' : 'install', {body: data});
        await loadCycles();
        if (!installed) announce('Instalación completada. Ya puedes crear usuarios y ciclos.');
    });
}

async function boot() {
    try {
        store.session = await api('session');
        if (store.session.user) await loadCycles();
        else authScreen(store.session.installed);
    } catch (error) {
        app.innerHTML = '<main class="auth"><section class="panel">' + brand +
            '<h1>Conexión con el servidor</h1><p class="error" role="alert">' + h(error.message) + '</p>' +
            action('Reintentar', 'retry', '', 'primary') + '</section></main>';
    }
}

async function loadCycles(preferred) {
    store.cycles = (await api('cycles')).cycles;
    const current = find(store.cycles, preferred ?? store.data?.cycle.id) ?? store.cycles[0];
    if (current) await selectCycle(current.id, false);
    else { store.data = null; render(); }
}

async function selectCycle(id, reset) {
    const request = ++selectionVersion;
    const next = await api('cycle', {id});
    if (request !== selectionVersion) return;
    const previous = store.data?.cycle.id;
    store.data = next;
    if (!same(previous, id)) {
        store.month = (next.cycle.starts_on || next.activities.find(item => item.scheduled_on)?.scheduled_on || next.today).slice(0, 7);
    }
    if (reset) {
        store.page = 'overview';
        store.scope = store.status = '';
    }
    render();
}

async function loadUsers() {
    store.users = (await api('users')).users;
    render();
}

async function loadTokens() {
    store.tokens = (await api('tokens')).tokens;
    render();
}

function pageHeadingText() {
    if (store.page === 'users') return 'Administración / <strong>Usuarios</strong>';
    if (store.page === 'tokens') return 'Cuenta / <strong>Tokens API</strong>';
    return store.data ? 'Ciclos / <strong>' + sections[store.page][1] + '</strong>' : '<strong>Ciclos</strong>';
}

function render() {
    const {cycles, data, page, session} = store;
    const user = session.user;
    const options = cycles.map(item => '<option value="' + item.id + '"' +
        (same(item.id, data?.cycle.id) ? ' selected' : '') + '>' + h(item.title) + '</option>').join('');

    const cycleNav = data ? Object.entries(sections).map(([id, [icon, label]]) =>
        '<button type="button" data-action="page" data-id="' + id + '"' + (page === id ? ' aria-current="page"' : '') +
        '><span class="nav-icon" aria-hidden="true">' + icon + '</span>' + label + '</button>').join('') : '';

    const systemNav = (data ? '<div class="menu-sep"></div>' : '') +
        (isAdmin() ? '<button type="button" data-action="page" data-id="users"' + (page === 'users' ? ' aria-current="page"' : '') +
            '><span class="nav-icon" aria-hidden="true">◎</span>Usuarios</button>' : '') +
        '<button type="button" data-action="page" data-id="tokens"' + (page === 'tokens' ? ' aria-current="page"' : '') +
        '><span class="nav-icon" aria-hidden="true">⚿</span>Tokens API</button>';

    const nav = '<nav class="menu" aria-label="Navegación principal">' + cycleNav + systemNav + '</nav>';

    let content;
    if (page === 'users' && isAdmin()) content = usersPage();
    else if (page === 'tokens') content = tokensPage();
    else content = data ? pages[page]() : welcome();

    const exportBtn = data && !['users', 'tokens'].includes(page)
        ? '<a class="button" href="' + API_URL + '?action=export&amp;id=' + data.cycle.id + '" download>↓ Exportar ciclo</a>'
        : '';

    app.innerHTML = '<div class="layout"><aside class="sidebar">' + brand + '<div class="cycle-picker">' +
        (cycles.length ? '<label class="field"><span>Ciclo activo en pantalla</span><select id="cycle-select">' + options + '</select></label>' : '') +
        (canEdit() ? action('+ Nuevo ciclo', 'cycle-create') : '') + '</div>' + nav +
        '<div class="account"><div class="account-head"><small>@' + h(user.username) + '</small>' +
        badge(roleLabels[user.role] || user.role, roleTone(user.role)) + '</div><strong>' + h(user.display_name) +
        '</strong><button class="plain" data-action="password">Cambiar contraseña</button><button class="plain" data-action="logout">Cerrar sesión</button></div></aside>' +
        '<div class="workspace"><div class="topline"><span class="breadcrumb">' + pageHeadingText() + '</span>' +
        exportBtn + '</div><main class="main" id="main">' + content + '</main></div></div>';
}

function welcome() {
    return '<section class="hero"><div><h1>Tu primer ciclo de programa</h1><p>Registra el diagnóstico, las actividades y la evaluación de tu Unidad.</p></div>' +
        (canEdit() ? action('Crear ciclo', 'cycle-create') : '') + '</section><section class="panel">' + panelTitle('Plan de Acción 2026') +
        '<p class="empty">' + (canEdit()
            ? 'Al crear el ciclo puedes cargar los compromisos de Unidad y Grupo de la planilla.'
            : 'Aún no hay ciclos registrados. Un editor o administrador debe crear el primero.') + '</p></section>';
}

function metric(label, value, sub, bar = '') {
    return '<article class="metric"><small>' + h(label) + '</small><strong>' + h(value) + '</strong><small>' + h(sub) + '</small>' + bar + '</article>';
}

function overview() {
    const {cycle, phases: steps, activities: items, commitments, events, today} = store.data;
    const completed = steps.filter(item => item.status === 'done').length;
    const evaluated = items.filter(item => item.status === 'evaluated').length;
    const committed = commitments.filter(item => Number(item.progress) === 100).length;
    const overdue = [...steps, ...commitments].filter(item => !isClosed() && item.due_on && item.due_on < today && item.status !== 'done').length;
    const pendingActivity = items.filter(item => ['selected', 'scheduled', 'prepared'].includes(item.status) && item.scheduled_on && item.scheduled_on >= today);
    const stageRows = steps.map(item =>
        '<div class="line-row"><span class="step">' + String(item.phase_no).padStart(2, '0') + '</span><div><h3>' + phaseNames[item.phase_no - 1] +
        '</h3><small>' + h(item.due_on ? dayLabel(item.due_on) : 'Sin fecha límite') + '</small></div>' + phaseBadge(item.status) +
        action('Ver', 'phase', item.phase_no) + '</div>').join('');

    const closeControls = canEdit()
        ? '<div class="action-row">' +
            action(isClosed() ? 'Reabrir ciclo' : 'Cerrar ciclo', isClosed() ? 'reopen' : 'close') +
            (isAdmin() ? action('Eliminar ciclo', 'cycle-delete-confirm', '', 'danger') : '') +
          '</div>'
        : '';

    return '<section class="hero"><div>' + badge(isClosed() ? 'Ciclo cerrado' : 'Ciclo abierto') + '<h1>' + h(cycle.title) +
        '</h1><p>' + h(cycle.unit_name) + ' · ' + h(rangeLabel(cycle.starts_on, cycle.ends_on)) + '</p></div>' +
        action(isReadOnly() ? 'Ver datos del ciclo' : 'Editar ciclo', 'cycle-edit') + '</section>' +
        '<section class="metrics" aria-label="Indicadores">' +
        metric('Etapas completadas', completed + ' / ' + steps.length, 'Avance operativo', progress(Math.round(completed * 100 / steps.length), 'Avance operativo')) +
        metric('Actividades evaluadas', evaluated, items.length + ' registros de actividades') +
        metric('Compromisos al 100 %', committed + ' / ' + commitments.length, 'Plan de acción') +
        metric('Plazos vencidos', overdue, 'Etapas y compromisos') + '</section>' +
        '<div class="columns"><section class="panel">' + panelTitle('Etapas del ciclo', 'Seguimiento de diagnóstico a evaluación') + '<div class="list">' + stageRows +
        '</div></section><div class="stack"><section class="panel">' + panelTitle('Énfasis del ciclo') +
        (cycle.emphasis ? '<p class="empty preline">' + h(cycle.emphasis) + '</p>' : empty('Aún falta registrar el énfasis acordado por la Unidad.')) +
        '</section><section class="panel">' + panelTitle('Próximas actividades', '', action('Calendario', 'page', 'calendar')) +
        (pendingActivity.length ? '<div class="list">' + pendingActivity.slice(0, 4).map(calendarRow).join('') + '</div>' : empty('No hay próximas actividades calendarizadas.')) +
        '</section><section class="panel">' + panelTitle('Bitácora reciente', '', action('Ver todo', 'page', 'history')) +
        (events.length ? '<div class="list">' + events.slice(0, 3).map(eventRow).join('') + '</div>' : empty('Aún no hay registros.')) + '</section></div></div>' +
        '<section class="panel">' + panelTitle('Estado y gestión del ciclo', isClosed() ? 'Cerrado el ' + timeLabel(cycle.closed_at) : 'Completa la evaluación global antes de cerrar.', closeControls) + '</section>';
}

function deadline(item) {
    return item.due_on && !isClosed() && item.due_on < store.data.today && item.status !== 'done' ? badge('Vencida', 'alert') : '';
}

function phasePage() {
    return pageTitle('Etapas del ciclo', 'Acuerdos, responsables, plazos y evidencias.') +
        '<div class="phase-grid">' + store.data.phases.map(item => '<article class="panel tile"><div class="row-heading"><span class="step">' +
            String(item.phase_no).padStart(2, '0') + '</span>' + phaseBadge(item.status) + '</div><h2>' + phaseNames[item.phase_no - 1] +
            '</h2><p class="muted">' + phaseHelp[item.phase_no - 1] + '</p><div class="tile-meta">' + h(item.owner || 'Sin responsable') +
            ' · ' + h(dayLabel(item.due_on)) + ' ' + deadline(item) + '</div>' + (item.notes ? '<p class="preline">' + h(item.notes) + '</p>' : '') +
            linked(item.evidence) + action(isReadOnly() ? 'Ver etapa' : 'Registrar avance', 'phase', item.phase_no) + '</article>').join('') + '</div>';
}

function activityPage() {
    const list = store.data.activities;
    const filtered = store.status ? list.filter(item => item.status === store.status) : list;
    return pageTitle('Actividades', 'Propuestas, selección, preparación y evaluación.', isReadOnly() ? '' : action('+ Nueva actividad', 'activity', '', 'primary')) +
        '<div class="filters">' + filterSelect('status', 'Estado', {'': 'Todos los estados', ...activities}) + '</div>' +
        (filtered.length ? '<div class="activity-grid">' + filtered.map(item => '<article class="panel tile"><div class="row-heading">' +
            badge(types[item.kind]) + activityBadge(item.status) + '</div><h2>' + h(item.title) + '</h2><div class="tile-meta">' +
            h(dayLabel(item.scheduled_on)) + ' · ' + h(item.team || 'Sin equipo') + (item.votes === null ? '' : ' · ' + h(item.votes) + ' votos o puntos') +
            '</div>' + (item.objective ? '<p class="preline">' + h(item.objective) + '</p>' : '') + linked(item.evidence) +
            action(isReadOnly() ? 'Ver ficha' : 'Abrir ficha', 'activity', item.id) + '</article>').join('') + '</div>' :
            '<section class="panel">' + empty(list.length ? 'No hay actividades con ese estado.' : 'Registra las primeras propuestas de la Unidad.') + '</section>');
}

function calendarRow(item) {
    return '<div class="line-row"><span class="step">' + localDate(item.scheduled_on).getDate() + '</span><div><h3>' + h(item.title) +
        '</h3><small>' + h(shortFormat.format(localDate(item.scheduled_on))) + ' · ' + h(item.team || 'Sin equipo') + '</small></div>' +
        activityBadge(item.status) + action('Ver', 'activity', item.id) + '</div>';
}

function calendarPage() {
    const first = localDate(store.month + '-01');
    const year = first.getFullYear();
    const month = first.getMonth();
    const count = new Date(year, month + 1, 0).getDate();
    const padding = (first.getDay() + 6) % 7;
    const rows = store.data.activities.filter(item => item.scheduled_on?.startsWith(store.month) &&
        ['selected', 'scheduled', 'prepared', 'done', 'evaluated'].includes(item.status));
    const cells = [];
    for (let i = 0; i < padding; i++) cells.push('<div class="day blank" aria-hidden="true"></div>');
    for (let day = 1; day <= count; day++) {
        const iso = store.month + '-' + String(day).padStart(2, '0');
        cells.push('<div class="day' + (iso === store.data.today ? ' today' : '') + '"><strong>' + day + '</strong>' +
            rows.filter(item => item.scheduled_on === iso).map(item => '<button type="button" data-action="activity" data-id="' + item.id +
                '" title="' + h(item.title) + '">' + h(item.title) + '</button>').join('') + '</div>');
    }
    while (cells.length % 7) cells.push('<div class="day blank" aria-hidden="true"></div>');
    return pageTitle('Calendario', 'Fechas de las actividades seleccionadas y ejecutadas.') + '<section class="panel">' +
        panelTitle(monthFormat.format(first), '', '<div class="action-row">' + action('‹', 'month-prev', '', 'icon-button') +
        action('Hoy', 'month-today') + action('›', 'month-next', '', 'icon-button') + '</div>') +
        '<div class="calendar" aria-label="Calendario mensual">' + ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(name =>
            '<div class="weekday">' + name + '</div>').join('') + cells.join('') + '</div></section><section class="panel">' +
        panelTitle('Agenda del mes') + (rows.length ? '<div class="list">' + rows.map(calendarRow).join('') + '</div>' :
            empty('No hay actividades calendarizadas este mes.')) + '</section>';
}

function filterSelect(key, label, choices) {
    return '<label class="field"><span>' + label + '</span><select data-filter="' + key + '">' + Object.entries(choices).map(([value, name]) =>
        '<option value="' + h(value) + '"' + (store[key] === value ? ' selected' : '') + '>' + h(name) + '</option>').join('') + '</select></label>';
}

function planPage() {
    const items = store.data.commitments.filter(item => !store.scope || item.scope === store.scope);
    const average = items.length ? Math.round(items.reduce((sum, item) => sum + Number(item.progress), 0) / items.length) : 0;
    return pageTitle('Plan de acción', 'Compromisos de la formación y su aplicación en la Unidad o el Grupo.',
            isReadOnly() ? '' : action('+ Compromiso', 'commitment-new', '', 'primary')) +
        '<div class="filters">' + filterSelect('scope', 'Ámbito', {'': 'Unidad y Grupo', Unidad: 'Unidad', Grupo: 'Grupo'}) +
        '</div><section class="panel">' + panelTitle('Avance de los compromisos', items.length ? average + ' % promedio en ' + items.length + ' compromisos' : '') +
        progress(average, 'Avance promedio de compromisos') + '</section>' +
        (items.length ? '<div class="activity-grid">' + items.map(item => '<article class="panel tile"><div class="row-heading">' +
            badge(item.scope) + badge(item.progress + ' %', tone(item.status)) + '</div><h2>' + h(item.title) + '</h2><p class="preline">' +
            h(item.commitment) + '</p><div class="tile-meta">' + h(item.owner || 'Sin responsable') + ' · ' + h(dayLabel(item.due_on)) +
            ' ' + deadline(item) + '</div>' + action('Ver compromiso', 'commitment', item.id) + '</article>').join('') + '</div>' :
            '<section class="panel">' + empty('No hay compromisos en este ámbito.') + '</section>');
}

function progressionPage() {
    const list = store.data.progression;
    return pageTitle('Progresión personal', 'Objetivos y revisiones de acompañamiento por código.',
        isReadOnly() ? '' : action('+ Nuevo objetivo', 'progression', '', 'primary')) +
        (list.length ? '<div class="activity-grid">' + list.map(item =>
            '<article class="panel tile"><div class="row-heading">' + badge(item.participant_code) + phaseBadge(item.status) +
            '</div><h2>' + h(item.area) + '</h2><p class="preline">' + h(item.objective) +
            '</p><div class="tile-meta">' + h(item.mentor || 'Sin acompañante') + ' · ' + h(dayLabel(item.review_on)) +
            '</div>' + action('Ver objetivo', 'progression', item.id) + '</article>').join('') + '</div>' :
            '<section class="panel">' + empty('Registra un objetivo acordado usando un código interno de participante.') + '</section>');
}

function eventRow(item) {
    return '<div class="line-row"><div><p class="preline">' + h(item.message) + '</p><small>' + h(timeLabel(item.created_at)) + ' · ' +
        h(item.actor) + '</small></div>' + badge(eventNames[item.kind] || 'Registro') + '</div>';
}

function historyPage() {
    return pageTitle('Bitácora', 'Registros de cambios y notas de seguimiento (últimos 200 eventos).', isReadOnly() ? '' : action('+ Registrar nota', 'note', '', 'primary')) +
        '<section class="panel">' + (store.data.events.length ? '<div class="list">' + store.data.events.map(eventRow).join('') + '</div>' :
            empty('Todavía no hay registros.')) + '</section>';
}

function usersPage() {
    const rows = store.users.map(u => '<div class="line-row"><div><h3>' + h(u.display_name || u.username) + '</h3><small>@' +
        h(u.username) + ' · Creado ' + h(timeLabel(u.created_at)) + '</small></div>' +
        badge(roleLabels[u.role] || u.role, roleTone(u.role)) +
        badge(u.is_active ? 'Activo' : 'Inactivo', u.is_active ? 'good' : 'danger-badge') +
        '<div class="action-row">' + action('Editar', 'user-edit', u.id) + action('Clave', 'user-reset-pass', u.id) + '</div></div>').join('');
    return pageTitle('Usuarios del sistema', 'Gestiona cuentas del equipo con roles de Administrador, Editor o Solo lectura.',
            action('+ Nuevo usuario', 'user-new', '', 'primary')) +
        '<section class="panel">' + (rows ? '<div class="list">' + rows + '</div>' : empty('No hay usuarios cargados.')) + '</section>';
}

function tokensPage() {
    const apiBase = window.location.origin + window.location.pathname.replace(/[^/]*$/, '') + 'api/v1';
    const createdBox = store.lastToken
        ? '<section class="panel">' + panelTitle('Nuevo token generado', 'Cópialo ahora: por seguridad no volverá a mostrarse.') +
          '<div class="code-box">' + h(store.lastToken) + '</div>' +
          '<div class="action-row token-actions">' + action('Copiar token', 'token-copy', '', 'primary') + '</div></section>'
        : '';
    const rows = store.tokens.map(t => '<div class="line-row"><div><h3>' + h(t.name) + '</h3><small>Prefijo ' +
        h(t.token_prefix) + '… · Último uso: ' + h(timeLabel(t.last_used_at)) +
        (t.expires_at ? ' · Expira: ' + h(timeLabel(t.expires_at)) : ' · Sin vencimiento') +
        '</small></div>' + action('Revocar', 'token-revoke', t.id, 'danger') + '</div>').join('');
    return pageTitle('Tokens de API Web', 'Usa tokens Bearer para consultar o automatizar el sistema desde clientes HTTP o scripts.',
            action('+ Nuevo token', 'token-new', '', 'primary')) +
        createdBox +
        '<section class="panel">' + panelTitle('Tus tokens activos') +
        (rows ? '<div class="list">' + rows + '</div>' : empty('Todavía no has creado tokens de API.')) + '</section>' +
        '<section class="panel">' + panelTitle('Ejemplo de uso desde API Web', 'Tus tokens heredan los permisos de tu rol actual.') +
        '<div class="code-box">curl -H "Authorization: Bearer TU_TOKEN" "' + h(apiBase) + '/cycles"</div></section>';
}

const pages = {overview, phases: phasePage, activities: activityPage, calendar: calendarPage, progression: progressionPage, plan: planPage, history: historyPage};

const required = {required: true};
const textArea = {type: 'textarea', full: true};
const dateInput = {type: 'date'};
const linkInput = {type: 'url', full: true, placeholder: 'https://…'};
const evidenceField = item => field('evidence', 'Enlace a evidencia', item.evidence, linkInput);

function showDialog(title, form, onSave, options = {}) {
    const {readOnly = false, saveLabel = 'Guardar', message = '', dangerButton = ''} = options;
    dialog.innerHTML = '<div class="dialog-body"><div class="row-heading"><h2 id="dialog-title">' + h(title) + '</h2>' +
        action('Cerrar', 'dialog-close') + '</div>' + (message ? '<p class="muted">' + h(message) + '</p>' : '') +
        '<form>' + errorBox + '<div class="form-grid">' + form + '</div>' +
        (readOnly ? '' : '<div class="form-actions">' + dangerButton + '<div class="form-actions-right">' +
            action('Cancelar', 'dialog-close') +
            '<button type="submit" class="button primary">' + h(saveLabel) + '</button></div></div>') + '</form></div>';
    const element = dialog.querySelector('form');
    if (readOnly) element.querySelectorAll('input, select, textarea').forEach(input => {
        if (input.tagName === 'SELECT') input.disabled = true;
        else input.readOnly = true;
    });
    else formBind(element, onSave);
    dialog.showModal();
}

async function save(route, fields, extras = {}) {
    const body = {...fields, cycle_id: store.data?.cycle.id, ...extras};
    const result = await api(route, {body});
    dialog.close();
    try {
        if (route === 'cycle-create') {
            store.page = 'overview';
            store.scope = store.status = '';
        }
        if (route === 'cycle-delete') {
            store.data = null;
            store.page = 'overview';
            await loadCycles();
            announce('Ciclo eliminado.');
            return;
        }
        if (route === 'cycle-create' || route === 'cycle-save') await loadCycles(result.id);
        else if (route !== 'password') await selectCycle(result.id, false);
        announce(route === 'cycle-close' ? 'Ciclo cerrado.' : route === 'cycle-reopen' ? 'Ciclo reabierto.' : 'Cambios guardados.');
    } catch {
        announce('Se guardó el cambio. Recarga la página para ver los datos actualizados.');
    }
}

function cycleDialog(create) {
    const item = create ? {unit_name: store.data?.cycle.unit_name || ''} : store.data.cycle;
    const summary = field('title', 'Nombre del ciclo', item.title, {...required, full: true}) +
        field('unit_name', 'Nombre de la Unidad', item.unit_name, {...required, full: true}) +
        field('starts_on', 'Inicio', item.starts_on, dateInput) + field('ends_on', 'Cierre previsto', item.ends_on, dateInput);
    const notes = field('diagnosis', 'Diagnóstico participativo', item.diagnosis, {...textArea, placeholder: 'Necesidades, intereses y aprendizajes del ciclo anterior'}) +
        field('emphasis', 'Énfasis acordado', item.emphasis, {...textArea, placeholder: 'Prioridades acordadas en la Asamblea'}) +
        field('progression', 'Acompañamiento de la progresión', item.progression, {...textArea, placeholder: 'Acuerdos y avances generales del acompañamiento'}) +
        field('closing', 'Evaluación global del ciclo', item.closing, {...textArea, placeholder: 'Resultados, aprendizajes y mejoras para el próximo ciclo'});
    const importPlan = '<label class="field check full"><input type="checkbox" name="include_plan" value="1"' +
        (store.cycles.length ? '' : ' checked') + '><span>Cargar los 23 compromisos del Plan de Acción 2026</span></label><small class="full">Los plazos originales se conservan como texto en los compromisos.</small>';
    showDialog(create ? 'Nuevo ciclo' : 'Datos del ciclo', summary + (create ? importPlan : notes),
        fields => save(create ? 'cycle-create' : 'cycle-save', fields, {revision: item.revision}),
        {readOnly: !create && isReadOnly(), saveLabel: create ? 'Crear ciclo' : 'Guardar'});
}

function phaseDialog(item) {
    const index = item.phase_no - 1;
    const commitments = store.data.commitments.filter(entry => same(entry.phase_no, item.phase_no));
    const refs = commitments.length ? '<div class="full"><small>Compromiso asociado · ' + h(commitments.map(entry => entry.title).join(', ')) + '</small></div>' : '';
    const fields = field('status', 'Estado', item.status, {choices: phases}) + field('owner', 'Responsable', item.owner) +
        field('due_on', 'Fecha límite', item.due_on, dateInput) + field('notes', 'Avances y acuerdos', item.notes, textArea) +
        evidenceField(item) + linked(item.evidence) + refs;
    showDialog(phaseNames[index], fields, data => save('phase-save', data, {phase_no: item.phase_no, revision: item.revision}),
        {readOnly: isReadOnly(), message: phaseHelp[index]});
}

function activityDialog(item = {kind: 'variable', status: 'proposed'}) {
    const fields = field('title', 'Nombre de la actividad', item.title, {...required, full: true}) +
        field('kind', 'Tipo', item.kind, {choices: types}) + field('status', 'Estado', item.status, {choices: activities}) +
        field('team', 'Equipo responsable', item.team) + field('adult', 'Persona adulta acompañante', item.adult) +
        field('scheduled_on', 'Fecha de la actividad', item.scheduled_on, dateInput) + field('prep_on', 'Preparación lista el', item.prep_on, dateInput) +
        field('votes', 'Votos o puntos', item.votes, {type: 'number', min: 0, max: 100000}) +
        field('decision', 'Acuerdo de selección', item.decision, textArea) + field('objective', 'Objetivo educativo', item.objective, textArea) +
        field('route', 'Hoja de Ruta', item.route, {...textArea, placeholder: 'Horarios, lugar, tareas y secuencia de la actividad'}) +
        field('resources', 'Materiales y logística', item.resources, textArea) +
        field('safety', 'Seguridad y plan alternativo', item.safety, textArea) +
        field('evaluation', 'Evaluación de la actividad', item.evaluation, {...textArea, placeholder: 'Resultados, participación, aprendizajes y próximos ajustes'}) +
        evidenceField(item) + linked(item.evidence);
    const dangerButton = item.id && !isReadOnly() ? action('Eliminar', 'activity-delete', item.id, 'danger') : '';
    showDialog(item.id ? 'Ficha de actividad' : 'Nueva actividad', fields,
        data => save('activity-save', data, {activity_id: item.id, revision: item.revision}),
        {readOnly: isReadOnly(), dangerButton});
}

function planReference(item) {
    const labels = {
        objective: 'Objetivo de aprendizaje', contents: 'Contenidos', learning: 'Lo aprendido',
        improvement: 'Aspectos por mejorar', commitment: 'Acción comprometida', period: 'Plazo de la planilla'
    };
    return '<details class="full" open><summary>Referencia del compromiso · ' + h(item.scope) + '</summary>' +
        (item.domain ? '<p class="empty">' + h(item.domain) + '</p>' : '') +
        Object.entries(labels).filter(([key]) => item[key]).map(([key, label]) =>
            '<p class="preline"><strong>' + label + '</strong><br>' + h(item[key]) + '</p>').join('') + '</details>';
}

function commitmentDialog(item = {scope: 'Unidad', progress: 0}) {
    const reference = item.id ? planReference(item) :
        field('title', 'Título del compromiso', item.title, {...required, full: true}) +
        field('scope', 'Ámbito', item.scope, {choices: {Unidad: 'Unidad', Grupo: 'Grupo'}}) +
        field('commitment', 'Acción comprometida', item.commitment, {...textArea, required: true});
    const fields = reference + field('progress', 'Avance (%)', item.progress, {type: 'number', min: 0, max: 100, required: true}) +
        field('owner', 'Responsable', item.owner) + field('due_on', 'Fecha de seguimiento', item.due_on, dateInput) +
        field('notes', 'Avances y observaciones', item.notes, textArea) + evidenceField(item) + linked(item.evidence);
    const dangerButton = item.id && !isReadOnly() ? action('Eliminar', 'commitment-delete', item.id, 'danger') : '';
    showDialog(item.id ? item.title : 'Nuevo compromiso', fields,
        data => save(item.id ? 'commitment-save' : 'commitment-create', data, {commitment_id: item.id, revision: item.revision}),
        {readOnly: isReadOnly(), dangerButton});
}

function progressionDialog(item = {status: 'pending'}) {
    const fields = field('participant_code', 'Código del participante', item.participant_code, {...required, placeholder: 'Ej. P-01'}) +
        field('area', 'Área de desarrollo', item.area, required) + field('objective', 'Objetivo acordado', item.objective, {...textArea, required: true}) +
        field('mentor', 'Persona adulta acompañante', item.mentor) + field('review_on', 'Próxima revisión', item.review_on, dateInput) +
        field('status', 'Estado', item.status, {choices: phases}) + field('notes', 'Avances y acuerdos de revisión', item.notes, textArea);
    const dangerButton = item.id && !isReadOnly() ? action('Eliminar', 'progression-delete', item.id, 'danger') : '';
    showDialog(item.id ? 'Objetivo de progresión' : 'Nuevo objetivo de progresión', fields,
        data => save('progression-save', data, {progression_id: item.id, revision: item.revision}),
        {readOnly: isReadOnly(), dangerButton, message: 'Usa un código interno y registra los avances educativos sin incluir nombres ni datos sensibles de jóvenes.'});
}

function userDialog(item = {role: 'editor', is_active: true}) {
    const isNew = !item.id;
    const fields = (isNew ? field('username', 'Usuario', '', {...required, autocomplete: 'off', placeholder: 'Ej. juan.perez'}) : '') +
        field('display_name', 'Nombre completo', item.display_name, {...required, full: !isNew}) +
        field('role', 'Rol', item.role, {choices: roleLabels}) +
        (isNew ? field('password', 'Contraseña inicial (mín. 12 caracteres)', '', {type: 'password', required: true, autocomplete: 'new-password'}) : '') +
        '<label class="field check full"><input type="checkbox" name="is_active" value="1"' +
        (item.is_active ? ' checked' : '') + '><span>Cuenta activa (puede iniciar sesión)</span></label>';
    showDialog(isNew ? 'Nuevo usuario' : 'Editar usuario · @' + item.username, fields, async data => {
        await api('user-save', {body: {...data, user_id: item.id}});
        dialog.close();
        await loadUsers();
        announce(isNew ? 'Usuario creado.' : 'Usuario actualizado.');
    }, {saveLabel: isNew ? 'Crear usuario' : 'Guardar'});
}

function userPasswordDialog(item) {
    const fields = field('password', 'Nueva contraseña (mín. 12 caracteres)', '', {type: 'password', required: true, full: true, autocomplete: 'new-password'});
    showDialog('Restablecer contraseña · @' + item.username, fields, async data => {
        await api('user-password', {body: {user_id: item.id, password: data.password}});
        dialog.close();
        announce('Contraseña actualizada. Las sesiones abiertas del usuario fueron cerradas.');
    }, {saveLabel: 'Actualizar contraseña'});
}

function tokenDialog() {
    const fields = field('name', 'Nombre del token', '', {...required, full: true, placeholder: 'Ej. Integración planilla / Postman'}) +
        field('expires_days', 'Vigencia en días (opcional, 1 a 365)', '90', {type: 'number', min: 1, max: 365, full: true});
    showDialog('Nuevo token de API', fields, async data => {
        const result = await api('token-create', {body: data});
        store.lastToken = result.token;
        dialog.close();
        await loadTokens();
        announce('Token creado. Cópialo ahora antes de salir.');
    }, {saveLabel: 'Generar token', message: 'El token heredará los permisos de tu cuenta y se mostrará una única vez.'});
}

function shiftMonth(amount) {
    const first = localDate(store.month + '-01');
    first.setMonth(first.getMonth() + amount);
    const year = first.getFullYear();
    if (year < 1000 || year > 9999) return;
    store.month = year + '-' + String(first.getMonth() + 1).padStart(2, '0');
    render();
}

function focusAction(name, id) {
    const target = [...app.querySelectorAll('button[data-action]')].find(button =>
        button.dataset.action === name && same(button.dataset.id ?? '', id ?? ''));
    target?.focus();
}

const operations = {
    retry: boot,
    page: async id => {
        store.page = id;
        store.status = store.scope = '';
        if (id === 'users' && isAdmin()) await loadUsers();
        else if (id === 'tokens') await loadTokens();
        else render();
        focusAction('page', id);
    },
    'cycle-create': () => cycleDialog(true),
    'cycle-edit': () => cycleDialog(false),
    'cycle-delete-confirm': () => showDialog(
        'Eliminar ciclo',
        '',
        () => save('cycle-delete', {}, {revision: store.data.cycle.revision}),
        {message: 'Esta acción eliminará permanentemente el ciclo "' + store.data.cycle.title + '" junto con todas sus etapas, actividades, compromisos y bitácora.', saveLabel: 'Eliminar definitivamente'}
    ),
    phase: id => phaseDialog(find(store.data.phases, id, 'phase_no')),
    activity: id => activityDialog(find(store.data.activities, id)),
    'activity-delete': async id => {
        const item = find(store.data.activities, id);
        if (!item || !window.confirm('¿Eliminar la actividad "' + item.title + '"?')) return;
        await save('activity-delete', {}, {activity_id: item.id, revision: item.revision});
    },
    commitment: id => commitmentDialog(find(store.data.commitments, id)),
    'commitment-new': () => commitmentDialog(),
    'commitment-delete': async id => {
        const item = find(store.data.commitments, id);
        if (!item || !window.confirm('¿Eliminar el compromiso "' + item.title + '"?')) return;
        await save('commitment-delete', {}, {commitment_id: item.id, revision: item.revision});
    },
    progression: id => progressionDialog(find(store.data.progression, id)),
    'progression-delete': async id => {
        const item = find(store.data.progression, id);
        if (!item || !window.confirm('¿Eliminar el objetivo de progresión de "' + item.participant_code + '"?')) return;
        await save('progression-delete', {}, {progression_id: item.id, revision: item.revision});
    },
    'user-new': () => userDialog(),
    'user-edit': id => userDialog(find(store.users, id)),
    'user-reset-pass': id => userPasswordDialog(find(store.users, id)),
    'token-new': () => tokenDialog(),
    'token-copy': async () => {
        if (!store.lastToken) return;
        await navigator.clipboard.writeText(store.lastToken);
        announce('Token copiado al portapapeles.');
    },
    'token-revoke': async id => {
        const item = find(store.tokens, id);
        if (!item || !window.confirm('¿Revocar el token "' + item.name + '"?')) return;
        await api('token-revoke', {body: {token_id: item.id}});
        await loadTokens();
        announce('Token revocado.');
    },
    'month-prev': () => { shiftMonth(-1); focusAction('month-prev'); },
    'month-next': () => { shiftMonth(1); focusAction('month-next'); },
    'month-today': () => { store.month = store.data.today.slice(0, 7); render(); focusAction('month-today'); },
    'dialog-close': () => dialog.close(),
    note: () => showDialog('Registrar nota', field('message', 'Nota de seguimiento', '', {...textArea, required: true}), data => save('event-add', data)),
    close: () => showDialog('Cerrar ciclo', '', data => save('cycle-close', data, {revision: store.data.cycle.revision}),
        {message: 'Al cerrar, el ciclo queda disponible para consulta y exportación. Puedes reabrirlo indicando el motivo.', saveLabel: 'Cerrar ciclo'}),
    reopen: () => showDialog('Reabrir ciclo', field('reason', 'Motivo de reapertura', '', {...textArea, required: true}),
        data => save('cycle-reopen', data, {revision: store.data.cycle.revision}), {saveLabel: 'Reabrir ciclo'}),
    password: () => showDialog('Cambiar contraseña', field('current', 'Contraseña actual', '', {type: 'password', required: true, full: true, autocomplete: 'current-password'}) +
        field('password', 'Contraseña nueva', '', {type: 'password', required: true, full: true, autocomplete: 'new-password'}),
        data => save('password', data), {message: 'Usa una contraseña de al menos 12 caracteres.'}),
    logout: async () => {
        await api('logout', {body: {}});
        store.data = null;
        store.cycles = [];
        store.users = [];
        store.tokens = [];
        store.lastToken = null;
        store.page = 'overview';
        store.scope = store.status = '';
        await boot();
    }
};

document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    try { await operations[button.dataset.action](button.dataset.id); }
    catch (error) {
        if (error.status === 401) await boot();
        announce(error.message);
    }
});

app.addEventListener('change', async event => {
    const select = event.target;
    try {
        if (select.id === 'cycle-select') await selectCycle(select.value, true);
        if (select.dataset.filter) {
            store[select.dataset.filter] = select.value;
            render();
            app.querySelector('[data-filter="' + select.dataset.filter + '"]')?.focus();
        }
    } catch (error) {
        if (error.status === 401) await boot();
        else render();
        announce(error.message);
    }
});

boot();
