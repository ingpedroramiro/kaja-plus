import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { json, requireAuth } from '../../../lib/http';
import { checkRateLimit, resetRateLimit } from '../../../lib/rate-limit';

function createEphemeralAuthClient() {
	const supabaseUrl =
		import.meta.env.PUBLIC_SUPABASE_URL ?? process.env.PUBLIC_SUPABASE_URL;
	const supabasePublishableKey =
		import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
		process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

	if (!supabaseUrl || !supabasePublishableKey) {
		return null;
	}

	return createClient(supabaseUrl, supabasePublishableKey, {
		auth: {
			autoRefreshToken: false,
			persistSession: false,
		},
	});
}

function mapPasswordError(message?: string): string {
	const normalized = (message ?? '').toLowerCase();
	if (normalized.includes('invalid') && normalized.includes('password')) {
		return 'La contraseña actual es incorrecta.';
	}
	if (normalized.includes('different') || normalized.includes('same password')) {
		return 'La nueva contraseña debe ser diferente a la actual.';
	}
	if (normalized.includes('at least') || normalized.includes('weak')) {
		return 'La nueva contraseña no cumple los requisitos mínimos de seguridad.';
	}
	if (normalized.includes('rate limit') || normalized.includes('too many')) {
		return 'Demasiados intentos. Espera un momento e intenta de nuevo.';
	}
	return 'No se pudo actualizar la contraseña. Verifica tu contraseña actual e intenta de nuevo.';
}

export const POST: APIRoute = async ({ request, locals }) => {
	const authError = requireAuth(locals);
	if (authError) return authError;

	const rateKey = `password:${locals.user!.id}`;
	const rate = checkRateLimit(rateKey, 5, 15 * 60 * 1000);
	if (!rate.allowed) {
		return new Response(
			JSON.stringify({ error: 'Demasiados intentos. Espera un momento e intenta de nuevo.' }),
			{
				status: 429,
				headers: {
					'Content-Type': 'application/json',
					'Retry-After': String(rate.retryAfterSeconds),
				},
			}
		);
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'Solicitud inválida.' }, 400);
	}

	const currentPassword =
		typeof body.current_password === 'string' ? body.current_password : '';
	const newPassword = typeof body.new_password === 'string' ? body.new_password : '';
	const hasConfirmPassword =
		Object.prototype.hasOwnProperty.call(body, 'confirm_password') &&
		body.confirm_password !== undefined &&
		body.confirm_password !== null;
	const confirmPassword =
		typeof body.confirm_password === 'string' ? body.confirm_password : '';

	if (!currentPassword) {
		return json({ error: 'Ingresa tu contraseña actual.' }, 400);
	}

	if (newPassword.length < 6) {
		return json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' }, 400);
	}

	if (newPassword === currentPassword) {
		return json({ error: 'La nueva contraseña debe ser diferente a la actual.' }, 400);
	}

	if (hasConfirmPassword && newPassword !== confirmPassword) {
		return json({ error: 'La confirmación no coincide con la nueva contraseña.' }, 400);
	}

	// Verificar explícitamente la contraseña actual en servidor (no depender del toggle en Dashboard Auth)
	const userEmail = locals.user?.email;
	const verifier = createEphemeralAuthClient();
	if (!userEmail || !verifier) {
		return json({ error: 'No se pudo verificar tu contraseña actual en este momento.' }, 503);
	}

	const { error: verifyError } = await verifier.auth.signInWithPassword({
		email: userEmail,
		password: currentPassword,
	});
	if (verifyError) {
		return json({ error: 'La contraseña actual es incorrecta.' }, 400);
	}

	const { error } = await locals.supabase.auth.updateUser({
		password: newPassword,
		current_password: currentPassword,
	});

	if (error) {
		return json({ error: mapPasswordError(error.message) }, 400);
	}

	resetRateLimit(rateKey);
	await locals.supabase.auth.signOut({ scope: 'others' });

	return json({ ok: true });
};
