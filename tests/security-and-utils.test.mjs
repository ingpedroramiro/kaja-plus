import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
	escapeHtml,
	getPageSize,
	isValidDateParam,
	mapPgErrorStatus,
	requireAdmin,
	requireAuth,
	requireRole,
	safeJsonForScript,
	sanitizeFilenamePart,
	sanitizePhoneHref,
	sanitizeWhatsAppHref,
} from '../src/lib/http.ts';
import {
	formatDate,
	formatDateTime,
	getDateRangeBoundsIso,
	getDateStringInTimeZone,
	getInitials,
	getRoleBadgeClass,
	getTimeZoneOffset,
	isValidTimeZone,
} from '../src/lib/format.ts';
import {
	canManageAllCashRegisters,
	canManageCustomers,
	canOperateCashRegister,
	canUseCashRegister,
} from '../src/lib/auth.ts';
import {
	getCachedProfile,
	invalidateProfileCache,
	setCachedProfile,
} from '../src/lib/profile-cache.ts';
import {
	aggregateSaleItems,
	allowsDecimalQuantity,
	getQuantityStep,
	isValidQuantityForUnit,
} from '../src/lib/catalog.ts';
import { checkRateLimit, resetRateLimit } from '../src/lib/rate-limit.ts';
import { buildCsvResponse, csvEscape } from '../src/lib/csv.ts';
import { buildSaleTicketHtml } from '../src/lib/ticket.ts';

const ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

describe('Seguridad XSS y sanitización (src/lib/http.ts)', () => {
	test('sanitizeWhatsAppHref normaliza 10 dígitos a 52 y codifica mensaje', () => {
		assert.equal(sanitizeWhatsAppHref('669 217 8551'), 'https://wa.me/526692178551');
		assert.equal(
			sanitizeWhatsAppHref('6692178551', 'Hola!'),
			'https://wa.me/526692178551?text=Hola!'
		);
		assert.equal(sanitizeWhatsAppHref('+1 555 123 4567'), 'https://wa.me/15551234567');
		assert.equal(sanitizeWhatsAppHref('123'), null);
		assert.equal(sanitizeWhatsAppHref('javascript:alert(1)'), null);
	});

	test('admin/settings.ts y customers/history.ts validan permisos correctamente', () => {
		const settingsCode = readSrc('src/pages/api/admin/settings.ts');
		assert.match(settingsCode, /requireAdmin/);
		assert.match(settingsCode, /PHONE_REGEX/);
		assert.doesNotMatch(settingsCode, /function\s+json\s*\(/);

		const historyCode = readSrc('src/pages/api/customers/history.ts');
		assert.match(historyCode, /requireRole\(/);
		assert.match(historyCode, /'admin',\s*'cajero',\s*'almacen'/);
		assert.doesNotMatch(historyCode, /function\s+json\s*\(/);
	});

	test('getPageSize usa 20 por defecto y valida rango 5..200', () => {
		assert.equal(getPageSize(undefined), 20);
		assert.equal(getPageSize('25'), 25);
		assert.equal(getPageSize('3'), 20);
		assert.equal(getPageSize('500'), 20);
		assert.equal(getPageSize('abc'), 20);
		assert.equal(getPageSize('10.5'), 20);
	});

	test('safeJsonForScript escapa </script>, <, >, &, U+2028 y U+2029', () => {
		const payload = {
			name: '</script><script>alert("xss")</script>',
			note: 'a & b > c < d\u2028\u2029',
		};
		const serialized = safeJsonForScript(payload);

		assert.equal(serialized.includes('</script>'), false);
		assert.equal(serialized.includes('<'), false);
		assert.equal(serialized.includes('>'), false);
		assert.equal(serialized.includes('&'), false);
		assert.equal(serialized.includes('\u2028'), false);
		assert.equal(serialized.includes('\u2029'), false);
		assert.deepEqual(JSON.parse(serialized), payload);
	});

	test('escapeHtml escapa &, <, >, " y \'', () => {
		const input = `<img src="x" onerror='alert(1)'> & test`;
		assert.equal(
			escapeHtml(input),
			'&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; test'
		);
		assert.equal(escapeHtml(null), '');
		assert.equal(escapeHtml(undefined), '');
	});

	test('isValidDateParam acepta solo YYYY-MM-DD', () => {
		assert.equal(isValidDateParam('2026-12-27'), true);
		assert.equal(isValidDateParam('2026-12-27T00:00:00'), false);
		assert.equal(isValidDateParam("2026-12-27' OR 1=1--"), false);
		assert.equal(isValidDateParam(''), false);
		assert.equal(isValidDateParam(null), false);
	});

	test('sanitizeFilenamePart elimina caracteres peligrosos para Content-Disposition', () => {
		assert.equal(sanitizeFilenamePart('2026-12-27', 'hoy'), '2026-12-27');
		assert.equal(
			sanitizeFilenamePart('../../etc/passwd";\r\nX-Test: 1', 'fallback'),
			'etcpasswdX-Test1'
		);
		assert.equal(sanitizeFilenamePart('!!!', 'inicio'), 'inicio');
		assert.equal(sanitizeFilenamePart(undefined, 'hoy'), 'hoy');
	});

	test('sanitizePhoneHref solo permite teléfonos válidos', () => {
		assert.equal(sanitizePhoneHref('+52 (55) 1234-5678'), 'tel:+52(55)1234-5678');
		assert.equal(sanitizePhoneHref('javascript:alert(1)'), null);
		assert.equal(sanitizePhoneHref('12'), null);
		assert.equal(sanitizePhoneHref(''), null);
		assert.equal(sanitizePhoneHref(null), null);
	});

	test('mapPgErrorStatus mapea códigos PostgreSQL esperados', () => {
		assert.equal(mapPgErrorStatus('23505'), 409);
		assert.equal(mapPgErrorStatus('23503'), 400);
		assert.equal(mapPgErrorStatus('22023'), 400);
		assert.equal(mapPgErrorStatus('22P02'), 400);
		assert.equal(mapPgErrorStatus('42501'), 403);
		assert.equal(mapPgErrorStatus('P0002'), 404);
		assert.equal(mapPgErrorStatus('99999'), 500);
	});
});

describe('Guards de autorización (src/lib/http.ts)', () => {
	test('requireAuth devuelve 401 sin usuario y 403 sin perfil o inactivo', () => {
		assert.equal(requireAuth({ user: null, profile: null })?.status, 401);
		assert.equal(requireAuth({ user: { id: '1' }, profile: null })?.status, 403);
		assert.equal(
			requireAuth({ user: { id: '1' }, profile: { role: 'cajero', is_active: false } })?.status,
			403
		);
		assert.equal(
			requireAuth({ user: { id: '1' }, profile: { role: 'cajero', is_active: true } }),
			null
		);
	});

	test('requireRole y requireAdmin validan roles permitidos', () => {
		const cajero = { user: { id: '1' }, profile: { role: 'cajero', is_active: true } };
		const admin = { user: { id: '2' }, profile: { role: 'admin', is_active: true } };

		assert.equal(requireRole(cajero, ['admin', 'almacen'])?.status, 403);
		assert.equal(requireRole(cajero, ['admin', 'cajero']), null);
		assert.equal(requireAdmin(cajero)?.status, 403);
		assert.equal(requireAdmin(admin), null);
	});
});

describe('Utilidades de formato (src/lib/format.ts)', () => {
	test('getInitials maneja nombres simples, compuestos y nulos', () => {
		assert.equal(getInitials('Juan Pérez'), 'JP');
		assert.equal(getInitials('Ana'), 'AN');
		assert.equal(getInitials(null, 'admin@kaja.com'), 'AD');
		assert.equal(getInitials(null, null), 'U');
	});

	test('formatDate y formatDateTime manejan fechas válidas e inválidas', () => {
		assert.equal(formatDate(null), 'N/D');
		assert.equal(formatDate('fecha-invalida'), 'N/D');
		assert.notEqual(formatDate('2026-12-27T10:00:00Z'), 'N/D');
		assert.equal(formatDateTime(undefined), 'N/D');
		assert.notEqual(formatDateTime('2026-12-27T10:00:00Z'), 'N/D');
	});

	test('getRoleBadgeClass retorna clases distintas por rol', () => {
		assert.match(getRoleBadgeClass('admin'), /kaja-primary/);
		assert.match(getRoleBadgeClass('almacen'), /emerald/);
		assert.match(getRoleBadgeClass('repartidor'), /sky/);
		assert.match(getRoleBadgeClass('cajero'), /amber/);
	});
});

describe('Verificaciones estáticas de regresión de seguridad y SOLID', () => {
	test('middleware protege /api/auth/logout, normaliza path y evita getSession()', () => {
		const code = readSrc('src/middleware.ts');
		assert.match(code, /\/api\/auth\/logout/);
		assert.match(code, /replace\(\/\\\/\+\/g,\s*'\/'\)/);
		assert.equal(code.includes('auth.getSession()'), false);
	});

	test('pos.astro no usa set:html={JSON.stringify(...)}', () => {
		const code = readSrc('src/pages/pos.astro');
		assert.equal(code.includes('set:html={JSON.stringify'), false);
		assert.match(code, /safeJsonForScript/);
	});

	test('reports-csv.ts usa requireAdmin, isValidDateParam y sanitizeFilenamePart', () => {
		const code = readSrc('src/pages/api/reports-csv.ts');
		assert.match(code, /requireAdmin/);
		assert.match(code, /isValidDateParam/);
		assert.match(code, /sanitizeFilenamePart/);
	});

	test('products.ts bloquea edición directa de stock en PATCH y restringe GET', () => {
		const code = readSrc('src/pages/api/products.ts');
		assert.match(code, /body\?\.stock\s*!==\s*undefined/);
		assert.match(code, /requireRole\(\s*locals,\s*\['admin',\s*'almacen',\s*'cajero'\]/);
	});

	test('inventory.ts valida fechas con isValidDateParam', () => {
		const code = readSrc('src/pages/api/inventory.ts');
		assert.match(code, /isValidDateParam/);
	});

	test('deliveries.ts valida transiciones, delivery_items, teléfono y aísla por assigned_to', () => {
		const code = readSrc('src/pages/api/deliveries.ts');
		assert.match(code, /ALLOWED_TRANSITIONS/);
		assert.match(code, /\.eq\('assigned_to',\s*locals\.user!\.id\)/);
		assert.match(code, /delivery_items/);
		assert.match(code, /customer_id/);
		assert.match(code, /PHONE_REGEX/);
		assert.match(code, /entregado.*cancelado/);
	});

	test('deliveries/convert-sale.ts valida roles, descuento, referencia y usa RPC atómica convert_delivery_to_sale', () => {
		const code = readSrc('src/pages/api/deliveries/convert-sale.ts');
		assert.match(code, /requireRole\(/);
		assert.match(code, /'admin',\s*'cajero'/);
		assert.match(code, /rpc\('convert_delivery_to_sale'/);
		assert.match(code, /p_discount/);
		assert.match(code, /p_payment_reference/);
		assert.doesNotMatch(code, /rpc\('create_sale'/);
		assert.doesNotMatch(code, /function\s+json\s*\(/);

		const salesCode = readSrc('src/pages/api/sales.ts');
		assert.match(salesCode, /p_payment_reference/);
	});

	test('customers-csv.ts y deliveries-csv.ts usan requireRole y buildCsvResponse', () => {
		for (const file of ['src/pages/api/customers-csv.ts', 'src/pages/api/deliveries-csv.ts']) {
			const code = readSrc(file);
			assert.match(code, /requireRole\(/);
			assert.match(code, /buildCsvResponse/);
			assert.doesNotMatch(code, /function\s+json\s*\(/);
		}
	});

	test('customers.ts valida roles, PHONE_REGEX, mapPgErrorStatus y baja lógica', () => {
		const code = readSrc('src/pages/api/customers.ts');
		assert.match(code, /requireRole\(/);
		assert.match(code, /'admin',\s*'cajero',\s*'almacen'/);
		assert.match(code, /PHONE_REGEX/);
		assert.match(code, /mapPgErrorStatus/);
		assert.match(code, /is_active/);
		assert.doesNotMatch(code, /function\s+json\s*\(/);

		assert.equal(canManageCustomers('admin'), true);
		assert.equal(canManageCustomers('cajero'), true);
		assert.equal(canManageCustomers('almacen'), true);
		assert.equal(canManageCustomers('repartidor'), false);
		assert.equal(canManageCustomers(null), false);
	});

	test('cash-register.ts valida titularidad, alcance por rol y cierre atómico por status abierta', () => {
		const code = readSrc('src/pages/api/cash-register.ts');
		assert.match(code, /canOperateCashRegister\(locals\.profile\?\.role,\s*locals\.user!\.id,\s*reg\.opened_by\)/);
		assert.match(code, /\.eq\('opened_by',\s*locals\.user!\.id\)/);
		assert.match(code, /cashSalesRes\.error\s*\|\|\s*movementsRes\.error/);
		assert.match(code, /\.eq\('status',\s*'abierta'\)\s*\.select\('\*'\)\s*\.maybeSingle\(\)/);

		assert.equal(canUseCashRegister('admin'), true);
		assert.equal(canUseCashRegister('cajero'), true);
		assert.equal(canUseCashRegister('almacen'), false);
		assert.equal(canUseCashRegister('repartidor'), false);

		assert.equal(canManageAllCashRegisters('admin'), true);
		assert.equal(canManageAllCashRegisters('cajero'), false);

		assert.equal(canOperateCashRegister('admin', 'u1', 'u2'), true);
		assert.equal(canOperateCashRegister('cajero', 'u1', 'u1'), true);
		assert.equal(canOperateCashRegister('cajero', 'u1', 'u2'), false);
		assert.equal(canOperateCashRegister('almacen', 'u1', 'u1'), false);
		assert.equal(canOperateCashRegister('repartidor', 'u1', 'u1'), false);
		assert.equal(canOperateCashRegister('cajero', null, 'u1'), false);
	});

	test('login.ts unifica error para evitar enumeración de cuentas', () => {
		const code = readSrc('src/pages/api/auth/login.ts');
		assert.match(code, /rawCode\s*===\s*'inactive'\s*\|\|\s*rawCode\s*===\s*'email_unconfirmed'/);
	});

	test('ningún endpoint API duplica helper local function json(', () => {
		const apiFiles = [
			'src/pages/api/admin/users.ts',
			'src/pages/api/cash-register.ts',
			'src/pages/api/categories.ts',
			'src/pages/api/customers.ts',
			'src/pages/api/deliveries.ts',
			'src/pages/api/deliveries/convert-sale.ts',
			'src/pages/api/inventory.ts',
			'src/pages/api/products.ts',
			'src/pages/api/sales.ts',
			'src/pages/api/reports-csv.ts',
		];
		for (const file of apiFiles) {
			const code = readSrc(file);
			assert.equal(code.includes('function json('), false, `Duplicado en ${file}`);
		}
	});
});

describe('Caché de perfil y prefetch de rendimiento', () => {
	test('profile-cache almacena, lee e invalida por userId', () => {
		const sample = {
			id: 'u-cache-test',
			email: 'test@kaja.com',
			full_name: 'Test User',
			username: 'testuser',
			role: 'cajero',
			is_active: true,
			created_at: '2026-12-27T00:00:00Z',
			updated_at: '2026-12-27T00:00:00Z',
		};
		assert.equal(getCachedProfile(sample.id), null);
		setCachedProfile(sample.id, sample);
		assert.deepEqual(getCachedProfile(sample.id), sample);
		invalidateProfileCache(sample.id);
		assert.equal(getCachedProfile(sample.id), null);
	});

	test('astro.config.mjs y AppLayout.astro habilitan prefetch hover', () => {
		assert.match(readSrc('astro.config.mjs'), /prefetch:\s*\{[\s\S]*defaultStrategy:\s*'hover'/);
		assert.match(readSrc('src/layouts/AppLayout.astro'), /data-astro-prefetch="hover"/);
	});
});

describe('Regla de decimales por unidad (src/lib/catalog.ts)', () => {
	test('solo kg y lt permiten decimales', () => {
		assert.equal(allowsDecimalQuantity('kg'), true);
		assert.equal(allowsDecimalQuantity('lt'), true);
		assert.equal(allowsDecimalQuantity('pza'), false);
		assert.equal(allowsDecimalQuantity('caja'), false);
		assert.equal(allowsDecimalQuantity('paq'), false);
	});

	test('getQuantityStep devuelve 0.001 para kg/lt y 1 para el resto', () => {
		assert.equal(getQuantityStep('kg'), '0.001');
		assert.equal(getQuantityStep('lt'), '0.001');
		assert.equal(getQuantityStep('pza'), '1');
		assert.equal(getQuantityStep('caja'), '1');
		assert.equal(getQuantityStep('paq'), '1');
	});

	test('isValidQuantityForUnit rechaza decimales fuera de kg/lt y valores no finitos', () => {
		assert.equal(isValidQuantityForUnit(1.5, 'kg'), true);
		assert.equal(isValidQuantityForUnit(0.25, 'lt'), true);
		assert.equal(isValidQuantityForUnit(2, 'pza'), true);
		assert.equal(isValidQuantityForUnit(2.5, 'pza'), false);
		assert.equal(isValidQuantityForUnit(1.1, 'caja'), false);
		assert.equal(isValidQuantityForUnit(0.5, 'paq'), false);
		assert.equal(isValidQuantityForUnit(NaN, 'kg'), false);
		assert.equal(isValidQuantityForUnit(Infinity, 'lt'), false);
	});

	test('aggregateSaleItems agrupa product_id duplicados y descarta cantidades inválidas', () => {
		const grouped = aggregateSaleItems([
			{ product_id: 'p1', quantity: 1 },
			{ product_id: 'p2', quantity: 2.5 },
			{ product_id: 'p1', quantity: 1 },
			{ product_id: 'p2', quantity: 0.25 },
			{ product_id: 'p3', quantity: 0 },
			{ product_id: '  ', quantity: 3 },
		]);
		assert.deepEqual(grouped, [
			{ product_id: 'p1', quantity: 2 },
			{ product_id: 'p2', quantity: 2.75 },
		]);
	});

	test('vistas y APIs usan helpers de validación de unidad', () => {
		assert.match(readSrc('src/pages/api/products.ts'), /isValidQuantityForUnit/);
		assert.match(readSrc('src/pages/api/products.ts'), /allowsDecimalQuantity/);
		assert.match(readSrc('src/pages/api/inventory.ts'), /isValidQuantityForUnit/);
		assert.match(readSrc('src/pages/productos.astro'), /getQuantityStep/);
		assert.match(readSrc('src/pages/inventario.astro'), /getQuantityStep/);
		assert.match(readSrc('src/pages/pos.astro'), /getQuantityStep/);
		assert.equal(readSrc('src/pages/pos.astro').includes("unit === 'pza' ? '1' : '0.001'"), false);
	});

	test('mensajes de error no exponen rutas internas ni nombres de infraestructura', () => {
		const productsApi = readSrc('src/pages/api/products.ts');
		const usersApi = readSrc('src/pages/api/admin/users.ts');
		const authLib = readSrc('src/lib/auth.ts');

		assert.equal(/error:\s*['"`][^'"`]*\/api\/inventory/.test(productsApi), false);
		assert.equal(/error:\s*['"`][^'"`]*SUPABASE_SECRET_KEY/.test(usersApi), false);
		assert.equal(/error:\s*['"`][^'"`]*Supabase Auth/.test(usersApi), false);
		assert.equal(authLib.includes('SUPABASE_SECRET_KEY'), false);
		assert.equal(authLib.includes('en Supabase'), false);
	});
});

describe('Auditoría de seguridad, fechas y consistencia de UI', () => {
	test('middleware incluye /api/auth/login en CSRF_PROTECTED_PREFIXES', () => {
		const code = readSrc('src/middleware.ts');
		assert.match(code, /CSRF_PROTECTED_PREFIXES\s*=\s*\[[\s\S]*'\/api\/auth\/login'/);
	});

	test('deliveries.ts valida repartidor activo en PATCH y preserva delivered_at', () => {
		const code = readSrc('src/pages/api/deliveries.ts');
		assert.match(code, /async function validateActiveDriver/);
		const calls = code.match(/validateActiveDriver\(/g) ?? [];
		assert.equal(calls.length >= 2, true);
		assert.match(code, /status === 'entregado' && current\.status !== 'entregado'/);
	});

	test('helpers de zona horaria generan fechas y límites ISO con offset', () => {
		assert.match(getDateStringInTimeZone(new Date('2026-12-28T02:00:00Z'), 'America/Mexico_City'), /^2026-12-27$/);
		assert.equal(getTimeZoneOffset('2026-12-27', 'America/Mexico_City'), '-06:00');
		const bounds = getDateRangeBoundsIso('2026-12-27', 'America/Mexico_City');
		assert.equal(bounds.startIso, '2026-12-27T00:00:00.000-06:00');
		assert.equal(bounds.endIso, '2026-12-27T23:59:59.999-06:00');
	});

	test('reports-csv.ts e inventory.ts validan rango invertido y usan getDateRangeBoundsIso', () => {
		const csv = readSrc('src/pages/api/reports-csv.ts');
		const inv = readSrc('src/pages/api/inventory.ts');
		assert.match(csv, /getDateRangeBoundsIso/);
		assert.match(csv, /from > to/);
		assert.match(inv, /getDateRangeBoundsIso/);
		assert.match(inv, /from > to/);
	});

	test('users.ts invalida caché y registra error si falla rollback de perfil', () => {
		const code = readSrc('src/pages/api/admin/users.ts');
		assert.match(code, /rollbackError/);
		assert.match(code, /invalidateProfileCache\(userId\)/);
		assert.equal(code.includes('.then(() => {})'), false);
	});

	test('vistas no mencionan Supabase en errores y reutilizan escapeHtml', () => {
		const pages = [
			'src/pages/caja.astro',
			'src/pages/ventas.astro',
			'src/pages/entregas.astro',
			'src/pages/categorias.astro',
			'src/pages/productos.astro',
			'src/pages/inventario.astro',
			'src/pages/pos.astro',
			'src/pages/admin/usuarios.astro',
		];
		for (const file of pages) {
			const code = readSrc(file);
			assert.equal(code.includes('desde Supabase'), false, `Texto en ${file}`);
			assert.equal(code.includes('en Supabase'), false, `Texto en ${file}`);
		}
		assert.match(readSrc('src/pages/pos.astro'), /import \{ escapeHtml \} from '\.\.\/lib\/http'/);
		assert.match(readSrc('src/pages/ventas.astro'), /import \{ escapeHtml as esc \} from '\.\.\/lib\/http'/);
	});
});

describe('Nuevas mejoras: seguridad, pagos mixtos, CSV, paginación y RPC repartidores', () => {
	test('checkRateLimit bloquea al exceder maxAttempts y resetRateLimit limpia', () => {
		const key = `unit-test-${Date.now()}`;
		resetRateLimit(key);
		assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
		assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
		const blocked = checkRateLimit(key, 2, 60_000);
		assert.equal(blocked.allowed, false);
		assert.equal(blocked.retryAfterSeconds >= 1, true);
		resetRateLimit(key);
		assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
	});

	test('csvEscape protege contra formula injection y buildCsvResponse incluye BOM y cabeceras', async () => {
		assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
		assert.equal(csvEscape('hola, "mundo"'), '"hola, ""mundo"""');
		const res = buildCsvResponse(['Col A', 'Col B'], [['=1+1', 'ok']], 'test.csv');
		assert.equal(res.headers.get('Content-Type'), 'text/csv; charset=utf-8');
		assert.equal(res.headers.get('Cache-Control'), 'no-store');
		assert.match(res.headers.get('Content-Disposition') ?? '', /filename="test\.csv"/);
		const bytes = new Uint8Array(await res.arrayBuffer());
		assert.deepEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
	});

	test('middleware aplica cabeceras de seguridad y protege /perfil y /api/profile', () => {
		const code = readSrc('src/middleware.ts');
		assert.match(code, /'\/perfil'/);
		assert.match(code, /'\/api\/profile'/);
		assert.match(code, /X-Content-Type-Options/);
		assert.match(code, /X-Frame-Options/);
		assert.match(code, /Content-Security-Policy/);
		assert.match(code, /Referrer-Policy/);
	});

	test('api/profile/password usa updateUser con current_password y cierra otras sesiones', () => {
		const code = readSrc('src/pages/api/profile/password.ts');
		assert.match(code, /current_password/);
		assert.match(code, /updateUser/);
		assert.match(code, /signOut\(\s*\{\s*scope:\s*'others'\s*\}\s*\)/);
	});

	test('sales, caja y reportes soportan sale_payments y unit_cost histórico', () => {
		assert.match(readSrc('src/pages/api/sales.ts'), /p_payments/);
		assert.match(readSrc('src/pages/api/sales.ts'), /sale_payments/);
		assert.match(readSrc('src/pages/api/cash-register.ts'), /sale_payments/);
		assert.match(readSrc('src/pages/caja.astro'), /sale_payments/);
		assert.match(readSrc('src/pages/reportes.astro'), /unit_cost/);
	});

	test('deliveries y entregas usan list_active_drivers sin createSupabaseAdminClient', () => {
		const api = readSrc('src/pages/api/deliveries.ts');
		const page = readSrc('src/pages/entregas.astro');
		assert.equal(api.includes('createSupabaseAdminClient'), false);
		assert.equal(page.includes('createSupabaseAdminClient'), false);
		assert.match(api, /rpc\('list_active_drivers'\)/);
		assert.match(page, /rpc\('list_active_drivers'\)/);
	});

	test('APIs de catálogo/inventario exponen pagination y CSVs reutilizan lib/csv', () => {
		assert.match(readSrc('src/pages/api/products.ts'), /pagination:/);
		assert.match(readSrc('src/pages/api/categories.ts'), /pagination:/);
		assert.match(readSrc('src/pages/api/inventory.ts'), /pagination:/);
		assert.match(readSrc('src/pages/api/reports-csv.ts'), /lib\/csv/);
		assert.match(readSrc('src/pages/api/products-csv.ts'), /lib\/csv/);
		assert.match(readSrc('src/pages/api/inventory-csv.ts'), /lib\/csv/);
	});
});

describe('Fase A: zona horaria, filtros en servidor, permisos, entregas y ticket unificado', () => {
	test('formatDate y formatDateTime aplican zona horaria explícita', () => {
		const iso = '2026-12-28T02:30:00Z';
		const mxDate = formatDate(iso, 'America/Mexico_City');
		const utcDate = formatDate(iso, 'UTC');
		assert.notEqual(mxDate, utcDate);
	});

	test('reportes, ventas e inventario no truncan created_at en UTC con slice(0, 10)', () => {
		for (const file of [
			'src/pages/reportes.astro',
			'src/pages/ventas.astro',
			'src/pages/inventario.astro',
		]) {
			const code = readSrc(file);
			assert.equal(code.includes('created_at.slice(0, 10)'), false, `UTC slice en ${file}`);
			assert.match(code, /getDateStringInTimeZone/);
		}
	});

	test('buildSaleTicketHtml escapa XSS e incluye desglose de pagos mixtos e IVA opcional', () => {
		const html = buildSaleTicketHtml({
			business: { business_name: '<script>x</script>Kaja+', ticket_footer: 'Gracias' },
			sale: {
				folio: 42,
				subtotal: 200,
				discount: 0,
				tax_amount: 27.59,
				total: 200,
				payment_method: 'mixto',
				amount_received: 200,
				change_amount: 0,
				created_at: '2026-12-27T18:00:00Z',
				cashier: 'Ana',
			},
			items: [{ product_name: 'Café <b>1kg</b>', quantity: 1, line_total: 200 }],
			payments: [
				{ method: 'efectivo', amount: 100, reference: null },
				{ method: 'tarjeta', amount: 100, reference: 'AUTH123' },
			],
		});
		assert.equal(html.includes('<script>'), false);
		assert.match(html, /AUTH123/);
		assert.match(html, /IVA incluido/);
		assert.match(html, /Folio #42/);
	});

	test('deliveries.ts valida cantidades por unidad y copia unit desde products', () => {
		const code = readSrc('src/pages/api/deliveries.ts');
		assert.match(code, /isValidQuantityForUnit/);
		assert.match(code, /products\(unit\)/);
	});

	test('password.ts aplica rate limit y cash-register.ts usa FK explícita', () => {
		assert.match(readSrc('src/pages/api/profile/password.ts'), /checkRateLimit/);
		assert.match(readSrc('src/pages/api/cash-register.ts'), /cash_registers_opened_by_fkey/);
		assert.match(readSrc('src/pages/productos.astro'), /canExportCsv/);
	});
});

describe('Fases B, C y D: POS avanzado, IVA, reportes, auditoría, proveedores, compras y devoluciones', () => {
	test('Fase B: sales.ts envía p_customer_id y audita cancelación; pos.astro tiene hold, % y entrega rápida', () => {
		const salesApi = readSrc('src/pages/api/sales.ts');
		assert.match(salesApi, /p_customer_id/);
		assert.match(salesApi, /logAuditEvent/);

		const pos = readSrc('src/pages/pos.astro');
		assert.match(pos, /kaja-pos-holds:/);
		assert.match(pos, /quick-cash-modal/);
		assert.match(pos, /quick-delivery-modal/);
		assert.match(pos, /pos-customer/);

		const historyApi = readSrc('src/pages/api/customers/history.ts');
		assert.match(historyApi, /from\('sales'\)/);
	});

	test('Fase C: IVA incluido en settings/productos, reportes por RPC, CSVs admin y auditoría', () => {
		assert.match(readSrc('src/lib/settings.ts'), /tax_enabled/);
		assert.match(readSrc('src/lib/settings.ts'), /default_tax_rate/);
		assert.match(readSrc('src/pages/api/admin/settings.ts'), /logAuditEvent/);
		assert.match(readSrc('src/pages/api/products.ts'), /tax_rate/);
		assert.match(readSrc('src/pages/api/products.ts'), /logAuditEvent/);
		assert.match(readSrc('src/pages/api/admin/users.ts'), /logAuditEvent/);
		assert.match(readSrc('src/pages/reportes.astro'), /get_sales_report_summary/);

		for (const file of [
			'src/pages/api/inventory-movements-csv.ts',
			'src/pages/api/cash-registers-csv.ts',
		]) {
			const code = readSrc(file);
			assert.match(code, /requireAdmin/);
			assert.match(code, /buildCsvResponse/);
			assert.doesNotMatch(code, /function\s+json\s*\(/);
		}
		assert.match(readSrc('src/pages/admin/auditoria.astro'), /audit_logs/);
	});

	test('Fase D: proveedores, compras, devoluciones parciales y protección en middleware/AppLayout', () => {
		const suppliersApi = readSrc('src/pages/api/suppliers.ts');
		assert.match(suppliersApi, /requireRole\(/);
		assert.match(suppliersApi, /PHONE_REGEX/);
		assert.doesNotMatch(suppliersApi, /function\s+json\s*\(/);

		const purchasesApi = readSrc('src/pages/api/purchases.ts');
		assert.match(purchasesApi, /rpc\('create_purchase'/);
		assert.match(purchasesApi, /logAuditEvent/);
		assert.doesNotMatch(purchasesApi, /function\s+json\s*\(/);

		const returnsApi = readSrc('src/pages/api/sales/returns.ts');
		assert.match(returnsApi, /requireAdmin/);
		assert.match(returnsApi, /rpc\('create_sale_return'/);
		assert.match(returnsApi, /logAuditEvent/);
		assert.doesNotMatch(returnsApi, /function\s+json\s*\(/);

		const middleware = readSrc('src/middleware.ts');
		assert.match(middleware, /'\/proveedores'/);
		assert.match(middleware, /'\/compras'/);
		assert.match(middleware, /'\/api\/suppliers'/);
		assert.match(middleware, /'\/api\/purchases'/);
		assert.match(middleware, /'\/api\/inventory-movements-csv'/);
		assert.match(middleware, /'\/api\/cash-registers-csv'/);

		const layout = readSrc('src/layouts/AppLayout.astro');
		assert.match(layout, /\/proveedores/);
		assert.match(layout, /\/compras/);
		assert.match(layout, /\/admin\/auditoria/);
	});

	test('Zona horaria configurable en /admin/configuracion, settings.ts y ticket.ts', () => {
		assert.equal(isValidTimeZone('America/Mazatlan'), true);
		assert.equal(isValidTimeZone('America/Mexico_City'), true);
		assert.equal(isValidTimeZone('Invalid/Timezone'), false);
		assert.equal(isValidTimeZone(''), false);

		const ticketMx = buildSaleTicketHtml({
			business: { business_name: 'Kaja+', timezone: 'America/Mexico_City' },
			sale: { folio: 1, subtotal: 100, total: 100, payment_method: 'efectivo', created_at: '2026-12-28T06:30:00Z' },
			items: [],
		});
		const ticketMz = buildSaleTicketHtml({
			business: { business_name: 'Kaja+', timezone: 'America/Mazatlan' },
			sale: { folio: 1, subtotal: 100, total: 100, payment_method: 'efectivo', created_at: '2026-12-28T06:30:00Z' },
			items: [],
		});
		assert.notEqual(ticketMx, ticketMz);

		assert.match(readSrc('src/lib/settings.ts'), /invalidateBusinessSettingsCache/);
		assert.match(readSrc('src/lib/settings.ts'), /page_size/);
		assert.match(readSrc('src/pages/api/admin/settings.ts'), /isValidTimeZone/);
		assert.match(readSrc('src/pages/api/admin/settings.ts'), /page_size/);
		assert.match(readSrc('src/pages/admin/configuracion.astro'), /s-timezone/);
		assert.match(readSrc('src/pages/admin/configuracion.astro'), /s-page-size/);
	});
});
