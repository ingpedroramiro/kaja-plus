import type { APIRoute } from 'astro';
import { buildCsvResponse } from '../../lib/csv';
import { getDateRangeBoundsIso } from '../../lib/format';
import { isValidDateParam, json, requireAdmin, sanitizeFilenamePart } from '../../lib/http';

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

	let query = locals.supabase
		.from('sales')
		.select(
			'folio, created_at, subtotal, discount, total, payment_method, status, cancel_reason, profiles:cashier_id(full_name, username, email)'
		)
		.order('created_at', { ascending: false });

	if (safeFrom) {
		query = query.gte('created_at', getDateRangeBoundsIso(safeFrom).startIso);
	}
	if (safeTo) {
		query = query.lte('created_at', getDateRangeBoundsIso(safeTo).endIso);
	}

	const { data, error } = await query;

	if (error) {
		return new Response('Error al generar el reporte CSV.', { status: 500 });
	}

	const header = [
		'Folio',
		'Fecha',
		'Cajero',
		'Método de pago',
		'Subtotal',
		'Descuento',
		'Total',
		'Estado',
		'Motivo cancelación',
	];

	const rows: unknown[][] = [];

	for (const row of data ?? []) {
		const prof = (row as { profiles?: { full_name?: string; username?: string; email?: string } | null })
			.profiles;
		const cashier = prof?.full_name || prof?.username || prof?.email || 'Cajero';
		rows.push([
			row.folio,
			new Date(row.created_at).toLocaleString('es-MX'),
			cashier,
			row.payment_method,
			Number(row.subtotal ?? 0).toFixed(2),
			Number(row.discount ?? 0).toFixed(2),
			Number(row.total ?? 0).toFixed(2),
			row.status,
			row.cancel_reason ?? '',
		]);
	}

	const filename = `kaja-ventas-${sanitizeFilenamePart(safeFrom, 'inicio')}-${sanitizeFilenamePart(safeTo, 'hoy')}.csv`;

	return buildCsvResponse(header, rows, filename);
};
