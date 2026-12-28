import type { APIRoute } from 'astro';
import { getBusinessSettings } from '../../../lib/settings';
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

	if (!businessName) {
		return json({ error: 'El nombre del negocio es obligatorio.' }, 400);
	}
	if (phone && !PHONE_REGEX.test(phone)) {
		return json({ error: 'El formato del teléfono no es válido.' }, 400);
	}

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
				updated_by: locals.user!.id,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'id' }
		)
		.select('id, business_name, address, phone, tax_id, ticket_footer, ticket_width, updated_at')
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

	return json({ ok: true, settings: data }, 200);
};
