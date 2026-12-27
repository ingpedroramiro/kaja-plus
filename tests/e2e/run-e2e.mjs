const BASE = process.env.E2E_BASE_URL || 'http://localhost:4321';
const ADMIN_ID = process.env.E2E_ADMIN_ID || 'pedro';
const ADMIN_PASS = process.env.E2E_ADMIN_PASS || '123456';
const TEST_PASS = process.env.E2E_TEST_PASS || '123456';

const results = [];
const ts = Date.now().toString().slice(-6);

function makeClient() {
	const jar = new Map();
	function saveCookies(res) {
		const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
		for (const raw of list) {
			const [pair] = raw.split(';');
			const eq = pair.indexOf('=');
			if (eq > 0) {
				const k = pair.slice(0, eq).trim();
				const v = pair.slice(eq + 1).trim();
				if (v === '' || raw.toLowerCase().includes('max-age=0')) jar.delete(k);
				else jar.set(k, v);
			}
		}
	}
	return {
		jar,
		async req(path, opts = {}) {
			const headers = { Origin: BASE, ...(opts.headers || {}) };
			const ck = Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
			if (ck) headers.Cookie = ck;
			if (opts.json !== undefined) headers['Content-Type'] = 'application/json';
			const res = await fetch(`${BASE}${path}`, {
				method: opts.method || 'GET',
				headers,
				body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
				redirect: 'manual',
			});
			saveCookies(res);
			const text = await res.text();
			let json = null;
			try { json = JSON.parse(text); } catch {}
			return { status: res.status, headers: res.headers, text, json };
		},
	};
}

function check(name, cond, detail = '') {
	results.push({ name, ok: Boolean(cond), detail });
	console.log(`[${cond ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function ensureUser(admin, { username, email, full_name, role }) {
	const create = await admin.req('/api/admin/users', {
		method: 'POST',
		json: { username, email, full_name, role, password: TEST_PASS },
	});
	if (create.status === 201 && create.json?.user?.id) return create.json.user.id;
	if (create.status === 409) {
		const html = await admin.req('/admin/usuarios');
		const m =
			html.text.match(new RegExp(`data-id="([^"]+)"[^>]*data-username="${username}"`)) ||
			html.text.match(new RegExp(`data-id="([^"]+)"[\\s\\S]{0,250}data-username="${username}"`));
		if (m) {
			await admin.req('/api/admin/users', {
				method: 'PATCH',
				json: { id: m[1], role, is_active: true, new_password: TEST_PASS },
			});
			return m[1];
		}
	}
	throw new Error(`No se pudo asegurar ${username}: ${create.status}`);
}

async function main() {
	// 1. Cabeceras de seguridad HTTP y CSRF
	const anon = makeClient();
	const loginPage = await anon.req('/login');
	check('Headers: X-Content-Type-Options nosniff', loginPage.headers.get('x-content-type-options') === 'nosniff');
	check('Headers: X-Frame-Options DENY', loginPage.headers.get('x-frame-options') === 'DENY');
	check('Headers: Referrer-Policy same-origin', loginPage.headers.get('referrer-policy') === 'same-origin');
	check('Headers: Content-Security-Policy presente', Boolean(loginPage.headers.get('content-security-policy')));
	check('Headers: Permissions-Policy presente', Boolean(loginPage.headers.get('permissions-policy')));

	const csrfLogin = await anon.req('/api/auth/login', {
		method: 'POST',
		headers: { Origin: 'https://evil.example', Accept: 'application/json' },
		json: { identifier: ADMIN_ID, password: ADMIN_PASS },
	});
	check('CSRF login origen externo -> 403', csrfLogin.status === 403, `status=${csrfLogin.status}`);

	// 2. Rate limiting en /api/auth/login (usa identificador sintético para no bloquear pedro)
	const rlUser = `rl_probe_${ts}`;
	let got429 = false;
	for (let i = 0; i < 12; i++) {
		const r = await anon.req('/api/auth/login', {
			method: 'POST',
			headers: { Accept: 'application/json' },
			json: { identifier: rlUser, password: 'bad-password' },
		});
		if (r.status === 429) {
			got429 = true;
			check('Rate limit login -> 429 + Retry-After', Boolean(r.headers.get('retry-after')), `attempt=${i + 1} retry=${r.headers.get('retry-after')}`);
			break;
		}
	}
	if (!got429) check('Rate limit login -> 429 + Retry-After', false, 'no devolvió 429 en 12 intentos');

	// 3. Login Admin
	const admin = makeClient();
	const lAdmin = await admin.req('/api/auth/login', {
		method: 'POST',
		headers: { Accept: 'application/json' },
		json: { identifier: ADMIN_ID, password: ADMIN_PASS },
	});
	check('Admin login -> 200', lAdmin.status === 200, `status=${lAdmin.status}`);
	if (lAdmin.status !== 200) process.exit(1);

	// 4. SSR /perfil y rutas principales
	const perfilPage = await admin.req('/perfil');
	check('Admin SSR /perfil -> 200', perfilPage.status === 200, `status=${perfilPage.status}`);

	// 5. Paginación en APIs
	for (const api of ['/api/products?page=1&limit=2', '/api/categories?page=1&limit=2', '/api/inventory?page=1&limit=2']) {
		const r = await admin.req(api);
		const pag = r.json?.pagination;
		check(`Paginación ${api}`, r.status === 200 && pag && pag.page === 1 && pag.limit === 2 && typeof pag.total === 'number', JSON.stringify(pag));
	}

	// 6. Nuevos CSVs (admin ve columna Costo)
	const prodCsvAdmin = await admin.req('/api/products-csv');
	check('Admin GET /api/products-csv -> 200 con Costo', prodCsvAdmin.status === 200 && prodCsvAdmin.headers.get('content-type')?.includes('text/csv') && prodCsvAdmin.text.includes('Costo'), `status=${prodCsvAdmin.status}`);
	const invCsvAdmin = await admin.req('/api/inventory-csv?mode=low_stock');
	check('Admin GET /api/inventory-csv?mode=low_stock -> 200', invCsvAdmin.status === 200 && invCsvAdmin.headers.get('content-type')?.includes('text/csv'), `status=${invCsvAdmin.status}`);

	// 7. Asegurar usuarios de prueba
	const cajeroId = await ensureUser(admin, { username: 'test_cajero', email: 'test.cajero@kaja.local', full_name: 'Cajero de Prueba', role: 'cajero' });
	const almacenId = await ensureUser(admin, { username: 'test_almacen', email: 'test.almacen@kaja.local', full_name: 'Almacén de Prueba', role: 'almacen' });
	const repId = await ensureUser(admin, { username: 'test_repartidor', email: 'test.repartidor@kaja.local', full_name: 'Repartidor de Prueba', role: 'repartidor' });
	check('Usuarios test_* asegurados', Boolean(cajeroId && almacenId && repId));

	// 8. Flujo Almacén: producto + list_active_drivers RPC + asignación de entrega
	const almacen = makeClient();
	await almacen.req('/api/auth/login', { method: 'POST', headers: { Accept: 'application/json' }, json: { identifier: 'test_almacen', password: TEST_PASS } });
	const entAlm = await almacen.req('/entregas');
	check('Almacén SSR /entregas ve Repartidor de Prueba vía RPC', entAlm.status === 200 && entAlm.text.includes('Repartidor de Prueba'));

	const catRes = await almacen.req('/api/categories', { method: 'POST', json: { name: `E2E-MixCat-${ts}`, description: 'E2E' } });
	const catId = catRes.json?.category?.id ?? null;
	const prodRes = await almacen.req('/api/products', {
		method: 'POST',
		json: { name: `E2E-MixProd-${ts}`, sku: `MIX-${ts}`, category_id: catId, unit: 'pza', stock: 10, min_stock: 15, cost_price: 40, sale_price: 100 },
	});
	const prodId = prodRes.json?.product?.id ?? null;
	check('Almacén crea producto E2E (precio 100, costo 40)', prodRes.status === 201 && Boolean(prodId));

	// Dashboard quick restock link
	const dashRes = await almacen.req('/dashboard');
	check('Dashboard enlaza Reabastecer -> /inventario?product_id=...', dashRes.status === 200 && dashRes.text.includes('action=entrada'));

	// Entrega asignada desde almacen (usa RPC list_active_drivers, sin SUPABASE_SECRET_KEY)
	const delivRes = await almacen.req('/api/deliveries', {
		method: 'POST',
		json: { customer_name: `E2E RPC ${ts}`, address: 'Av. Prueba 42', assigned_to: repId },
	});
	check('Almacén POST entrega con repartidor vía RPC -> 201', delivRes.status === 201, `status=${delivRes.status} err=${delivRes.json?.error ?? ''}`);
	const delivId = delivRes.json?.delivery?.id ?? null;

	// 9. Flujo Cajero: CSV oculta Costo + Pago Mixto + Cuadre exacto de caja + Cambio de contraseña
	const cajero = makeClient();
	await cajero.req('/api/auth/login', { method: 'POST', headers: { Accept: 'application/json' }, json: { identifier: 'test_cajero', password: TEST_PASS } });

	const prodCsvCaj = await cajero.req('/api/products-csv');
	const firstLine = prodCsvCaj.text.split(/\r?\n/)[0] || '';
	check('Cajero GET /api/products-csv oculta columna Costo', prodCsvCaj.status === 200 && !firstLine.includes('Costo'), `header=${firstLine}`);

	// Abrir caja ($100)
	const openCash = await cajero.req('/api/cash-register', { method: 'POST', json: { action: 'open', opening_amount: 100 } });
	check('Cajero abre caja ($100) -> 201', openCash.status === 201, `status=${openCash.status}`);
	const regId = openCash.json?.register?.id ?? null;

	// Venta MIXTA ($60 efectivo + $40 tarjeta = $100)
	const mixedSale = await cajero.req('/api/sales', {
		method: 'POST',
		json: {
			items: [{ product_id: prodId, quantity: 1 }],
			payment_method: 'mixto',
			discount: 0,
			payments: [
				{ method: 'efectivo', amount: 60 },
				{ method: 'tarjeta', amount: 40 },
			],
			notes: `E2E mixto ${ts}`,
		},
	});
	check('Cajero POST venta mixta ($60 efec + $40 tarj) -> 201', mixedSale.status === 201 && mixedSale.json?.result?.payments?.length === 2, `status=${mixedSale.status} err=${mixedSale.json?.error ?? ''}`);
	const mixedSaleId = mixedSale.json?.result?.sale?.id ?? null;

	// Verificar unit_cost histórico en sale_items y que caja sume SOLO $60 (esperado = $100 + $60 = $160)
	if (regId) {
		const closeCash = await cajero.req('/api/cash-register', {
			method: 'POST',
			json: { action: 'close', cash_register_id: regId, counted_amount: 160 },
		});
		const expected = Number(closeCash.json?.register?.expected_amount);
		const diff = Number(closeCash.json?.register?.difference);
		check('Caja con venta mixta calcula esperado=160 y diff=0', closeCash.status === 200 && expected === 160 && diff === 0, `expected=${expected} diff=${diff}`);
	}

	// Verificar reportes incluye costo histórico sin error
	const repPage = await admin.req('/reportes');
	check('Admin SSR /reportes muestra Costo histórico registrado', repPage.status === 200 && repPage.text.includes('Costo histórico registrado'));

	// Cambio de contraseña en /api/profile/password (test_cajero) y reversión a TEST_PASS
	const badPwd = await cajero.req('/api/profile/password', {
		method: 'POST',
		json: { current_password: 'wrong-password', new_password: 'NewPassword123!', confirm_password: 'NewPassword123!' },
	});
	check('Profile password actual incorrecta -> 400', badPwd.status === 400, `status=${badPwd.status}`);

	const okPwd = await cajero.req('/api/profile/password', {
		method: 'POST',
		json: { current_password: TEST_PASS, new_password: 'TempPassword123!', confirm_password: 'TempPassword123!' },
	});
	check('Profile password cambio válido -> 200', okPwd.status === 200 && okPwd.json?.ok === true, `status=${okPwd.status} err=${okPwd.json?.error ?? ''}`);

	if (okPwd.status === 200) {
		// Revertir a TEST_PASS para dejar cuenta lista
		const revert = await cajero.req('/api/profile/password', {
			method: 'POST',
			json: { current_password: 'TempPassword123!', new_password: TEST_PASS, confirm_password: TEST_PASS },
		});
		check('Profile password revertido a clave inicial -> 200', revert.status === 200, `status=${revert.status}`);
	}

	// 10. Limpieza lógica
	if (mixedSaleId) {
		const cancel = await admin.req('/api/sales', { method: 'PATCH', json: { id: mixedSaleId, reason: `Limpieza E2E ${ts}` } });
		check('Admin cancela venta mixta -> 200', cancel.status === 200, `status=${cancel.status}`);
	}
	if (prodId) await admin.req('/api/products', { method: 'PATCH', json: { id: prodId, is_active: false } });
	if (catId) await admin.req('/api/categories', { method: 'PATCH', json: { id: catId, is_active: false } });
	if (delivId) await admin.req('/api/deliveries', { method: 'PATCH', json: { id: delivId, status: 'cancelado' } });

	const passed = results.filter((r) => r.ok).length;
	const failed = results.filter((r) => !r.ok).length;
	console.log(`\n=== RESUMEN E2E COMPLETO: ${passed}/${results.length} PASS, ${failed} FAIL ===`);
	if (failed > 0) process.exit(1);
}

main().catch((err) => {
	console.error('Error fatal E2E:', err);
	process.exit(1);
});
