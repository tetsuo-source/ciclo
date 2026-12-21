'use strict';

/**
 * LocalStorage persistence & validation engine for Ciclo de Programa (PWA / GitHub Pages).
 * Mirrors all business rules from privado/lib/app.php without requiring PHP or MySQL.
 */
window.CicloDB = (() => {
    const STORAGE_KEY = 'ciclo_programa_pwa_v1';

    const PHASES = [
        'Diagnóstico y énfasis',
        'Propuesta de actividades',
        'Selección de actividades',
        'Organización de actividades',
        'Diseño y preparación',
        'Realización y evaluación'
    ];

    const STATUS = {
        pending: 'Pendiente',
        active: 'En curso',
        done: 'Completada'
    };

    const ACTIVITIES = {
        proposed: 'Propuesta',
        selected: 'Seleccionada',
        scheduled: 'Calendarizada',
        prepared: 'Preparada',
        done: 'Realizada',
        evaluated: 'Evaluada',
        rejected: 'No seleccionada',
        cancelled: 'Cancelada'
    };

    function fail(message, status = 422) {
        const error = new Error(message);
        error.status = status;
        throw error;
    }

    function todayISO() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function utcNow() {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} ` +
            `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`;
    }

    function emptyDB() {
        return {
            schema_version: 1,
            profile: {
                actor: 'Equipo de Unidad'
            },
            nextId: {
                cycles: 1,
                phases: 1,
                activities: 1,
                commitments: 1,
                progression: 1,
                events: 1
            },
            cycles: [],
            phases: [],
            activities: [],
            commitments: [],
            progression: [],
            events: []
        };
    }

    function loadDB() {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return emptyDB();
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.cycles)) {
                return emptyDB();
            }
            const base = emptyDB();
            return {
                ...base,
                ...parsed,
                profile: { ...base.profile, ...(parsed.profile || {}) },
                nextId: { ...base.nextId, ...(parsed.nextId || {}) },
                cycles: Array.isArray(parsed.cycles) ? parsed.cycles : [],
                phases: Array.isArray(parsed.phases) ? parsed.phases : [],
                activities: Array.isArray(parsed.activities) ? parsed.activities : [],
                commitments: Array.isArray(parsed.commitments) ? parsed.commitments : [],
                progression: Array.isArray(parsed.progression) ? parsed.progression : [],
                events: Array.isArray(parsed.events) ? parsed.events : []
            };
        } catch {
            return emptyDB();
        }
    }

    function saveDB(db) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
        } catch (error) {
            fail('No se pudo guardar en el dispositivo (almacenamiento lleno o modo privado restringido).', 507);
        }
    }

    function allocId(db, table) {
        const id = Number(db.nextId[table] || 1);
        db.nextId[table] = id + 1;
        return id;
    }

    function field(data, key, max, required = false, trim = true) {
        let value = data[key] ?? '';
        if (typeof value !== 'string') value = String(value);
        if (trim) value = value.trim();
        if ((required && value === '') || value.length > max || value.includes('\0')) {
            fail(`Revisa el contenido o la longitud del campo ${key}.`);
        }
        return value;
    }

    function integer(data, key, min, max, optional = false) {
        const value = data[key];
        if (optional && (value === '' || value === null || value === undefined)) {
            return null;
        }
        const str = String(value ?? '').trim();
        if (!/^-?\d+$/.test(str)) {
            fail(`El campo ${key} debe ser un entero entre ${min} y ${max}.`);
        }
        const parsed = Number.parseInt(str, 10);
        if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
            fail(`El campo ${key} debe ser un entero entre ${min} y ${max}.`);
        }
        return parsed;
    }

    function dateField(data, key) {
        const value = field(data, key, 10);
        if (value === '') return null;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1000-01-01') {
            fail(`Fecha inválida en ${key}.`);
        }
        const [y, m, d] = value.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
            fail(`Fecha inválida en ${key}.`);
        }
        return value;
    }

    function option(data, key, valid) {
        const value = field(data, key, 24, true);
        if (!valid.includes(value)) {
            fail(`Opción inválida en ${key}.`);
        }
        return value;
    }

    function evidence(data) {
        const url = field(data, 'evidence', 1000);
        if (url !== '') {
            let parsed;
            try {
                parsed = new URL(url);
            } catch {
                fail('La evidencia debe ser un enlace HTTPS válido.');
            }
            if (parsed.protocol !== 'https:') {
                fail('La evidencia debe ser un enlace HTTPS válido.');
            }
        }
        return url;
    }

    function addEvent(db, cycleId, kind, message) {
        const actor = db.profile?.actor || 'Equipo de Unidad';
        db.events.push({
            id: allocId(db, 'events'),
            cycle_id: cycleId,
            actor,
            kind,
            message,
            created_at: utcNow()
        });
    }

    function findCycle(db, id) {
        const cycle = db.cycles.find(c => c.id === id);
        if (!cycle) fail('Ciclo no encontrado.', 404);
        return cycle;
    }

    function checkOpen(cycle) {
        if (cycle.closed_at) {
            fail('Reabre el ciclo antes de modificarlo.', 409);
        }
    }

    function checkRevision(record, data) {
        if (data.revision === undefined || data.revision === null || data.revision === '') return;
        if (Number(record.revision) !== integer(data, 'revision', 1, 2147483647)) {
            fail('Este registro cambió en otra pestaña. Recarga antes de volver a guardarlo.', 409);
        }
    }

    function cycleFields(data) {
        const starts_on = dateField(data, 'starts_on');
        const ends_on = dateField(data, 'ends_on');
        if (starts_on && ends_on && ends_on < starts_on) {
            fail('El fin no puede ser anterior al inicio.');
        }
        return {
            title: field(data, 'title', 160, true),
            unit_name: field(data, 'unit_name', 120, true),
            starts_on,
            ends_on,
            diagnosis: field(data, 'diagnosis', 12000),
            emphasis: field(data, 'emphasis', 12000),
            progression: field(data, 'progression', 12000),
            closing: field(data, 'closing', 12000)
        };
    }

    function sortActivities(list) {
        return [...list].sort((a, b) => {
            const aNull = !a.scheduled_on;
            const bNull = !b.scheduled_on;
            if (aNull !== bNull) return aNull ? 1 : -1;
            if (a.scheduled_on !== b.scheduled_on) {
                return String(a.scheduled_on || '').localeCompare(String(b.scheduled_on || ''));
            }
            return a.id - b.id;
        });
    }

    function sortCommitments(list) {
        return [...list].sort((a, b) => {
            const aGroup = a.scope === 'Grupo' ? 1 : 0;
            const bGroup = b.scope === 'Grupo' ? 1 : 0;
            if (aGroup !== bGroup) return aGroup - bGroup;
            return Number(a.number) - Number(b.number);
        });
    }

    function sortProgression(list) {
        return [...list].sort((a, b) => {
            const cmp = String(a.participant_code).localeCompare(String(b.participant_code), 'es');
            return cmp !== 0 ? cmp : a.id - b.id;
        });
    }

    function buildCycleDetail(db, id, eventsLimit = 200) {
        const cycle = findCycle(db, id);
        const events = db.events
            .filter(e => e.cycle_id === id)
            .sort((a, b) => b.id - a.id);

        return {
            cycle: { ...cycle },
            phases: db.phases
                .filter(p => p.cycle_id === id)
                .sort((a, b) => a.phase_no - b.phase_no)
                .map(p => ({ ...p })),
            activities: sortActivities(db.activities.filter(a => a.cycle_id === id)).map(a => ({ ...a })),
            commitments: sortCommitments(db.commitments.filter(c => c.cycle_id === id)).map(c => ({ ...c })),
            progression: sortProgression(db.progression.filter(p => p.cycle_id === id)).map(p => ({ ...p })),
            events: (eventsLimit > 0 ? events.slice(0, eventsLimit) : events).map(e => ({ ...e })),
            today: todayISO()
        };
    }

    function listCycles() {
        const db = loadDB();
        const sorted = [...db.cycles].sort((a, b) => {
            const aClosed = a.closed_at ? 1 : 0;
            const bClosed = b.closed_at ? 1 : 0;
            if (aClosed !== bClosed) return aClosed - bClosed;
            return b.id - a.id;
        });
        return {
            cycles: sorted.map(c => ({
                id: c.id,
                title: c.title,
                unit_name: c.unit_name,
                starts_on: c.starts_on,
                ends_on: c.ends_on,
                closed_at: c.closed_at
            }))
        };
    }

    function getCycle(id, eventsLimit = 200) {
        const db = loadDB();
        const cycleId = integer({ id }, 'id', 1, 2147483647);
        return buildCycleDetail(db, cycleId, eventsLimit);
    }

    function createCycle(data) {
        const db = loadDB();
        const fields = cycleFields(data);
        const now = utcNow();
        const id = allocId(db, 'cycles');
        db.cycles.push({
            id,
            ...fields,
            closed_at: null,
            revision: 1,
            created_at: now,
            updated_at: now
        });

        for (let i = 0; i < PHASES.length; i++) {
            db.phases.push({
                id: allocId(db, 'phases'),
                cycle_id: id,
                phase_no: i + 1,
                status: 'pending',
                owner: '',
                due_on: null,
                notes: '',
                evidence: '',
                revision: 1
            });
        }

        const includePlan = Boolean(data.include_plan);
        if (includePlan && Array.isArray(window.PLAN_2026)) {
            for (const item of window.PLAN_2026) {
                db.commitments.push({
                    id: allocId(db, 'commitments'),
                    cycle_id: id,
                    scope: item.scope,
                    number: item.number,
                    phase_no: item.phase_no ?? null,
                    domain: item.domain || '',
                    title: item.title,
                    objective: item.objective || '',
                    contents: item.contents || '',
                    learning: item.learning || '',
                    improvement: item.improvement || '',
                    commitment: item.commitment || '',
                    period: item.period || '',
                    status: 'pending',
                    progress: 0,
                    owner: '',
                    due_on: null,
                    notes: '',
                    evidence: '',
                    revision: 1
                });
            }
        }

        addEvent(db, id, 'cycle', includePlan ? 'Ciclo creado con el Plan de Acción 2026.' : 'Ciclo creado.');
        saveDB(db);
        return { id };
    }

    function saveCycle(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        checkRevision(cycle, data);
        Object.assign(cycle, cycleFields(data), {
            revision: cycle.revision + 1,
            updated_at: utcNow()
        });
        addEvent(db, id, 'cycle', 'Se actualizaron los datos del ciclo.');
        saveDB(db);
        return { id };
    }

    function closeCycle(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        checkRevision(cycle, data);

        const pendingPhases = db.phases.filter(p => p.cycle_id === id && p.status !== 'done').length;
        const cycleActivities = db.activities.filter(a => a.cycle_id === id);
        const evaluated = cycleActivities.filter(a => a.status === 'evaluated').length;
        const openActivities = cycleActivities.filter(a => !['evaluated', 'rejected', 'cancelled'].includes(a.status)).length;

        if (pendingPhases > 0 || evaluated === 0 || openActivities > 0 ||
            cycle.diagnosis === '' || cycle.emphasis === '' || cycle.closing === '') {
            fail('Completa las seis etapas, el diagnóstico, el énfasis y la evaluación global. Debe haber al menos una actividad evaluada y todas las propuestas y actividades deben quedar resueltas.');
        }

        cycle.closed_at = utcNow();
        cycle.revision += 1;
        cycle.updated_at = utcNow();
        addEvent(db, id, 'cycle', 'Ciclo cerrado.');
        saveDB(db);
        return { id };
    }

    function reopenCycle(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkRevision(cycle, data);
        if (!cycle.closed_at) {
            fail('El ciclo ya está abierto.');
        }
        const reason = field(data, 'reason', 1500, true);
        cycle.closed_at = null;
        cycle.revision += 1;
        cycle.updated_at = utcNow();
        addEvent(db, id, 'cycle', 'Ciclo reabierto. Motivo: ' + reason);
        saveDB(db);
        return { id };
    }

    function deleteCycle(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkRevision(cycle, data);
        db.cycles = db.cycles.filter(c => c.id !== id);
        db.phases = db.phases.filter(p => p.cycle_id !== id);
        db.activities = db.activities.filter(a => a.cycle_id !== id);
        db.commitments = db.commitments.filter(c => c.cycle_id !== id);
        db.progression = db.progression.filter(p => p.cycle_id !== id);
        db.events = db.events.filter(e => e.cycle_id !== id);
        saveDB(db);
        return { ok: true };
    }

    function savePhase(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const phaseNo = integer(data, 'phase_no', 1, PHASES.length);
        const phase = db.phases.find(p => p.cycle_id === id && p.phase_no === phaseNo);
        if (!phase) fail('Etapa no encontrada.', 404);
        checkRevision(phase, data);

        const status = option(data, 'status', Object.keys(STATUS));
        const notes = field(data, 'notes', 12000);
        const link = evidence(data);
        if (status === 'done' && notes === '' && link === '') {
            fail('Para completar una etapa, registra un resultado o un enlace de evidencia.');
        }
        if (phaseNo === 1 && status === 'done' && (cycle.diagnosis === '' || cycle.emphasis === '')) {
            fail('Primero guarda el diagnóstico y el énfasis en los datos del ciclo.');
        }

        phase.status = status;
        phase.owner = field(data, 'owner', 120);
        phase.due_on = dateField(data, 'due_on');
        phase.notes = notes;
        phase.evidence = link;
        phase.revision += 1;

        addEvent(db, id, 'phase', `${PHASES[phaseNo - 1]} · ${STATUS[status]}`);
        saveDB(db);
        return { id };
    }

    function saveActivity(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);

        const activityId = integer(data, 'activity_id', 1, 2147483647, true);
        const title = field(data, 'title', 160, true);
        const kind = option(data, 'kind', ['fixed', 'variable']);
        const status = option(data, 'status', Object.keys(ACTIVITIES));
        const team = field(data, 'team', 120);
        const adult = field(data, 'adult', 120);
        const scheduled_on = dateField(data, 'scheduled_on');
        const prep_on = dateField(data, 'prep_on');
        const votes = integer(data, 'votes', 0, 100000, true);
        const decision = field(data, 'decision', 8000);
        const objective = field(data, 'objective', 10000);
        const route = field(data, 'route', 12000);
        const resources = field(data, 'resources', 10000);
        const safety = field(data, 'safety', 12000);
        const evaluation = field(data, 'evaluation', 12000);
        const link = evidence(data);

        if (scheduled_on && prep_on && prep_on > scheduled_on) {
            fail('La fecha de preparación debe ser anterior o igual a la actividad.');
        }
        if (['scheduled', 'prepared', 'done', 'evaluated'].includes(status) && (!scheduled_on || team === '')) {
            fail('Indica la fecha de la actividad y el equipo responsable.');
        }
        if (['prepared', 'done', 'evaluated'].includes(status) && (objective === '' || route === '' || safety === '')) {
            fail('Completa el objetivo, la Hoja de Ruta y las medidas de seguridad.');
        }
        if (status === 'evaluated' && evaluation === '') {
            fail('Registra los resultados de la evaluación.');
        }

        const record = {
            title, kind, status, team, adult, scheduled_on, prep_on, votes,
            decision, objective, route, resources, safety, evaluation, evidence: link
        };

        if (activityId === null) {
            db.activities.push({
                id: allocId(db, 'activities'),
                cycle_id: id,
                ...record,
                revision: 1
            });
        } else {
            const old = db.activities.find(a => a.id === activityId && a.cycle_id === id);
            if (!old) fail('Actividad no encontrada en este ciclo.', 404);
            checkRevision(old, data);
            Object.assign(old, record, { revision: old.revision + 1 });
        }

        addEvent(db, id, 'activity', `${title} · ${ACTIVITIES[status]}`);
        saveDB(db);
        return { id };
    }

    function deleteActivity(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const activityId = integer(data, 'activity_id', 1, 2147483647);
        const old = db.activities.find(a => a.id === activityId && a.cycle_id === id);
        if (!old) fail('Actividad no encontrada en este ciclo.', 404);
        checkRevision(old, data);
        db.activities = db.activities.filter(a => a.id !== activityId);
        addEvent(db, id, 'activity', `Actividad eliminada: ${old.title}`);
        saveDB(db);
        return { id };
    }

    function createCommitment(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);

        const title = field(data, 'title', 160, true);
        const scope = option(data, 'scope', ['Unidad', 'Grupo']);
        const commitmentText = field(data, 'commitment', 12000, true);
        const progress = integer(data, 'progress', 0, 100);
        const status = progress === 100 ? 'done' : (progress > 0 ? 'active' : 'pending');
        const owner = field(data, 'owner', 120);
        const due_on = dateField(data, 'due_on');
        const notes = field(data, 'notes', 12000);
        const link = evidence(data);

        const existingNumbers = db.commitments
            .filter(c => c.cycle_id === id && c.scope === scope)
            .map(c => Number(c.number) || 0);
        const number = (existingNumbers.length ? Math.max(...existingNumbers) : 0) + 1;
        if (number > 255) {
            fail('El ámbito alcanzó el límite de 255 compromisos en este ciclo.');
        }

        db.commitments.push({
            id: allocId(db, 'commitments'),
            cycle_id: id,
            scope,
            number,
            phase_no: null,
            domain: '',
            title,
            objective: '',
            contents: '',
            learning: '',
            improvement: '',
            commitment: commitmentText,
            period: '',
            status,
            progress,
            owner,
            due_on,
            notes,
            evidence: link,
            revision: 1
        });

        addEvent(db, id, 'commitment', `${title} · ${progress}%`);
        saveDB(db);
        return { id };
    }

    function saveCommitment(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const commitmentId = integer(data, 'commitment_id', 1, 2147483647);
        const old = db.commitments.find(c => c.id === commitmentId && c.cycle_id === id);
        if (!old) fail('Compromiso no encontrado en este ciclo.', 404);
        checkRevision(old, data);

        const progress = integer(data, 'progress', 0, 100);
        old.status = progress === 100 ? 'done' : (progress > 0 ? 'active' : 'pending');
        old.progress = progress;
        old.owner = field(data, 'owner', 120);
        old.due_on = dateField(data, 'due_on');
        old.notes = field(data, 'notes', 12000);
        old.evidence = evidence(data);
        old.revision += 1;

        addEvent(db, id, 'commitment', `${old.title} · ${progress}%`);
        saveDB(db);
        return { id };
    }

    function deleteCommitment(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const commitmentId = integer(data, 'commitment_id', 1, 2147483647);
        const old = db.commitments.find(c => c.id === commitmentId && c.cycle_id === id);
        if (!old) fail('Compromiso no encontrado en este ciclo.', 404);
        checkRevision(old, data);
        db.commitments = db.commitments.filter(c => c.id !== commitmentId);
        addEvent(db, id, 'commitment', `Compromiso eliminado: ${old.title}`);
        saveDB(db);
        return { id };
    }

    function saveProgression(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);

        const recordId = integer(data, 'progression_id', 1, 2147483647, true);
        const participant_code = field(data, 'participant_code', 24, true);
        if (!/^[A-Za-z0-9_-]{2,24}$/.test(participant_code)) {
            fail('Usa un código de 2 a 24 caracteres con letras, números, guion o guion bajo.');
        }
        const status = option(data, 'status', Object.keys(STATUS));
        const notes = field(data, 'notes', 12000);
        if (status === 'done' && notes === '') {
            fail('Registra el avance observado antes de cerrar el objetivo.');
        }
        const record = {
            participant_code,
            area: field(data, 'area', 100, true),
            objective: field(data, 'objective', 12000, true),
            mentor: field(data, 'mentor', 120),
            review_on: dateField(data, 'review_on'),
            status,
            notes
        };

        if (recordId === null) {
            db.progression.push({
                id: allocId(db, 'progression'),
                cycle_id: id,
                ...record,
                revision: 1
            });
        } else {
            const old = db.progression.find(p => p.id === recordId && p.cycle_id === id);
            if (!old) fail('Objetivo no encontrado en este ciclo.', 404);
            checkRevision(old, data);
            Object.assign(old, record, { revision: old.revision + 1 });
        }

        addEvent(db, id, 'progression', `Objetivo de progresión ${recordId ? 'actualizado' : 'registrado'} · ${STATUS[status]}`);
        saveDB(db);
        return { id };
    }

    function deleteProgression(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const recordId = integer(data, 'progression_id', 1, 2147483647);
        const old = db.progression.find(p => p.id === recordId && p.cycle_id === id);
        if (!old) fail('Objetivo no encontrado en este ciclo.', 404);
        checkRevision(old, data);
        db.progression = db.progression.filter(p => p.id !== recordId);
        addEvent(db, id, 'progression', `Objetivo de progresión eliminado (${old.participant_code}).`);
        saveDB(db);
        return { id };
    }

    function addManualEvent(data) {
        const db = loadDB();
        const id = integer(data, 'cycle_id', 1, 2147483647);
        const cycle = findCycle(db, id);
        checkOpen(cycle);
        const message = field(data, 'message', 8000, true);
        addEvent(db, id, 'note', message);
        saveDB(db);
        return { id };
    }

    function getProfile() {
        const db = loadDB();
        return { ...db.profile };
    }

    function saveProfile(data) {
        const db = loadDB();
        const actor = field(data, 'actor', 120, true);
        db.profile.actor = actor;
        saveDB(db);
        return { ...db.profile };
    }

    function exportCycle(cycleId) {
        const db = loadDB();
        const id = integer({ id: cycleId }, 'id', 1, 2147483647);
        const detail = buildCycleDetail(db, id, 0);
        return {
            app: 'ciclo-programa',
            export_type: 'cycle',
            exported_at: new Date().toISOString(),
            ...detail
        };
    }

    function exportFullBackup() {
        const db = loadDB();
        const cycles = db.cycles.map(c => buildCycleDetail(db, c.id, 0));
        return {
            app: 'ciclo-programa',
            export_type: 'full-backup',
            backup_version: 1,
            exported_at: new Date().toISOString(),
            profile: { ...db.profile },
            cycles
        };
    }

    function normalizePhaseStatus(status) {
        return Object.keys(STATUS).includes(status) ? status : 'pending';
    }

    function normalizeActivityStatus(status) {
        return Object.keys(ACTIVITIES).includes(status) ? status : 'proposed';
    }

    function importCycleObject(db, bundle) {
        if (!bundle || typeof bundle !== 'object' || !bundle.cycle || typeof bundle.cycle !== 'object') {
            fail('El archivo JSON no contiene un ciclo válido.');
        }
        const src = bundle.cycle;
        const title = String(src.title || '').trim();
        const unitName = String(src.unit_name || '').trim();
        if (!title || !unitName) {
            fail('El ciclo importado debe incluir título y nombre de Unidad.');
        }

        const now = utcNow();
        const id = allocId(db, 'cycles');
        db.cycles.push({
            id,
            title: title.slice(0, 160),
            unit_name: unitName.slice(0, 120),
            starts_on: src.starts_on || null,
            ends_on: src.ends_on || null,
            diagnosis: String(src.diagnosis || ''),
            emphasis: String(src.emphasis || ''),
            progression: String(src.progression || ''),
            closing: String(src.closing || ''),
            closed_at: src.closed_at || null,
            revision: Number(src.revision) || 1,
            created_at: src.created_at || now,
            updated_at: now
        });

        const srcPhases = Array.isArray(bundle.phases) ? bundle.phases : [];
        for (let i = 1; i <= PHASES.length; i++) {
            const found = srcPhases.find(p => Number(p.phase_no) === i) || {};
            db.phases.push({
                id: allocId(db, 'phases'),
                cycle_id: id,
                phase_no: i,
                status: normalizePhaseStatus(found.status),
                owner: String(found.owner || ''),
                due_on: found.due_on || null,
                notes: String(found.notes || ''),
                evidence: String(found.evidence || ''),
                revision: Number(found.revision) || 1
            });
        }

        let importedActivities = 0;
        if (Array.isArray(bundle.activities)) {
            for (const a of bundle.activities) {
                if (!a || !a.title) continue;
                db.activities.push({
                    id: allocId(db, 'activities'),
                    cycle_id: id,
                    title: String(a.title).slice(0, 160),
                    kind: a.kind === 'fixed' ? 'fixed' : 'variable',
                    status: normalizeActivityStatus(a.status),
                    team: String(a.team || ''),
                    adult: String(a.adult || ''),
                    scheduled_on: a.scheduled_on || null,
                    prep_on: a.prep_on || null,
                    votes: a.votes === null || a.votes === undefined || a.votes === '' ? null : Number(a.votes),
                    decision: String(a.decision || ''),
                    objective: String(a.objective || ''),
                    route: String(a.route || ''),
                    resources: String(a.resources || ''),
                    safety: String(a.safety || ''),
                    evaluation: String(a.evaluation || ''),
                    evidence: String(a.evidence || ''),
                    revision: Number(a.revision) || 1
                });
                importedActivities++;
            }
        }

        let importedCommitments = 0;
        if (Array.isArray(bundle.commitments)) {
            for (const c of bundle.commitments) {
                if (!c || !c.title) continue;
                const progress = Math.max(0, Math.min(100, Number(c.progress) || 0));
                db.commitments.push({
                    id: allocId(db, 'commitments'),
                    cycle_id: id,
                    scope: c.scope === 'Grupo' ? 'Grupo' : 'Unidad',
                    number: Number(c.number) || (importedCommitments + 1),
                    phase_no: c.phase_no ?? null,
                    domain: String(c.domain || ''),
                    title: String(c.title).slice(0, 160),
                    objective: String(c.objective || ''),
                    contents: String(c.contents || ''),
                    learning: String(c.learning || ''),
                    improvement: String(c.improvement || ''),
                    commitment: String(c.commitment || ''),
                    period: String(c.period || ''),
                    status: progress === 100 ? 'done' : (progress > 0 ? 'active' : 'pending'),
                    progress,
                    owner: String(c.owner || ''),
                    due_on: c.due_on || null,
                    notes: String(c.notes || ''),
                    evidence: String(c.evidence || ''),
                    revision: Number(c.revision) || 1
                });
                importedCommitments++;
            }
        }

        if (Array.isArray(bundle.progression)) {
            for (const p of bundle.progression) {
                if (!p || !p.participant_code || !p.area) continue;
                db.progression.push({
                    id: allocId(db, 'progression'),
                    cycle_id: id,
                    participant_code: String(p.participant_code).slice(0, 24),
                    area: String(p.area).slice(0, 100),
                    objective: String(p.objective || ''),
                    mentor: String(p.mentor || ''),
                    review_on: p.review_on || null,
                    status: normalizePhaseStatus(p.status),
                    notes: String(p.notes || ''),
                    revision: Number(p.revision) || 1
                });
            }
        }

        if (Array.isArray(bundle.events)) {
            const ordered = [...bundle.events].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
            for (const e of ordered) {
                if (!e || !e.message) continue;
                db.events.push({
                    id: allocId(db, 'events'),
                    cycle_id: id,
                    actor: String(e.actor || db.profile.actor || 'Equipo de Unidad'),
                    kind: String(e.kind || 'note'),
                    message: String(e.message),
                    created_at: e.created_at || now
                });
            }
        }

        addEvent(db, id, 'cycle', 'Ciclo importado desde respaldo JSON.');
        return { id, activities: importedActivities, commitments: importedCommitments };
    }

    function importBackup(rawJson, mode = 'merge') {
        let parsed;
        try {
            parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
        } catch {
            fail('El archivo seleccionado no es un JSON válido.');
        }

        let bundles = [];
        if (parsed && Array.isArray(parsed.cycles)) {
            bundles = parsed.cycles;
        } else if (parsed && parsed.cycle && typeof parsed.cycle === 'object') {
            bundles = [parsed];
        } else {
            fail('El archivo JSON no corresponde a un respaldo de Ciclo de Programa.');
        }

        if (bundles.length === 0) {
            fail('El respaldo no contiene ciclos para importar.');
        }

        const current = loadDB();
        const target = mode === 'replace' ? emptyDB() : current;
        if (mode === 'replace') {
            target.profile.actor = parsed.profile?.actor || current.profile.actor || 'Equipo de Unidad';
        } else if (parsed.profile?.actor && target.cycles.length === 0) {
            target.profile.actor = parsed.profile.actor;
        }

        let lastId = null;
        let totalActivities = 0;
        let totalCommitments = 0;
        for (const bundle of bundles) {
            const res = importCycleObject(target, bundle);
            lastId = res.id;
            totalActivities += res.activities;
            totalCommitments += res.commitments;
        }

        saveDB(target);
        return {
            importedCycles: bundles.length,
            totalActivities,
            totalCommitments,
            lastCycleId: lastId
        };
    }

    function getStats() {
        const raw = window.localStorage.getItem(STORAGE_KEY) || '';
        const db = loadDB();
        return {
            bytes: new Blob([raw]).size,
            cycles: db.cycles.length,
            activities: db.activities.length,
            commitments: db.commitments.length,
            progression: db.progression.length,
            events: db.events.length
        };
    }

    function clearAll() {
        window.localStorage.removeItem(STORAGE_KEY);
        return { ok: true };
    }

    return {
        listCycles,
        getCycle,
        createCycle,
        saveCycle,
        closeCycle,
        reopenCycle,
        deleteCycle,
        savePhase,
        saveActivity,
        deleteActivity,
        createCommitment,
        saveCommitment,
        deleteCommitment,
        saveProgression,
        deleteProgression,
        addManualEvent,
        getProfile,
        saveProfile,
        exportCycle,
        exportFullBackup,
        importBackup,
        getStats,
        clearAll
    };
})();
