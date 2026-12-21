<?php
declare(strict_types=1);

/**
 * Configuración de Ciclo de Programa para cPanel / Hosting compartido.
 *
 * 1. Renombra o copia este archivo como: config.php
 * 2. Coloca la carpeta "privado" FUERA de la carpeta pública del subdominio,
 *    por ejemplo en: /home/TU_USUARIO_CPANEL/ciclo-programa-privado/config.php
 * 3. Completa las credenciales creadas en cPanel -> Bases de datos MySQL.
 * 4. Genera una install_key aleatoria de al menos 24 caracteres para el primer ingreso.
 *    (Tras completar la instalación inicial puedes dejarla vacía '' para mayor seguridad).
 */
return [
    // Conexión MySQL de cPanel (normalmente 'localhost' en cPanel compartido)
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_socket' => '', // Opcional: dejar vacío salvo que tu hosting indique un socket específico
    'db_name' => 'REEMPLAZAR_BASE_DE_DATOS',
    'db_user' => 'REEMPLAZAR_USUARIO_MYSQL',
    'db_pass' => 'REEMPLAZAR_CONTRASENA_MYSQL',

    // Clave secreta (mínimo 24 caracteres) exigida solo durante la instalación inicial.
    // Ejemplo para generar una en terminal: php -r "echo bin2hex(random_bytes(24));"
    'install_key' => 'REEMPLAZAR_CLAVE_SECRETA_MINIMO_24_CARACTERES',

    // Zona horaria de la aplicación
    'timezone' => 'America/Santiago',

    // Activar solo si tu subdominio pasa por Cloudflare u otro reverse proxy confiable
    'trust_proxy' => false,

    // Orígenes permitidos para CORS (dejar vacío [] si solo usas la app en el mismo subdominio).
    // Ejemplo: ['https://otra-app.tudominio.cl']
    'cors_origins' => [],

    // Tiempo de inactividad máximo de sesión web en segundos (por defecto 8 horas)
    'session_ttl' => 28800,
];
