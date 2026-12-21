<?php
declare(strict_types=1);

const PHASES = [
    'Diagnóstico y énfasis',
    'Propuesta de actividades',
    'Selección de actividades',
    'Organización de actividades',
    'Diseño y preparación',
    'Realización y evaluación',
];

const STATUS = [
    'pending' => 'Pendiente',
    'active' => 'En curso',
    'done' => 'Completada',
];

const ACTIVITIES = [
    'proposed' => 'Propuesta',
    'selected' => 'Seleccionada',
    'scheduled' => 'Calendarizada',
    'prepared' => 'Preparada',
    'done' => 'Realizada',
    'evaluated' => 'Evaluada',
    'rejected' => 'No seleccionada',
    'cancelled' => 'Cancelada',
];

function textLength(string $value): int {
    return function_exists('mb_strlen')
        ? mb_strlen($value, 'UTF-8')
        : (int) preg_match_all('/./us', $value);
}

function field(array $data, string $key, int $max, bool $required = false, bool $trim = true, bool $byteLength = false): string {
    $value = $data[$key] ?? '';
    if (!is_string($value)) {
        fail("El campo $key debe ser texto.");
    }
    if ($trim) {
        $value = trim($value);
    }
    $len = $byteLength ? strlen($value) : textLength($value);
    if (($required && $value === '') || $len > $max || str_contains($value, "\0")) {
        fail("Revisa el contenido o la longitud del campo $key.");
    }
    return $value;
}

function integer(array $data, string $key, int $min, int $max, bool $optional = false): ?int {
    $value = $data[$key] ?? '';
    if ($optional && ($value === '' || $value === null)) {
        return null;
    }
    $result = (is_int($value) || is_string($value))
        ? filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => $min, 'max_range' => $max]])
        : false;
    if ($result === false) {
        fail("El campo $key debe ser un entero entre $min y $max.");
    }
    return $result;
}

function dateField(array $data, string $key): ?string {
    $value = field($data, $key, 10);
    if ($value === '') {
        return null;
    }
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    if (!$date || $value < '1000-01-01' || $date->format('Y-m-d') !== $value) {
        fail("Fecha inválida en $key.");
    }
    return $value;
}

function option(array $data, string $key, array $valid): string {
    $value = field($data, $key, 24, true);
    if (!in_array($value, $valid, true)) {
        fail("Opción inválida en $key.");
    }
    return $value;
}

function evidence(array $data): string {
    $url = field($data, 'evidence', 1000);
    if ($url !== '' && (!filter_var($url, FILTER_VALIDATE_URL) || strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https')) {
        fail('La evidencia debe ser un enlace HTTPS válido.');
    }
    return $url;
}

function newPassword(array $data): string {
    $password = field($data, 'password', 72, true, false, true);
    if (textLength($password) < 12) {
        fail('Usa una contraseña de al menos 12 caracteres y hasta 72 bytes.');
    }
    return password_hash($password, PASSWORD_BCRYPT);
}

function install(PDO $db, array $data, array $config, string $privateLib): array {
    $secret = (string) ($config['install_key'] ?? '');
    if (strlen($secret) < 24 || str_starts_with($secret, 'REEMPLAZAR')) {
        fail('Configura una install_key segura (mínimo 24 caracteres) en config.php antes de instalar.', 503);
    }
    if (!hash_equals($secret, field($data, 'key', 250, true, false, true))) {
        fail('La clave de instalación es incorrecta.', 403);
    }
    $username = field($data, 'username', 64, true);
    if (!preg_match('/^[a-zA-Z0-9_.-]{3,64}$/D', $username)) {
        fail('Usa un usuario válido (3 a 64 caracteres: letras, números, punto, guion o guion bajo).');
    }
    $displayName = field($data, 'display_name', 120);
    if ($displayName === '') {
        $displayName = $username;
    }
    $hash = newPassword($data);

    $lock = 'cp_install_' . substr(hash('sha256', (string) ($config['db_name'] ?? 'ciclo')), 0, 40);
    $locked = row($db, 'SELECT GET_LOCK(?, 8) AS acquired', [$lock]);
    if ((int) ($locked['acquired'] ?? 0) !== 1) {
        fail('Hay una instalación en curso. Intenta nuevamente.', 409);
    }
    try {
        if (hasAnyUser($db)) {
            fail('El sistema ya está instalado.', 409);
        }
        $schema = require $privateLib . '/schema.php';
        foreach (explode(';', $schema) as $statement) {
            if (trim($statement) !== '') {
                $db->exec($statement);
            }
        }
        execute(
            $db,
            'INSERT INTO cp_users(username, display_name, role, password_hash, is_active) VALUES(?, ?, ?, ?, 1)',
            [$username, $displayName, 'admin', $hash]
        );
        return findUserById($db, (int) $db->lastInsertId());
    } finally {
        execute($db, 'SELECT RELEASE_LOCK(?)', [$lock]);
    }
}

function lockCycle(PDO $db, int $id): array {
    return row($db, 'SELECT * FROM cp_cycles WHERE id = ? FOR UPDATE', [$id]) ?? fail('Ciclo no encontrado.', 404);
}

function checkRevision(array $record, array $data): void {
    if ((int) $record['revision'] !== integer($data, 'revision', 1, 2147483647)) {
        fail('Este registro cambió en otra sesión. Recarga antes de volver a guardarlo.', 409);
    }
}

function event(PDO $db, int $id, string $actor, string $kind, string $message): void {
    execute($db, 'INSERT INTO cp_events(cycle_id, actor, kind, message) VALUES(?, ?, ?, ?)', [$id, $actor, $kind, $message]);
}

function detail(PDO $db, int $id, int $eventsLimit = 200): array {
    $cycle = row($db, 'SELECT * FROM cp_cycles WHERE id = ?', [$id]) ?? fail('Ciclo no encontrado.', 404);
    $eventsSql = 'SELECT * FROM cp_events WHERE cycle_id = ? ORDER BY id DESC';
    $eventsValues = [$id];
    if ($eventsLimit > 0) {
        $eventsSql .= ' LIMIT ' . $eventsLimit;
    }
    return [
        'cycle' => $cycle,
        'phases' => rows($db, 'SELECT * FROM cp_phases WHERE cycle_id = ? ORDER BY phase_no', [$id]),
        'activities' => rows($db, 'SELECT * FROM cp_activities WHERE cycle_id = ? ORDER BY scheduled_on IS NULL, scheduled_on, id', [$id]),
        'commitments' => rows($db, "SELECT * FROM cp_commitments WHERE cycle_id = ? ORDER BY scope = 'Grupo', number", [$id]),
        'progression' => rows($db, 'SELECT * FROM cp_progression WHERE cycle_id = ? ORDER BY participant_code, id', [$id]),
        'events' => rows($db, $eventsSql, $eventsValues),
        'today' => date('Y-m-d'),
    ];
}

function cycleFields(array $data): array {
    $start = dateField($data, 'starts_on');
    $end = dateField($data, 'ends_on');
    if ($start && $end && $end < $start) {
        fail('El fin no puede ser anterior al inicio.');
    }
    return [
        field($data, 'title', 160, true),
        field($data, 'unit_name', 120, true),
        $start,
        $end,
        field($data, 'diagnosis', 12000),
        field($data, 'emphasis', 12000),
        field($data, 'progression', 12000),
        field($data, 'closing', 12000),
    ];
}

function createCycle(PDO $db, array $data, string $actor, string $privateLib): int {
    execute(
        $db,
        'INSERT INTO cp_cycles(title, unit_name, starts_on, ends_on, diagnosis, emphasis, progression, closing) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
        cycleFields($data)
    );
    $id = (int) $db->lastInsertId();
    foreach (array_keys(PHASES) as $index) {
        execute($db, 'INSERT INTO cp_phases(cycle_id, phase_no, notes) VALUES(?, ?, ?)', [$id, $index + 1, '']);
    }
    if (!empty($data['include_plan'])) {
        $seed = require $privateLib . '/plan-2026.php';
        $plan = json_decode($seed, true, 512, JSON_THROW_ON_ERROR);
        foreach ($plan as $item) {
            execute(
                $db,
                'INSERT INTO cp_commitments(cycle_id, scope, number, phase_no, domain, title, objective, contents, learning, improvement, commitment, period, notes) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $id,
                    $item['scope'],
                    $item['number'],
                    $item['phase_no'],
                    $item['domain'],
                    $item['title'],
                    $item['objective'],
                    $item['contents'],
                    $item['learning'],
                    $item['improvement'],
                    $item['commitment'],
                    $item['period'],
                    '',
                ]
            );
        }
    }
    event($db, $id, $actor, 'cycle', !empty($data['include_plan']) ? 'Ciclo creado con el Plan de Acción 2026.' : 'Ciclo creado.');
    return $id;
}

function deleteCycle(PDO $db, array $data, array $actorUser): void {
    requireRole($actorUser, ['admin']);
    $id = integer($data, 'cycle_id', 1, 2147483647);
    $cycle = lockCycle($db, $id);
    if (isset($data['revision'])) {
        checkRevision($cycle, $data);
    }
    execute($db, 'DELETE FROM cp_cycles WHERE id = ?', [$id]);
}

function changeCycle(PDO $db, string $action, array $data, string $actor): int {
    $id = integer($data, 'cycle_id', 1, 2147483647);
    $cycle = lockCycle($db, $id);
    if ($action === 'cycle-reopen') {
        checkRevision($cycle, $data);
        if (!$cycle['closed_at']) {
            fail('El ciclo ya está abierto.');
        }
        execute($db, 'UPDATE cp_cycles SET closed_at = NULL, revision = revision + 1 WHERE id = ?', [$id]);
        event($db, $id, $actor, 'cycle', 'Ciclo reabierto. Motivo: ' . field($data, 'reason', 1500, true));
        return $id;
    }
    if ($cycle['closed_at']) {
        fail('Reabre el ciclo antes de modificarlo.', 409);
    }

    switch ($action) {
        case 'cycle-save':
            checkRevision($cycle, $data);
            execute(
                $db,
                'UPDATE cp_cycles SET title=?, unit_name=?, starts_on=?, ends_on=?, diagnosis=?, emphasis=?, progression=?, closing=?, revision=revision+1 WHERE id=?',
                [...cycleFields($data), $id]
            );
            event($db, $id, $actor, 'cycle', 'Se actualizaron los datos del ciclo.');
            break;
        case 'cycle-close':
            checkRevision($cycle, $data);
            $pending = row($db, "SELECT COUNT(*) AS total FROM cp_phases WHERE cycle_id=? AND status <> 'done'", [$id]);
            $evaluated = row($db, "SELECT COUNT(*) AS total FROM cp_activities WHERE cycle_id=? AND status='evaluated'", [$id]);
            $open = row($db, "SELECT COUNT(*) AS total FROM cp_activities WHERE cycle_id=? AND status NOT IN ('evaluated','rejected','cancelled')", [$id]);
            if ((int) $pending['total'] || !(int) $evaluated['total'] || (int) $open['total'] ||
                $cycle['diagnosis'] === '' || $cycle['emphasis'] === '' || $cycle['closing'] === '') {
                fail('Completa las seis etapas, el diagnóstico, el énfasis y la evaluación global. Debe haber una actividad evaluada y todas las propuestas y actividades deben quedar resueltas.');
            }
            execute($db, 'UPDATE cp_cycles SET closed_at = UTC_TIMESTAMP(), revision = revision + 1 WHERE id = ?', [$id]);
            event($db, $id, $actor, 'cycle', 'Ciclo cerrado.');
            break;
        case 'phase-save':
            savePhase($db, $cycle, $data, $actor);
            break;
        case 'activity-save':
            saveActivity($db, $id, $data, $actor);
            break;
        case 'activity-delete':
            deleteActivity($db, $id, $data, $actor);
            break;
        case 'commitment-create':
            createCommitment($db, $id, $data, $actor);
            break;
        case 'commitment-save':
            saveCommitment($db, $id, $data, $actor);
            break;
        case 'commitment-delete':
            deleteCommitment($db, $id, $data, $actor);
            break;
        case 'progression-save':
            saveProgression($db, $id, $data, $actor);
            break;
        case 'progression-delete':
            deleteProgression($db, $id, $data, $actor);
            break;
        case 'event-add':
            event($db, $id, $actor, 'note', field($data, 'message', 8000, true));
            break;
        default:
            fail('Ruta desconocida.', 404);
    }
    return $id;
}

function savePhase(PDO $db, array $cycle, array $data, string $actor): void {
    $id = (int) $cycle['id'];
    $phase = integer($data, 'phase_no', 1, count(PHASES));
    $old = row($db, 'SELECT * FROM cp_phases WHERE cycle_id=? AND phase_no=?', [$id, $phase]) ?? fail('Etapa no encontrada.', 404);
    checkRevision($old, $data);
    $status = option($data, 'status', array_keys(STATUS));
    $notes = field($data, 'notes', 12000);
    $link = evidence($data);
    if ($status === 'done' && $notes === '' && $link === '') {
        fail('Para completar una etapa, registra un resultado o un enlace de evidencia.');
    }
    if ($phase === 1 && $status === 'done' && ($cycle['diagnosis'] === '' || $cycle['emphasis'] === '')) {
        fail('Primero guarda el diagnóstico y el énfasis en los datos del ciclo.');
    }
    execute(
        $db,
        'UPDATE cp_phases SET status=?, owner=?, due_on=?, notes=?, evidence=?, revision=revision+1 WHERE cycle_id=? AND phase_no=?',
        [$status, field($data, 'owner', 120), dateField($data, 'due_on'), $notes, $link, $id, $phase]
    );
    event($db, $id, $actor, 'phase', PHASES[$phase - 1] . ' · ' . STATUS[$status]);
}

function saveActivity(PDO $db, int $id, array $data, string $actor): void {
    $activity = integer($data, 'activity_id', 1, 2147483647, true);
    $title = field($data, 'title', 160, true);
    $kind = option($data, 'kind', ['fixed', 'variable']);
    $status = option($data, 'status', array_keys(ACTIVITIES));
    $team = field($data, 'team', 120);
    $adult = field($data, 'adult', 120);
    $scheduled = dateField($data, 'scheduled_on');
    $prep = dateField($data, 'prep_on');
    $objective = field($data, 'objective', 10000);
    $route = field($data, 'route', 12000);
    $safety = field($data, 'safety', 12000);
    $evaluation = field($data, 'evaluation', 12000);
    if ($scheduled && $prep && $prep > $scheduled) {
        fail('La fecha de preparación debe ser anterior o igual a la actividad.');
    }
    if (in_array($status, ['scheduled', 'prepared', 'done', 'evaluated'], true) && (!$scheduled || $team === '')) {
        fail('Indica la fecha de la actividad y el equipo responsable.');
    }
    if (in_array($status, ['prepared', 'done', 'evaluated'], true) && ($objective === '' || $route === '' || $safety === '')) {
        fail('Completa el objetivo, la Hoja de Ruta y las medidas de seguridad.');
    }
    if ($status === 'evaluated' && $evaluation === '') {
        fail('Registra los resultados de la evaluación.');
    }
    $values = [
        $title, $kind, $status, $team, $adult, $scheduled, $prep,
        integer($data, 'votes', 0, 100000, true),
        field($data, 'decision', 8000), $objective, $route,
        field($data, 'resources', 10000), $safety, $evaluation, evidence($data),
    ];
    if ($activity === null) {
        execute(
            $db,
            'INSERT INTO cp_activities(title,kind,status,team,adult,scheduled_on,prep_on,votes,decision,objective,route,resources,safety,evaluation,evidence,cycle_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [...$values, $id]
        );
    } else {
        $old = row($db, 'SELECT * FROM cp_activities WHERE id=? AND cycle_id=?', [$activity, $id]) ?? fail('Actividad no encontrada en este ciclo.', 404);
        checkRevision($old, $data);
        execute(
            $db,
            'UPDATE cp_activities SET title=?,kind=?,status=?,team=?,adult=?,scheduled_on=?,prep_on=?,votes=?,decision=?,objective=?,route=?,resources=?,safety=?,evaluation=?,evidence=?,revision=revision+1 WHERE cycle_id=? AND id=?',
            [...$values, $id, $activity]
        );
    }
    event($db, $id, $actor, 'activity', $title . ' · ' . ACTIVITIES[$status]);
}

function deleteActivity(PDO $db, int $id, array $data, string $actor): void {
    $activity = integer($data, 'activity_id', 1, 2147483647);
    $old = row($db, 'SELECT * FROM cp_activities WHERE id=? AND cycle_id=?', [$activity, $id]) ?? fail('Actividad no encontrada en este ciclo.', 404);
    if (isset($data['revision'])) {
        checkRevision($old, $data);
    }
    execute($db, 'DELETE FROM cp_activities WHERE id=? AND cycle_id=?', [$activity, $id]);
    event($db, $id, $actor, 'activity', 'Actividad eliminada: ' . $old['title']);
}

function saveCommitment(PDO $db, int $id, array $data, string $actor): void {
    $item = integer($data, 'commitment_id', 1, 2147483647);
    $old = row($db, 'SELECT * FROM cp_commitments WHERE id=? AND cycle_id=?', [$item, $id]) ?? fail('Compromiso no encontrado en este ciclo.', 404);
    checkRevision($old, $data);
    $progress = integer($data, 'progress', 0, 100);
    $status = $progress === 100 ? 'done' : ($progress > 0 ? 'active' : 'pending');
    execute(
        $db,
        'UPDATE cp_commitments SET status=?, progress=?, owner=?, due_on=?, notes=?, evidence=?, revision=revision+1 WHERE id=? AND cycle_id=?',
        [$status, $progress, field($data, 'owner', 120), dateField($data, 'due_on'), field($data, 'notes', 12000), evidence($data), $item, $id]
    );
    event($db, $id, $actor, 'commitment', $old['title'] . ' · ' . $progress . '%');
}

function createCommitment(PDO $db, int $id, array $data, string $actor): void {
    $title = field($data, 'title', 160, true);
    $scope = option($data, 'scope', ['Unidad', 'Grupo']);
    $counter = row($db, 'SELECT COALESCE(MAX(number), 0) + 1 AS next_number FROM cp_commitments WHERE cycle_id=? AND scope=?', [$id, $scope]);
    $number = (int) $counter['next_number'];
    if ($number > 255) {
        fail('El ámbito alcanzó el límite de 255 compromisos en este ciclo.');
    }
    execute(
        $db,
        'INSERT INTO cp_commitments(cycle_id,scope,number,domain,title,objective,contents,learning,improvement,commitment,period,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        [$id, $scope, $number, '', $title, '', '', '', '', field($data, 'commitment', 12000, true), '', '']
    );
    $data['commitment_id'] = (int) $db->lastInsertId();
    $data['revision'] = 1;
    saveCommitment($db, $id, $data, $actor);
}

function deleteCommitment(PDO $db, int $id, array $data, string $actor): void {
    $item = integer($data, 'commitment_id', 1, 2147483647);
    $old = row($db, 'SELECT * FROM cp_commitments WHERE id=? AND cycle_id=?', [$item, $id]) ?? fail('Compromiso no encontrado en este ciclo.', 404);
    if (isset($data['revision'])) {
        checkRevision($old, $data);
    }
    execute($db, 'DELETE FROM cp_commitments WHERE id=? AND cycle_id=?', [$item, $id]);
    event($db, $id, $actor, 'commitment', 'Compromiso eliminado: ' . $old['title']);
}

function saveProgression(PDO $db, int $id, array $data, string $actor): void {
    $record = integer($data, 'progression_id', 1, 2147483647, true);
    $code = field($data, 'participant_code', 24, true);
    if (!preg_match('/^[A-Za-z0-9_-]{2,24}$/D', $code)) {
        fail('Usa un código de 2 a 24 caracteres con letras, números, guion o guion bajo.');
    }
    $status = option($data, 'status', array_keys(STATUS));
    $notes = field($data, 'notes', 12000);
    if ($status === 'done' && $notes === '') {
        fail('Registra el avance observado antes de cerrar el objetivo.');
    }
    $values = [
        $code,
        field($data, 'area', 100, true),
        field($data, 'objective', 12000, true),
        field($data, 'mentor', 120),
        dateField($data, 'review_on'),
        $status,
        $notes,
    ];
    if ($record === null) {
        execute(
            $db,
            'INSERT INTO cp_progression(participant_code,area,objective,mentor,review_on,status,notes,cycle_id) VALUES(?,?,?,?,?,?,?,?)',
            [...$values, $id]
        );
    } else {
        $old = row($db, 'SELECT * FROM cp_progression WHERE id=? AND cycle_id=?', [$record, $id]) ?? fail('Objetivo no encontrado en este ciclo.', 404);
        checkRevision($old, $data);
        execute(
            $db,
            'UPDATE cp_progression SET participant_code=?,area=?,objective=?,mentor=?,review_on=?,status=?,notes=?,revision=revision+1 WHERE cycle_id=? AND id=?',
            [...$values, $id, $record]
        );
    }
    event($db, $id, $actor, 'progression', 'Objetivo de progresión ' . ($record ? 'actualizado' : 'registrado') . ' · ' . STATUS[$status]);
}

function deleteProgression(PDO $db, int $id, array $data, string $actor): void {
    $record = integer($data, 'progression_id', 1, 2147483647);
    $old = row($db, 'SELECT * FROM cp_progression WHERE id=? AND cycle_id=?', [$record, $id]) ?? fail('Objetivo no encontrado en este ciclo.', 404);
    if (isset($data['revision'])) {
        checkRevision($old, $data);
    }
    execute($db, 'DELETE FROM cp_progression WHERE id=? AND cycle_id=?', [$record, $id]);
    event($db, $id, $actor, 'progression', 'Objetivo de progresión eliminado (' . $old['participant_code'] . ').');
}
