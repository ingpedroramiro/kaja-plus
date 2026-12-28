# Kaja+ — Plan Maestro de Desarrollo (Roadmap)

Guía paso a paso para construir **Kaja+ (Punto de Venta e Inventarios)**.
Cada fase desbloquea la siguiente y se puede ir marcando conforme se completa y valida.

---

## Estado actual (Completado ✅)

- [x] **Base del proyecto:** Astro 7 SSR (`@astrojs/node` standalone) + Tailwind CSS v4 + **Paleta 04** (`#1E3EAA` + `#F49C0D`).
- [x] **Logos organizados:** `public/logos/paleta-00...04/` con `paleta.txt` y `paletas-de-colores.txt`.
- [x] **CodeGraph & Context7:** configurados para exploración del código y consulta de documentación oficial.
- [x] **Supabase conectado:** proyecto `Kaja+` (`oufdnkpdgjppswkvaolv`).
- [x] **Autenticación JWT (SSR + cookies `HttpOnly`):**
  - Login por **usuario (alias) o correo electrónico** (`/login`, `POST /api/auth/login`).
  - Logout (`POST /api/auth/logout`).
  - Middleware con verificación real (`getUser()`), propagación de cabeceras anti-caché y CSRF en `/api/admin/*`.
- [x] **Gestión de usuarios (`/admin/usuarios`):**
  - Tabla `public.profiles` con `username`, `role` (`admin`, `cajero`, `almacen`, `repartidor`), `is_active` (baja lógica) y RLS con `private.is_admin()`.
  - Alta, edición, cambio de contraseña y desactivar/reactivar (sin borrado físico) con KPIs, filtros, modales y toasts.
- [x] **Auditoría de seguridad:** aplicada y commiteada (`94bb0c6`).
- [x] **Documentación de agentes:** `AGENTS.md` actualizado con las reglas de Kaja+.

---

## Matriz de acceso por rol

| Módulo | `admin` | `cajero` | `almacen` | `repartidor` |
| :--- | :---: | :---: | :---: | :---: |
| Panel principal (`/dashboard`) | ✅ | ✅ | ✅ | ✅ |
| Usuarios (`/admin/usuarios`) | ✅ | ❌ | ❌ | ❌ |
| Categorías y Productos (`/productos`, `/categorias`) | ✅ | Solo lectura | ✅ | Solo lectura |
| Inventario y Movimientos (`/inventario`) | ✅ | Solo lectura | ✅ | ❌ |
| Punto de Venta (`/pos`) | ✅ | ✅ | ❌ | ❌ |
| Cortes de Caja y Ventas (`/caja`, `/ventas`) | ✅ | Propias / Turno | ❌ | ❌ |
| Clientes (`/clientes`) | ✅ | ✅ | ✅ | ❌ |
| Entregas y Pedidos (`/entregas`) | ✅ | Crear / Ver | Preparar | Asignadas |
| Reportes (`/reportes`) | ✅ | ❌ | Stock bajo | ❌ |

---

## Fase 1 — Layout principal + Categorías y Productos

**Objetivo:** Establecer la navegación reutilizable por rol y construir el catálogo base que alimentará inventario, POS y entregas.

### Base de datos (Supabase)
- [x] Tabla `public.categories`:
  - `id uuid primary key default gen_random_uuid()`
  - `name text not null` (único case-insensitive)
  - `description text`
  - `is_active boolean not null default true`
  - `created_at`, `updated_at`
- [x] Tabla `public.products`:
  - `id uuid primary key default gen_random_uuid()`
  - `category_id uuid references public.categories(id)`
  - `sku text` (único cuando no es null)
  - `barcode text` (único cuando no es null, indexado)
  - `name text not null`
  - `description text`
  - `unit text not null default 'pza'` (`pza`, `kg`, `lt`, `caja`, `paq`)
  - `cost_price numeric(12,2) not null default 0 check (cost_price >= 0)`
  - `sale_price numeric(12,2) not null default 0 check (sale_price >= 0)`
  - `stock numeric(12,3) not null default 0`
  - `min_stock numeric(12,3) not null default 0`
  - `is_active boolean not null default true`
  - `created_at`, `updated_at`
- [x] RLS usando helpers en esquema `private` (ej. `private.has_role(...)`):
  - Lectura para usuarios autenticados activos.
  - Escritura solo para `admin` y `almacen`.

### UI y API
- [x] `src/layouts/AppLayout.astro`: sidebar responsive con menú dinámico según `profile.role`, header superior y cierre de sesión.
- [x] Migrar `/dashboard` y `/admin/usuarios` al nuevo `AppLayout.astro`.
- [x] `src/pages/categorias.astro` + `src/pages/api/categories.ts` (`GET`, `POST`, `PATCH` baja lógica).
- [x] `src/pages/productos.astro` + `src/pages/api/products.ts` (`GET`, `POST`, `PATCH` baja lógica):
  - KPIs (total, activos, stock bajo, sin categoría).
  - Buscador por nombre, SKU o código de barras.
  - Filtro por categoría y estado.
  - Alerta visual cuando `stock <= min_stock`.

---

## Fase 2 — Inventario y Movimientos de Stock

**Objetivo:** Tener trazabilidad completa de cada entrada, salida, ajuste o merma.

### Base de datos (Supabase)
- [x] Tabla `public.stock_movements`:
  - `id uuid primary key default gen_random_uuid()`
  - `product_id uuid not null references public.products(id)`
  - `type text not null check (type in ('entrada', 'salida', 'ajuste', 'merma', 'venta', 'cancelacion'))`
  - `quantity numeric(12,3) not null`
  - `stock_before numeric(12,3) not null`
  - `stock_after numeric(12,3) not null`
  - `reason text`
  - `reference_id uuid` (opcional: venta o pedido)
  - `created_by uuid not null references public.profiles(id)`
  - `created_at timestamptz not null default now()`
- [x] Función RPC transaccional `private` / segura para registrar movimiento y actualizar `products.stock` atómicamente (evitando condiciones de carrera).

### UI y API
- [x] `src/pages/inventario.astro`:
  - Lista de stock actual con filtro de **stock bajo**.
  - Modal **Registrar movimiento** (entrada, salida, ajuste, merma) con motivo obligatorio.
  - Historial filtrable por producto, tipo y rango de fechas.

---

## Fase 3 — Punto de Venta (POS)

**Objetivo:** Permitir cobros rápidos y confiables para el rol `cajero` y `admin`.

### Base de datos (Supabase)
- [x] Tabla `public.sales`:
  - `id uuid primary key default gen_random_uuid()`
  - `folio serial unique`
  - `cash_register_id uuid` (se enlaza en Fase 4)
  - `cashier_id uuid not null references public.profiles(id)`
  - `subtotal numeric(12,2) not null`
  - `discount numeric(12,2) not null default 0`
  - `total numeric(12,2) not null`
  - `payment_method text not null check (payment_method in ('efectivo', 'tarjeta', 'transferencia', 'mixto'))`
  - `amount_received numeric(12,2)`
  - `change_amount numeric(12,2)`
  - `status text not null default 'completada' check (status in ('completada', 'cancelada'))`
  - `notes text`
  - `created_at timestamptz not null default now()`
- [x] Tabla `public.sale_items`:
  - `id uuid primary key default gen_random_uuid()`
  - `sale_id uuid not null references public.sales(id) on delete cascade`
  - `product_id uuid not null references public.products(id)`
  - `product_name text not null` (snapshot)
  - `unit_price numeric(12,2) not null` (snapshot)
  - `quantity numeric(12,3) not null check (quantity > 0)`
  - `line_total numeric(12,2) not null`
- [x] Función transaccional para confirmar venta, validar stock, insertar `sales` + `sale_items` y generar los `stock_movements` de tipo `venta`.

### UI y API
- [x] `src/pages/pos.astro`:
  - Búsqueda instantánea y soporte para lector de código de barras (Enter).
  - Carrito editable (cantidad, descuento, eliminar línea).
  - Modal de cobro con cálculo automático de cambio.
  - Vista de **ticket imprimible** (`@media print`).

---

## Fase 4 — Cortes de Caja y Ventas

**Objetivo:** Controlar aperturas, cierres, diferencias de efectivo y cancelaciones auditadas.

### Base de datos (Supabase)
- [x] Tabla `public.cash_registers`:
  - `id uuid primary key default gen_random_uuid()`
  - `opened_by uuid not null references public.profiles(id)`
  - `opened_at timestamptz not null default now()`
  - `opening_amount numeric(12,2) not null default 0`
  - `closed_by uuid references public.profiles(id)`
  - `closed_at timestamptz`
  - `expected_amount numeric(12,2)`
  - `counted_amount numeric(12,2)`
  - `difference numeric(12,2)`
  - `status text not null default 'abierta' check (status in ('abierta', 'cerrada'))`
- [x] Tabla `public.cash_movements` (entradas/retiros manuales de efectivo en caja).
- [x] Auditoría de cancelaciones en `public.sales` (`cancelled_by`, `cancelled_at`, `cancel_reason`).

### UI y API
- [x] `src/pages/caja.astro`: abrir turno, registrar ingresos/retiros de caja, cerrar turno con arqueo y diferencia.
- [x] `src/pages/ventas.astro`: historial de ventas con filtros por fecha, cajero, método de pago y estado; reimpresión de ticket y cancelación autorizada (solo `admin`, revierte stock automáticamente).

---

## Fase 5 — Entregas / Pedidos (Repartidor)

**Objetivo:** Dar seguimiento a pedidos a domicilio para el rol `repartidor`.

### Base de datos (Supabase)
- [x] Tabla `public.deliveries`:
  - `id uuid primary key default gen_random_uuid()`
  - `sale_id uuid references public.sales(id)`
  - `customer_id uuid references public.customers(id)`
  - `customer_name text not null`
  - `customer_phone text`
  - `address text not null`
  - `notes text`
  - `assigned_to uuid references public.profiles(id)`
  - `status text not null default 'pendiente' check (status in ('pendiente', 'en_camino', 'entregado', 'cancelado'))`
  - `delivered_at timestamptz`
  - `created_at`, `updated_at`
- [x] Tabla `public.customers` (baja lógica `is_active`, RLS para `admin`, `cajero` y `almacen`).
- [x] Tabla `public.delivery_items` (lista de productos a entregar; copia automática desde `sale_items` al vincular venta o captura manual).

### UI y API
- [x] `src/pages/clientes.astro` + `src/pages/api/customers.ts`: directorio de clientes con búsqueda, filtros y baja lógica.
- [x] `src/pages/entregas.astro`:
  - Vista de **administración/almacén:** crear pedido (selector de cliente o alta rápida), productos a entregar, filtros/búsqueda, asignar repartidor, editar notas/productos y monitorear estado.
  - Vista móvil simple para **`repartidor`:** ver solo sus entregas asignadas, detalle de productos, enlace a mapa y cambiar estado (`en_camino` → `entregado`).

---

## Fase 6 — Dashboard Real y Reportes

- [x] Conectar `/dashboard` a KPIs reales según rol (ventas del día, ticket promedio, productos con stock bajo, entregas pendientes).
- [x] Página `/reportes` (solo `admin`): ventas por periodo, productos más vendidos, márgenes básicos y exportación CSV.

---

## Pendientes de producción y seguridad

- [ ] Rotar `SUPABASE_SECRET_KEY` en Supabase Dashboard antes de publicar.
- [ ] Activar **Leaked Password Protection** en *Supabase Dashboard → Authentication → Security*.
- [ ] Configurar variables de entorno en el hosting de producción (sin commitear `.env`).
- [ ] Conectar repositorio remoto (GitHub/GitLab) si aplica.

---

## Checklist por cada fase

1. Explorar impacto con **CodeGraph** (`codegraph explore` / `impact`).
2. Consultar docs actuales con **Context7** si se usa una API nueva de Astro, Tailwind v4 o Supabase.
3. Aplicar migraciones SQL en Supabase y revisar **`get_advisors`** (`security` y `performance`).
4. Ejecutar **`codegraph sync`** y **`npm run build`**.
5. Probar manualmente los permisos por rol y flujos de baja lógica.
6. Hacer commit claro en español.
