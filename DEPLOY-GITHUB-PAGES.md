# Guía: Publicar en GitHub Pages y usar como App en iPhone

La carpeta `docs/` contiene la versión **100 % estática (PWA)** de **Ciclo de Programa**, diseñada para abrirse desde **GitHub Pages** e instalarse en la pantalla de inicio de tu **iPhone** como si fuera una app nativa (funciona incluso sin internet).

> **Seguridad:** Si también usas la versión PHP/cPanel (`privado/` y `publico/`), el archivo `.gitignore` ya bloquea `privado/config.php` para que nunca subas tus contraseñas de base de datos a GitHub.

---

## Paso 1: Crear el repositorio en GitHub

1. Inicia sesión en [GitHub](https://github.com) y haz clic en **New repository** (`+` arriba a la derecha).
2. Ponle un nombre, por ejemplo: `ciclo-programa`.
3. Déjalo en **Public** (GitHub Pages es gratuito para repositorios públicos).
4. **No** marques "Add a README" (ya tenemos uno listo). Haz clic en **Create repository**.

---

## Paso 2: Subir los archivos a GitHub

### Opción A — Desde la terminal (PowerShell / Git)

Ejecuta estos comandos dentro de la carpeta del proyecto (reemplaza `TU_USUARIO` y `ciclo-programa`):

```powershell
git init
git branch -M main
git add .
git commit -m "Versión web PWA para iPhone en GitHub Pages"
git remote add origin https://github.com/TU_USUARIO/ciclo-programa.git
git push -u origin main
```

### Opción B — Sin comandos (directo en la web de GitHub)

1. En tu repositorio vacío haz clic en **uploading an existing file**.
2. Arrastra la carpeta `docs/` completa (con `index.html`, `manifest.webmanifest`, `sw.js`, `.nojekyll` y `assets/`).
3. Haz clic en **Commit changes**.

---

## Paso 3: Activar GitHub Pages

1. Dentro de tu repositorio en GitHub, ve a **Settings** (Configuración).
2. En el menú izquierdo entra a **Pages**.
3. En **Build and deployment → Source**, elige **Deploy from a branch**.
4. En **Branch**, selecciona:
   - Rama: `main`
   - Carpeta: `/docs`
5. Haz clic en **Save**.
6. Espera 1 a 2 minutos y recarga la página: GitHub te mostrará tu enlace público, por ejemplo:
   `https://TU_USUARIO.github.io/ciclo-programa/`

---

## Paso 4: Instalar como App en tu iPhone

1. Abre **Safari** en tu iPhone (es importante usar Safari, no Chrome ni el visor interno de WhatsApp).
2. Entra a tu enlace de GitHub Pages: `https://TU_USUARIO.github.io/ciclo-programa/`.
3. Toca el botón **Compartir** (el cuadrado con la flecha hacia arriba `↑` en la barra inferior).
4. Desliza hacia abajo y toca **Agregar a inicio** (*Add to Home Screen*).
5. Confirma el nombre (ej. `Ciclo Prog.`) y toca **Agregar**.

¡Listo! Aparecerá el ícono violeta en tu pantalla de inicio. Al abrirlo:
- Se ejecuta a **pantalla completa** (sin barra de Safari).
- Tiene **barra inferior de navegación** pensada para usar con el pulgar.
- Funciona **sin internet** (ideal para salidas o campamentos).

---

## Cómo respaldar o pasar datos a otro dispositivo

Como GitHub Pages no usa servidor ni base de datos, tus ciclos se guardan directamente en el almacenamiento local de tu iPhone.

1. Abre la pestaña **Más → Respaldo y Ajustes** (o el botón `⇅` arriba a la derecha).
2. Toca **Exportar respaldo completo** o **Compartir respaldo**:
   - En iPhone puedes guardarlo directo en **Archivos / iCloud Drive** o enviarlo por **WhatsApp / AirDrop** a otra persona del equipo adulto.
3. Para abrir esos datos en otro iPhone o computador, entra a **Respaldo y Ajustes → Seleccionar archivo JSON…** y elige:
   - **Agregar a mis ciclos actuales** (combina sin borrar lo que ya tienes), o
   - **Reemplazar todos los datos locales**.

> También puedes importar archivos `.json` exportados desde la versión PHP/cPanel.
