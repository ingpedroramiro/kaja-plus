import type { APIRoute } from 'astro';
import { canManageCatalog } from '../../lib/auth';
import { isLowStock } from '../../lib/catalog';
import { buildCsvResponse } from '../../lib/csv';
import { getDateStringInTimeZone } from '../../lib/format';
import { requireRole } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

interface ProductCsvRow {
	sku: string | null;
	barcode: string | null;
	name: string;
	unit: string;
	cost_price?: number;
	sale_price: number;
	stock: number;
	min_stock: number;
	is_active: boolean;
	categories?: { name: string } | null;
}

export const GET: APIRoute = async ({ locals }) => {
	const authError = requireRole(
		locals,
		['admin', 'almacen', 'cajero'],
		'No tienes permiso para exportar el catálogo.'
	);
	if (authError) return authError;

	const includeCost = canManageCatalog(locals.profile?.role);
	const selectColumns = includeCost
		? 'sku, barcode, name, unit, cost_price, sale_price, stock, min_stock, is_active, categories(name)'
		: 'sku, barcode, name, unit, sale_price, stock, min_stock, is_active, categories(name)';

	const { data, error } = await locals.supabase
		.from('products')
		.select(selectColumns)
		.order('name', { ascending: true });

	if (error) {
		return new Response('Error al generar el archivo CSV de productos.', { status: 500 });
	}

	const products = (data ?? []) as unknown as ProductCsvRow[];

	const headers = includeCost
		? ['SKU', 'Código de barras', 'Producto', 'Categoría', 'Unidad', 'Costo', 'Precio venta', 'Stock', 'Mínimo', 'Estado']
		: ['SKU', 'Código de barras', 'Producto', 'Categoría', 'Unidad', 'Precio venta', 'Stock', 'Mínimo', 'Estado'];

	const rows = products.map((p) => {
		const status = !p.is_active ? 'Inactivo' : isLowStock(p) ? 'Stock bajo' : 'Activo';
		const base = [
			p.sku ?? '',
			p.barcode ?? '',
			p.name,
			p.categories?.name ?? 'Sin categoría',
			p.unit,
		];
		if (includeCost) {
			base.push(Number(p.cost_price ?? 0).toFixed(2));
		}
		base.push(
			Number(p.sale_price ?? 0).toFixed(2),
			String(Number(p.stock ?? 0)),
			String(Number(p.min_stock ?? 0)),
			status
		);
		return base;
	});

	const { timezone } = await getBusinessSettings(locals.supabase);
	const dateTag = getDateStringInTimeZone(new Date(), timezone);
	return buildCsvResponse(headers, rows, `kaja-productos-${dateTag}.csv`);
};
