import type { APIRoute } from 'astro';
import { MOVEMENT_TYPE_LABELS, type MovementType } from '../../lib/catalog';
import { buildCsvResponse } from '../../lib/csv';
import { formatDateTime, getDateRangeBoundsIso } from '../../lib/format';
import { isValidDateParam, json, requireAdmin, sanitizeFilenamePart } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

interface ProfileRef {
	full_name?: string | null;
	username?: string | null;
	email?: string | null;
}

interface ProductRef {
	name?: string | null;
	unit?: string | null;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireAdmin(locals);
	if (authError) return authError;

	const from = url.searchParams.get('from')?.trim();
	const to = url.searchParams.get('to')?.trim();
	if (from && !isValidDateParam(from)) {
		return json({ error: 'La fecha de inicio no es válida. Usa el formato AAAA-MM-DD.' }, 400);
	}
	if (to && !isValidDateParam(to)) {
		return json({ error: 'La fecha de fin no es válida. Usa el formato AAAA-MM-DD.' }, 400);
	}
	if (from && to && from > to) {
		return json({ error: 'La fecha de inicio no puede ser posterior a la fecha de fin.' }, 400);
	}

	const safeFrom = from || null;
	const safeTo = to || null;

	const { timezone } = await getBusinessSettings(locals.supabase);

	let query = locals.supabase
		.from('stock_movements')
		.select(
			'created_at, type, quantity, stock_before, stock_after, reason, products(name, unit), profiles(full_name, username, email)'
		)
		.order('created_at', { ascending: false });

	if (safeFrom) {
		query = query.gte('created_at', getDateRangeBoundsIso(safeFrom, timezone).startIso);
	}
	if (safeTo) {
		query = query.lte('created_at', getDateRangeBoundsIso(safeTo, timezone).endIso);
	}

	const { data, error } = await query;

	if (error) {
		return new Response('Error al generar el reporte CSV de movimientos de inventario.', {
			status: 500,
		});
	}

	const headers = [
		'Fecha',
		'Producto',
		'Tipo',
		'Cantidad',
		'Antes',
		'Después',
		'Motivo',
		'Responsable',
	];

	const rows: unknown[][] = [];

	for (const row of data ?? []) {
		const rawProd = (row as { products?: ProductRef | ProductRef[] | null }).products;
		const prod = Array.isArray(rawProd) ? rawProd[0] : rawProd;
		const rawProf = (row as { profiles?: ProfileRef | ProfileRef[] | null }).profiles;
		const prof = Array.isArray(rawProf) ? rawProf[0] : rawProf;

		const productName = prod?.name
			? prod.unit
				? `${prod.name} (${prod.unit})`
				: prod.name
			: 'Producto';
		const responsible = prof?.full_name || prof?.username || prof?.email || 'Sistema';
		const typeLabel = MOVEMENT_TYPE_LABELS[row.type as MovementType] ?? row.type;

		rows.push([
			formatDateTime(row.created_at, timezone),
			productName,
			typeLabel,
			Number(row.quantity ?? 0),
			Number(row.stock_before ?? 0),
			Number(row.stock_after ?? 0),
			row.reason ?? '',
			responsible,
		]);
	}

	const filename = `kaja-movimientos-inventario-${sanitizeFilenamePart(safeFrom, 'inicio')}-${sanitizeFilenamePart(safeTo, 'hoy')}.csv`;

	return buildCsvResponse(headers, rows, filename);
};
