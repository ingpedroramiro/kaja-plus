import type { APIRoute } from 'astro';
import { json, mapPgErrorStatus, requireRole } from '../../../lib/http';

const ALLOWED_METHODS = new Set(['efectivo', 'tarjeta', 'transferencia']);

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireRole(
		locals,
		['admin', 'cajero'],
		'Solo administrador o cajero pueden registrar ventas desde entregas.'
	);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const deliveryId = String(body?.delivery_id ?? '').trim();
	const paymentMethod = String(body?.payment_method ?? 'efectivo').trim();
	const discount = Number(body?.discount ?? 0);
	const paymentReference =
		body?.payment_reference !== undefined && body?.payment_reference !== null
			? String(body.payment_reference).trim().slice(0, 80) || null
			: null;
	const rawAmountReceived = body?.amount_received;
	const amountReceived =
		rawAmountReceived === undefined ||
		rawAmountReceived === null ||
		String(rawAmountReceived).trim() === ''
			? null
			: Number(rawAmountReceived);

	if (!deliveryId) {
		return json({ error: 'Falta el ID de la entrega.' }, 400);
	}
	if (!ALLOWED_METHODS.has(paymentMethod)) {
		return json({ error: 'Método de pago inválido.' }, 400);
	}
	if (!Number.isFinite(discount) || discount < 0) {
		return json({ error: 'El descuento debe ser mayor o igual a 0.' }, 400);
	}
	if (
		paymentMethod === 'efectivo' &&
		(amountReceived === null || !Number.isFinite(amountReceived) || amountReceived < 0)
	) {
		return json({ error: 'Ingresa el monto recibido en efectivo.' }, 400);
	}
	if ((paymentMethod === 'tarjeta' || paymentMethod === 'transferencia') && !paymentReference) {
		return json(
			{ error: 'Ingresa la referencia o código de autorización del pago.' },
			400
		);
	}

	const { data, error } = await locals.supabase.rpc('convert_delivery_to_sale', {
		p_delivery_id: deliveryId,
		p_payment_method: paymentMethod,
		p_discount: Math.round(discount * 100) / 100,
		p_amount_received: paymentMethod === 'efectivo' ? amountReceived : null,
		p_payment_reference: paymentReference,
	});

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const safeRpcError =
			error.code === '22023' ||
			error.code === 'P0002' ||
			error.code === '42501' ||
			error.code === '23505';
		return json(
			{
				error:
					safeRpcError && error.message
						? error.message
						: 'No se pudo registrar la venta para esta entrega.',
			},
			status
		);
	}

	const payload = data as {
		delivery_id?: string;
		sale?: { id?: string; folio?: number; total?: number };
		skipped_free_items?: number;
	};

	return json(
		{
			ok: true,
			delivery_id: payload?.delivery_id ?? deliveryId,
			sale: payload?.sale ?? null,
			skipped_free_items: Number(payload?.skipped_free_items ?? 0),
		},
		201
	);
};
