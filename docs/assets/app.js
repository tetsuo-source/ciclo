'use strict';

const DB = window.CicloDB;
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
const eventNames = {cycle: 'Ciclo', phase: 'Etapa', activity: 'Actividad', commitment: 'Compromiso', progression: 'Progresión', note: 'Nota'};

const INSTALL_TIP_KEY = 'ciclo_ios_install_tip_dismissed';

const store = {
    profile: {actor: 'Equipo de Unidad'},
    cycles: [],
    data: null,
    page: 'overview',
    month: '',
    scope: '',
    status: '',
    online: navigator.onLine
};

let noticeTimer;

const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const isClosed = () => Boolean(store.data?.cycle.closed_at);
const isReadOnly = () => isClosed();
const same = (a, b) => String(a) === String(b);
const find = (list, id, key = 'id') => list.find(item => same(item[key], id));

const monthFormat = new Intl.DateTimeFormat('es-CL', {month: 'long', year: 'numeric'});
const dateFormat = new Intl.DateTimeFormat('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
const shortFormat = new Intl.DateTimeFormat('es-CL', {day: 'numeric', month: 'short'});
const timeFormat = new Intl.DateTimeFormat('es-CL', {dateStyle: 'medium', timeStyle: 'short'});
const localDate = value => new Date(value + 'T12:00:00');
const dayLabel = value => value ? dateFormat.format(localDate(value)) : 'Sin fecha';
const timeLabel = value => {
    if (!value) return 'Nunca';
    const parsed = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
    return Number.isNaN(parsed.getTime()) ? value : timeFormat.format(parsed);
};
const rangeLabel = (start, end) => start && end ? dayLabel(start) + ' a ' + dayLabel(end)
    : start ? 'Inicio ' + dayLabel(start) : end ? 'Cierre previsto ' + dayLabel(end) : 'Periodo por definir';

const empty = message => '<p class="empty">' + h(message) + '</p>';
const progress = (n, label) => '<progress class="track" value="' + n + '" max="100" aria-label="' + h(label) + '"></progress>';
const badge = (label, tone = '') => '<span class="badge ' + tone + '">' + h(label) + '</span>';
const tone = status => ['done', 'evaluated'].includes(status) ? 'good' :
    ['active', 'selected', 'scheduled', 'prepared'].includes(status) ? 'active' : 'muted';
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

const errorBox = '<p class="error" role="alert" hidden></p>';
const brand = '<div class="brand"><span class="emblem" aria-hidden="true">✦</span><span>Ciclo de Programa<small>Gestión de Unidad</small></span></div>';

function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIOSBrowser() {
    const ua = window.navigator.userAgent || '';
    const isAppleTouch = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return isAppleTouch && !isStandalone();
}

function shouldShowInstallBanner() {
    try {
        return isIOSBrowser() && window.localStorage.getItem(INSTALL_TIP_KEY) !== '1';
    } catch {
        return false;
    }
}

function announce(message) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

function slugify(value) {
    return String(value || 'ciclo')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'ciclo';
}

async function downloadOrShareJSON(payload, filename, share = false) {
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], {type: 'application/json'});

    if (share && typeof navigator.share === 'function') {
        try {
            const file = new File([blob], filename, {type: 'application/json'});
            if (typeof navigator.canShare === 'function' && navigator.canShare({files: [file]})) {
                await navigator.share({
                    title: 'Respaldo Ciclo de Programa',
                    text: 'Archivo de respaldo JSON de Ciclo de Programa.',
                    files: [file]
                });
                announce('Respaldo compartido.');
                return;
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    announce('Archivo descargado: ' + filename);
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
    if (!target) return;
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
        if (button && button.disabled) return;
        if (button) button.disabled = true;
        formError(form, '');
        try {
            await handler(values(form));
        } catch (error) {
            formError(form, error.message || 'Ocurrió un error al guardar.');
        } finally {
            if (button) button.disabled = false;
        }
    });
}

function boot() {
    store.profile = DB.getProfile();
    loadCycles();
    registerServiceWorker();
}

function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
}

function loadCycles(preferred) {
    store.cycles = DB.listCycles().cycles;
    const current = find(store.cycles, preferred ?? store.data?.cycle.id) ?? store.cycles[0];
    if (current) {
        selectCycle(current.id, false);
    } else {
        store.data = null;
        if (!['overview', 'backup'].includes(store.page)) {
            store.page = 'overview';
        }
        render();
    }
}

function selectCycle(id, reset) {
    const previous = store.data?.cycle.id;
    const next = DB.getCycle(id);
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

function pageHeadingText() {
    if (store.page === 'backup') return 'Dispositivo / <strong>Respaldo y Ajustes</strong>';
    return store.data ? 'Ciclos / <strong>' + sections[store.page][1] + '</strong>' : '<strong>Ciclos</strong>';
}

function renderMobileTopbar(options) {
    const hasCycles = store.cycles.length > 0;
    const picker = hasCycles
        ? '<select id="cycle-select-mobile" class="mobile-cycle-select" aria-label="Ciclo activo">' + options + '</select>'
        : '<span class="mobile-title">Ciclo de Programa</span>';

    return '<header class="mobile-topbar">' +
        '<div class="mobile-topbar-left"><span class="emblem small-emblem" aria-hidden="true">✦</span>' + picker + '</div>' +
        '<div class="mobile-topbar-actions">' +
            '<button type="button" class="icon-pill" data-action="cycle-create" aria-label="Nuevo ciclo" title="Nuevo ciclo">+</button>' +
            '<button type="button" class="icon-pill" data-action="page" data-id="backup" aria-label="Respaldo y ajustes" title="Respaldo y ajustes">⇅</button>' +
        '</div>' +
    '</header>';
}

function renderMobileTabbar() {
    const hasData = Boolean(store.data);
    const inMore = ['progression', 'plan', 'history', 'backup'].includes(store.page);
    const tab = (id, icon, label, disabled = false, active = false) =>
        '<button type="button" class="tab-item" data-action="' + (id === 'more' ? 'more-sheet' : 'page') +
        '" data-id="' + id + '"' + (active ? ' aria-current="page"' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="tab-icon" aria-hidden="true">' + icon + '</span><span>' + label + '</span></button>';

    return '<nav class="mobile-tabbar" aria-label="Navegación inferior">' +
        tab('overview', '◫', 'Resumen', false, store.page === 'overview') +
        tab('phases', '◈', 'Etapas', !hasData, store.page === 'phases') +
        tab('activities', '✦', 'Actividades', !hasData, store.page === 'activities') +
        tab('calendar', '▦', 'Calendario', !hasData, store.page === 'calendar') +
        tab('more', '⋯', 'Más', false, inMore) +
    '</nav>';
}

function renderInstallBanner() {
    if (!shouldShowInstallBanner()) return '';
    return '<aside class="install-banner" role="region" aria-label="Instalar en iPhone">' +
        '<div><strong>Instala esta app en tu iPhone</strong>' +
        '<p>Toca <strong>Compartir</strong> (cuadro con flecha ↑) en Safari y elige <strong>Agregar a inicio</strong> para usarla a pantalla completa y sin internet.</p></div>' +
        '<button type="button" class="button" data-action="dismiss-install">Entendido</button>' +
    '</aside>';
}

function render() {
    const {cycles, data, page, profile} = store;
    const options = cycles.map(item => '<option value="' + item.id + '"' +
        (same(item.id, data?.cycle.id) ? ' selected' : '') + '>' + h(item.title) + '</option>').join('');

    const cycleNav = data ? Object.entries(sections).map(([id, [icon, label]]) =>
        '<button type="button" data-action="page" data-id="' + id + '"' + (page === id ? ' aria-current="page"' : '') +
        '><span class="nav-icon" aria-hidden="true">' + icon + '</span>' + label + '</button>').join('') : '';

    const systemNav = (data ? '<div class="menu-sep"></div>' : '') +
        '<button type="button" data-action="page" data-id="backup"' + (page === 'backup' ? ' aria-current="page"' : '') +
        '><span class="nav-icon" aria-hidden="true">⇅</span>Respaldo y Ajustes</button>';

    const nav = '<nav class="menu" aria-label="Navegación principal">' + cycleNav + systemNav + '</nav>';

    let content;
    if (page === 'backup') content = backupPage();
    else content = data ? pages[page]() : welcome();

    const exportBtn = data && page !== 'backup'
        ? action('↓ Exportar ciclo', 'export-cycle')
        : '';

    const statusBadge = store.online
        ? badge('Local · Guardado automático', 'good')
        : badge('Modo sin conexión', 'active');

    app.innerHTML = '<div class="layout">' +
        '<aside class="sidebar">' + brand +
            '<div class="cycle-picker">' +
                (cycles.length ? '<label class="field"><span>Ciclo activo en pantalla</span><select id="cycle-select">' + options + '</select></label>' : '') +
                action('+ Nuevo ciclo', 'cycle-create') +
            '</div>' + nav +
            '<div class="account">' +
                '<div class="account-head"><small>Modo local (iPhone / Web)</small>' + statusBadge + '</div>' +
                '<strong>' + h(profile.actor) + '</strong>' +
                '<button type="button" class="plain" data-action="profile-edit">Cambiar nombre en bitácora</button>' +
                '<button type="button" class="plain" data-action="export-backup">Descargar respaldo JSON</button>' +
            '</div>' +
        '</aside>' +
        '<div class="workspace">' +
            renderMobileTopbar(options) +
            '<div class="topline"><span class="breadcrumb">' + pageHeadingText() + '</span><div class="action-row">' +
                exportBtn +
            '</div></div>' +
            '<main class="main" id="main">' + renderInstallBanner() + content + '</main>' +
            renderMobileTabbar() +
        '</div>' +
    '</div>';
}

function welcome() {
    return '<section class="hero"><div>' + badge('App Web Offline · iPhone & GitHub Pages') +
        '<h1>Tu primer ciclo de programa</h1>' +
        '<p>Registra el diagnóstico, las actividades, el calendario y la evaluación de tu Unidad directamente desde tu iPhone, incluso sin internet.</p></div>' +
        '<div class="action-row">' + action('+ Crear ciclo', 'cycle-create') + action('↑ Importar JSON', 'import-open') + '</div></section>' +
        '<section class="panel">' + panelTitle('Plan de Acción 2026 incluido') +
        '<p class="empty">Al crear tu primer ciclo puedes cargar automáticamente los <strong>23 compromisos</strong> de Unidad y Grupo de la planilla 2026. Todo queda guardado de forma segura en tu dispositivo y puedes respaldarlo en JSON cuando quieras.</p></section>';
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

    const closeControls = '<div class="action-row">' +
        action(isClosed() ? 'Reabrir ciclo' : 'Cerrar ciclo', isClosed() ? 'reopen' : 'close') +
        action('Exportar JSON', 'export-cycle') +
        action('Eliminar ciclo', 'cycle-delete-confirm', '', 'danger') +
    '</div>';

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
        const dayRows = rows.filter(item => item.scheduled_on === iso);
        cells.push('<div class="day' + (iso === store.data.today ? ' today' : '') + (dayRows.length ? ' has-items' : '') + '"><strong>' + day + '</strong>' +
            dayRows.map(item => '<button type="button" data-action="activity" data-id="' + item.id +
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

function backupPage() {
    const stats = DB.getStats();
    const kb = (stats.bytes / 1024).toFixed(1);
    const standalone = isStandalone();
    const canShareFiles = typeof navigator.share === 'function';

    return pageTitle('Respaldo y Ajustes', 'Tus datos se guardan localmente en este dispositivo y funcionan sin internet.') +
        '<section class="metrics" aria-label="Resumen de datos locales">' +
            metric('Ciclos guardados', stats.cycles, 'En este dispositivo') +
            metric('Actividades', stats.activities, 'Total registradas') +
            metric('Compromisos', stats.commitments, 'Plan de acción') +
            metric('Espacio usado', kb + ' KB', store.online ? 'Conectado · Offline listo' : 'Trabajando sin internet') +
        '</section>' +
        '<div class="columns">' +
            '<div class="stack">' +
                '<section class="panel">' +
                    panelTitle('Exportar respaldo (JSON)', 'Guarda una copia en iCloud Drive, Archivos o compártela por WhatsApp / AirDrop con tu equipo.') +
                    '<div class="action-row top-gap">' +
                        action('↓ Respaldo completo (todos los ciclos)', 'export-backup', '', 'primary') +
                        (canShareFiles ? action('↗ Compartir respaldo', 'share-backup') : '') +
                        (store.data ? action('↓ Solo ciclo actual', 'export-cycle') : '') +
                    '</div>' +
                '</section>' +
                '<section class="panel">' +
                    panelTitle('Importar respaldo o ciclo (JSON)', 'Compatible con respaldos completos de esta app y con archivos exportados desde la versión web/cPanel.') +
                    '<div class="action-row top-gap">' +
                        action('↑ Seleccionar archivo JSON…', 'import-open', '', 'primary') +
                    '</div>' +
                '</section>' +
                '<section class="panel">' +
                    panelTitle('Nombre en bitácora', 'Nombre que quedará registrado en cada cambio o nota que agregues.') +
                    '<div class="line-row"><div><h3>' + h(store.profile.actor) + '</h3><small>Identificador local en este dispositivo</small></div>' +
                    action('Cambiar nombre', 'profile-edit') + '</div>' +
                '</section>' +
            '</div>' +
            '<div class="stack">' +
                '<section class="panel">' +
                    panelTitle('Instalar en iPhone (App de inicio)', standalone ? 'Ya estás usando la app instalada en tu pantalla de inicio.' : 'Agrégala en 10 segundos desde Safari para abrirla como una app nativa.') +
                    (standalone
                        ? '<div class="top-gap">' + badge('✓ Instalada como App en pantalla de inicio', 'good') + '</div>'
                        : '<ol class="ios-steps"><li>Abre este enlace en <strong>Safari</strong> en tu iPhone.</li><li>Toca el botón <strong>Compartir</strong> (cuadro con flecha hacia arriba ↑).</li><li>Desliza y selecciona <strong>Agregar a inicio</strong>, luego toca <strong>Agregar</strong>.</li></ol>') +
                '</section>' +
                '<section class="panel">' +
                    panelTitle('Zona de reinicio', 'Borra todos los ciclos almacenados en este navegador. Descarga un respaldo JSON antes de continuar.') +
                    '<div class="action-row top-gap">' +
                        action('Borrar todos los datos locales', 'reset-all-confirm', '', 'danger') +
                    '</div>' +
                '</section>' +
            '</div>' +
        '</div>';
}

const pages = {
    overview,
    phases: phasePage,
    activities: activityPage,
    calendar: calendarPage,
    progression: progressionPage,
    plan: planPage,
    history: historyPage
};

const required = {required: true};
const textArea = {type: 'textarea', full: true};
const dateInput = {type: 'date'};
const linkInput = {type: 'url', full: true, placeholder: 'https://…'};
const evidenceField = item => field('evidence', 'Enlace a evidencia', item.evidence, linkInput);

function showDialog(title, form, onSave, options = {}) {
    const {readOnly = false, saveLabel = 'Guardar', message = '', dangerButton = ''} = options;
    dialog.classList.remove('sheet-menu');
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

function showMoreSheet() {
    const hasData = Boolean(store.data);
    dialog.classList.add('sheet-menu');
    const navBtn = (id, icon, label, subtitle, disabled = false) =>
        '<button type="button" class="sheet-item" data-action="sheet-nav" data-id="' + id + '"' +
        (store.page === id ? ' aria-current="page"' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="sheet-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="sheet-text"><strong>' + h(label) + '</strong><small>' + h(subtitle) + '</small></span>' +
        '<span class="sheet-chevron" aria-hidden="true">›</span></button>';

    dialog.innerHTML = '<div class="dialog-body"><div class="row-heading"><h2 id="dialog-title">Más secciones</h2>' +
        action('Cerrar', 'dialog-close') + '</div>' +
        '<div class="sheet-list">' +
            navBtn('progression', '◇', 'Progresión personal', 'Objetivos y revisiones por código', !hasData) +
            navBtn('plan', '☷', 'Plan de acción', 'Compromisos de Unidad y Grupo', !hasData) +
            navBtn('history', '◷', 'Bitácora', 'Historial de cambios y notas', !hasData) +
            navBtn('backup', '⇅', 'Respaldo y Ajustes', 'Exportar/importar JSON e instalar en iPhone', false) +
        '</div>' +
        '<div class="sheet-footer">' +
            '<small>Bitácora como: <strong>' + h(store.profile.actor) + '</strong></small>' +
            '<div class="action-row">' +
                action('+ Nuevo ciclo', 'sheet-cycle-create', '', 'primary') +
                action('Exportar respaldo', 'sheet-export-backup') +
            '</div>' +
        '</div></div>';
    dialog.showModal();
}

function showImportDialog() {
    const form = '<label class="field full"><span>Archivo de respaldo (.json)</span>' +
        '<input type="file" name="backup_file" accept="application/json,.json" required></label>' +
        field('mode', 'Modo de importación', 'merge', {
            full: true,
            choices: {
                merge: 'Agregar a mis ciclos actuales (recomendado)',
                replace: 'Reemplazar todos los datos locales'
            }
        });

    showDialog('Importar respaldo JSON', form, async () => {
        const input = dialog.querySelector('input[type="file"]');
        const mode = dialog.querySelector('select[name="mode"]').value;
        const file = input?.files?.[0];
        if (!file) throw new Error('Selecciona un archivo JSON.');
        if (mode === 'replace' && store.cycles.length > 0 &&
            !window.confirm('Esto reemplazará todos tus ciclos actuales en este dispositivo. ¿Continuar?')) {
            return;
        }
        const text = await file.text();
        const result = DB.importBackup(text, mode);
        dialog.close();
        store.profile = DB.getProfile();
        store.page = 'overview';
        loadCycles(result.lastCycleId);
        announce('Importados ' + result.importedCycles + ' ciclo(s), ' + result.totalActivities + ' actividades y ' + result.totalCommitments + ' compromisos.');
    }, {
        saveLabel: 'Importar datos',
        message: 'Puedes importar un respaldo completo o un ciclo individual exportado desde esta app o la versión cPanel.'
    });
}

function executeMutation(route, fields, extras = {}) {
    const body = {...fields, cycle_id: store.data?.cycle.id, ...extras};
    let result;
    switch (route) {
        case 'cycle-create': result = DB.createCycle(body); break;
        case 'cycle-save': result = DB.saveCycle(body); break;
        case 'cycle-close': result = DB.closeCycle(body); break;
        case 'cycle-reopen': result = DB.reopenCycle(body); break;
        case 'cycle-delete': result = DB.deleteCycle(body); break;
        case 'phase-save': result = DB.savePhase(body); break;
        case 'activity-save': result = DB.saveActivity(body); break;
        case 'activity-delete': result = DB.deleteActivity(body); break;
        case 'commitment-create': result = DB.createCommitment(body); break;
        case 'commitment-save': result = DB.saveCommitment(body); break;
        case 'commitment-delete': result = DB.deleteCommitment(body); break;
        case 'progression-save': result = DB.saveProgression(body); break;
        case 'progression-delete': result = DB.deleteProgression(body); break;
        case 'event-add': result = DB.addManualEvent(body); break;
        default: throw new Error('Acción desconocida.');
    }

    if (dialog.open) dialog.close();
    if (route === 'cycle-create') {
        store.page = 'overview';
        store.scope = store.status = '';
    }
    if (route === 'cycle-delete') {
        store.data = null;
        store.page = 'overview';
        loadCycles();
        announce('Ciclo eliminado.');
        return;
    }
    if (route === 'cycle-create' || route === 'cycle-save') {
        loadCycles(result.id);
    } else {
        selectCycle(result.id, false);
    }
    announce(route === 'cycle-close' ? 'Ciclo cerrado.' : route === 'cycle-reopen' ? 'Ciclo reabierto.' : 'Cambios guardados.');
}

function cycleDialog(create) {
    const item = create ? {unit_name: store.data?.cycle.unit_name || ''} : store.data.cycle;
    const summary = field('title', 'Nombre del ciclo', item.title, {...required, full: true, placeholder: 'Ej. Segundo Semestre 2026'}) +
        field('unit_name', 'Nombre de la Unidad', item.unit_name, {...required, full: true, placeholder: 'Ej. Avanzada de Pioneros'}) +
        field('starts_on', 'Inicio', item.starts_on, dateInput) + field('ends_on', 'Cierre previsto', item.ends_on, dateInput);
    const notes = field('diagnosis', 'Diagnóstico participativo', item.diagnosis, {...textArea, placeholder: 'Necesidades, intereses y aprendizajes del ciclo anterior'}) +
        field('emphasis', 'Énfasis acordado', item.emphasis, {...textArea, placeholder: 'Prioridades acordadas en la Asamblea'}) +
        field('progression', 'Acompañamiento de la progresión', item.progression, {...textArea, placeholder: 'Acuerdos y avances generales del acompañamiento'}) +
        field('closing', 'Evaluación global del ciclo', item.closing, {...textArea, placeholder: 'Resultados, aprendizajes y mejoras para el próximo ciclo'});
    const importPlan = '<label class="field check full"><input type="checkbox" name="include_plan" value="1"' +
        (store.cycles.length ? '' : ' checked') + '><span>Cargar los 23 compromisos del Plan de Acción 2026</span></label><small class="full">Los plazos originales se conservan como texto en los compromisos.</small>';
    showDialog(create ? 'Nuevo ciclo' : 'Datos del ciclo', summary + (create ? importPlan : notes),
        fields => executeMutation(create ? 'cycle-create' : 'cycle-save', fields, {revision: item.revision}),
        {readOnly: !create && isReadOnly(), saveLabel: create ? 'Crear ciclo' : 'Guardar'});
}

function phaseDialog(item) {
    const index = item.phase_no - 1;
    const commitments = store.data.commitments.filter(entry => same(entry.phase_no, item.phase_no));
    const refs = commitments.length ? '<div class="full"><small>Compromiso asociado · ' + h(commitments.map(entry => entry.title).join(', ')) + '</small></div>' : '';
    const fields = field('status', 'Estado', item.status, {choices: phases}) + field('owner', 'Responsable', item.owner) +
        field('due_on', 'Fecha límite', item.due_on, dateInput) + field('notes', 'Avances y acuerdos', item.notes, textArea) +
        evidenceField(item) + linked(item.evidence) + refs;
    showDialog(phaseNames[index], fields, data => executeMutation('phase-save', data, {phase_no: item.phase_no, revision: item.revision}),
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
        data => executeMutation('activity-save', data, {activity_id: item.id, revision: item.revision}),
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
        data => executeMutation(item.id ? 'commitment-save' : 'commitment-create', data, {commitment_id: item.id, revision: item.revision}),
        {readOnly: isReadOnly(), dangerButton});
}

function progressionDialog(item = {status: 'pending'}) {
    const fields = field('participant_code', 'Código del participante', item.participant_code, {...required, placeholder: 'Ej. P-01'}) +
        field('area', 'Área de desarrollo', item.area, required) + field('objective', 'Objetivo acordado', item.objective, {...textArea, required: true}) +
        field('mentor', 'Persona adulta acompañante', item.mentor) + field('review_on', 'Próxima revisión', item.review_on, dateInput) +
        field('status', 'Estado', item.status, {choices: phases}) + field('notes', 'Avances y acuerdos de revisión', item.notes, textArea);
    const dangerButton = item.id && !isReadOnly() ? action('Eliminar', 'progression-delete', item.id, 'danger') : '';
    showDialog(item.id ? 'Objetivo de progresión' : 'Nuevo objetivo de progresión', fields,
        data => executeMutation('progression-save', data, {progression_id: item.id, revision: item.revision}),
        {readOnly: isReadOnly(), dangerButton, message: 'Usa un código interno y registra los avances educativos sin incluir nombres ni datos sensibles de jóvenes.'});
}

function profileDialog() {
    const fields = field('actor', 'Nombre o cargo en la bitácora', store.profile.actor, {
        ...required,
        full: true,
        placeholder: 'Ej. María González · Resp. Unidad'
    });
    showDialog('Nombre en bitácora', fields, data => {
        store.profile = DB.saveProfile(data);
        dialog.close();
        render();
        announce('Nombre actualizado.');
    }, {saveLabel: 'Guardar nombre'});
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
    page: id => {
        store.page = id;
        store.status = store.scope = '';
        render();
        window.scrollTo({top: 0, behavior: 'instant'});
    },
    'more-sheet': () => showMoreSheet(),
    'sheet-nav': id => {
        dialog.close();
        store.page = id;
        store.status = store.scope = '';
        render();
        window.scrollTo({top: 0, behavior: 'instant'});
    },
    'sheet-cycle-create': () => {
        dialog.close();
        cycleDialog(true);
    },
    'sheet-export-backup': async () => {
        dialog.close();
        const payload = DB.exportFullBackup();
        const stamp = new Date().toISOString().slice(0, 10);
        await downloadOrShareJSON(payload, 'ciclo-programa-respaldo-' + stamp + '.json', true);
    },
    'dismiss-install': () => {
        try { window.localStorage.setItem(INSTALL_TIP_KEY, '1'); } catch {}
        render();
    },
    'profile-edit': () => profileDialog(),
    'import-open': () => showImportDialog(),
    'export-cycle': async () => {
        if (!store.data) return;
        const payload = DB.exportCycle(store.data.cycle.id);
        await downloadOrShareJSON(payload, 'ciclo-' + slugify(store.data.cycle.title) + '.json', false);
    },
    'export-backup': async () => {
        const payload = DB.exportFullBackup();
        const stamp = new Date().toISOString().slice(0, 10);
        await downloadOrShareJSON(payload, 'ciclo-programa-respaldo-' + stamp + '.json', false);
    },
    'share-backup': async () => {
        const payload = DB.exportFullBackup();
        const stamp = new Date().toISOString().slice(0, 10);
        await downloadOrShareJSON(payload, 'ciclo-programa-respaldo-' + stamp + '.json', true);
    },
    'reset-all-confirm': () => showDialog(
        'Borrar todos los datos locales',
        '',
        () => {
            DB.clearAll();
            dialog.close();
            store.data = null;
            store.cycles = [];
            store.profile = DB.getProfile();
            store.page = 'overview';
            render();
            announce('Todos los datos locales fueron eliminados.');
        },
        {
            message: 'Esta acción eliminará todos los ciclos, actividades, compromisos, progresión y bitácora guardados en este dispositivo. Asegúrate de haber exportado un respaldo JSON si deseas conservarlos.',
            saveLabel: 'Borrar todo definitivamente'
        }
    ),
    'cycle-create': () => cycleDialog(true),
    'cycle-edit': () => cycleDialog(false),
    'cycle-delete-confirm': () => showDialog(
        'Eliminar ciclo',
        '',
        () => executeMutation('cycle-delete', {}, {revision: store.data.cycle.revision}),
        {message: 'Esta acción eliminará permanentemente el ciclo "' + store.data.cycle.title + '" junto con todas sus etapas, actividades, compromisos y bitácora.', saveLabel: 'Eliminar definitivamente'}
    ),
    phase: id => phaseDialog(find(store.data.phases, id, 'phase_no')),
    activity: id => activityDialog(find(store.data.activities, id)),
    'activity-delete': id => {
        const item = find(store.data.activities, id);
        if (!item || !window.confirm('¿Eliminar la actividad "' + item.title + '"?')) return;
        executeMutation('activity-delete', {}, {activity_id: item.id, revision: item.revision});
    },
    commitment: id => commitmentDialog(find(store.data.commitments, id)),
    'commitment-new': () => commitmentDialog(),
    'commitment-delete': id => {
        const item = find(store.data.commitments, id);
        if (!item || !window.confirm('¿Eliminar el compromiso "' + item.title + '"?')) return;
        executeMutation('commitment-delete', {}, {commitment_id: item.id, revision: item.revision});
    },
    progression: id => progressionDialog(find(store.data.progression, id)),
    'progression-delete': id => {
        const item = find(store.data.progression, id);
        if (!item || !window.confirm('¿Eliminar el objetivo de progresión de "' + item.participant_code + '"?')) return;
        executeMutation('progression-delete', {}, {progression_id: item.id, revision: item.revision});
    },
    'month-prev': () => { shiftMonth(-1); focusAction('month-prev'); },
    'month-next': () => { shiftMonth(1); focusAction('month-next'); },
    'month-today': () => { store.month = store.data.today.slice(0, 7); render(); focusAction('month-today'); },
    'dialog-close': () => dialog.close(),
    note: () => showDialog('Registrar nota', field('message', 'Nota de seguimiento', '', {...textArea, required: true}), data => executeMutation('event-add', data)),
    close: () => showDialog('Cerrar ciclo', '', data => executeMutation('cycle-close', data, {revision: store.data.cycle.revision}),
        {message: 'Al cerrar, el ciclo queda disponible para consulta y exportación. Puedes reabrirlo indicando el motivo.', saveLabel: 'Cerrar ciclo'}),
    reopen: () => showDialog('Reabrir ciclo', field('reason', 'Motivo de reapertura', '', {...textArea, required: true}),
        data => executeMutation('cycle-reopen', data, {revision: store.data.cycle.revision}), {saveLabel: 'Reabrir ciclo'})
};

document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const handler = operations[button.dataset.action];
    if (!handler) return;
    try {
        await handler(button.dataset.id);
    } catch (error) {
        announce(error.message || 'Ocurrió un error.');
    }
});

dialog.addEventListener('click', event => {
    if (event.target === dialog) {
        dialog.close();
    }
});

app.addEventListener('change', event => {
    const select = event.target;
    try {
        if (select.id === 'cycle-select' || select.id === 'cycle-select-mobile') {
            selectCycle(select.value, true);
        }
        if (select.dataset.filter) {
            store[select.dataset.filter] = select.value;
            render();
            app.querySelector('[data-filter="' + select.dataset.filter + '"]')?.focus();
        }
    } catch (error) {
        render();
        announce(error.message || 'No se pudo cambiar la selección.');
    }
});

window.addEventListener('online', () => { store.online = true; render(); });
window.addEventListener('offline', () => { store.online = false; render(); });

boot();
