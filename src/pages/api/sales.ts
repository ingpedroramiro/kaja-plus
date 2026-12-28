import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../lib/audit';
import { aggregateSaleItems, isPaymentMethod } from '../../lib/catalog';
import { json, mapPgErrorStatus, requireAdmin, requireRole } from '../../lib/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requirePosAccess = (locals: App.Locals) =>
	requireRole(locals, ['admin', 'cajero'], 'Solo administrador o cajero pueden acceder a ventas.');

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requirePosAccess(locals);
	if (authErr) return authErr;

	const { data, error } = await locals.supabase
		.from('sales')
		.select(
			'id, folio, cashier_id, customer_id, subtotal, discount, tax_amount, total, payment_method, amount_received, change_amount, status, notes, created_at, customers(id, full_name), sale_items(id, product_id, product_name, unit_price, quantity, line_total), sale_payments(id, method, amount, reference)'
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
	const paymentReference =
		body?.payment_reference !== undefined && body?.payment_reference !== null
			? String(body.payment_reference).trim().slice(0, 80) || null
			: null;
	const customerId =
		body?.customer_id !== undefined && body?.customer_id !== null
			? String(body.customer_id).trim() || null
			: null;

	if (rawItems.length === 0) {
		return json({ error: 'El carrito está vacío.' }, 400);
	}
	if (customerId && !UUID_REGEX.test(customerId)) {
		return json({ error: 'El cliente seleccionado no es válido.' }, 400);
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
	if ((paymentMethod === 'tarjeta' || paymentMethod === 'transferencia') && !paymentReference) {
		return json(
			{ error: 'Ingresa la referencia o código de autorización del pago.' },
			400
		);
	}

	const VALID_SPLIT_METHODS = new Set(['efectivo', 'tarjeta', 'transferencia']);
	let payments: Array<{ method: string; amount: number; reference: string | null }> | null = null;
	if (paymentMethod === 'mixto') {
		const rawPayments = Array.isArray(body?.payments) ? body.payments : [];
		const parsed: Array<{ method: string; amount: number; reference: string | null }> = [];
		for (const p of rawPayments) {
			const method = String(p?.method ?? '').trim();
			const amount = Number(p?.amount ?? 0);
			const ref =
				p?.reference !== undefined && p?.reference !== null
					? String(p.reference).trim().slice(0, 80) || null
					: null;
			if (!VALID_SPLIT_METHODS.has(method) || !Number.isFinite(amount) || amount <= 0) {
				return json(
					{ error: 'Cada pago mixto debe tener un método válido (efectivo, tarjeta o transferencia) y un monto mayor a 0.' },
					400
				);
			}
			if ((method === 'tarjeta' || method === 'transferencia') && !ref) {
				return json(
					{ error: `Ingresa la referencia o código de autorización para el pago con ${method}.` },
					400
				);
			}
			parsed.push({ method, amount: Math.round(amount * 100) / 100, reference: ref });
		}
		if (parsed.length < 2) {
			return json({ error: 'El pago mixto requiere al menos 2 métodos de pago con monto mayor a 0.' }, 400);
		}
		payments = parsed;
	}

	const items = aggregateSaleItems(
		rawItems.map((item: { product_id?: unknown; quantity?: unknown }) => ({
			product_id: String(item?.product_id ?? '').trim(),
			quantity: Number(item?.quantity ?? 0),
		}))
	);
	if (items.length === 0) {
		return json({ error: 'Agrega al menos un producto válido con cantidad mayor a 0.' }, 400);
	}

	const { data, error } = await locals.supabase.rpc('create_sale', {
		p_items: items,
		p_payment_method: paymentMethod,
		p_discount: discount,
		p_amount_received: amountReceived,
		p_notes: notes,
		p_payments: payments,
		p_payment_reference: paymentReference,
		p_customer_id: customerId,
	});

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const safeRpcBusinessError =
			error.code === '22023' || error.code === 'P0002' || error.code === '42501';
		const msg =
			safeRpcBusinessError && error.message
				? error.message
				: status === 403
					? 'No tienes permiso para registrar esta venta.'
					: status === 404
						? 'Uno o más productos no fueron encontrados.'
						: status === 400
							? 'No se pudo completar la venta. Verifica los productos y el monto recibido.'
							: 'No se pudo registrar la venta.';
		return json({ error: msg }, status);
	}

	return json({ ok: true, result: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authErr = requireAdmin(locals);
	if (authErr) return authErr;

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
		const status = mapPgErrorStatus(error.code);
		const safeRpcBusinessError =
			error.code === '22023' || error.code === 'P0002' || error.code === '42501';
		const msg =
			safeRpcBusinessError && error.message
				? error.message
				: status === 403
					? 'No tienes permiso para cancelar esta venta.'
					: status === 404
						? 'Venta no encontrada.'
						: status === 400
							? 'No se pudo cancelar la venta. Verifica el estado y motivo.'
							: 'No se pudo cancelar la venta.';
		return json({ error: msg }, status);
	}

	await logAuditEvent(locals, {
		action: 'sale.cancel',
		entityType: 'sale',
		entityId: saleId,
		details: { folio: data?.folio, reason },
	});

	return json({ ok: true, sale: data }, 200);
};
