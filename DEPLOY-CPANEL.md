# Guía de despliegue en cPanel (Subdominio + API Web Multiusuario)

Esta versión está lista para subir a un **hosting compartido con cPanel** (Apache + PHP 8.2+ + MySQL/MariaDB).

---

## Estructura del paquete

```text
ciclo-programa-web/
├── privado/               ← Subir FUERA de la carpeta pública (en /home/TU_USUARIO/ciclo-programa-privado/)
│   ├── .htaccess
│   ├── config.example.php ← Renombrar/copiar como config.php y editar credenciales
│   ├── migrate-v1-to-v2.sql (solo si migras una base antigua)
│   └── lib/
└── publico/               ← Subir su CONTENIDO a la raíz del subdominio en cPanel
    ├── .htaccess
    ├── index.html
    ├── api.php
    └── assets/
```

---

## Paso 1: Crear el subdominio y activar SSL (HTTPS)

1. En **cPanel → Dominios (Domains)** crea tu subdominio, por ejemplo: `ciclo.tudominio.cl`.
2. Anota su **Raíz del documento (Document Root)**, normalmente:
   - `/home/TU_USUARIO/ciclo.tudominio.cl` (o `/home/TU_USUARIO/public_html/ciclo`).
3. En **cPanel → SSL/TLS Status** verifica que AutoSSL esté activo para el subdominio (el `.htaccess` fuerza HTTPS automáticamente).

---

## Paso 2: Verificar versión de PHP y extensiones

1. En **cPanel → Select PHP Version** (o **MultiPHP Manager**) selecciona **PHP 8.2** o superior para tu subdominio.
2. Verifica que estén activas las extensiones:
   - `pdo_mysql` (obligatoria)
   - `mbstring` (recomendada para longitud exacta de textos UTF-8)

---

## Paso 3: Crear la base de datos MySQL en cPanel

1. Entra a **cPanel → Bases de datos MySQL (MySQL Databases)**.
2. Crea una base de datos nueva (ej. `tuuser_ciclo`).
3. Crea un usuario MySQL con una contraseña fuerte (ej. `tuuser_cicloapp`).
4. En **Añadir usuario a la base de datos**, vincula el usuario a la base y otorga **Todos los privilegios** (al menos `SELECT, INSERT, UPDATE, DELETE, CREATE, REFERENCES, INDEX, ALTER`).

---

## Paso 4: Subir los archivos y configurar `config.php`

1. En **cPanel → Administrador de archivos (File Manager)**:
   - Ve a tu carpeta raíz de usuario `/home/TU_USUARIO/`.
   - Crea la carpeta `ciclo-programa-privado` y sube ahí todo el contenido de `privado/`.
   - Copia `config.example.php` como **`config.php`** y edítalo con los datos del Paso 3:
     - `db_host`: en cPanel normalmente es `'localhost'`.
     - `db_name`, `db_user`, `db_pass`: los creados en el Paso 3.
     - `install_key`: pon una clave aleatoria de al menos 24 caracteres (la usarás solo una vez en el Paso 5).
     - `trust_proxy`: deja `false` salvo que tu subdominio pase por Cloudflare (`true`).
2. Entra a la carpeta raíz de tu subdominio (ej. `/home/TU_USUARIO/ciclo.tudominio.cl/`) y sube ahí todo el contenido de `publico/` (incluyendo el archivo oculto `.htaccess`; activa *"Mostrar archivos ocultos"* en Configuración del File Manager si no lo ves).

> **Nota:** Si tu hosting tiene una ruta personalizada para la carpeta privada, puedes indicarla en `publico/.htaccess` descomentando:
> `SetEnv CICLO_PRIVATE_DIR /home/TU_USUARIO/ciclo-programa-privado`

---

## Paso 5: Instalación inicial desde el navegador

1. Abre `https://ciclo.tudominio.cl/` en tu navegador.
2. Verás la pantalla **Instalación inicial**:
   - Ingresa la `install_key` que pusiste en `config.php`.
   - Ingresa tu nombre completo, usuario administrador y contraseña (mínimo 12 caracteres).
3. Al confirmar, el sistema creará automáticamente todas las tablas (multiusuario + tokens API) e iniciará tu sesión como **Administrador**.
4. *(Recomendado)* Luego de instalar, puedes dejar `'install_key' => ''` en `config.php`.

---

## Paso 6: Usar Multiusuario y la API Web

### Roles disponibles (menú *Usuarios*, visible para Administradores)
- **Administrador (`admin`)**: acceso total, crear/editar/desactivar usuarios, restablecer contraseñas, eliminar ciclos.
- **Editor (`editor`)**: crear y editar ciclos, etapas, actividades, compromisos, progresión y bitácora.
- **Solo lectura (`viewer`)**: consultar todos los ciclos y exportar JSON sin modificar datos.

### Consumo directo vía API Web (REST `/api/v1/...`)
1. Desde el menú **Tokens API** genera un token personal (se muestra una sola vez, prefijo `cp_...`).
2. Prueba el estado de la API:
   ```bash
   curl https://ciclo.tudominio.cl/api/v1/health
   ```
3. Lista los ciclos con tu Bearer Token:
   ```bash
   curl -H "Authorization: Bearer cp_TU_TOKEN_AQUI" https://ciclo.tudominio.cl/api/v1/cycles
   ```
4. Consulta todos los endpoints en `openapi.yaml`.
