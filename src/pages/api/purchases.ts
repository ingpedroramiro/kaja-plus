import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../lib/audit';
import { json, mapPgErrorStatus, requireRole } from '../../lib/http';

const requirePurchasesAccess = (locals: App.Locals) =>
	requireRole(
		locals,
		['admin', 'almacen'],
		'Solo administrador o almacén pueden gestionar compras y recepciones.'
	);

const normalizeOptionalText = (value: unknown, maxLen: number): string | null => {
	if (value === undefined || value === null) return null;
	const trimmed = String(value).trim();
	if (!trimmed) return null;
	return trimmed.slice(0, maxLen);
};

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requirePurchasesAccess(locals);
	if (authErr) return authErr;

	const { data, error } = await locals.supabase
		.from('purchases')
		.select(
			'id, folio, supplier_id, supplier_name, invoice_ref, total, notes, status, created_by, created_at, profiles:created_by(full_name, username, email), purchase_items(id, product_id, product_name, unit, quantity, unit_cost, line_total)'
		)
		.order('created_at', { ascending: false })
		.limit(50);

	if (error) {
		return json({ error: 'No se pudieron cargar las compras recientes.' }, mapPgErrorStatus(error.code));
	}

	return json({ ok: true, purchases: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requirePurchasesAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const rawItems = Array.isArray(body?.items) ? body.items : [];
	const supplierId = normalizeOptionalText(body?.supplier_id, 60);
	const supplierName = normalizeOptionalText(body?.supplier_name, 120);
	const invoiceRef = normalizeOptionalText(body?.invoice_ref, 80);
	const notes = normalizeOptionalText(body?.notes, 500);
	const updateCost = body?.update_cost === undefined ? true : Boolean(body.update_cost);

	if (rawItems.length === 0) {
		return json({ error: 'Agrega al menos un producto a la compra.' }, 400);
	}

	const items: Array<{ product_id: string; quantity: number; unit_cost: number }> = [];
	for (const item of rawItems) {
		const productId = String(item?.product_id ?? '').trim();
		const quantity = Number(item?.quantity ?? 0);
		const unitCost = Number(item?.unit_cost ?? -1);

		if (!productId) {
			return json({ error: 'Cada partida debe tener un producto válido.' }, 400);
		}
		if (!Number.isFinite(quantity) || quantity <= 0) {
			return json({ error: 'Cada partida debe tener una cantidad mayor a 0.' }, 400);
		}
		if (!Number.isFinite(unitCost) || unitCost < 0) {
			return json({ error: 'El costo unitario debe ser mayor o igual a 0.' }, 400);
		}

		items.push({
			product_id: productId,
			quantity: Math.round(quantity * 1000) / 1000,
			unit_cost: Math.round(unitCost * 100) / 100,
		});
	}

	const { data, error } = await locals.supabase.rpc('create_purchase', {
		p_supplier_id: supplierId,
		p_supplier_name: supplierName,
		p_invoice_ref: invoiceRef,
		p_notes: notes,
		p_update_cost: updateCost,
		p_items: items,
	});

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const safeRpcBusinessError =
			error.code === '22023' || error.code === 'P0002' || error.code === '42501';
		const msg =
			safeRpcBusinessError && error.message
				? error.message
				: status === 403
					? 'No tienes permiso para registrar compras.'
					: status === 404
						? 'Uno o más productos o el proveedor no fueron encontrados.'
						: status === 400
							? 'No se pudo registrar la compra. Verifica los datos ingresados.'
							: 'No se pudo registrar la compra.';
		return json({ error: msg }, status);
	}

	const result = data as {
		purchase?: { id?: string; folio?: number; supplier_name?: string | null; total?: number };
	} | null;

	await logAuditEvent(locals, {
		action: 'purchase.create',
		entityType: 'purchase',
		entityId: result?.purchase?.id ?? null,
		details: {
			folio: result?.purchase?.folio ?? null,
			supplier_name: result?.purchase?.supplier_name ?? supplierName,
			total: result?.purchase?.total ?? null,
		},
	});

	return json({ ok: true, result: data }, 201);
};
