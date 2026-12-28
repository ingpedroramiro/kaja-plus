import type { APIRoute } from 'astro';
import { buildCsvResponse } from '../../lib/csv';
import { formatDateTime, getDateStringInTimeZone } from '../../lib/format';
import { requireRole } from '../../lib/http';
import { getBusinessSettings } from '../../lib/settings';

const STATUS_LABELS: Record<string, string> = {
	pendiente: 'Pendiente',
	en_camino: 'En camino',
	entregado: 'Entregado',
	cancelado: 'Cancelado',
};

interface DeliveryCsvRow {
	customer_name: string;
	customer_phone: string | null;
	address: string;
	notes: string | null;
	status: string;
	created_at: string;
	delivered_at: string | null;
	driver?: { full_name: string | null; username: string | null; email: string | null } | null;
	sales?: { folio: number; total: number } | null;
	delivery_items?: Array<{ product_name: string; quantity: number; unit: string }>;
}

export const GET: APIRoute = async ({ url, locals }) => {
	const authError = requireRole(
		locals,
		['admin', 'almacen', 'cajero'],
		'No tienes permiso para exportar entregas.'
	);
	if (authError) return authError;

	const statusParam = url.searchParams.get('status')?.trim();
	const hasSaleParam = url.searchParams.get('has_sale')?.trim();

	let query = locals.supabase
		.from('deliveries')
		.select(
			'customer_name, customer_phone, address, notes, status, created_at, delivered_at, driver:assigned_to(full_name, username, email), sales(folio, total), delivery_items(product_name, quantity, unit)'
		)
		.order('created_at', { ascending: false });

	if (statusParam && statusParam in STATUS_LABELS) {
		query = query.eq('status', statusParam);
	}
	if (hasSaleParam === 'yes') {
		query = query.not('sale_id', 'is', null);
	} else if (hasSaleParam === 'no') {
		query = query.is('sale_id', null);
	}

	const { data, error } = await query;

	if (error) {
		return new Response('Error al generar el archivo CSV de entregas.', { status: 500 });
	}

	const { timezone } = await getBusinessSettings(locals.supabase);
	const deliveries = (data ?? []) as unknown as DeliveryCsvRow[];
	const headers = [
		'Cliente',
		'Teléfono',
		'Dirección',
		'Notas',
		'Productos',
		'Repartidor',
		'Estado',
		'Folio venta',
		'Creado',
		'Entregado',
	];

	const rows = deliveries.map((d) => {
		const driverName =
			d.driver?.full_name?.trim() ||
			(d.driver?.username ? `@${d.driver.username}` : d.driver?.email) ||
			'Sin asignar';
		const itemsSummary = (d.delivery_items ?? [])
			.map((i) => `${i.quantity} ${i.unit || 'pza'} ${i.product_name}`)
			.join('; ');
		return [
			d.customer_name,
			d.customer_phone ?? '',
			d.address,
			d.notes ?? '',
			itemsSummary,
			driverName,
			STATUS_LABELS[d.status] ?? d.status,
			d.sales?.folio ? `#${d.sales.folio}` : '',
			formatDateTime(d.created_at, timezone),
			d.delivered_at ? formatDateTime(d.delivered_at, timezone) : '',
		];
	});

	const dateTag = getDateStringInTimeZone(new Date(), timezone);
	return buildCsvResponse(headers, rows, `kaja-entregas-${dateTag}.csv`);
};
