<?php
declare(strict_types=1);

final class RequestError extends RuntimeException {}

function fail(string $message, int $code = 422): never {
    throw new RequestError($message, $code);
}

function connectDatabase(array $config): PDO {
    $name = trim((string) ($config['db_name'] ?? ''));
    $user = trim((string) ($config['db_user'] ?? ''));
    $pass = (string) ($config['db_pass'] ?? '');
    if ($name === '' || $user === '' || str_starts_with($name, 'REEMPLAZAR') || str_starts_with($user, 'REEMPLAZAR')) {
        fail('Falta configurar las credenciales MySQL en config.php.', 503);
    }

    $socket = trim((string) ($config['db_socket'] ?? ''));
    if ($socket !== '') {
        $dsn = 'mysql:unix_socket=' . $socket . ';dbname=' . $name . ';charset=utf8mb4';
    } else {
        $host = trim((string) ($config['db_host'] ?? 'localhost')) ?: 'localhost';
        $port = (int) ($config['db_port'] ?? 3306);
        $dsn = 'mysql:host=' . $host . ';port=' . $port . ';dbname=' . $name . ';charset=utf8mb4';
    }

    try {
        $db = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $db->exec("SET time_zone = '+00:00'");
        return $db;
    } catch (PDOException $error) {
        handleDbError($error);
    }
}

function handleDbError(PDOException $error): never {
    $sqlCode = (int) ($error->errorInfo[1] ?? $error->getCode());
    if (in_array($sqlCode, [2002, 2003, 2006], true)) {
        fail('No se pudo conectar al servidor MySQL. Verifica db_host y db_port en config.php (error ' . $sqlCode . ').', 503);
    }
    if ($sqlCode === 1045) {
        fail('MySQL rechazó el usuario o la contraseña configurados en config.php (error 1045).', 503);
    }
    if ($sqlCode === 1049) {
        fail('La base de datos indicada en config.php no existe en MySQL (error 1049).', 503);
    }
    if (in_array($sqlCode, [1044, 1142, 1143, 1227, 1370], true)) {
        fail('El usuario MySQL no tiene todos los privilegios necesarios sobre la base en cPanel (error ' . $sqlCode . ').', 503);
    }
    throw $error;
}

function execute(PDO $db, string $sql, array $values = []): PDOStatement {
    $query = $db->prepare($sql);
    $query->execute($values);
    return $query;
}

function rows(PDO $db, string $sql, array $values = []): array {
    return execute($db, $sql, $values)->fetchAll();
}

function row(PDO $db, string $sql, array $values = []): ?array {
    return execute($db, $sql, $values)->fetch() ?: null;
}
