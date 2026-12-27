import type { APIRoute } from 'astro';
import { canManageCatalog, canViewInventory } from '../../lib/auth';
import { isManualMovementType } from '../../lib/catalog';

function json(body: Record<string, unknown>, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

function requireInventoryRead(locals: App.Locals) {
	if (!locals.user) {
		return json({ error: 'No autenticado.' }, 401);
	}
	if (!canViewInventory(locals.profile?.role)) {
		return json({ error: 'No tienes acceso al módulo de inventario.' }, 403);
	}
	return null;
}

function requireInventoryWrite(locals: App.Locals) {
	const readErr = requireInventoryRead(locals);
	if (readErr) return readErr;
	if (!canManageCatalog(locals.profile?.role)) {
		return json(
			{ error: 'Solo administrador o almacén pueden registrar movimientos de stock.' },
			403
		);
	}
	return null;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authErr = requireInventoryRead(locals);
	if (authErr) return authErr;

	const productId = url.searchParams.get('product_id')?.trim();
	const type = url.searchParams.get('type')?.trim();
	const from = url.searchParams.get('from')?.trim();
	const to = url.searchParams.get('to')?.trim();

	let query = locals.supabase
		.from('stock_movements')
		.select(
			'id, product_id, type, quantity, stock_before, stock_after, reason, reference_id, created_by, created_at, products(id, name, unit, sku), profiles(id, full_name, username, email)'
		)
		.order('created_at', { ascending: false })
		.limit(200);

	if (productId) {
		query = query.eq('product_id', productId);
	}
	if (type) {
		query = query.eq('type', type);
	}
	if (from) {
		query = query.gte('created_at', `${from}T00:00:00`);
	}
	if (to) {
		query = query.lte('created_at', `${to}T23:59:59.999`);
	}

	const { data, error } = await query;

	if (error) {
		return json({ error: 'No se pudo cargar el historial de movimientos.' }, 500);
	}

	return json({ ok: true, movements: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const permErr = requireInventoryWrite(locals);
	if (permErr) return permErr;

	const body = await request.json().catch(() => null);
	const productId = String(body?.product_id ?? '').trim();
	const type = String(body?.type ?? '').trim();
	const rawQty = body?.quantity;
	const quantity =
		rawQty === undefined || rawQty === null || String(rawQty).trim() === ''
			? NaN
			: Number(rawQty);
	const reason = String(body?.reason ?? '').trim();

	if (!productId) {
		return json({ error: 'Selecciona un producto.' }, 400);
	}
	if (!isManualMovementType(type)) {
		return json(
			{ error: 'Tipo de movimiento inválido. Usa entrada, salida, ajuste o merma.' },
			400
		);
	}
	if (!Number.isFinite(quantity)) {
		return json({ error: 'Ingresa una cantidad numérica válida.' }, 400);
	}
	if (type !== 'ajuste' && quantity <= 0) {
		return json({ error: 'La cantidad debe ser mayor a 0.' }, 400);
	}
	if (!reason) {
		return json({ error: 'El motivo del movimiento es obligatorio.' }, 400);
	}
	if (reason.length > 300) {
		return json({ error: 'El motivo no debe exceder 300 caracteres.' }, 400);
	}

	const { data, error } = await locals.supabase.rpc('register_stock_movement', {
		p_product_id: productId,
		p_type: type,
		p_quantity: quantity,
		p_reason: reason,
	});

	if (error) {
		const msg = error.message || 'No se pudo registrar el movimiento.';
		if (error.code === '42501') {
			return json({ error: msg }, 403);
		}
		if (error.code === 'P0002') {
			return json({ error: msg }, 404);
		}
		if (error.code === '22023') {
			return json({ error: msg }, 400);
		}
		return json({ error: 'No se pudo registrar el movimiento de stock.' }, 500);
	}

	return json({ ok: true, movement: data }, 201);
};
