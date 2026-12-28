import type { APIRoute } from 'astro';
import { json, mapPgErrorStatus, PHONE_REGEX, requireRole } from '../../lib/http';

const requireCustomerAccess = (locals: App.Locals) =>
	requireRole(
		locals,
		['admin', 'cajero', 'almacen'],
		'No tienes permiso para gestionar clientes.'
	);

const COLUMNS = 'id, full_name, phone, address, notes, is_active, created_by, created_at, updated_at';

export const GET: APIRoute = async ({ url, locals }) => {
	const authErr = requireCustomerAccess(locals);
	if (authErr) return authErr;

	const onlyActive = url.searchParams.get('active') === 'true';

	let query = locals.supabase
		.from('customers')
		.select(COLUMNS)
		.order('full_name', { ascending: true })
		.limit(500);

	if (onlyActive) {
		query = query.eq('is_active', true);
	}

	const { data, error } = await query;

	if (error) {
		return json(
			{ error: 'No se pudieron cargar los clientes.' },
			mapPgErrorStatus(error.code)
		);
	}

	return json({ ok: true, customers: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireCustomerAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const fullName = String(body?.full_name ?? '').trim();
	const phone = body?.phone ? String(body.phone).trim().slice(0, 40) : null;
	const address = body?.address ? String(body.address).trim().slice(0, 300) : null;
	const notes = body?.notes ? String(body.notes).trim().slice(0, 400) : null;

	if (!fullName) {
		return json({ error: 'El nombre del cliente es obligatorio.' }, 400);
	}
	if (phone && !PHONE_REGEX.test(phone)) {
		return json({ error: 'El formato del teléfono no es válido.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('customers')
		.insert({
			full_name: fullName.slice(0, 120),
			phone,
			address,
			notes,
			is_active: true,
			created_by: locals.user!.id,
		})
		.select(COLUMNS)
		.single();

	if (error) {
		const status = mapPgErrorStatus(error.code);
		return json(
			{
				error:
					status === 403
						? 'No tienes permiso para registrar clientes.'
						: 'No se pudo registrar el cliente.',
			},
			status
		);
	}

	return json({ ok: true, customer: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authErr = requireCustomerAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();
	if (!id) {
		return json({ error: 'Falta el ID del cliente.' }, 400);
	}

	const updates: Record<string, unknown> = {
		updated_at: new Date().toISOString(),
	};

	if (body?.full_name !== undefined) {
		const fullName = String(body.full_name ?? '').trim();
		if (!fullName) {
			return json({ error: 'El nombre del cliente no puede quedar vacío.' }, 400);
		}
		updates.full_name = fullName.slice(0, 120);
	}

	if (body?.phone !== undefined) {
		const phone = body.phone ? String(body.phone).trim().slice(0, 40) : null;
		if (phone && !PHONE_REGEX.test(phone)) {
			return json({ error: 'El formato del teléfono no es válido.' }, 400);
		}
		updates.phone = phone;
	}

	if (body?.address !== undefined) {
		updates.address = body.address ? String(body.address).trim().slice(0, 300) : null;
	}

	if (body?.notes !== undefined) {
		updates.notes = body.notes ? String(body.notes).trim().slice(0, 400) : null;
	}

	if (body?.is_active !== undefined) {
		updates.is_active = Boolean(body.is_active);
	}

	if (Object.keys(updates).length <= 1) {
		return json({ error: 'No hay cambios para guardar.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('customers')
		.update(updates)
		.eq('id', id)
		.select(COLUMNS)
		.maybeSingle();

	if (error) {
		const status = mapPgErrorStatus(error.code);
		return json(
			{
				error:
					status === 403
						? 'No tienes permiso para actualizar clientes.'
						: 'No se pudo actualizar el cliente.',
			},
			status
		);
	}

	if (!data) {
		return json({ error: 'Cliente no encontrado.' }, 404);
	}

	return json({ ok: true, customer: data }, 200);
};
