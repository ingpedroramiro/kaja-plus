import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../lib/audit';
import { getAppTimeZone, isValidTimeZone } from '../../../lib/format';
import { getBusinessSettings, invalidateBusinessSettingsCache } from '../../../lib/settings';
import { json, mapPgErrorStatus, PHONE_REGEX, requireAdmin } from '../../../lib/http';

export const GET: APIRoute = async ({ locals }) => {
	const authErr = requireAdmin(locals);
	if (authErr) return authErr;

	const settings = await getBusinessSettings(locals.supabase);
	return json({ ok: true, settings }, 200);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authErr = requireAdmin(locals);
	if (authErr) return authErr;

	const body = await request.json().catch(() => null);
	const businessName = String(body?.business_name ?? '').trim();
	const address = body?.address ? String(body.address).trim().slice(0, 300) : null;
	const phone = body?.phone ? String(body.phone).trim().slice(0, 40) : null;
	const taxId = body?.tax_id ? String(body.tax_id).trim().slice(0, 40) : null;
	const ticketFooter = body?.ticket_footer
		? String(body.ticket_footer).trim().slice(0, 240)
		: null;
	const ticketWidth = body?.ticket_width === '58mm' ? '58mm' : '80mm';
	const taxEnabled = Boolean(body?.tax_enabled);
	const rawTaxRate =
		body?.default_tax_rate === undefined ||
		body?.default_tax_rate === null ||
		String(body.default_tax_rate).trim() === ''
			? 16
			: Number(body.default_tax_rate);
	const rawTimezone =
		body?.timezone !== undefined && body?.timezone !== null
			? String(body.timezone).trim()
			: getAppTimeZone();
	const rawPageSize =
		body?.page_size === undefined ||
		body?.page_size === null ||
		String(body.page_size).trim() === ''
			? 20
			: Number(body.page_size);

	if (!businessName) {
		return json({ error: 'El nombre del negocio es obligatorio.' }, 400);
	}
	if (phone && !PHONE_REGEX.test(phone)) {
		return json({ error: 'El formato del teléfono no es válido.' }, 400);
	}
	if (!Number.isFinite(rawTaxRate) || rawTaxRate < 0 || rawTaxRate > 100) {
		return json({ error: 'La tasa de IVA por defecto debe estar entre 0 y 100.' }, 400);
	}
	if (!isValidTimeZone(rawTimezone)) {
		return json({ error: 'La zona horaria seleccionada no es válida.' }, 400);
	}
	if (!Number.isInteger(rawPageSize) || rawPageSize < 5 || rawPageSize > 200) {
		return json({ error: 'Los registros por página deben ser un entero entre 5 y 200.' }, 400);
	}
	const defaultTaxRate = Math.round(rawTaxRate * 100) / 100;

	const { data, error } = await locals.supabase
		.from('business_settings')
		.upsert(
			{
				id: 1,
				business_name: businessName.slice(0, 120),
				address,
				phone,
				tax_id: taxId,
				ticket_footer: ticketFooter,
				ticket_width: ticketWidth,
				tax_enabled: taxEnabled,
				default_tax_rate: defaultTaxRate,
				timezone: rawTimezone,
				page_size: rawPageSize,
				updated_by: locals.user!.id,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'id' }
		)
		.select(
			'id, business_name, address, phone, tax_id, ticket_footer, ticket_width, tax_enabled, default_tax_rate, timezone, page_size, updated_at'
		)
		.single();

	if (error) {
		const status = mapPgErrorStatus(error.code);
		return json(
			{
				error:
					status === 403
						? 'No tienes permiso para actualizar la configuración.'
						: 'No se pudo guardar la configuración del negocio.',
			},
			status
		);
	}

	invalidateBusinessSettingsCache();

	await logAuditEvent(locals, {
		action: 'settings.update',
		entityType: 'business_settings',
		entityId: '1',
		details: {
			business_name: data.business_name,
			tax_enabled: data.tax_enabled,
			default_tax_rate: data.default_tax_rate,
			ticket_width: data.ticket_width,
			timezone: data.timezone,
			page_size: data.page_size,
		},
	});

	return json({ ok: true, settings: data }, 200);
};
