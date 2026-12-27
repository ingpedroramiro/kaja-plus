import type { APIRoute } from 'astro';

const ALLOWED_STATUSES = new Set(['pendiente', 'en_camino', 'entregado', 'cancelado']);
const COLUMNS =
	'id, sale_id, customer_name, customer_phone, address, notes, assigned_to, status, delivered_at, created_at, updated_at, driver:assigned_to(id, full_name, username, email), sales(id, folio, total)';

function json(body: Record<string, unknown>, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

export const GET: APIRoute = async ({ locals }) => {
	if (!locals.user) return json({ error: 'No autenticado.' }, 401);

	const { data, error } = await locals.supabase
		.from('deliveries')
		.select(COLUMNS)
		.order('created_at', { ascending: false })
		.limit(100);

	if (error) {
		return json({ error: 'No se pudieron cargar las entregas.' }, 500);
	}

	return json({ ok: true, deliveries: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	if (!locals.user) return json({ error: 'No autenticado.' }, 401);

	const role = locals.profile?.role;
	if (role !== 'admin' && role !== 'cajero' && role !== 'almacen') {
		return json({ error: 'No tienes permiso para crear entregas.' }, 403);
	}

	const body = await request.json().catch(() => null);
	const customerName = String(body?.customer_name ?? '').trim();
	const customerPhone = body?.customer_phone ? String(body.customer_phone).trim().slice(0, 40) : null;
	const address = String(body?.address ?? '').trim();
	const notes = body?.notes ? String(body.notes).trim().slice(0, 400) : null;
	const saleId = body?.sale_id ? String(body.sale_id).trim() : null;
	const assignedTo = body?.assigned_to ? String(body.assigned_to).trim() : null;

	if (!customerName) return json({ error: 'El nombre del cliente es obligatorio.' }, 400);
	if (!address) return json({ error: 'La dirección de entrega es obligatoria.' }, 400);

	const { data, error } = await locals.supabase
		.from('deliveries')
		.insert({
			sale_id: saleId || null,
			customer_name: customerName.slice(0, 120),
			customer_phone: customerPhone,
			address: address.slice(0, 300),
			notes,
			assigned_to: assignedTo || null,
			status: 'pendiente',
		})
		.select(COLUMNS)
		.single();

	if (error) {
		if (error.code === '42501') return json({ error: 'Sin permisos para crear entregas.' }, 403);
		if (error.code === '23503') return json({ error: 'Venta o repartidor inválido.' }, 400);
		return json({ error: 'No se pudo crear la entrega.' }, 500);
	}

	return json({ ok: true, delivery: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	if (!locals.user) return json({ error: 'No autenticado.' }, 401);

	const role = locals.profile?.role;
	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();
	if (!id) return json({ error: 'Falta el ID de la entrega.' }, 400);

	const status = body?.status !== undefined ? String(body.status).trim() : undefined;
	if (status !== undefined && !ALLOWED_STATUSES.has(status)) {
		return json({ error: 'Estado inválido.' }, 400);
	}

	const updates: Record<string, unknown> = {};

	if (role === 'repartidor') {
		if (status !== 'en_camino' && status !== 'entregado') {
			return json({ error: 'Solo puedes cambiar el estado a En camino o Entregado.' }, 403);
		}
		updates.status = status;
		if (status === 'entregado') updates.delivered_at = new Date().toISOString();
	} else if (role === 'admin' || role === 'almacen') {
		if (status !== undefined) {
			updates.status = status;
			updates.delivered_at = status === 'entregado' ? new Date().toISOString() : null;
		}
		if (body?.assigned_to !== undefined) {
			updates.assigned_to = body.assigned_to ? String(body.assigned_to).trim() : null;
		}
		if (body?.notes !== undefined) {
			updates.notes = body.notes ? String(body.notes).trim().slice(0, 400) : null;
		}
	} else {
		return json({ error: 'No tienes permiso para actualizar entregas.' }, 403);
	}

	if (Object.keys(updates).length === 0) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('deliveries')
		.update(updates)
		.eq('id', id)
		.select(COLUMNS)
		.maybeSingle();

	if (error) {
		if (error.code === '42501') return json({ error: 'Sin permisos para modificar esta entrega.' }, 403);
		return json({ error: 'No se pudo actualizar la entrega.' }, 500);
	}
	if (!data) {
		return json({ error: 'Entrega no encontrada o sin acceso.' }, 404);
	}

	return json({ ok: true, delivery: data }, 200);
};
