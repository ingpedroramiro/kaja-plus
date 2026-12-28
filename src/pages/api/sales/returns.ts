import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../lib/audit';
import { json, mapPgErrorStatus, requireAdmin } from '../../../lib/http';

const VALID_REFUND_METHODS = new Set(['efectivo', 'tarjeta', 'transferencia']);

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireAdmin(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const saleId = String(body?.sale_id ?? '').trim();
	const refundMethod = String(body?.refund_method ?? '').trim();
	const reason = String(body?.reason ?? '').trim();
	const rawItems = Array.isArray(body?.items) ? body.items : [];

	if (!saleId) {
		return json({ error: 'Falta el ID de la venta.' }, 400);
	}
	if (!VALID_REFUND_METHODS.has(refundMethod)) {
		return json(
			{ error: 'Método de reembolso inválido. Usa efectivo, tarjeta o transferencia.' },
			400
		);
	}
	if (!reason) {
		return json({ error: 'El motivo de la devolución es obligatorio.' }, 400);
	}
	if (reason.length > 300) {
		return json({ error: 'El motivo no debe exceder 300 caracteres.' }, 400);
	}
	if (rawItems.length === 0) {
		return json({ error: 'Selecciona al menos un producto a devolver.' }, 400);
	}

	const itemsMap = new Map<string, number>();
	for (const item of rawItems) {
		const saleItemId = String(item?.sale_item_id ?? '').trim();
		const quantity = Number(item?.quantity ?? 0);
		if (!saleItemId || !Number.isFinite(quantity) || quantity <= 0) {
			return json(
				{ error: 'Cada partida a devolver debe tener un identificador válido y cantidad mayor a 0.' },
				400
			);
		}
		const prev = itemsMap.get(saleItemId) ?? 0;
		itemsMap.set(saleItemId, Math.round((prev + quantity) * 1000) / 1000);
	}

	const items = Array.from(itemsMap.entries()).map(([sale_item_id, quantity]) => ({
		sale_item_id,
		quantity,
	}));

	const { data, error } = await locals.supabase.rpc('create_sale_return', {
		p_sale_id: saleId,
		p_items: items,
		p_refund_method: refundMethod,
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
					? 'No tienes permiso para registrar devoluciones.'
					: status === 404
						? 'Venta o partida no encontrada.'
						: status === 400
							? 'No se pudo procesar la devolución. Verifica las cantidades pendientes.'
							: 'No se pudo registrar la devolución.';
		return json({ error: msg }, status);
	}

	const result = data as {
		return?: { id?: string; total_refund?: number };
	} | null;

	await logAuditEvent(locals, {
		action: 'sale.return',
		entityType: 'sale_return',
		entityId: result?.return?.id ?? null,
		details: {
			sale_id: saleId,
			total_refund: result?.return?.total_refund ?? null,
			refund_method: refundMethod,
			reason,
		},
	});

	return json({ ok: true, result: data }, 201);
};
