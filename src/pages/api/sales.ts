import type { APIRoute } from 'astro';
import { canUsePos } from '../../lib/auth';
import { isPaymentMethod } from '../../lib/catalog';

function json(body: Record<string, unknown>, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

function requirePosAccess(locals: App.Locals) {
	if (!locals.user) {
		return json({ error: 'No autenticado.' }, 401);
	}
	if (!canUsePos(locals.profile?.role)) {
		return json({ error: 'Solo administrador o cajero pueden acceder a ventas.' }, 403);
	}
	return null;
}

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requirePosAccess(locals);
	if (authErr) return authErr;

	const { data, error } = await locals.supabase
		.from('sales')
		.select(
			'id, folio, cashier_id, subtotal, discount, total, payment_method, amount_received, change_amount, status, notes, created_at, sale_items(id, product_id, product_name, unit_price, quantity, line_total)'
		)
		.order('created_at', { ascending: false })
		.limit(50);

	if (error) {
		return json({ error: 'No se pudieron cargar las ventas recientes.' }, 500);
	}

	return json({ ok: true, sales: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requirePosAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const rawItems = Array.isArray(body?.items) ? body.items : [];
	const paymentMethod = String(body?.payment_method ?? 'efectivo').trim();
	const discount = Number(body?.discount ?? 0);
	const rawAmountReceived = body?.amount_received;
	const amountReceived =
		rawAmountReceived === undefined ||
		rawAmountReceived === null ||
		String(rawAmountReceived).trim() === ''
			? null
			: Number(rawAmountReceived);
	const notes =
		body?.notes !== undefined && body?.notes !== null ? String(body.notes).trim().slice(0, 300) : null;

	if (rawItems.length === 0) {
		return json({ error: 'El carrito está vacío.' }, 400);
	}
	if (!isPaymentMethod(paymentMethod)) {
		return json({ error: 'Método de pago inválido.' }, 400);
	}
	if (!Number.isFinite(discount) || discount < 0) {
		return json({ error: 'El descuento debe ser mayor o igual a 0.' }, 400);
	}
	if (paymentMethod === 'efectivo' && (amountReceived === null || !Number.isFinite(amountReceived))) {
		return json({ error: 'Ingresa el monto recibido en efectivo.' }, 400);
	}

	const items = rawItems.map((item: { product_id?: unknown; quantity?: unknown }) => ({
		product_id: String(item?.product_id ?? '').trim(),
		quantity: Number(item?.quantity ?? 0),
	}));

	const { data, error } = await locals.supabase.rpc('create_sale', {
		p_items: items,
		p_payment_method: paymentMethod,
		p_discount: discount,
		p_amount_received: amountReceived,
		p_notes: notes,
	});

	if (error) {
		const msg = error.message || 'No se pudo completar la venta.';
		if (error.code === '42501') return json({ error: msg }, 403);
		if (error.code === 'P0002') return json({ error: msg }, 404);
		if (error.code === '22023') return json({ error: msg }, 400);
		return json({ error: 'No se pudo registrar la venta.' }, 500);
	}

	return json({ ok: true, result: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autenticado.' }, 401);
	}
	if (locals.profile?.role !== 'admin') {
		return json({ error: 'Solo un administrador puede cancelar ventas.' }, 403);
	}

	const body = await request.json().catch(() => null);
	const saleId = String(body?.id ?? '').trim();
	const reason = String(body?.reason ?? '').trim();

	if (!saleId) {
		return json({ error: 'Falta el ID de la venta.' }, 400);
	}
	if (!reason) {
		return json({ error: 'El motivo de cancelación es obligatorio.' }, 400);
	}
	if (reason.length > 300) {
		return json({ error: 'El motivo no debe exceder 300 caracteres.' }, 400);
	}

	const { data, error } = await locals.supabase.rpc('cancel_sale', {
		p_sale_id: saleId,
		p_reason: reason,
	});

	if (error) {
		const msg = error.message || 'No se pudo cancelar la venta.';
		if (error.code === '42501') return json({ error: msg }, 403);
		if (error.code === 'P0002') return json({ error: msg }, 404);
		if (error.code === '22023') return json({ error: msg }, 400);
		return json({ error: 'No se pudo cancelar la venta.' }, 500);
	}

	return json({ ok: true, sale: data }, 200);
};
