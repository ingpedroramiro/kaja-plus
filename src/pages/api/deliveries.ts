import type { APIRoute } from 'astro';
import { isValidQuantityForUnit } from '../../lib/catalog';
import { json, mapPgErrorStatus, PHONE_REGEX, requireAuth, requireRole } from '../../lib/http';

const ALLOWED_STATUSES = new Set(['pendiente', 'en_camino', 'entregado', 'cancelado']);
const STATUS_LABELS: Record<string, string> = {
	pendiente: 'Pendiente',
	en_camino: 'En camino',
	entregado: 'Entregado',
	cancelado: 'Cancelado',
};
const formatStatus = (value: string) => STATUS_LABELS[value] ?? value;
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
	pendiente: ['en_camino', 'cancelado'],
	en_camino: ['entregado', 'cancelado'],
	entregado: [],
	cancelado: [],
};
const COLUMNS =
	'id, sale_id, customer_id, customer_name, customer_phone, address, notes, assigned_to, status, delivered_at, created_at, updated_at, driver:assigned_to(id, full_name, username, email), sales(id, folio, total), delivery_items(id, product_id, product_name, quantity, unit, notes)';

interface DeliveryItemInput {
	product_id: string | null;
	product_name: string;
	quantity: number;
	unit: string;
	notes: string | null;
}

function parseDeliveryItems(raw: unknown): { items: DeliveryItemInput[]; error?: string } {
	if (!Array.isArray(raw) || raw.length === 0) return { items: [] };
	if (raw.length > 100) {
		return { items: [], error: 'Se permiten máximo 100 productos por entrega.' };
	}

	const items: DeliveryItemInput[] = [];
	for (const entry of raw) {
		const productName = String(entry?.product_name ?? '').trim().slice(0, 160);
		const quantity = Number(entry?.quantity ?? 0);
		const unit = String(entry?.unit ?? 'pza').trim().slice(0, 20) || 'pza';
		const productId = entry?.product_id ? String(entry.product_id).trim() : null;
		const notes = entry?.notes ? String(entry.notes).trim().slice(0, 200) : null;

		if (!productName) {
			return { items: [], error: 'Cada producto de la entrega debe tener nombre.' };
		}
		if (!Number.isFinite(quantity) || quantity <= 0) {
			return { items: [], error: `La cantidad de "${productName}" debe ser mayor a 0.` };
		}
		if (!isValidQuantityForUnit(quantity, unit)) {
			return {
				items: [],
				error: `La unidad "${unit}" de "${productName}" solo admite cantidades enteras.`,
			};
		}

		items.push({
			product_id: productId || null,
			product_name: productName,
			quantity: Math.round(quantity * 1000) / 1000,
			unit,
			notes,
		});
	}

	return { items };
}

async function validateActiveDriver(
	supabase: App.Locals['supabase'],
	driverId: string
): Promise<boolean> {
	const { data: drivers, error } = await supabase.rpc('list_active_drivers');
	return !error && Array.isArray(drivers) && drivers.some((d) => d.id === driverId);
}

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requireAuth(locals);
	if (authErr) return authErr;

	let query = locals.supabase
		.from('deliveries')
		.select(COLUMNS)
		.order('created_at', { ascending: false })
		.limit(100);

	if (locals.profile?.role === 'repartidor') {
		query = query.eq('assigned_to', locals.user!.id);
	}

	const { data, error } = await query;

	if (error) {
		return json({ error: 'No se pudieron cargar las entregas.' }, 500);
	}

	return json({ ok: true, deliveries: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireRole(
		locals,
		['admin', 'cajero', 'almacen'],
		'No tienes permiso para crear entregas.'
	);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	let customerId = body?.customer_id ? String(body.customer_id).trim() : null;
	const saveCustomer = body?.save_customer === true;
	const customerName = String(body?.customer_name ?? '').trim();
	const customerPhone = body?.customer_phone ? String(body.customer_phone).trim().slice(0, 40) : null;
	const address = String(body?.address ?? '').trim();
	const notes = body?.notes ? String(body.notes).trim().slice(0, 400) : null;
	const saleId = body?.sale_id ? String(body.sale_id).trim() : null;
	const assignedTo = body?.assigned_to ? String(body.assigned_to).trim() : null;

	if (!customerName) return json({ error: 'El nombre del cliente es obligatorio.' }, 400);
	if (!address) return json({ error: 'La dirección de entrega es obligatoria.' }, 400);
	if (customerPhone && !PHONE_REGEX.test(customerPhone)) {
		return json({ error: 'El formato del teléfono no es válido.' }, 400);
	}

	const { items: parsedItems, error: itemsErr } = parseDeliveryItems(body?.items);
	if (itemsErr) return json({ error: itemsErr }, 400);

	if (customerId) {
		const { data: customer } = await locals.supabase
			.from('customers')
			.select('id')
			.eq('id', customerId)
			.maybeSingle();

		if (!customer) {
			return json({ error: 'El cliente seleccionado no existe.' }, 400);
		}
	} else if (saveCustomer) {
		const { data: newCustomer, error: newCustomerErr } = await locals.supabase
			.from('customers')
			.insert({
				full_name: customerName.slice(0, 120),
				phone: customerPhone,
				address: address.slice(0, 300),
				notes,
				is_active: true,
				created_by: locals.user!.id,
			})
			.select('id')
			.single();

		if (newCustomerErr) {
			return json(
				{ error: 'No se pudo guardar el cliente en el catálogo.' },
				mapPgErrorStatus(newCustomerErr.code)
			);
		}
		customerId = newCustomer.id;
	}

	if (assignedTo) {
		const isValidDriver = await validateActiveDriver(locals.supabase, assignedTo);
		if (!isValidDriver) {
			return json({ error: 'El repartidor seleccionado no es válido o no está activo.' }, 400);
		}
	}

	if (saleId) {
		const { data: sale } = await locals.supabase
			.from('sales')
			.select('id, status')
			.eq('id', saleId)
			.maybeSingle();

		if (!sale || sale.status !== 'completada') {
			return json({ error: 'La venta vinculada no existe o no está completada.' }, 400);
		}
	}

	const { data: created, error } = await locals.supabase
		.from('deliveries')
		.insert({
			sale_id: saleId || null,
			customer_id: customerId || null,
			customer_name: customerName.slice(0, 120),
			customer_phone: customerPhone,
			address: address.slice(0, 300),
			notes,
			assigned_to: assignedTo || null,
			status: 'pendiente',
		})
		.select('id')
		.single();

	if (error || !created) {
		if (error?.code === '42501') return json({ error: 'Sin permisos para crear entregas.' }, 403);
		if (error?.code === '23503') return json({ error: 'Venta, cliente o repartidor inválido.' }, 400);
		return json({ error: 'No se pudo crear la entrega.' }, 500);
	}

	// Resolver productos: manuales enviados o copiados automáticamente de la venta vinculada
	let itemsToInsert = parsedItems;
	if (itemsToInsert.length === 0 && saleId) {
		const { data: saleItems } = await locals.supabase
			.from('sale_items')
			.select('product_id, product_name, quantity, products(unit)')
			.eq('sale_id', saleId);

		if (Array.isArray(saleItems) && saleItems.length > 0) {
			itemsToInsert = saleItems.map((si) => {
				const prodRel = (si as { products?: { unit?: string } | Array<{ unit?: string }> | null })
					.products;
				const resolvedUnit = Array.isArray(prodRel) ? prodRel[0]?.unit : prodRel?.unit;
				return {
					product_id: si.product_id ?? null,
					product_name: String(si.product_name ?? 'Producto').slice(0, 160),
					quantity: Number(si.quantity ?? 1),
					unit: resolvedUnit ? String(resolvedUnit).trim().slice(0, 20) : 'pza',
					notes: null,
				};
			});
		}
	}

	if (itemsToInsert.length > 0) {
		const { error: insertItemsErr } = await locals.supabase.from('delivery_items').insert(
			itemsToInsert.map((item) => ({
				delivery_id: created.id,
				product_id: item.product_id,
				product_name: item.product_name,
				quantity: item.quantity,
				unit: item.unit,
				notes: item.notes,
			}))
		);

		if (insertItemsErr) {
			return json(
				{ error: 'La entrega se creó, pero no se pudieron guardar los productos.' },
				mapPgErrorStatus(insertItemsErr.code)
			);
		}
	}

	const { data, error: fetchErr } = await locals.supabase
		.from('deliveries')
		.select(COLUMNS)
		.eq('id', created.id)
		.single();

	if (fetchErr) {
		return json({ ok: true, delivery: { id: created.id } }, 201);
	}

	return json({ ok: true, delivery: data }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authErr = requireAuth(locals);
	if (authErr) return authErr;

	const role = locals.profile?.role;
	const body = await request.json().catch(() => null);
	const id = String(body?.id ?? '').trim();
	if (!id) return json({ error: 'Falta el ID de la entrega.' }, 400);

	const status = body?.status !== undefined ? String(body.status).trim() : undefined;
	if (status !== undefined && !ALLOWED_STATUSES.has(status)) {
		return json({ error: 'Estado inválido.' }, 400);
	}

	const { data: current, error: currentErr } = await locals.supabase
		.from('deliveries')
		.select('id, status, assigned_to')
		.eq('id', id)
		.maybeSingle();

	if (currentErr) {
		return json({ error: 'No se pudo consultar la entrega.' }, 500);
	}
	if (!current) {
		return json({ error: 'Entrega no encontrada o sin acceso.' }, 404);
	}

	if (role === 'repartidor' && current.assigned_to !== locals.user!.id) {
		return json({ error: 'No tienes permiso para actualizar esta entrega.' }, 403);
	}

	if (current.status === 'entregado' || current.status === 'cancelado') {
		return json(
			{ error: 'Esta entrega ya está finalizada o cancelada y no se puede modificar.' },
			400
		);
	}

	const updates: Record<string, unknown> = {};

	if (role === 'repartidor') {
		if (status !== 'en_camino' && status !== 'entregado') {
			return json({ error: 'Solo puedes cambiar el estado a En camino o Entregado.' }, 403);
		}
		if (status !== current.status && !ALLOWED_TRANSITIONS[current.status]?.includes(status)) {
			return json(
				{
					error: `No se puede cambiar una entrega de "${formatStatus(current.status)}" a "${formatStatus(status)}".`,
				},
				400
			);
		}
		updates.status = status;
		if (status === 'entregado' && current.status !== 'entregado') {
			updates.delivered_at = new Date().toISOString();
		}
	} else if (role === 'admin' || role === 'almacen') {
		if (status !== undefined) {
			if (status !== current.status && !ALLOWED_TRANSITIONS[current.status]?.includes(status)) {
				return json(
					{
						error: `Transición de estado inválida: "${formatStatus(current.status)}" → "${formatStatus(status)}".`,
					},
					400
				);
			}
			updates.status = status;
			if (status === 'entregado' && current.status !== 'entregado') {
				updates.delivered_at = new Date().toISOString();
			} else if (status !== 'entregado' && current.status === 'entregado') {
				updates.delivered_at = null;
			}
		}
		if (body?.assigned_to !== undefined) {
			const nextAssignedTo = body.assigned_to ? String(body.assigned_to).trim() : null;
			if (nextAssignedTo) {
				const isValidDriver = await validateActiveDriver(locals.supabase, nextAssignedTo);
				if (!isValidDriver) {
					return json({ error: 'El repartidor seleccionado no es válido o no está activo.' }, 400);
				}
			}
			updates.assigned_to = nextAssignedTo;
		}
		if (body?.notes !== undefined) {
			updates.notes = body.notes ? String(body.notes).trim().slice(0, 400) : null;
		}
		if (body?.items !== undefined) {
			if (current.status === 'entregado' || current.status === 'cancelado') {
				return json(
					{ error: 'No se pueden editar productos de una entrega finalizada o cancelada.' },
					400
				);
			}
			const { items: parsedItems, error: itemsErr } = parseDeliveryItems(body.items);
			if (itemsErr) return json({ error: itemsErr }, 400);

			const { error: delErr } = await locals.supabase
				.from('delivery_items')
				.delete()
				.eq('delivery_id', id);
			if (delErr) {
				return json(
					{ error: 'No se pudieron actualizar los productos de la entrega.' },
					mapPgErrorStatus(delErr.code)
				);
			}
			if (parsedItems.length > 0) {
				const { error: insErr } = await locals.supabase.from('delivery_items').insert(
					parsedItems.map((item) => ({
						delivery_id: id,
						product_id: item.product_id,
						product_name: item.product_name,
						quantity: item.quantity,
						unit: item.unit,
						notes: item.notes,
					}))
				);
				if (insErr) {
					return json(
						{ error: 'No se pudieron guardar los nuevos productos de la entrega.' },
						mapPgErrorStatus(insErr.code)
					);
				}
			}
		}
	} else {
		return json({ error: 'No tienes permiso para actualizar entregas.' }, 403);
	}

	if (Object.keys(updates).length === 0 && body?.items === undefined) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	let updateQuery =
		Object.keys(updates).length > 0
			? locals.supabase.from('deliveries').update(updates).eq('id', id)
			: locals.supabase.from('deliveries').select(COLUMNS).eq('id', id);
	if (role === 'repartidor') {
		updateQuery = updateQuery.eq('assigned_to', locals.user!.id);
	}

	const { data, error } =
		Object.keys(updates).length > 0
			? await updateQuery.select(COLUMNS).maybeSingle()
			: await updateQuery.maybeSingle();

	if (error) {
		if (error.code === '42501') return json({ error: 'Sin permisos para modificar esta entrega.' }, 403);
		return json({ error: 'No se pudo actualizar la entrega.' }, 500);
	}
	if (!data) {
		return json({ error: 'Entrega no encontrada o sin acceso.' }, 404);
	}

	return json({ ok: true, delivery: data }, 200);
};
