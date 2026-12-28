import type { APIRoute } from 'astro';
import { buildCsvResponse } from '../../lib/csv';
import { formatDateTime, getDateStringInTimeZone } from '../../lib/format';
import { requireRole } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

interface CustomerCsvRow {
	full_name: string;
	phone: string | null;
	address: string | null;
	notes: string | null;
	is_active: boolean;
	created_at: string;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireRole(
		locals,
		['admin', 'almacen', 'cajero'],
		'No tienes permiso para exportar clientes.'
	);
	if (authError) return authError;

	const statusParam = url.searchParams.get('status')?.trim();

	let query = locals.supabase
		.from('customers')
		.select('full_name, phone, address, notes, is_active, created_at')
		.order('full_name', { ascending: true });

	if (statusParam === 'active') {
		query = query.eq('is_active', true);
	} else if (statusParam === 'inactive') {
		query = query.eq('is_active', false);
	}

	const { data, error } = await query;

	if (error) {
		return new Response('Error al generar el archivo CSV de clientes.', { status: 500 });
	}

	const { timezone } = await getBusinessSettings(locals.supabase);
	const customers = (data ?? []) as unknown as CustomerCsvRow[];
	const headers = ['Nombre', 'Teléfono', 'Dirección', 'Notas', 'Estado', 'Registrado'];
	const rows = customers.map((c) => [
		c.full_name,
		c.phone ?? '',
		c.address ?? '',
		c.notes ?? '',
		c.is_active ? 'Activo' : 'Inactivo',
		formatDateTime(c.created_at, timezone),
	]);

	const dateTag = getDateStringInTimeZone(new Date(), timezone);
	return buildCsvResponse(headers, rows, `kaja-clientes-${dateTag}.csv`);
};
