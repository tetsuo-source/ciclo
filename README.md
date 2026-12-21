# Ciclo de Programa — Web App (iPhone / GitHub Pages + cPanel)

Herramienta para gestionar el **Ciclo de Programa** de Unidad: diagnóstico y énfasis, las 6 etapas del ciclo, actividades y Hojas de Ruta, calendario mensual, progresión personal por código, los **23 compromisos del Plan de Acción 2026** y bitácora de seguimiento.

## Dos formas de uso en este repositorio

| Versión | Carpeta | Ideal para | Guía |
| --- | --- | --- | --- |
| **App Web iPhone (PWA en GitHub Pages)** | `docs/` | Usar desde iPhone/escritorio gratis vía GitHub Pages, instalable en pantalla de inicio, offline, con respaldo/importación JSON. | [DEPLOY-GITHUB-PAGES.md](DEPLOY-GITHUB-PAGES.md) |
| **Servidor Multiusuario + API REST (PHP/MySQL)** | `privado/` y `publico/` | Hosting compartido con cPanel, múltiples cuentas con roles y API REST (`/api/v1`). | [DEPLOY-CPANEL.md](DEPLOY-CPANEL.md) |

## Funcionalidades incluidas en `docs/` (iPhone / GitHub Pages)

- **Instalable en iPhone (PWA)**: ícono de inicio (`apple-touch-icon.png`), modo pantalla completa (`standalone`), soporte de *safe area* (Dynamic Island / notch), navegación inferior para el pulgar y funcionamiento **sin conexión** mediante Service Worker (`sw.js`).
- **Plan de Acción 2026 integrado**: carga automática opcional de los 23 compromisos de Unidad y Grupo al crear un ciclo.
- **Exportar e importar respaldos JSON**: guarda tus ciclos en iCloud Drive / Archivos o compártelos con tu equipo; compatible con archivos exportados desde la versión cPanel.
