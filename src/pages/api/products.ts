import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../lib/audit';
import { canManageCatalog } from '../../lib/auth';
import { allowsDecimalQuantity, isLowStock, isValidQuantityForUnit, isValidUnit } from '../../lib/catalog';
import { json, requireRole } from '../../lib/http';

const PRODUCT_COLUMNS =
	'id, category_id, sku, barcode, name, description, unit, cost_price, sale_price, tax_rate, stock, min_stock, is_active, created_at, updated_at, categories(id, name, is_active)';

const requireCatalogWrite = (locals: App.Locals) =>
	requireRole(locals, ['admin', 'almacen'], 'Solo administrador o almacén pueden modificar productos.');

function parseOptionalText(value: unknown, maxLen: number): string | null | undefined {
	if (value === undefined) return undefined;
	if (value === null) return null;
	const trimmed = String(value).trim();
	if (trimmed === '') return null;
	return trimmed.slice(0, maxLen);
}

function parseNumber(value: unknown, fallback?: number): number | null {
	if (value === undefined || value === null || String(value).trim() === '') {
		return fallback ?? null;
	}
	const num = Number(value);
	if (!Number.isFinite(num)) return null;
	return num;
}

function parseOptionalTaxRate(value: unknown): { ok: true; value: number | null } | { ok: false } {
	if (value === undefined || value === null || String(value).trim() === '') {
		return { ok: true, value: null };
	}
	const num = Number(value);
	if (!Number.isFinite(num) || num < 0 || num > 100) {
		return { ok: false };
	}
	return { ok: true, value: Math.round(num * 100) / 100 };
}

function getDuplicateErrorMessage(details?: string | null, message?: string | null): string {
	const text = `${details ?? ''} ${message ?? ''}`.toLowerCase();
	if (text.includes('barcode')) return 'Ya existe un producto con ese código de barras.';
	if (text.includes('sku')) return 'Ya existe un producto con ese SKU.';
	return 'Ya existe un producto con ese SKU o código de barras.';
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireRole(
		locals,
		['admin', 'almacen', 'cajero'],
		'No tienes permiso para consultar el catálogo.'
	);
	if (authError) return authError;

	const activeParam = url.searchParams.get('active');
	const categoryId = url.searchParams.get('category_id')?.trim();
	const lowStockOnly = url.searchParams.get('low_stock') === 'true';
	const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';

	const rawPage = Number(url.searchParams.get('page') ?? 1);
	const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
	const rawLimitParam = url.searchParams.get('limit');
	const parsedLimit = rawLimitParam !== null ? Number(rawLimitParam) : NaN;
	const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(Math.floor(parsedLimit), 500) : 500;
	const fromIdx = (page - 1) * limit;
	const toIdx = fromIdx + limit - 1;

	let query = locals.supabase
		.from('products')
		.select(PRODUCT_COLUMNS, { count: 'exact' })
		.order('name', { ascending: true });

	if (activeParam === 'true') {
		query = query.eq('is_active', true);
	} else if (activeParam === 'false') {
		query = query.eq('is_active', false);
	}

	if (categoryId === 'none') {
		query = query.is('category_id', null);
	} else if (categoryId) {
		query = query.eq('category_id', categoryId);
	}

	if (q) {
		const safeQ = q.replace(/[%_(),]/g, '').trim();
		if (safeQ) {
			query = query.or(
				`name.ilike.%${safeQ}%,sku.ilike.%${safeQ}%,barcode.ilike.%${safeQ}%`
			);
		}
	}

	if (!lowStockOnly) {
		query = query.range(fromIdx, toIdx);
	}

	const { data, error, count } = await query;

	if (error) {
		return json({ error: 'No se pudieron cargar los productos.' }, 500);
	}

	let rows = (data ?? []) as Array<{
		name: string;
		sku: string | null;
		barcode: string | null;
		stock: number;
		min_stock: number;
		is_active: boolean;
		cost_price?: number;
	}>;

	if (q) {
		rows = rows.filter(
			(p) =>
				p.name.toLowerCase().includes(q) ||
				(p.sku ?? '').toLowerCase().includes(q) ||
				(p.barcode ?? '').toLowerCase().includes(q)
		);
	}

	let total = count ?? rows.length;
	if (lowStockOnly) {
		rows = rows.filter((p) => isLowStock(p));
		total = rows.length;
		rows = rows.slice(fromIdx, toIdx + 1);
	}

	// Ocultar cost_price para roles sin permiso de gestión de catálogo
	if (!canManageCatalog(locals.profile?.role)) {
		rows = rows.map(({ cost_price: _omit, ...rest }) => rest);
	}

	const totalPages = Math.max(1, Math.ceil(total / limit));

	return json({ ok: true, products: rows, pagination: { page, limit, total, totalPages } }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const permError = requireCatalogWrite(locals);
	if (permError) return permError;

	const body = await request.json().catch(() => null);
	const name = String(body?.name ?? '').trim();
	const categoryId = parseOptionalText(body?.category_id, 64) ?? null;
	const sku = parseOptionalText(body?.sku, 64) ?? null;
	const barcode = parseOptionalText(body?.barcode, 64) ?? null;
	const description = parseOptionalText(body?.description, 400) ?? null;
	const unit = String(body?.unit ?? 'pza').trim();

	const costPrice = parseNumber(body?.cost_price, 0);
	const salePrice = parseNumber(body?.sale_price, 0);
	const parsedTaxRate = parseOptionalTaxRate(body?.tax_rate);
	const stock = parseNumber(body?.stock, 0);
	const minStock = parseNumber(body?.min_stock, 0);

	if (!name) {
		return json({ error: 'El nombre del producto es obligatorio.' }, 400);
	}
	if (name.length > 140) {
		return json({ error: 'El nombre no debe exceder 140 caracteres.' }, 400);
	}
	if (!isValidUnit(unit)) {
		return json({ error: 'Unidad inválida. Usa pza, kg, lt, caja o paq.' }, 400);
	}
	if (costPrice === null || costPrice < 0) {
		return json({ error: 'El precio de costo debe ser un número mayor o igual a 0.' }, 400);
	}
	if (salePrice === null || salePrice < 0) {
		return json({ error: 'El precio de venta debe ser un número mayor o igual a 0.' }, 400);
	}
	if (!parsedTaxRate.ok) {
		return json({ error: 'La tasa de IVA debe estar entre 0 y 100 (o dejarse vacía).' }, 400);
	}
	if (stock === null) {
		return json({ error: 'El stock inicial debe ser un número válido.' }, 400);
	}
	if (!isValidQuantityForUnit(stock, unit)) {
		return json({ error: `La unidad "${unit}" solo admite stock inicial entero.` }, 400);
	}
	if (minStock === null || minStock < 0) {
		return json({ error: 'El stock mínimo debe ser un número mayor o igual a 0.' }, 400);
	}
	if (!isValidQuantityForUnit(minStock, unit)) {
		return json({ error: `La unidad "${unit}" solo admite stock mínimo entero.` }, 400);
	}

	const { data, error } = await locals.supabase
		.from('products')
		.insert({
			category_id: categoryId,
			sku,
			barcode,
			name,
			description,
			unit,
			cost_price: costPrice,
			sale_price: salePrice,
			tax_rate: parsedTaxRate.value,
			stock,
			min_stock: minStock,
			is_active: true,
		})
		.select(PRODUCT_COLUMNS)
		.single();

	if (error) {
		if (error.code === '23505') {
			return json({ error: getDuplicateErrorMessage(error.details, error.message) }, 409);
		}
		if (error.code === '23503') {
			return json({ error: 'La categoría seleccionada no existe.' }, 400);
		}
		if (error.code === '23514') {
			return json({ error: 'Los valores de stock no cumplen las reglas para la unidad seleccionada.' }, 400);
		}
		if (error.code === '42501') {
			return json({ error: 'No tienes permiso para crear productos.' }, 403);
		}
		return json({ error: 'No se pudo crear el producto.' }, 500);
	}

	return json({ ok: true, product: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const permError = requireCatalogWrite(locals);
	if (permError) return permError;

	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();

	if (!id) {
		return json({ error: 'Falta el ID del producto.' }, 400);
	}

	const updates: Record<string, unknown> = {};

	if (body?.name !== undefined) {
		const name = String(body.name).trim();
		if (!name) {
			return json({ error: 'El nombre del producto es obligatorio.' }, 400);
		}
		if (name.length > 140) {
			return json({ error: 'El nombre no debe exceder 140 caracteres.' }, 400);
		}
		updates.name = name;
	}

	if (body?.category_id !== undefined) {
		updates.category_id = parseOptionalText(body.category_id, 64) ?? null;
	}

	if (body?.sku !== undefined) {
		updates.sku = parseOptionalText(body.sku, 64) ?? null;
	}

	if (body?.barcode !== undefined) {
		updates.barcode = parseOptionalText(body.barcode, 64) ?? null;
	}

	if (body?.description !== undefined) {
		updates.description = parseOptionalText(body.description, 400) ?? null;
	}

	if (body?.unit !== undefined) {
		const unit = String(body.unit).trim();
		if (!isValidUnit(unit)) {
			return json({ error: 'Unidad inválida. Usa pza, kg, lt, caja o paq.' }, 400);
		}
		updates.unit = unit;
	}

	if (body?.cost_price !== undefined) {
		const costPrice = parseNumber(body.cost_price);
		if (costPrice === null || costPrice < 0) {
			return json({ error: 'El precio de costo debe ser mayor o igual a 0.' }, 400);
		}
		updates.cost_price = costPrice;
	}

	if (body?.sale_price !== undefined) {
		const salePrice = parseNumber(body.sale_price);
		if (salePrice === null || salePrice < 0) {
			return json({ error: 'El precio de venta debe ser mayor o igual a 0.' }, 400);
		}
		updates.sale_price = salePrice;
	}

	if (body?.tax_rate !== undefined) {
		const parsedTaxRate = parseOptionalTaxRate(body.tax_rate);
		if (!parsedTaxRate.ok) {
			return json({ error: 'La tasa de IVA debe estar entre 0 y 100 (o dejarse vacía).' }, 400);
		}
		updates.tax_rate = parsedTaxRate.value;
	}

	if (body?.stock !== undefined) {
		return json(
			{
				error:
					'El stock no puede editarse directamente. Registra un movimiento desde la sección Inventario.',
			},
			400
		);
	}

	if (body?.min_stock !== undefined) {
		const minStock = parseNumber(body.min_stock);
		if (minStock === null || minStock < 0) {
			return json({ error: 'El stock mínimo debe ser mayor o igual a 0.' }, 400);
		}
		updates.min_stock = minStock;
	}

	if (typeof body?.is_active === 'boolean') {
		updates.is_active = body.is_active;
	}

	if (Object.keys(updates).length === 0) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	if (updates.unit !== undefined || updates.min_stock !== undefined) {
		const { data: current, error: currentErr } = await locals.supabase
			.from('products')
			.select('unit, stock, min_stock')
			.eq('id', id)
			.maybeSingle();

		if (currentErr) {
			return json({ error: 'No se pudo verificar el producto.' }, 500);
		}
		if (!current) {
			return json({ error: 'Producto no encontrado.' }, 404);
		}

		const effectiveUnit = String(updates.unit ?? current.unit);
		const effectiveStock = Number(current.stock ?? 0);
		const effectiveMinStock = Number(updates.min_stock ?? current.min_stock ?? 0);

		if (!allowsDecimalQuantity(effectiveUnit)) {
			if (!Number.isInteger(effectiveStock)) {
				return json(
					{
						error: `No puedes cambiar a "${effectiveUnit}" mientras el stock actual tenga decimales. Ajusta el stock primero.`,
					},
					400
				);
			}
			if (!Number.isInteger(effectiveMinStock)) {
				return json(
					{ error: `La unidad "${effectiveUnit}" solo admite stock mínimo entero.` },
					400
				);
			}
		}
	}

	const { data, error } = await locals.supabase
		.from('products')
		.update(updates)
		.eq('id', id)
		.select(PRODUCT_COLUMNS)
		.maybeSingle();

	if (error) {
		if (error.code === '23505') {
			return json({ error: getDuplicateErrorMessage(error.details, error.message) }, 409);
		}
		if (error.code === '23503') {
			return json({ error: 'La categoría seleccionada no existe.' }, 400);
		}
		if (error.code === '23514') {
			return json({ error: 'Los valores de stock no cumplen las reglas para la unidad seleccionada.' }, 400);
		}
		if (error.code === '42501') {
			return json({ error: 'No tienes permiso para actualizar productos.' }, 403);
		}
		return json({ error: 'No se pudo actualizar el producto.' }, 500);
	}

	if (!data) {
		return json({ error: 'Producto no encontrado.' }, 404);
	}

	if (
		updates.sale_price !== undefined ||
		updates.cost_price !== undefined ||
		updates.is_active !== undefined
	) {
		const auditedFields: Record<string, unknown> = { name: data.name };
		if (updates.sale_price !== undefined) auditedFields.sale_price = updates.sale_price;
		if (updates.cost_price !== undefined) auditedFields.cost_price = updates.cost_price;
		if (updates.is_active !== undefined) auditedFields.is_active = updates.is_active;

		await logAuditEvent(locals, {
			action: 'product.update',
			entityType: 'product',
			entityId: id,
			details: auditedFields,
		});
	}

	return json({ ok: true, product: data }, 200);
};
