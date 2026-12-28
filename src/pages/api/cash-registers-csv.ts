import type { APIRoute } from 'astro';
import { buildCsvResponse } from '../../lib/csv';
import { formatDateTime, getDateRangeBoundsIso } from '../../lib/format';
import { isValidDateParam, json, requireAdmin, sanitizeFilenamePart } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

interface ProfileRef {
	full_name?: string | null;
	username?: string | null;
	email?: string | null;
}

function getProfileLabel(ref?: ProfileRef | ProfileRef[] | null, fallback = ''): string {
	const p = Array.isArray(ref) ? ref[0] : ref;
	if (!p) return fallback;
	return p.full_name?.trim() || p.username?.trim() || p.email?.trim() || fallback;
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
		.from('cash_registers')
		.select(
			'opened_at, closed_at, opening_amount, expected_amount, counted_amount, difference, status, opened_by_profile:profiles!cash_registers_opened_by_fkey(full_name, username, email), closed_by_profile:profiles!cash_registers_closed_by_fkey(full_name, username, email)'
		)
		.order('opened_at', { ascending: false });

	if (safeFrom) {
		query = query.gte('opened_at', getDateRangeBoundsIso(safeFrom, timezone).startIso);
	}
	if (safeTo) {
		query = query.lte('opened_at', getDateRangeBoundsIso(safeTo, timezone).endIso);
	}

	const { data, error } = await query;

	if (error) {
		return new Response('Error al generar el reporte CSV de cortes de caja.', {
			status: 500,
		});
	}

	const headers = [
		'Apertura',
		'Cierre',
		'Responsable',
		'Cerró',
		'Fondo inicial',
		'Esperado',
		'Contado',
		'Diferencia',
		'Estado',
	];

	const rows: unknown[][] = [];

	for (const row of data ?? []) {
		const rec = row as {
			opened_at: string;
			closed_at: string | null;
			opening_amount: number | null;
			expected_amount: number | null;
			counted_amount: number | null;
			difference: number | null;
			status: string;
			opened_by_profile?: ProfileRef | ProfileRef[] | null;
			closed_by_profile?: ProfileRef | ProfileRef[] | null;
		};

		rows.push([
			formatDateTime(rec.opened_at, timezone),
			rec.closed_at ? formatDateTime(rec.closed_at, timezone) : '',
			getProfileLabel(rec.opened_by_profile, 'Usuario'),
			rec.closed_at ? getProfileLabel(rec.closed_by_profile, 'Usuario') : '',
			Number(rec.opening_amount ?? 0).toFixed(2),
			rec.expected_amount !== null && rec.expected_amount !== undefined
				? Number(rec.expected_amount).toFixed(2)
				: '',
			rec.counted_amount !== null && rec.counted_amount !== undefined
				? Number(rec.counted_amount).toFixed(2)
				: '',
			rec.difference !== null && rec.difference !== undefined
				? Number(rec.difference).toFixed(2)
				: '',
			rec.status,
		]);
	}

	const filename = `kaja-cortes-caja-${sanitizeFilenamePart(safeFrom, 'inicio')}-${sanitizeFilenamePart(safeTo, 'hoy')}.csv`;

	return buildCsvResponse(headers, rows, filename);
};
