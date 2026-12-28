# Kaja+ — Guía para Agentes

## Reglas obligatorias

- **Exploración con `/explore`:** usar siempre la skill `/explore` para investigar y entender el código antes de hacer cambios.
- **Archivo `.env`:** nunca ver, editar ni eliminar `.env` sin permiso explícito del usuario.
- **Base de datos:** nunca consultar, ver, editar ni eliminar datos o estructura de la base de datos sin permiso explícito del usuario.

## Exploración del proyecto (CodeGraph)

- **Usa CodeGraph primero** para buscar, explorar y analizar dependencias dentro del proyecto antes de hacer búsquedas manuales:
  - `codegraph status` para verificar si el índice está actualizado o si hay cambios pendientes.
  - `codegraph explore "<consulta>"` para leer código relevante y rutas de llamadas en una sola consulta.
  - `codegraph callers <simbolo>` / `codegraph impact <simbolo>` antes de modificar símbolos compartidos.
  - `codegraph sync` después de crear, modificar o eliminar archivos (y antes de explorar si `status` reporta cambios pendientes).
- **En Windows / PowerShell:** si la ejecución de scripts bloquea `codegraph.ps1`, usa `codegraph.cmd`. Si `node` o `codegraph.cmd` no están en el `PATH` de la sesión, añádelos temporalmente:
  ```powershell
  $env:PATH = "C:\Program Files\nodejs;C:\Users\PC\AppData\Roaming\npm;$env:PATH"
  codegraph.cmd status
  ```
- **Qué ignorar en Git:** `.codegraph/codegraph.db` ya está ignorado (no hacer commit).

## Stack y arquitectura

- **Astro 7** en modo **SSR** (`output: 'server'`) con `@astrojs/node` (`standalone`).
- **Tailwind CSS v4** vía `@tailwindcss/vite` (tokens en `src/styles/global.css`).
- **Supabase** (`@supabase/ssr` + `@supabase/supabase-js`):
  - Autenticación con **JWT en cookies `HttpOnly`** (`SameSite=Lax`, `Secure` en HTTPS), verificada en servidor mediante `supabase.auth.getUser()` en `src/middleware.ts`.
  - Nunca exponer `SUPABASE_SECRET_KEY` al cliente ni usar prefijo `PUBLIC_` para claves secretas.
  - Las funciones `SECURITY DEFINER` usadas por políticas RLS deben vivir en el esquema `private` (no en `public`) y revocar `EXECUTE` de `public`/`anon`.

## Reglas de negocio y datos

- **Baja lógica:** preferir `is_active = false` (desactivar/reactivar) en lugar de borrado físico (`DELETE`) para preservar historiales.
- **Roles válidos:** `admin`, `cajero`, `almacen`, `repartidor` (usar constantes y helpers de `src/lib/auth.ts`).
- **Login:** acepta **usuario (alias) o correo electrónico** (`identifier`). Solo login (sin registro público); los administradores gestionan cuentas desde `/admin/usuarios`.
- **Auto-protección:** un `admin` no puede quitarse su propio rol ni desactivarse a sí mismo.

## Identidad visual (Paleta 04 — Azul Cobalto + Ámbar Oro)

- Logos oficiales: `public/logos/paleta-04-azul-cobalto-ambar-oro/`
- Colores principales (`src/styles/global.css`):
  - Primario: `--color-kaja-primary` (`#1E3EAA`)
  - Acento: `--color-kaja-accent` (`#F49C0D`)
  - Superficie clara: `--color-kaja-surface` (`#F6F8F8`)
  - Blanco: `#FFFFFF`
- Referencia completa de paletas: `public/logos/paletas-de-colores.txt`.

## Desarrollo y verificación

- Servidor de desarrollo: `astro dev --host` (en procesos persistentes/daemon si la terminal cierra procesos hijos al terminar) o `astro dev --background` en sesiones interactivas.
- Verificación antes de cerrar cambios:
  - `codegraph sync`
  - `npm run build` (en entornos sin acceso a AppData usar `ASTRO_TELEMETRY_DISABLED=1`).
  - Revisar `get_advisors` (`security` y `performance`) después de aplicar migraciones en Supabase.

## Idioma y Git

- UI, mensajes de error y commits en **español**.
- No hacer commit de `.env` ni de `.codegraph/codegraph.db` (ya ignorados).

## Documentación oficial de Astro

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
