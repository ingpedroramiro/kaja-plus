import type { APIRoute } from 'astro';
import { isLowStock } from '../../lib/catalog';
import { buildCsvResponse } from '../../lib/csv';
import { getDateStringInTimeZone } from '../../lib/format';
import { requireRole } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

interface InventoryCsvRow {
	sku: string | null;
	name: string;
	unit: string;
	stock: number;
	min_stock: number;
	is_active: boolean;
	categories?: { name: string } | null;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireRole(
		locals,
		['admin', 'almacen', 'cajero'],
		'No tienes permiso para exportar el inventario.'
	);
	if (authError) return authError;

	const mode = url.searchParams.get('mode')?.trim();
	const lowStockOnly = mode === 'low_stock';

	const { data, error } = await locals.supabase
		.from('products')
		.select('sku, name, unit, stock, min_stock, is_active, categories(name)')
		.eq('is_active', true)
		.order('name', { ascending: true });

	if (error) {
		return new Response('Error al generar el archivo CSV de inventario.', { status: 500 });
	}

	let products = (data ?? []) as unknown as InventoryCsvRow[];
	if (lowStockOnly) {
		products = products.filter((p) => isLowStock(p));
	}

	const headers = ['SKU', 'Producto', 'Categoría', 'Unidad', 'Stock', 'Mínimo', 'Estado'];
	const rows = products.map((p) => [
		p.sku ?? '',
		p.name,
		p.categories?.name ?? 'Sin categoría',
		p.unit,
		String(Number(p.stock ?? 0)),
		String(Number(p.min_stock ?? 0)),
		isLowStock(p) ? 'Stock bajo' : 'Óptimo',
	]);

	const { timezone } = await getBusinessSettings(locals.supabase);
	const dateTag = getDateStringInTimeZone(new Date(), timezone);
	const filename = lowStockOnly
		? `kaja-inventario-stock-bajo-${dateTag}.csv`
		: `kaja-inventario-${dateTag}.csv`;

	return buildCsvResponse(headers, rows, filename);
};
