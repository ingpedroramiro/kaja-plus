import type { APIRoute } from 'astro';
import { json, mapPgErrorStatus, requireRole } from '../../../lib/http';

export const GET: APIRoute = async ({ url, locals }) => {
	const authErr = requireRole(
		locals,
		['admin', 'cajero', 'almacen'],
		'No tienes permiso para consultar el historial de clientes.'
	);
	if (authErr) return authErr;

	const id = url.searchParams.get('id')?.trim();
	if (!id) {
		return json({ error: 'Falta el ID del cliente.' }, 400);
	}

	const { data, error } = await locals.supabase
		.from('deliveries')
		.select(
			'id, address, notes, status, created_at, delivered_at, sales(id, folio, total, payment_method), delivery_items(id, product_name, quantity, unit)'
		)
		.eq('customer_id', id)
		.order('created_at', { ascending: false })
		.limit(30);

	if (error) {
		return json(
			{ error: 'No se pudo cargar el historial del cliente.' },
			mapPgErrorStatus(error.code)
		);
	}

	return json({ ok: true, deliveries: data ?? [] }, 200);
};
