<?php
declare(strict_types=1);

const ROLES = [
    'admin' => 'Administrador',
    'editor' => 'Editor',
    'viewer' => 'Solo lectura',
];

function isHttps(array $config): bool {
    $https = strtolower((string) ($_SERVER['HTTPS'] ?? ''));
    if ($https !== '' && !in_array($https, ['off', '0'], true)) {
        return true;
    }
    if ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443) {
        return true;
    }
    if (!empty($config['trust_proxy'])) {
        $proto = strtolower(trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
        if ($proto === 'https') {
            return true;
        }
        $cfVisitor = (string) ($_SERVER['HTTP_CF_VISITOR'] ?? '');
        if ($cfVisitor !== '' && str_contains($cfVisitor, '"https"')) {
            return true;
        }
    }
    return false;
}

function clientIp(array $config): string {
    if (!empty($config['trust_proxy'])) {
        $cfIp = trim((string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? ''));
        if ($cfIp !== '' && filter_var($cfIp, FILTER_VALIDATE_IP)) {
            return $cfIp;
        }
        $forwarded = (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? '');
        if ($forwarded !== '') {
            $first = trim(explode(',', $forwarded)[0]);
            if (filter_var($first, FILTER_VALIDATE_IP)) {
                return $first;
            }
        }
    }
    return (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

function bearerToken(): ?string {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $key => $value) {
            if (strcasecmp((string) $key, 'Authorization') === 0) {
                $header = (string) $value;
                break;
            }
        }
    }
    if (!is_string($header) || !preg_match('/^\s*Bearer\s+([A-Za-z0-9_.-]{16,256})\s*$/i', $header, $match)) {
        return null;
    }
    return $match[1];
}

function hasAnyUser(PDO $db): bool {
    try {
        $found = row($db, 'SELECT id FROM cp_users LIMIT 1');
        return $found !== null;
    } catch (PDOException $error) {
        if ($error->getCode() === '42S02') {
            return false;
        }
        throw $error;
    }
}

function findUserById(PDO $db, int $id): ?array {
    return row($db, 'SELECT id, username, display_name, role, password_hash, is_active, created_at FROM cp_users WHERE id = ?', [$id]);
}

function findUserByUsername(PDO $db, string $username): ?array {
    return row($db, 'SELECT id, username, display_name, role, password_hash, is_active, created_at FROM cp_users WHERE username = ?', [$username]);
}

function publicUser(array $user): array {
    return [
        'id' => (int) $user['id'],
        'username' => $user['username'],
        'display_name' => $user['display_name'] !== '' ? $user['display_name'] : $user['username'],
        'role' => $user['role'],
        'is_active' => (bool) $user['is_active'],
    ];
}

function startUserSession(array $account): array {
    session_regenerate_id(true);
    $_SESSION = [
        'user_id' => (int) $account['id'],
        'user' => $account['username'],
        'role' => $account['role'],
        'credential' => hash('sha256', $account['password_hash']),
        'seen' => time(),
        'csrf' => bin2hex(random_bytes(32)),
    ];
    return [
        'installed' => true,
        'user' => publicUser($account),
        'csrf' => $_SESSION['csrf'],
    ];
}

function resolveSessionUser(PDO $db): ?array {
    $userId = isset($_SESSION['user_id']) ? (int) $_SESSION['user_id'] : 0;
    if ($userId <= 0) {
        return null;
    }
    $account = findUserById($db, $userId);
    if (!$account || !(int) $account['is_active'] ||
        !hash_equals(hash('sha256', $account['password_hash']), (string) ($_SESSION['credential'] ?? ''))) {
        $csrf = $_SESSION['csrf'] ?? bin2hex(random_bytes(32));
        $_SESSION = ['seen' => time(), 'csrf' => $csrf];
        session_regenerate_id(true);
        return null;
    }
    $_SESSION['user'] = $account['username'];
    $_SESSION['role'] = $account['role'];
    $account['_auth'] = 'session';
    return $account;
}

function resolveBearerUser(PDO $db, string $token): array {
    $hash = hash('sha256', $token);
    $record = row(
        $db,
        'SELECT t.id AS token_id, t.name AS token_name, t.expires_at,
                u.id, u.username, u.display_name, u.role, u.password_hash, u.is_active
         FROM cp_api_tokens t
         INNER JOIN cp_users u ON u.id = t.user_id
         WHERE t.token_hash = ?',
        [$hash]
    );
    if (!$record || !(int) $record['is_active']) {
        fail('Token de API inválido o usuario desactivado.', 401);
    }
    if ($record['expires_at'] !== null && strtotime($record['expires_at'] . ' UTC') <= time()) {
        fail('El token de API ha expirado.', 401);
    }
    execute($db, 'UPDATE cp_api_tokens SET last_used_at = UTC_TIMESTAMP() WHERE id = ?', [(int) $record['token_id']]);
    $record['_auth'] = 'bearer';
    return $record;
}

function authenticate(PDO $db, array $data, array $config): array {
    if (!hasAnyUser($db)) {
        fail('Completa la instalación inicial primero.', 409);
    }
    $username = field($data, 'username', 64, true);
    $password = field($data, 'password', 72, true, false, true);
    $salt = (string) ($config['db_name'] ?? 'ciclo');
    $source = hash('sha256', $salt . '|' . clientIp($config) . '|' . strtolower($username));
    $ipSource = hash('sha256', $salt . '|ip|' . clientIp($config));
    $now = time();

    if (random_int(1, 100) === 1) {
        execute($db, 'DELETE FROM cp_login_limits WHERE expires_at <= ?', [$now]);
    }

    $db->beginTransaction();
    try {
        foreach ([$source, $ipSource] as $bucket) {
            execute(
                $db,
                'INSERT INTO cp_login_limits(source_hash, attempts, expires_at) VALUES(?, 0, ?)
                 ON DUPLICATE KEY UPDATE attempts = IF(expires_at <= ?, 0, attempts), expires_at = IF(expires_at <= ?, ?, expires_at)',
                [$bucket, $now + 900, $now, $now, $now + 900]
            );
        }
        $userLimit = row($db, 'SELECT attempts FROM cp_login_limits WHERE source_hash = ? FOR UPDATE', [$source]);
        $ipLimit = row($db, 'SELECT attempts FROM cp_login_limits WHERE source_hash = ? FOR UPDATE', [$ipSource]);
        if ((int) $userLimit['attempts'] >= 8 || (int) $ipLimit['attempts'] >= 25) {
            $db->commit();
            fail('Demasiados intentos fallidos. Vuelve a probar en 15 minutos.', 429);
        }

        $account = findUserByUsername($db, $username);
        // Hash ficticio constante para evitar enumeración de usuarios por tiempo de respuesta
        $dummyHash = '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG';
        $verified = password_verify($password, $account ? $account['password_hash'] : $dummyHash);

        if (!$account || !$verified || !(int) $account['is_active']) {
            execute($db, 'UPDATE cp_login_limits SET attempts = attempts + 1 WHERE source_hash IN (?, ?)', [$source, $ipSource]);
            $db->commit();
            fail('Usuario o contraseña incorrectos.', 401);
        }

        execute($db, 'DELETE FROM cp_login_limits WHERE source_hash = ?', [$source]);
        $db->commit();
        return $account;
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $error;
    }
}

function requireRole(array $user, array $allowed): void {
    if (!in_array($user['role'], $allowed, true)) {
        fail('Tu rol (' . (ROLES[$user['role']] ?? $user['role']) . ') no tiene permisos para esta operación.', 403);
    }
}

function actorLabel(array $user): string {
    $suffix = ($user['_auth'] ?? '') === 'bearer' ? ' (API)' : '';
    return substr($user['username'] . $suffix, 0, 64);
}

function listUsers(PDO $db): array {
    $items = rows(
        $db,
        'SELECT id, username, display_name, role, is_active, created_at, updated_at
         FROM cp_users ORDER BY is_active DESC, role = "admin" DESC, username ASC'
    );
    return array_map(static fn(array $u): array => [
        'id' => (int) $u['id'],
        'username' => $u['username'],
        'display_name' => $u['display_name'],
        'role' => $u['role'],
        'is_active' => (bool) $u['is_active'],
        'created_at' => $u['created_at'],
    ], $items);
}

function saveUser(PDO $db, array $data, array $actor): array {
    requireRole($actor, ['admin']);
    $userId = integer($data, 'user_id', 1, 2147483647, true);
    $displayName = field($data, 'display_name', 120, true);
    $role = option($data, 'role', array_keys(ROLES));
    $isActive = !isset($data['is_active']) || filter_var($data['is_active'], FILTER_VALIDATE_BOOLEAN);

    if ($userId === null) {
        $username = field($data, 'username', 64, true);
        if (!preg_match('/^[a-zA-Z0-9_.-]{3,64}$/D', $username)) {
            fail('Usa un nombre de usuario de 3 a 64 caracteres con letras, números, punto, guion o guion bajo.');
        }
        if (findUserByUsername($db, $username)) {
            fail('Ese nombre de usuario ya existe.', 409);
        }
        $hash = newPassword($data);
        execute(
            $db,
            'INSERT INTO cp_users(username, display_name, role, password_hash, is_active) VALUES(?, ?, ?, ?, ?)',
            [$username, $displayName, $role, $hash, $isActive ? 1 : 0]
        );
        return publicUser(findUserById($db, (int) $db->lastInsertId()));
    }

    $target = row($db, 'SELECT * FROM cp_users WHERE id = ? FOR UPDATE', [$userId]) ?? fail('Usuario no encontrado.', 404);
    $wasActiveAdmin = $target['role'] === 'admin' && (int) $target['is_active'] === 1;
    $willBeActiveAdmin = $role === 'admin' && $isActive;

    if ((int) $target['id'] === (int) $actor['id'] && !$willBeActiveAdmin) {
        fail('No puedes desactivarte ni quitarte el rol de administrador desde tu propia sesión.', 409);
    }
    if ($wasActiveAdmin && !$willBeActiveAdmin) {
        $admins = row($db, "SELECT COUNT(*) AS total FROM cp_users WHERE role = 'admin' AND is_active = 1");
        if ((int) $admins['total'] <= 1) {
            fail('Debe quedar al menos un administrador activo en el sistema.', 409);
        }
    }

    execute(
        $db,
        'UPDATE cp_users SET display_name = ?, role = ?, is_active = ? WHERE id = ?',
        [$displayName, $role, $isActive ? 1 : 0, $userId]
    );
    return publicUser(findUserById($db, $userId));
}

function resetUserPassword(PDO $db, array $data, array $actor): void {
    requireRole($actor, ['admin']);
    $userId = integer($data, 'user_id', 1, 2147483647);
    $target = row($db, 'SELECT id FROM cp_users WHERE id = ? FOR UPDATE', [$userId]) ?? fail('Usuario no encontrado.', 404);
    $hash = newPassword($data);
    execute($db, 'UPDATE cp_users SET password_hash = ? WHERE id = ?', [$hash, (int) $target['id']]);
    if ((int) $target['id'] === (int) $actor['id'] && isset($_SESSION['user_id'])) {
        $_SESSION['credential'] = hash('sha256', $hash);
        session_regenerate_id(true);
    }
}

function changeOwnPassword(PDO $db, array $actor, array $data): string {
    $current = findUserById($db, (int) $actor['id']);
    if (!$current || !password_verify(field($data, 'current', 72, true, false, true), $current['password_hash'])) {
        fail('La contraseña actual no coincide.');
    }
    $hash = newPassword($data);
    $updated = execute(
        $db,
        'UPDATE cp_users SET password_hash = ? WHERE id = ? AND password_hash = ?',
        [$hash, (int) $current['id'], $current['password_hash']]
    )->rowCount();
    if ($updated !== 1) {
        fail('La contraseña cambió en otra sesión. Vuelve a intentarlo.', 409);
    }
    return $hash;
}

function listTokens(PDO $db, array $actor): array {
    $items = rows(
        $db,
        'SELECT id, name, token_prefix, last_used_at, expires_at, created_at
         FROM cp_api_tokens WHERE user_id = ? ORDER BY id DESC',
        [(int) $actor['id']]
    );
    return array_map(static fn(array $t): array => [
        'id' => (int) $t['id'],
        'name' => $t['name'],
        'token_prefix' => $t['token_prefix'],
        'last_used_at' => $t['last_used_at'],
        'expires_at' => $t['expires_at'],
        'created_at' => $t['created_at'],
    ], $items);
}

function createToken(PDO $db, array $actor, array $data): array {
    $name = field($data, 'name', 80, true);
    $days = integer($data, 'expires_days', 1, 365, true);
    $count = row($db, 'SELECT COUNT(*) AS total FROM cp_api_tokens WHERE user_id = ?', [(int) $actor['id']]);
    if ((int) $count['total'] >= 20) {
        fail('Has alcanzado el límite de 20 tokens activos por usuario. Revoca alguno antes de crear uno nuevo.');
    }
    $plain = 'cp_' . bin2hex(random_bytes(24));
    $prefix = substr($plain, 0, 12);
    $hash = hash('sha256', $plain);
    $expiresAt = $days !== null ? gmdate('Y-m-d H:i:s', time() + $days * 86400) : null;

    execute(
        $db,
        'INSERT INTO cp_api_tokens(user_id, name, token_prefix, token_hash, expires_at) VALUES(?, ?, ?, ?, ?)',
        [(int) $actor['id'], $name, $prefix, $hash, $expiresAt]
    );
    return [
        'id' => (int) $db->lastInsertId(),
        'name' => $name,
        'token_prefix' => $prefix,
        'expires_at' => $expiresAt,
        'token' => $plain, // Se devuelve solo una vez al crearse
    ];
}

function revokeToken(PDO $db, array $actor, int $tokenId): void {
    $deleted = execute(
        $db,
        'DELETE FROM cp_api_tokens WHERE id = ? AND user_id = ?',
        [$tokenId, (int) $actor['id']]
    )->rowCount();
    if ($deleted !== 1) {
        fail('Token no encontrado.', 404);
    }
}
