import type { APIRoute } from 'astro';
import { json, requireAuth, requireRole } from '../../lib/http';

const ALLOWED_STATUSES = new Set(['pendiente', 'en_camino', 'entregado', 'cancelado']);
const STATUS_LABELS: Record<string, string> = {
	pendiente: 'Pendiente',
	en_camino: 'En camino',
	entregado: 'Entregado',
	cancelado: 'Cancelado',
};
const formatStatus = (value: string) => STATUS_LABELS[value] ?? value;
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
	pendiente: ['en_camino', 'cancelado'],
	en_camino: ['entregado', 'cancelado'],
	entregado: [],
	cancelado: [],
};
const COLUMNS =
	'id, sale_id, customer_name, customer_phone, address, notes, assigned_to, status, delivered_at, created_at, updated_at, driver:assigned_to(id, full_name, username, email), sales(id, folio, total)';

async function validateActiveDriver(
	supabase: App.Locals['supabase'],
	driverId: string
): Promise<boolean> {
	const { data: drivers, error } = await supabase.rpc('list_active_drivers');
	return !error && Array.isArray(drivers) && drivers.some((d) => d.id === driverId);
}

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requireAuth(locals);
	if (authErr) return authErr;

	let query = locals.supabase
		.from('deliveries')
		.select(COLUMNS)
		.order('created_at', { ascending: false })
		.limit(100);

	if (locals.profile?.role === 'repartidor') {
		query = query.eq('assigned_to', locals.user!.id);
	}

	const { data, error } = await query;

	if (error) {
		return json({ error: 'No se pudieron cargar las entregas.' }, 500);
	}

	return json({ ok: true, deliveries: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireRole(
		locals,
		['admin', 'cajero', 'almacen'],
		'No tienes permiso para crear entregas.'
	);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const customerName = String(body?.customer_name ?? '').trim();
	const customerPhone = body?.customer_phone ? String(body.customer_phone).trim().slice(0, 40) : null;
	const address = String(body?.address ?? '').trim();
	const notes = body?.notes ? String(body.notes).trim().slice(0, 400) : null;
	const saleId = body?.sale_id ? String(body.sale_id).trim() : null;
	const assignedTo = body?.assigned_to ? String(body.assigned_to).trim() : null;

	if (!customerName) return json({ error: 'El nombre del cliente es obligatorio.' }, 400);
	if (!address) return json({ error: 'La dirección de entrega es obligatoria.' }, 400);

	if (assignedTo) {
		const isValidDriver = await validateActiveDriver(locals.supabase, assignedTo);
		if (!isValidDriver) {
			return json({ error: 'El repartidor seleccionado no es válido o no está activo.' }, 400);
		}
	}

	if (saleId) {
		const { data: sale } = await locals.supabase
			.from('sales')
			.select('id, status')
			.eq('id', saleId)
			.maybeSingle();

		if (!sale || sale.status !== 'completada') {
			return json({ error: 'La venta vinculada no existe o no está completada.' }, 400);
		}
	}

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
	const authErr = requireAuth(locals);
	if (authErr) return authErr;

	const role = locals.profile?.role;
	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();
	if (!id) return json({ error: 'Falta el ID de la entrega.' }, 400);

	const status = body?.status !== undefined ? String(body.status).trim() : undefined;
	if (status !== undefined && !ALLOWED_STATUSES.has(status)) {
		return json({ error: 'Estado inválido.' }, 400);
	}

	const { data: current, error: currentErr } = await locals.supabase
		.from('deliveries')
		.select('id, status, assigned_to')
		.eq('id', id)
		.maybeSingle();

	if (currentErr) {
		return json({ error: 'No se pudo consultar la entrega.' }, 500);
	}
	if (!current) {
		return json({ error: 'Entrega no encontrada o sin acceso.' }, 404);
	}

	const updates: Record<string, unknown> = {};

	if (role === 'repartidor') {
		if (current.assigned_to !== locals.user!.id) {
			return json({ error: 'No tienes permiso para actualizar esta entrega.' }, 403);
		}
		if (status !== 'en_camino' && status !== 'entregado') {
			return json({ error: 'Solo puedes cambiar el estado a En camino o Entregado.' }, 403);
		}
		if (status !== current.status && !ALLOWED_TRANSITIONS[current.status]?.includes(status)) {
			return json(
				{
					error: `No se puede cambiar una entrega de "${formatStatus(current.status)}" a "${formatStatus(status)}".`,
				},
				400
			);
		}
		updates.status = status;
		if (status === 'entregado' && current.status !== 'entregado') {
			updates.delivered_at = new Date().toISOString();
		}
	} else if (role === 'admin' || role === 'almacen') {
		if (status !== undefined) {
			if (status !== current.status && !ALLOWED_TRANSITIONS[current.status]?.includes(status)) {
				return json(
					{
						error: `Transición de estado inválida: "${formatStatus(current.status)}" → "${formatStatus(status)}".`,
					},
					400
				);
			}
			updates.status = status;
			if (status === 'entregado' && current.status !== 'entregado') {
				updates.delivered_at = new Date().toISOString();
			} else if (status !== 'entregado' && current.status === 'entregado') {
				updates.delivered_at = null;
			}
		}
		if (body?.assigned_to !== undefined) {
			const nextAssignedTo = body.assigned_to ? String(body.assigned_to).trim() : null;
			if (nextAssignedTo) {
				const isValidDriver = await validateActiveDriver(locals.supabase, nextAssignedTo);
				if (!isValidDriver) {
					return json({ error: 'El repartidor seleccionado no es válido o no está activo.' }, 400);
				}
			}
			updates.assigned_to = nextAssignedTo;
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

	let updateQuery = locals.supabase.from('deliveries').update(updates).eq('id', id);
	if (role === 'repartidor') {
		updateQuery = updateQuery.eq('assigned_to', locals.user!.id);
	}

	const { data, error } = await updateQuery.select(COLUMNS).maybeSingle();

	if (error) {
		if (error.code === '42501') return json({ error: 'Sin permisos para modificar esta entrega.' }, 403);
		return json({ error: 'No se pudo actualizar la entrega.' }, 500);
	}
	if (!data) {
		return json({ error: 'Entrega no encontrada o sin acceso.' }, 404);
	}

	return json({ ok: true, delivery: data }, 200);
};
