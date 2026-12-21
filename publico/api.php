<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

function reply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    exit;
}

function locatePrivateDir(): string {
    $candidates = [];
    $envDir = getenv('CICLO_PRIVATE_DIR');
    if (is_string($envDir) && trim($envDir) !== '') {
        $candidates[] = rtrim(trim($envDir), '/\\');
    }
    $candidates[] = dirname(__DIR__) . '/ciclo-programa-privado';
    $candidates[] = dirname(__DIR__, 2) . '/ciclo-programa-privado';
    $candidates[] = __DIR__ . '/privado';

    foreach ($candidates as $dir) {
        if (is_file($dir . '/lib/app.php')) {
            return $dir;
        }
    }
    reply([
        'error' => 'No se encontró la carpeta privada (ciclo-programa-privado/lib). Revisa la guía DEPLOY-CPANEL.md.',
    ], 503);
}

function applyCors(array $config): void {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $allowed = $config['cors_origins'] ?? [];
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($origin !== '' && is_array($allowed) && in_array($origin, $allowed, true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
        header('Access-Control-Max-Age: 600');
        if ($method === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    } elseif ($method === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

function parseJsonBody(string $method): array {
    $raw = file_get_contents('php://input', false, null, 0, 131073);
    if ($raw === false) {
        fail('No se pudo leer el cuerpo de la solicitud.', 400);
    }
    if (strlen($raw) > 131072) {
        fail('Solicitud demasiado grande.', 413);
    }
    if (trim($raw) === '') {
        if ($method === 'DELETE') {
            return [];
        }
        fail('Envía un cuerpo JSON válido.', 400);
    }
    $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($contentType !== 'application/json') {
        fail('Envía Content-Type: application/json.', 415);
    }
    $body = json_decode($raw, true);
    if (!is_array($body) || substr(ltrim($raw), 0, 1) !== '{') {
        fail('JSON inválido.', 400);
    }
    return $body;
}

/**
 * Resuelve rutas REST (/api/v1/...) o el parámetro clásico (?action=...).
 * Devuelve [$action, $params, $isWrite].
 */
function resolveRoute(string $method): array {
    $route = isset($_GET['_route']) && is_string($_GET['_route']) ? trim($_GET['_route'], '/') : '';
    if ($route !== '') {
        $params = [];
        $patterns = [
            ['GET',    '#^v1/health$#',                                      'health',             false],
            ['GET',    '#^v1/session$#',                                     'session',            false],
            ['POST',   '#^v1/install$#',                                     'install',            true],
            ['POST',   '#^v1/auth/login$#',                                  'login',              true],
            ['POST',   '#^v1/auth/logout$#',                                 'logout',             true],
            ['POST',   '#^v1/auth/password$#',                               'password',           true],
            ['GET',    '#^v1/users$#',                                       'users',              false],
            ['POST',   '#^v1/users$#',                                       'user-save',          true],
            ['PUT',    '#^v1/users/([0-9]+)$#',                              'user-save',          true, ['user_id']],
            ['POST',   '#^v1/users/([0-9]+)/password$#',                     'user-password',      true, ['user_id']],
            ['GET',    '#^v1/tokens$#',                                      'tokens',             false],
            ['POST',   '#^v1/tokens$#',                                      'token-create',       true],
            ['DELETE', '#^v1/tokens/([0-9]+)$#',                             'token-revoke',       true, ['token_id']],
            ['GET',    '#^v1/cycles$#',                                      'cycles',             false],
            ['POST',   '#^v1/cycles$#',                                      'cycle-create',       true],
            ['GET',    '#^v1/cycles/([0-9]+)$#',                             'cycle',              false, ['id']],
            ['PUT',    '#^v1/cycles/([0-9]+)$#',                             'cycle-save',         true, ['cycle_id']],
            ['DELETE', '#^v1/cycles/([0-9]+)$#',                             'cycle-delete',       true, ['cycle_id']],
            ['GET',    '#^v1/cycles/([0-9]+)/export$#',                      'export',             false, ['id']],
            ['POST',   '#^v1/cycles/([0-9]+)/close$#',                       'cycle-close',        true, ['cycle_id']],
            ['POST',   '#^v1/cycles/([0-9]+)/reopen$#',                      'cycle-reopen',       true, ['cycle_id']],
            ['PUT',    '#^v1/cycles/([0-9]+)/phases/([0-9]+)$#',             'phase-save',         true, ['cycle_id', 'phase_no']],
            ['POST',   '#^v1/cycles/([0-9]+)/activities$#',                  'activity-save',      true, ['cycle_id']],
            ['PUT',    '#^v1/cycles/([0-9]+)/activities/([0-9]+)$#',         'activity-save',      true, ['cycle_id', 'activity_id']],
            ['DELETE', '#^v1/cycles/([0-9]+)/activities/([0-9]+)$#',         'activity-delete',    true, ['cycle_id', 'activity_id']],
            ['POST',   '#^v1/cycles/([0-9]+)/commitments$#',                 'commitment-create',  true, ['cycle_id']],
            ['PUT',    '#^v1/cycles/([0-9]+)/commitments/([0-9]+)$#',        'commitment-save',    true, ['cycle_id', 'commitment_id']],
            ['DELETE', '#^v1/cycles/([0-9]+)/commitments/([0-9]+)$#',        'commitment-delete',  true, ['cycle_id', 'commitment_id']],
            ['POST',   '#^v1/cycles/([0-9]+)/progression$#',                 'progression-save',   true, ['cycle_id']],
            ['PUT',    '#^v1/cycles/([0-9]+)/progression/([0-9]+)$#',        'progression-save',   true, ['cycle_id', 'progression_id']],
            ['DELETE', '#^v1/cycles/([0-9]+)/progression/([0-9]+)$#',        'progression-delete', true, ['cycle_id', 'progression_id']],
            ['POST',   '#^v1/cycles/([0-9]+)/events$#',                      'event-add',          true, ['cycle_id']],
        ];
        $pathMatched = false;
        foreach ($patterns as $entry) {
            if (preg_match($entry[1], $route, $matches)) {
                $pathMatched = true;
                if ($entry[0] === $method) {
                    $keys = $entry[4] ?? [];
                    foreach ($keys as $idx => $key) {
                        $params[$key] = (int) $matches[$idx + 1];
                    }
                    return [$entry[2], $params, $entry[3]];
                }
            }
        }
        fail($pathMatched ? 'Método HTTP inválido para esta ruta.' : 'Ruta de API desconocida.', $pathMatched ? 405 : 404);
    }

    $action = $_GET['action'] ?? 'session';
    if (!is_string($action)) {
        fail('Ruta desconocida.', 404);
    }
    $reads = ['health', 'session', 'cycles', 'cycle', 'export', 'users', 'tokens'];
    $writes = [
        'install', 'login', 'logout', 'password',
        'user-save', 'user-password',
        'token-create', 'token-revoke',
        'cycle-create', 'cycle-save', 'cycle-delete', 'cycle-close', 'cycle-reopen',
        'phase-save', 'activity-save', 'activity-delete',
        'commitment-save', 'commitment-create', 'commitment-delete',
        'progression-save', 'progression-delete', 'event-add',
    ];
    if (!in_array($action, array_merge($reads, $writes), true)) {
        fail('Ruta desconocida.', 404);
    }
    $isWrite = in_array($action, $writes, true);
    if ($method !== ($isWrite ? 'POST' : 'GET')) {
        fail('Método inválido.', 405);
    }
    return [$action, [], $isWrite];
}

$privateDir = locatePrivateDir();
$privateLib = $privateDir . '/lib';
require $privateLib . '/db.php';
require $privateLib . '/auth.php';
require $privateLib . '/app.php';

try {
    if (!extension_loaded('pdo_mysql')) {
        fail('Falta la extensión pdo_mysql en PHP. Actívala en cPanel -> Select PHP Version.', 503);
    }

    $configPath = $privateDir . '/config.php';
    if (!is_file($configPath)) {
        fail('Falta el archivo config.php en la carpeta privada. Copia config.example.php como config.php y configura MySQL.', 503);
    }
    $config = require $configPath;
    if (!is_array($config)) {
        fail('El archivo config.php no devuelve una configuración válida.', 503);
    }

    date_default_timezone_set((string) ($config['timezone'] ?? 'America/Santiago'));
    applyCors($config);

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    [$action, $routeParams, $isWrite] = resolveRoute($method);

    $bearer = bearerToken();
    $useSession = ($bearer === null) && ($action !== 'health');

    if ($useSession) {
        $https = isHttps($config);
        $base = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
        $cookiePath = rtrim($base, '/') . '/';
        $ttl = max(900, (int) ($config['session_ttl'] ?? 28800));
        session_name('ciclo_' . substr(hash('sha256', $cookiePath . $configPath), 0, 12));
        if (!session_start([
            'use_strict_mode' => true,
            'use_only_cookies' => true,
            'cookie_path' => $cookiePath,
            'cookie_secure' => $https,
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
        ])) {
            fail('No se pudo iniciar la sesión PHP en el servidor.', 503);
        }
        if (isset($_SESSION['seen']) && time() - (int) $_SESSION['seen'] > $ttl) {
            $_SESSION = [];
            session_regenerate_id(true);
        }
        $_SESSION['seen'] = time();
        $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    $body = [];
    if ($isWrite) {
        if ($useSession && !hash_equals((string) $_SESSION['csrf'], (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''))) {
            fail('Sesión vencida o token CSRF inválido. Recarga la página.', 403);
        }
        $body = parseJsonBody($method);
        foreach ($routeParams as $k => $v) {
            $body[$k] = $v;
        }
    } else {
        foreach ($routeParams as $k => $v) {
            $_GET[$k] = (string) $v;
        }
    }

    $db = connectDatabase($config);
    $installed = hasAnyUser($db);

    if ($action === 'health') {
        reply([
            'ok' => true,
            'status' => $installed ? 'ready' : 'setup_required',
            'time' => gmdate(DATE_ATOM),
        ]);
    }

    if (!$installed) {
        if ($action === 'session') {
            reply([
                'installed' => false,
                'user' => null,
                'csrf' => $useSession ? $_SESSION['csrf'] : null,
            ]);
        }
        if ($action === 'install') {
            $admin = install($db, $body, $config, $privateLib);
            if ($useSession) {
                reply(startUserSession($admin), 201);
            }
            reply(['installed' => true, 'user' => publicUser($admin)], 201);
        }
        fail('Completa la instalación inicial desde el navegador.', 409);
    }

    if ($action === 'install') {
        fail('El sistema ya está instalado. Inicia sesión para continuar.', 409);
    }

    if ($action === 'login') {
        if (!$useSession) {
            fail('El endpoint login es para sesiones de navegador. Usa un token Bearer para API.', 400);
        }
        $account = authenticate($db, $body, $config);
        reply(startUserSession($account));
    }

    $actorUser = $bearer !== null
        ? resolveBearerUser($db, $bearer)
        : resolveSessionUser($db);

    if ($action === 'session') {
        reply([
            'installed' => true,
            'user' => $actorUser ? publicUser($actorUser) : null,
            'csrf' => $useSession ? $_SESSION['csrf'] : null,
            'auth' => $actorUser ? ($actorUser['_auth'] ?? 'session') : null,
        ]);
    }

    if (!$actorUser) {
        fail('Inicia sesión o proporciona un token Bearer válido para continuar.', 401);
    }

    if ($action === 'logout') {
        if ($useSession) {
            $_SESSION = [];
            session_regenerate_id(true);
        }
        reply(['ok' => true]);
    }

    if ($action === 'password') {
        $hash = changeOwnPassword($db, $actorUser, $body);
        if ($useSession) {
            $_SESSION['credential'] = hash('sha256', $hash);
            session_regenerate_id(true);
        }
        reply(['ok' => true]);
    }

    if ($action === 'users') {
        requireRole($actorUser, ['admin']);
        reply(['users' => listUsers($db)]);
    }

    if ($action === 'user-save') {
        $db->beginTransaction();
        $saved = saveUser($db, $body, $actorUser);
        $db->commit();
        reply(['user' => $saved], isset($body['user_id']) ? 200 : 201);
    }

    if ($action === 'user-password') {
        $db->beginTransaction();
        resetUserPassword($db, $body, $actorUser);
        $db->commit();
        reply(['ok' => true]);
    }

    if ($action === 'tokens') {
        reply(['tokens' => listTokens($db, $actorUser)]);
    }

    if ($action === 'token-create') {
        $created = createToken($db, $actorUser, $body);
        reply($created, 201);
    }

    if ($action === 'token-revoke') {
        $tokenId = integer($body, 'token_id', 1, 2147483647);
        revokeToken($db, $actorUser, $tokenId);
        reply(['ok' => true]);
    }

    if ($action === 'cycles') {
        reply([
            'cycles' => rows($db, 'SELECT id, title, unit_name, starts_on, ends_on, closed_at FROM cp_cycles ORDER BY id DESC'),
        ]);
    }

    if ($action === 'cycle' || $action === 'export') {
        $id = integer($_GET, 'id', 1, 2147483647);
        $limit = $action === 'export'
            ? 0
            : (integer($_GET, 'events_limit', 1, 2000, true) ?? 200);
        // Transacción sin FOR UPDATE: lectura consistente (REPEATABLE READ) sin bloquear escrituras ni otras lecturas
        $db->beginTransaction();
        $detail = detail($db, $id, $limit);
        $db->commit();
        if ($action === 'export') {
            header('Content-Disposition: attachment; filename="ciclo-' . $id . '.json"');
            $detail['exported_at'] = gmdate(DATE_ATOM);
        }
        reply($detail);
    }

    if ($action === 'cycle-delete') {
        $db->beginTransaction();
        deleteCycle($db, $body, $actorUser);
        $db->commit();
        reply(['ok' => true]);
    }

    // Operaciones de escritura sobre ciclos requieren rol admin o editor
    requireRole($actorUser, ['admin', 'editor']);
    $actor = actorLabel($actorUser);

    $db->beginTransaction();
    $id = $action === 'cycle-create'
        ? createCycle($db, $body, $actor, $privateLib)
        : changeCycle($db, $action, $body, $actor);
    $db->commit();
    reply(['id' => $id], $action === 'cycle-create' ? 201 : 200);
} catch (RequestError $error) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    reply(['error' => $error->getMessage()], $error->getCode() ?: 422);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('Ciclo de Programa: ' . $error->getMessage());
    reply(['error' => 'El servidor no pudo completar la operación. Revisa el registro de errores en cPanel.'], 500);
}
