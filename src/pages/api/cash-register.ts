import type { APIRoute } from 'astro';
import { json, requireRole } from '../../lib/http';

const requireCashAccess = (locals: App.Locals) =>
	requireRole(locals, ['admin', 'cajero'], 'Solo administrador o cajero pueden operar caja.');

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requireCashAccess(locals);
	if (authErr) return authErr;

	const { data, error } = await locals.supabase
		.from('cash_registers')
		.select(
			'id, opened_by, opened_at, opening_amount, closed_by, closed_at, expected_amount, counted_amount, difference, status, profiles:opened_by(full_name, username, email)'
		)
		.order('opened_at', { ascending: false })
		.limit(30);

	if (error) {
		return json({ error: 'No se pudieron cargar los turnos de caja.' }, 500);
	}

	return json({ ok: true, registers: data ?? [] }, 200);
};

export const POST: APIRoute = async ({ request, locals }) => {
	const authErr = requireCashAccess(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const action = String(body?.action ?? '').trim();

	if (action === 'open') {
		const openingAmount = Number(body?.opening_amount ?? 0);
		if (!Number.isFinite(openingAmount) || openingAmount < 0) {
			return json({ error: 'El fondo inicial debe ser mayor o igual a 0.' }, 400);
		}

		// Evitar que el mismo usuario abra dos turnos simultáneamente
		const { data: existing } = await locals.supabase
			.from('cash_registers')
			.select('id')
			.eq('opened_by', locals.user!.id)
			.eq('status', 'abierta')
			.maybeSingle();

		if (existing) {
			return json({ error: 'Ya tienes una caja abierta. Ciérrala antes de abrir otra.' }, 409);
		}

		const { data, error } = await locals.supabase
			.from('cash_registers')
			.insert({
				opened_by: locals.user!.id,
				opening_amount: Math.round(openingAmount * 100) / 100,
				status: 'abierta',
			})
			.select('*')
			.single();

		if (error) {
			return json({ error: 'No se pudo abrir la caja.' }, 500);
		}

		return json({ ok: true, register: data }, 201);
	}

	if (action === 'movement') {
		const registerId = String(body?.cash_register_id ?? '').trim();
		const type = String(body?.type ?? '').trim();
		const amount = Number(body?.amount ?? 0);
		const reason = String(body?.reason ?? '').trim();

		if (!registerId) return json({ error: 'Falta el ID de la caja abierta.' }, 400);
		if (type !== 'ingreso' && type !== 'retiro') {
			return json({ error: 'Tipo inválido. Usa ingreso o retiro.' }, 400);
		}
		if (!Number.isFinite(amount) || amount <= 0) {
			return json({ error: 'El monto debe ser mayor a 0.' }, 400);
		}
		if (!reason) return json({ error: 'El motivo es obligatorio.' }, 400);

		const { data: reg, error: regErr } = await locals.supabase
			.from('cash_registers')
			.select('id, opened_by, status')
			.eq('id', registerId)
			.maybeSingle();

		if (regErr || !reg) {
			return json({ error: 'Caja no encontrada.' }, 404);
		}
		if (reg.opened_by !== locals.user!.id && locals.profile?.role !== 'admin') {
			return json({ error: 'No tienes permiso para registrar movimientos en esta caja.' }, 403);
		}
		if (reg.status !== 'abierta') {
			return json({ error: 'Solo se pueden registrar movimientos en una caja abierta.' }, 400);
		}

		const { data, error } = await locals.supabase
			.from('cash_movements')
			.insert({
				cash_register_id: registerId,
				type,
				amount: Math.round(amount * 100) / 100,
				reason: reason.slice(0, 300),
				created_by: locals.user!.id,
			})
			.select('*')
			.single();

		if (error) {
			if (error.code === '42501') {
				return json({ error: 'No tienes permiso para registrar movimientos en esta caja.' }, 403);
			}
			return json({ error: 'No se pudo registrar el movimiento de efectivo.' }, 500);
		}

		return json({ ok: true, movement: data }, 201);
	}

	if (action === 'close') {
		const registerId = String(body?.cash_register_id ?? '').trim();
		const countedAmount = Number(body?.counted_amount);

		if (!registerId) return json({ error: 'Falta el ID de la caja.' }, 400);
		if (!Number.isFinite(countedAmount) || countedAmount < 0) {
			return json({ error: 'Ingresa el efectivo contado (mayor o igual a 0).' }, 400);
		}

		const { data: reg, error: regErr } = await locals.supabase
			.from('cash_registers')
			.select('*')
			.eq('id', registerId)
			.maybeSingle();

		if (regErr || !reg) {
			return json({ error: 'Caja no encontrada.' }, 404);
		}
		if (reg.opened_by !== locals.user!.id && locals.profile?.role !== 'admin') {
			return json({ error: 'No tienes permiso para cerrar esta caja.' }, 403);
		}
		if (reg.status !== 'abierta') {
			return json({ error: 'Esta caja ya está cerrada.' }, 400);
		}

		// Calcular monto esperado en servidor usando sale_payments (con fallback legado)
		const [cashSalesRes, movementsRes] = await Promise.all([
			locals.supabase
				.from('sales')
				.select('id, payment_method, total, sale_payments(method, amount)')
				.eq('cash_register_id', registerId)
				.eq('status', 'completada'),
			locals.supabase
				.from('cash_movements')
				.select('type, amount')
				.eq('cash_register_id', registerId),
		]);

		const cashSalesTotal = (cashSalesRes.data ?? []).reduce((sum, s) => {
			const payments = Array.isArray(s.sale_payments) ? s.sale_payments : [];
			if (payments.length > 0) {
				const cashPortion = payments
					.filter((p) => p.method === 'efectivo')
					.reduce((pSum, p) => pSum + Number(p.amount ?? 0), 0);
				return sum + cashPortion;
			}
			return s.payment_method === 'efectivo' ? sum + Number(s.total ?? 0) : sum;
		}, 0);
		const ingresos = (movementsRes.data ?? [])
			.filter((m) => m.type === 'ingreso')
			.reduce((sum, m) => sum + Number(m.amount ?? 0), 0);
		const retiros = (movementsRes.data ?? [])
			.filter((m) => m.type === 'retiro')
			.reduce((sum, m) => sum + Number(m.amount ?? 0), 0);

		const expected =
			Math.round((Number(reg.opening_amount) + cashSalesTotal + ingresos - retiros) * 100) / 100;
		const counted = Math.round(countedAmount * 100) / 100;
		const difference = Math.round((counted - expected) * 100) / 100;

		const { data: closed, error: closeErr } = await locals.supabase
			.from('cash_registers')
			.update({
				status: 'cerrada',
				closed_by: locals.user!.id,
				closed_at: new Date().toISOString(),
				expected_amount: expected,
				counted_amount: counted,
				difference,
			})
			.eq('id', registerId)
			.eq('status', 'abierta')
			.select('*')
			.maybeSingle();

		if (closeErr) {
			return json({ error: 'No se pudo cerrar el turno de caja.' }, 500);
		}
		if (!closed) {
			return json({ error: 'Esta caja ya fue cerrada previamente.' }, 409);
		}

		return json({ ok: true, register: closed }, 200);
	}

	return json({ error: 'Acción inválida. Usa apertura, movimiento o cierre de caja.' }, 400);
};
