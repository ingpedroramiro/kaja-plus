import type { APIRoute } from 'astro';
import { json, mapPgErrorStatus, PHONE_REGEX, requireRole } from '../../lib/http';

const SUPPLIER_COLUMNS =
	'id, name, contact_name, phone, email, tax_id, address, notes, is_active, created_by, created_at, updated_at';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const requireSuppliersAccess = (locals: App.Locals) =>
	requireRole(
		locals,
		['admin', 'almacen'],
		'Solo administrador o almacén pueden gestionar proveedores.'
	);

const normalizeOptionalText = (value: unknown, maxLen: number): string | null => {
	if (value === undefined || value === null) return null;
	const trimmed = String(value).trim();
	if (!trimmed) return null;
	return trimmed.slice(0, maxLen);
};

export const GET: APIRoute = async ({ url, locals }) => {
	const authErr = requireSuppliersAccess(locals);
	if (authErr) return authErr;

	const activeParam = url.searchParams.get('active');

	let query = locals.supabase
		.from('suppliers')
		.select(SUPPLIER_COLUMNS)
		.order('name', { ascending: true })
		.limit(500);

	if (activeParam === 'true') {
		query = query.eq('is_active', true);
	} else if (activeParam === 'false') {
		query = query.eq('is_active', false);
	}

	const { data, error } = await query;

	if (error) {
		return json({ error: 'No se pudieron cargar los proveedores.' }, mapPgErrorStatus(error.code));
	}

	return json({ ok: true, suppliers: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireSuppliersAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const name = String(body?.name ?? '').trim();
	const contactName = normalizeOptionalText(body?.contact_name, 120);
	const phone = normalizeOptionalText(body?.phone, 40);
	const email = normalizeOptionalText(body?.email, 120)?.toLowerCase() ?? null;
	const taxId = normalizeOptionalText(body?.tax_id, 30)?.toUpperCase() ?? null;
	const address = normalizeOptionalText(body?.address, 300);
	const notes = normalizeOptionalText(body?.notes, 500);

	if (!name) {
		return json({ error: 'El nombre del proveedor es obligatorio.' }, 400);
	}
	if (name.length > 120) {
		return json({ error: 'El nombre no debe exceder 120 caracteres.' }, 400);
	}
	if (phone && !PHONE_REGEX.test(phone)) {
		return json({ error: 'El formato del teléfono no es válido.' }, 400);
	}
	if (email && !EMAIL_REGEX.test(email)) {
		return json({ error: 'El formato del correo electrónico no es válido.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('suppliers')
		.insert({
			name,
			contact_name: contactName,
			phone,
			email,
			tax_id: taxId,
			address,
			notes,
			is_active: true,
			created_by: locals.user!.id,
		})
		.select(SUPPLIER_COLUMNS)
		.single();

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const msg =
			error.code === '23505'
				? 'Ya existe un proveedor con esos datos.'
				: status === 403
					? 'No tienes permiso para crear proveedores.'
					: 'No se pudo registrar el proveedor.';
		return json({ error: msg }, status);
	}

	return json({ ok: true, supplier: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authErr = requireSuppliersAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();

	if (!id) {
		return json({ error: 'Falta el ID del proveedor.' }, 400);
	}

	const updates: Record<string, unknown> = {};

	if (body?.name !== undefined) {
		const name = String(body.name ?? '').trim();
		if (!name) {
			return json({ error: 'El nombre del proveedor es obligatorio.' }, 400);
		}
		if (name.length > 120) {
			return json({ error: 'El nombre no debe exceder 120 caracteres.' }, 400);
		}
		updates.name = name;
	}

	if (body?.contact_name !== undefined) {
		updates.contact_name = normalizeOptionalText(body.contact_name, 120);
	}

	if (body?.phone !== undefined) {
		const phone = normalizeOptionalText(body.phone, 40);
		if (phone && !PHONE_REGEX.test(phone)) {
			return json({ error: 'El formato del teléfono no es válido.' }, 400);
		}
		updates.phone = phone;
	}

	if (body?.email !== undefined) {
		const email = normalizeOptionalText(body.email, 120)?.toLowerCase() ?? null;
		if (email && !EMAIL_REGEX.test(email)) {
			return json({ error: 'El formato del correo electrónico no es válido.' }, 400);
		}
		updates.email = email;
	}

	if (body?.tax_id !== undefined) {
		updates.tax_id = normalizeOptionalText(body.tax_id, 30)?.toUpperCase() ?? null;
	}

	if (body?.address !== undefined) {
		updates.address = normalizeOptionalText(body.address, 300);
	}

	if (body?.notes !== undefined) {
		updates.notes = normalizeOptionalText(body.notes, 500);
	}

	if (typeof body?.is_active === 'boolean') {
		updates.is_active = body.is_active;
	}

	if (Object.keys(updates).length === 0) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('suppliers')
		.update(updates)
		.eq('id', id)
		.select(SUPPLIER_COLUMNS)
		.maybeSingle();

	if (error) {
		const status = mapPgErrorStatus(error.code);
		const msg =
			error.code === '23505'
				? 'Ya existe otro proveedor con esos datos.'
				: status === 403
					? 'No tienes permiso para actualizar proveedores.'
					: 'No se pudo actualizar el proveedor.';
		return json({ error: msg }, status);
	}

	if (!data) {
		return json({ error: 'Proveedor no encontrado.' }, 404);
	}

	return json({ ok: true, supplier: data }, 200);
};
