import type { APIRoute } from 'astro';
import { isManualMovementType, isValidQuantityForUnit } from '../../lib/catalog';
import { getDateRangeBoundsIso } from '../../lib/format';
import { isValidDateParam, json, mapPgErrorStatus, requireRole } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

const requireInventoryRead = (locals: App.Locals) =>
	requireRole(locals, ['admin', 'almacen', 'cajero'], 'No tienes acceso al módulo de inventario.');

const requireInventoryWrite = (locals: App.Locals) =>
	requireRole(
		locals,
		['admin', 'almacen'],
		'Solo administrador o almacén pueden registrar movimientos de stock.'
	);

export const GET: APIRoute = async ({ url, locals }) => {
	const authErr = requireInventoryRead(locals);
	if (authErr) return authErr;

	const productId = url.searchParams.get('product_id')?.trim();
	const type = url.searchParams.get('type')?.trim();
	const from = url.searchParams.get('from')?.trim();
	const to = url.searchParams.get('to')?.trim();

	const rawPage = Number(url.searchParams.get('page') ?? 1);
	const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
	const rawLimitParam = url.searchParams.get('limit');
	const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
	const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(Math.floor(parsedLimit), 500) : 200;
	const fromIdx = (page - 1) * limit;
	const toIdx = fromIdx + limit - 1;

	let query = locals.supabase
		.from('stock_movements')
		.select(
			'id, product_id, type, quantity, stock_before, stock_after, reason, reference_id, created_by, created_at, products(id, name, unit, sku), profiles(id, full_name, username, email)',
			{ count: 'exact' }
		)
		.order('created_at', { ascending: false })
		.range(fromIdx, toIdx);

	if (productId) {
		query = query.eq('product_id', productId);
	}
	if (type) {
		query = query.eq('type', type);
	}
	if (from && !isValidDateParam(from)) {
		return json({ error: 'La fecha de inicio no es válida. Usa el formato AAAA-MM-DD.' }, 400);
	}
	if (to && !isValidDateParam(to)) {
		return json({ error: 'La fecha de fin no es válida. Usa el formato AAAA-MM-DD.' }, 400);
	}
	if (from && to && from > to) {
		return json({ error: 'La fecha de inicio no puede ser posterior a la fecha de fin.' }, 400);
	}

	if (from || to) {
		const { timezone } = await getBusinessSettings(locals.supabase);
		if (from) {
			query = query.gte('created_at', getDateRangeBoundsIso(from, timezone).startIso);
		}
		if (to) {
			query = query.lte('created_at', getDateRangeBoundsIso(to, timezone).endIso);
		}
	}

	const { data, error, count } = await query;

	if (error) {
		return json({ error: 'No se pudo cargar el historial de movimientos.' }, 500);
	}

	const rows = data ?? [];
	const total = count ?? rows.length;
	const totalPages = Math.max(1, Math.ceil(total / limit));

	return json({ ok: true, movements: rows, pagination: { page, limit, total, totalPages } }, 200);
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

	const { data: product, error: prodErr } = await locals.supabase
		.from('products')
		.select('unit')
		.eq('id', productId)
		.maybeSingle();

	if (prodErr) {
		return json({ error: 'No se pudo verificar el producto.' }, 500);
	}
	if (!product) {
		return json({ error: 'Producto no encontrado.' }, 404);
	}
	if (!isValidQuantityForUnit(quantity, product.unit)) {
		return json({ error: `La unidad "${product.unit}" solo admite cantidades enteras.` }, 400);
	}

	const { data, error } = await locals.supabase.rpc('register_stock_movement', {
		p_product_id: productId,
		p_type: type,
		p_quantity: quantity,
		p_reason: reason,
	});

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const safeRpcBusinessError =
			error.code === '22023' || error.code === 'P0002' || error.code === '42501';
		const msg =
			safeRpcBusinessError && error.message
				? error.message
				: status === 403
					? 'No tienes permiso para registrar este movimiento.'
					: status === 404
						? 'Producto no encontrado.'
						: status === 400
							? 'No se pudo registrar el movimiento. Verifica los datos ingresados.'
							: 'No se pudo registrar el movimiento de stock.';
		return json({ error: msg }, status);
	}

	return json({ ok: true, movement: data }, 201);
};
