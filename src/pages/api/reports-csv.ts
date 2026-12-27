import type { APIRoute } from 'astro';
import { isValidDateParam, requireAdmin, sanitizeFilenamePart } from '../../lib/http';

function csvEscape(value: unknown): string {
	let str = String(value ?? '');
	// Defensa básica contra CSV formula injection al abrir en Excel
	if (/^[=+\-@\t\r]/.test(str)) {
		str = `'${str}`;
	}
	if (/[",\n\r]/.test(str)) {
		return `"${str.replace(/"/g, '""')}"`;
	}
	return str;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireAdmin(locals);
	if (authError) return authError;

	const from = url.searchParams.get('from')?.trim();
	const to = url.searchParams.get('to')?.trim();
	const safeFrom = isValidDateParam(from) ? from : null;
	const safeTo = isValidDateParam(to) ? to : null;

	let query = locals.supabase
		.from('sales')
		.select(
			'folio, created_at, subtotal, discount, total, payment_method, status, cancel_reason, profiles:cashier_id(full_name, username, email)'
		)
		.order('created_at', { ascending: false });

	if (safeFrom) {
		query = query.gte('created_at', `${safeFrom}T00:00:00`);
	}
	if (safeTo) {
		query = query.lte('created_at', `${safeTo}T23:59:59.999`);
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

	const lines = [header.map(csvEscape).join(',')];

	for (const row of data ?? []) {
		const prof = (row as { profiles?: { full_name?: string; username?: string; email?: string } | null })
			.profiles;
		const cashier = prof?.full_name || prof?.username || prof?.email || 'Cajero';
		lines.push(
			[
				row.folio,
				new Date(row.created_at).toLocaleString('es-MX'),
				cashier,
				row.payment_method,
				Number(row.subtotal ?? 0).toFixed(2),
				Number(row.discount ?? 0).toFixed(2),
				Number(row.total ?? 0).toFixed(2),
				row.status,
				row.cancel_reason ?? '',
			]
				.map(csvEscape)
				.join(',')
		);
	}

	const csv = `\uFEFF${lines.join('\r\n')}`;
	const filename = `kaja-ventas-${sanitizeFilenamePart(safeFrom, 'inicio')}-${sanitizeFilenamePart(safeTo, 'hoy')}.csv`;

	return new Response(csv, {
		status: 200,
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store',
		},
	});
};
