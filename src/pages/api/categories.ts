import type { APIRoute } from 'astro';
import { json, requireAuth, requireRole } from '../../lib/http';

const CATEGORY_COLUMNS = 'id, name, description, is_active, created_at, updated_at';

const requireCatalogWrite = (locals: App.Locals) =>
	requireRole(locals, ['admin', 'almacen'], 'Solo administrador o almacén pueden modificar categorías.');

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireAuth(locals);
	if (authError) return authError;

	const activeParam = url.searchParams.get('active');
	const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';

	const rawPage = Number(url.searchParams.get('page') ?? 1);
	const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
	const rawLimitParam = url.searchParams.get('limit');
	const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
	const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(Math.floor(parsedLimit), 500) : 500;
	const fromIdx = (page - 1) * limit;
	const toIdx = fromIdx + limit - 1;

	let query = locals.supabase
		.from('categories')
		.select(CATEGORY_COLUMNS, { count: 'exact' })
		.order('name', { ascending: true })
		.range(fromIdx, toIdx);

	if (activeParam === 'true') {
		query = query.eq('is_active', true);
	} else if (activeParam === 'false') {
		query = query.eq('is_active', false);
	}

	if (q) {
		const safeQ = q.replace(/[%_(),]/g, '').trim();
		if (safeQ) {
			query = query.or(`name.ilike.%${safeQ}%,description.ilike.%${safeQ}%`);
		}
	}

	const { data, error, count } = await query;

	if (error) {
		return json({ error: 'No se pudieron cargar las categorías.' }, 500);
	}

	const rows = data ?? [];
	const filtered = q
		? rows.filter(
				(cat) =>
					cat.name.toLowerCase().includes(q) ||
					(cat.description ?? '').toLowerCase().includes(q)
			)
		: rows;

	const total = count ?? filtered.length;
	const totalPages = Math.max(1, Math.ceil(total / limit));

	return json({ ok: true, categories: filtered, pagination: { page, limit, total, totalPages } }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const permError = requireCatalogWrite(locals);
	if (permError) return permError;

	const body = await request.json().catch(() => null);
	const name = String(body?.name ?? '').trim();
	const rawDescription =
		body?.description !== undefined && body?.description !== null
			? String(body.description).trim()
			: '';
	const description = rawDescription === '' ? null : rawDescription;

	if (!name) {
		return json({ error: 'El nombre de la categoría es obligatorio.' }, 400);
	}
	if (name.length > 80) {
		return json({ error: 'El nombre no debe exceder 80 caracteres.' }, 400);
	}
	if (description && description.length > 300) {
		return json({ error: 'La descripción no debe exceder 300 caracteres.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('categories')
		.insert({
			name,
			description,
			is_active: true,
		})
		.select(CATEGORY_COLUMNS)
		.single();

	if (error) {
		if (error.code === '23505') {
			return json({ error: 'Ya existe una categoría con ese nombre.' }, 409);
		}
		if (error.code === '42501') {
			return json({ error: 'No tienes permiso para crear categorías.' }, 403);
		}
		return json({ error: 'No se pudo crear la categoría.' }, 500);
	}

	return json({ ok: true, category: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const permError = requireCatalogWrite(locals);
	if (permError) return permError;

	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();

	if (!id) {
		return json({ error: 'Falta el ID de la categoría.' }, 400);
	}

	const updates: {
		name?: string;
		description?: string | null;
		is_active?: boolean;
	} = {};

	if (body?.name !== undefined) {
		const name = String(body.name).trim();
		if (!name) {
			return json({ error: 'El nombre de la categoría es obligatorio.' }, 400);
		}
		if (name.length > 80) {
			return json({ error: 'El nombre no debe exceder 80 caracteres.' }, 400);
		}
		updates.name = name;
	}

	if (body?.description !== undefined) {
		const rawDesc = body.description === null ? '' : String(body.description).trim();
		if (rawDesc.length > 300) {
			return json({ error: 'La descripción no debe exceder 300 caracteres.' }, 400);
		}
		updates.description = rawDesc === '' ? null : rawDesc;
	}

	if (typeof body?.is_active === 'boolean') {
		updates.is_active = body.is_active;
	}

	if (Object.keys(updates).length === 0) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('categories')
		.update(updates)
		.eq('id', id)
		.select(CATEGORY_COLUMNS)
		.maybeSingle();

	if (error) {
		if (error.code === '23505') {
			return json({ error: 'Ya existe otra categoría con ese nombre.' }, 409);
		}
		if (error.code === '42501') {
			return json({ error: 'No tienes permiso para actualizar categorías.' }, 403);
		}
		return json({ error: 'No se pudo actualizar la categoría.' }, 500);
	}

	if (!data) {
		return json({ error: 'Categoría no encontrada.' }, 404);
	}

	return json({ ok: true, category: data }, 200);
};
