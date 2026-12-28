# Manual de Usuario — Kaja+

**Kaja+** es el sistema de **Punto de Venta (POS), Inventarios, Compras y Entregas a domicilio** diseñado para controlar cada venta, cada producto, cada turno de caja y cada pedido de principio a fin.

---

## Índice

1. [Primeros pasos: acceso, perfil y tema](#1-primeros-pasos-acceso-perfil-y-tema)
2. [Roles y matriz de permisos](#2-roles-y-matriz-de-permisos)
3. [Guía paso a paso: Cajero](#3-guía-paso-a-paso-cajero)
4. [Guía paso a paso: Almacén](#4-guía-paso-a-paso-almacén)
5. [Guía paso a paso: Repartidor](#5-guía-paso-a-paso-repartidor)
6. [Guía paso a paso: Administrador](#6-guía-paso-a-paso-administrador)
7. [Atajos de teclado y consejos rápidos](#7-atajos-de-teclado-y-consejos-rápidos)
8. [Preguntas frecuentes y solución de problemas](#8-preguntas-frecuentes-y-solución-de-problemas)

---

## 1. Primeros pasos: acceso, perfil y tema

### Iniciar sesión (`/login`)
1. Abre la dirección de **Kaja+** en tu navegador.
2. Ingresa tu **usuario (alias)** o **correo electrónico** y tu **contraseña**.
3. Haz clic en **Entrar al panel**.

> **Nota:** No existe registro público. Si no tienes cuenta u olvidaste tu contraseña, solicítala al **Administrador** del negocio.

### Consultar tu perfil y cambiar contraseña (`/perfil`)
1. Haz clic en tu **nombre / avatar** en la parte inferior del menú lateral.
2. En **Mi perfil** verás tu nombre completo, alias (`@usuario`), correo electrónico y rol asignado.
3. Para cambiar tu contraseña:
   - Ingresa tu **contraseña actual**.
   - Escribe la **nueva contraseña** (mínimo 6 caracteres y diferente a la actual) y confírmala.
   - Haz clic en **Actualizar contraseña**.
   - Por seguridad, al cambiar la contraseña se cerrarán automáticamente las demás sesiones abiertas en otros dispositivos.

### Tema claro / oscuro y cierre de sesión
- En la esquina superior derecha encontrarás el interruptor de **tema claro / oscuro** y el botón **Cerrar sesión**.
- En teléfonos o pantallas pequeñas, usa el botón de menú (`☰`) en la parte superior izquierda para abrir o cerrar la barra lateral.

---

## 2. Roles y matriz de permisos

El menú lateral se adapta automáticamente a tu rol:

| Módulo / Ruta | Administrador | Cajero | Almacén | Repartidor |
|---|:---:|:---:|:---:|:---:|
| Panel principal (`/dashboard`) | Completo | Operativo | Inventario | Mis entregas |
| Ayuda (`/ayuda`) | Sí | Sí | Sí | Sí |
| Punto de Venta (`/pos`) | Sí | Sí | — | — |
| Cortes de Caja (`/caja`) | Todos los turnos | Solo su turno | — | — |
| Ventas (`/ventas`) | Ver, reimprimir, cancelar, devolver | Ver y reimprimir | — | — |
| Entregas (`/entregas`) | Completo + cobrar | Crear + cobrar | Completo | Solo asignadas (estado) |
| Clientes (`/clientes`) | Completo | Completo | Completo | — |
| Categorías (`/categorias`) | Crear / Editar | Solo lectura | Crear / Editar | Solo lectura |
| Productos (`/productos`) | Crear / Editar + costos | Solo lectura (sin costos) | Crear / Editar + costos | Solo lectura (sin costos) |
| Inventario (`/inventario`) | Movimientos + historial | Solo lectura | Movimientos + historial | — |
| Proveedores (`/proveedores`) | Completo | — | Completo | — |
| Compras (`/compras`) | Completo | — | Completo | — |
| Reportes (`/reportes`) | Completo + CSV | — | — | — |
| Usuarios (`/admin/usuarios`) | Completo | — | — | — |
| Configuración (`/admin/configuracion`) | Completo | — | — | — |
| Auditoría (`/admin/auditoria`) | Completo | — | — | — |

---

## 3. Guía paso a paso: Cajero

### 3.1 Abrir tu turno de caja (`/caja` o desde `/pos`)
1. Al entrar a **Punto de Venta (`/pos`)**, si no tienes una caja abierta aparecerá un aviso superior con el botón **Abrir caja ahora** (también puedes ir a **Cortes de Caja (`/caja`)**).
2. Ingresa el **fondo inicial en efectivo** con el que empiezas tu turno (puede ser `$0.00` o mayor).
3. Confirma con **Abrir caja**.
   - Solo puedes tener **una caja abierta a la vez**.
   - Todas tus ventas en efectivo se vincularán automáticamente a tu turno activo.

### 3.2 Registrar una venta en Punto de Venta (`/pos`)
1. **Agrega productos al carrito:**
   - Haz clic en las tarjetas de productos, filtra por **categoría**, o escribe nombre/SKU en el buscador (`F2`).
   - Con **lector de código de barras**, escanea el producto y presiona `Enter` para sumarlo al carrito.
   - Los productos agotados aparecen deshabilitados y no se pueden agregar.
2. **Ajusta el carrito (opcional):**
   - Selecciona un **Cliente** registrado si deseas vincular la venta a su historial.
   - Aplica un **descuento** en pesos (`$`) o en porcentaje (`%`).
   - Si necesitas atender a otro cliente antes de cobrar, haz clic en **Pausar** (`F9`). Podrás retomar la venta desde el botón **En espera**.
3. **Cobra la venta (`F8` o botón Cobrar):**
   - **Efectivo:** captura el efectivo recibido (puedes usar los botones rápidos *Exacto*, `$50`, `$100`, etc.) y revisa el cambio calculado.
   - **Tarjeta** o **Transferencia:** ingresa la **referencia o código de autorización** (campo obligatorio).
   - **Mixto:** divide el cobro en al menos **2 métodos** (efectivo, tarjeta o transferencia). Los montos con tarjeta o transferencia requieren referencia.
   - Agrega notas opcionales y haz clic en **Confirmar venta**.
4. **Después de confirmar:**
   - Haz clic en **Imprimir ticket** para enviar el comprobante a tu impresora térmica (58 mm u 80 mm según la configuración del negocio).
   - Si el cliente pidió envío a domicilio, haz clic en **Crear entrega** para generar el pedido copiando los productos automáticamente.
   - Haz clic en **Nueva venta** para continuar.

### 3.3 Registrar ingresos o retiros y hacer corte de caja (`/caja`)
- **Movimientos durante el turno:** en tu caja abierta puedes registrar un **Ingreso** (por ejemplo, cambio adicional) o un **Retiro** (por ejemplo, pago a proveedor o retiro parcial), indicando monto y **motivo obligatorio**.
- **Cerrar turno (Corte de caja):**
  1. Cuenta físicamente el dinero en efectivo de tu caja.
  2. Ingresa el **efectivo contado** y confirma el cierre.
  3. El sistema calcula automáticamente:
     - `Efectivo esperado = Fondo inicial + Ventas en efectivo + Ingresos − Retiros`
     - `Diferencia = Contado − Esperado`

### 3.4 Consultar historial de ventas y reimprimir tickets (`/ventas`)
- Filtra ventas por fecha, método de pago, estado o folio.
- Abre el detalle de cualquier venta para **reimprimir su ticket**.

### 3.5 Gestionar clientes y entregas (`/clientes`, `/entregas`)
- En **Clientes (`/clientes`)** puedes registrar nuevos clientes, editar sus datos, consultar su historial de compras/entregas y exportar el directorio a CSV.
- En **Entregas (`/entregas`)** puedes crear pedidos a domicilio y **convertir en venta** aquellas entregas que aún no tienen una venta vinculada.

---

## 4. Guía paso a paso: Almacén

### 4.1 Organizar categorías y catálogo de productos (`/categorias`, `/productos`)
1. **Categorías (`/categorias`):** crea, edita o desactiva categorías para agrupar el catálogo y agilizar los filtros del POS.
2. **Productos (`/productos`):**
   - Haz clic en **Nuevo producto** y completa nombre, categoría, SKU/código de barras (únicos), unidad de medida, precio de costo, precio de venta, tasa de IVA opcional (si se deja vacía usa la configuración del negocio), stock inicial y stock mínimo.
   - **Unidades de medida:** `pza`, `kg`, `lt`, `caja`, `paq`.
     - Solo **`kg`** y **`lt`** admiten cantidades con decimales (hasta 3 decimales).
     - `pza`, `caja` y `paq` solo admiten números enteros.
   - **Importante:** Al editar un producto existente, el **stock no se modifica directamente**; cualquier ajuste de existencias debe hacerse en **Inventario** o mediante **Compras** para conservar la trazabilidad.
   - Usa la **baja lógica** (desactivar/reactivar) en lugar de eliminar productos para preservar el historial de ventas.

### 4.2 Controlar existencias y movimientos (`/inventario`)
- Revisa el indicador de **Stock bajo** (productos activos con existencia menor o igual al stock mínimo). Desde el **Panel principal** también puedes hacer clic en **Reabastecer** para ir directo al producto.
- Para registrar un movimiento manual:
  1. Selecciona el producto y el tipo de movimiento:
     - **Entrada:** suma existencias (por ejemplo, devolución interna o carga manual).
     - **Salida:** resta existencias (consumo interno, traslado).
     - **Ajuste:** corrige diferencias de inventario físico.
     - **Merma:** registra producto dañado, caducado o perdido.
  2. Captura la cantidad y el **motivo obligatorio**.
- El historial también muestra movimientos automáticos generados por **Venta**, **Cancelación** y **Devolución**.

### 4.3 Proveedores y Compras / Recepciones (`/proveedores`, `/compras`)
1. **Proveedores (`/proveedores`):** registra y mantén actualizado el directorio de proveedores (nombre, contacto, teléfono, correo, RFC, dirección y notas).
2. **Compras (`/compras`):**
   - Haz clic en **Nueva compra / Recepción**.
   - Selecciona el proveedor (opcional), referencia de factura y notas.
   - Agrega las partidas con producto, cantidad recibida y costo unitario.
   - Mantén marcada la opción de **actualizar costo** si deseas que el nuevo costo unitario actualice el precio de costo del producto en catálogo.
   - Al guardar, el sistema suma automáticamente las existencias al inventario y registra el evento en auditoría.

### 4.4 Coordinar entregas a domicilio (`/entregas`)
- Crea entregas nuevas (vinculadas a una venta o independientes), edita sus artículos o notas mientras sigan activas (`Pendiente` o `En camino`), **asigna o reasigna un repartidor activo**, o cancela pedidos que no se realizarán.

---

## 5. Guía paso a paso: Repartidor

### 5.1 Consultar tu ruta (`/dashboard` y `/entregas`)
1. Al iniciar sesión, tu **Panel principal** muestra cuántas entregas activas tienes asignadas.
2. Entra a **Entregas (`/entregas`)**: verás exclusivamente los pedidos asignados a tu usuario.
3. En cada entrega puedes revisar:
   - Nombre del cliente, dirección completa y referencias/notas.
   - Teléfono con acceso rápido para **llamar** o abrir **WhatsApp**.
   - Lista detallada de productos y cantidades a entregar.

### 5.2 Actualizar el estado de una entrega
Las entregas siguen un flujo estricto de estados:
1. Cuando salgas a ruta, cambia el estado de **`Pendiente`** a **`En camino`**.
2. Al entregar el pedido al cliente, cambia el estado de **`En camino`** a **`Entregado`**.

> **Nota:** Una vez marcada como **Entregado** (o **Cancelado**), la entrega queda finalizada y ya no puede modificarse. Como repartidor también puedes consultar el catálogo de **Productos** y **Categorías** en modo solo lectura.

---

## 6. Guía paso a paso: Administrador

El **Administrador** tiene acceso completo a toda la operación anterior y, además, a los módulos de control y configuración:

### 6.1 Cancelaciones y devoluciones de ventas (`/ventas`)
- **Cancelar una venta completada:** abre la venta, elige **Cancelar venta** e ingresa un **motivo obligatorio** (máximo 300 caracteres). El inventario se reintegra y el evento queda registrado en Auditoría.
- **Registrar devoluciones (parciales o totales):** selecciona las partidas y cantidades a devolver, elige el método de reembolso (`efectivo`, `tarjeta` o `transferencia`) y captura el motivo obligatorio.

### 6.2 Supervisión de cajas (`/caja`)
- Además de tu propio turno, puedes visualizar el historial de turnos de otros cajeros y operar o cerrar cajas abiertas de otros usuarios cuando sea necesario.

### 6.3 Reportes ejecutivos y exportaciones CSV (`/reportes`)
- Selecciona un rango de fechas (`Desde` / `Hasta`; por defecto los últimos 30 días).
- Consulta: ingresos totales, ticket promedio, utilidad estimada y margen bruto, IVA incluido desglosado, ventas por día, ventas por método de pago, desempeño por cajero, top 20 productos, valuación actual del inventario y resumen de mermas.
- Descarga reportes en formato **CSV** con un clic:
  - **CSV Ventas**
  - **CSV Movimientos de inventario**
  - **CSV Cortes de caja**

### 6.4 Gestión de usuarios (`/admin/usuarios`)
- **Crear usuario:** ingresa correo electrónico, alias de usuario opcional (3 a 30 caracteres: `a-z`, `0-9`, `.`, `_`, `-`), nombre completo, rol y contraseña temporal (mínimo 6 caracteres).
- **Editar usuario:** actualiza nombre, alias, rol, restablece su contraseña o **desactiva/reactiva** su cuenta (baja lógica que bloquea el inicio de sesión sin borrar su historial).
- **Auto-protección:** por seguridad, no puedes quitarte tu propio rol de administrador ni desactivar tu propia cuenta.

### 6.5 Configuración del negocio (`/admin/configuracion`)
- Personaliza los datos que aparecen en tickets, hojas de entrega y cortes:
  - Nombre del negocio, teléfono, RFC y dirección.
  - **Ancho de impresora de tickets:** `80 mm` (estándar) o `58 mm` (compacta).
  - Mensaje al pie del ticket.
  - **Impuestos (IVA incluido):** activa el desglose de IVA en tickets y reportes y define la tasa por defecto (0–100%). Los precios de venta ya incluyen IVA.
  - **Zona horaria** del negocio y **registros por página** (de 5 a 200).

### 6.6 Registro de auditoría (`/admin/auditoria`)
- Revisa quién realizó cambios sensibles y cuándo, filtrando por **Entidad** (`Usuario`, `Producto`, `Venta`, `Devolución`, `Compra`, `Configuración`) o buscando por nombre de acción (por ejemplo, `user.update`, `product.update`, `sale.cancel`, `sale.return`, `purchase.create`, `settings.update`).

---

## 7. Atajos de teclado y consejos rápidos

- **`F2` en el POS:** enfoca directamente el buscador / lector de código de barras.
- **`F8` en el POS:** abre el modal de cobro.
- **`F9` en el POS:** pausa la venta actual y la envía a **Ventas en espera**.
- **Escáner de código de barras:** enfoca el buscador del POS, escanea y presiona `Enter` para agregar automáticamente el producto.
- **Exportaciones CSV:** además de `/reportes`, puedes exportar CSV directamente desde `/productos`, `/inventario`, `/clientes` y `/entregas`.

---

## 8. Preguntas frecuentes y solución de problemas

### No puedo iniciar sesión y aparece *"Tu cuenta está desactivada"*
Tu cuenta fue desactivada por un administrador. Solicita su reactivación en `/admin/usuarios`.

### Aparece *"Demasiados intentos. Espera un momento e intenta de nuevo"*
El sistema protege el inicio de sesión contra intentos repetidos fallidos. Espera unos minutos antes de reintentar o verifica tus credenciales con el administrador.

### ¿Por qué no puedo editar el stock directamente en `/productos`?
Para garantizar que cada cambio de inventario tenga responsable y motivo (trazabilidad), el stock solo se modifica mediante **Inventario (`/inventario`)** o registrando una **Compra (`/compras`)**.

### El sistema dice que una unidad solo admite cantidades enteras
Solo los productos con unidad **`kg`** o **`lt`** aceptan decimales. Si un producto se vende a granel o por fracción, cambia su unidad a `kg` o `lt` (para cambiar a una unidad entera como `pza`, el stock actual no debe tener decimales).

### No me deja cobrar con Tarjeta, Transferencia o Pago Mixto
Los pagos con **Tarjeta** o **Transferencia** (ya sea como método único o dentro de un pago **Mixto**) requieren capturar una **referencia o código de autorización**. Además, el pago mixto exige al menos **2 métodos** con monto mayor a `$0`.

### Aparece *"Ya tienes una caja abierta. Ciérrala antes de abrir otra"*
Solo se permite un turno abierto por usuario. Ve a **Cortes de Caja (`/caja`)**, revisa tu turno activo y ciérralo antes de abrir uno nuevo.

### No veo los precios de costo de los productos ni el menú de Reportes
La visibilidad depende de tu rol:
- Los **precios de costo** solo son visibles para **Administrador** y **Almacén**.
- **Reportes, Usuarios, Configuración y Auditoría** son exclusivos de **Administrador**.

### ¿Por qué no puedo modificar una entrega?
Las entregas en estado **`Entregado`** o **`Cancelado`** son definitivas y no admiten cambios. Además, el rol **Repartidor** solo puede avanzar sus entregas asignadas en el orden `Pendiente → En camino → Entregado`.
