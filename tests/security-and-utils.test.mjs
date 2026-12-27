import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
	escapeHtml,
	isValidDateParam,
	mapPgErrorStatus,
	requireAdmin,
	requireAuth,
	requireRole,
	safeJsonForScript,
	sanitizeFilenamePart,
	sanitizePhoneHref,
} from '../src/lib/http.ts';
import {
	formatDate,
	formatDateTime,
	getInitials,
	getRoleBadgeClass,
} from '../src/lib/format.ts';
import {
	getCachedProfile,
	invalidateProfileCache,
	setCachedProfile,
} from '../src/lib/profile-cache.ts';

const ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

describe('Seguridad XSS y sanitización (src/lib/http.ts)', () => {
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

	test('deliveries.ts valida transiciones y aísla por assigned_to', () => {
		const code = readSrc('src/pages/api/deliveries.ts');
		assert.match(code, /ALLOWED_TRANSITIONS/);
		assert.match(code, /\.eq\('assigned_to',\s*locals\.user!\.id\)/);
	});

	test('cash-register.ts valida titularidad y cierre atómico por status abierta', () => {
		const code = readSrc('src/pages/api/cash-register.ts');
		assert.match(code, /opened_by\s*!==\s*locals\.user!\.id/);
		assert.match(code, /\.eq\('status',\s*'abierta'\)\s*\.select\('\*'\)\s*\.maybeSingle\(\)/);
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
			'src/pages/api/deliveries.ts',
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
