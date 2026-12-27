import type { APIRoute } from 'astro';
import {
	LOGIN_ERROR_MESSAGES,
	USERNAME_REGEX,
	getLoginErrorCode,
	type LoginErrorCode,
} from '../../../lib/auth';
import { checkRateLimit, resetRateLimit } from '../../../lib/rate-limit';
import { createSupabaseAdminClient } from '../../../lib/supabase';

export const POST: APIRoute = async ({ request, locals, redirect }) => {
	const contentType = request.headers.get('content-type') ?? '';
	const wantsJson = request.headers.get('accept')?.includes('application/json') ?? false;

	let identifier = '';
	let password = '';

	if (contentType.includes('application/json')) {
		const body = await request.json().catch(() => ({}));
		identifier = String(body?.identifier ?? body?.email ?? '').trim();
		password = String(body?.password ?? '');
	} else {
		const formData = await request.formData();
		identifier = String(formData.get('identifier') ?? formData.get('email') ?? '').trim();
		password = String(formData.get('password') ?? '');
	}

	const fail = (
		code: LoginErrorCode,
		status: number,
		extraHeaders?: Record<string, string>
	) => {
		if (wantsJson) {
			return new Response(JSON.stringify({ error: LOGIN_ERROR_MESSAGES[code], code }), {
				status,
				headers: { 'Content-Type': 'application/json', ...extraHeaders },
			});
		}
		const response = redirect(
			`/login?error=${encodeURIComponent(code)}&identifier=${encodeURIComponent(identifier)}`,
			303
		);
		if (extraHeaders) {
			for (const [key, value] of Object.entries(extraHeaders)) {
				response.headers.set(key, value);
			}
		}
		return response;
	};

	const clientIp =
		request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
	const rateLimitKey = identifier
		? `login:${clientIp}:${identifier.toLowerCase()}`
		: `login:${clientIp}`;
	const rateLimit = checkRateLimit(rateLimitKey);

	if (!rateLimit.allowed) {
		return fail('rate_limited', 429, {
			'Retry-After': String(rateLimit.retryAfterSeconds),
		});
	}

	if (!identifier || !password) {
		return fail('missing_fields', 400);
	}

	let emailToSignIn = identifier;

	if (!identifier.includes('@')) {
		const adminClient = createSupabaseAdminClient();
		if (!adminClient) {
			return fail('missing_secret_key', 503);
		}

		const normalizedUsername = identifier.toLowerCase();
		if (!USERNAME_REGEX.test(normalizedUsername)) {
			return fail('invalid_credentials', 401);
		}

		// Coincidencia exacta (evita comodines SQL % y _ de .ilike).
		const { data: profile, error: lookupError } = await adminClient
			.from('profiles')
			.select('email')
			.eq('username', normalizedUsername)
			.maybeSingle();

		if (lookupError || !profile?.email) {
			return fail('invalid_credentials', 401);
		}

		emailToSignIn = profile.email;
	}

	// Autenticamos primero para no filtrar si un alias existe o está desactivado sin contraseña válida.
	const { error } = await locals.supabase.auth.signInWithPassword({
		email: emailToSignIn,
		password,
	});

	if (error) {
		const rawCode = getLoginErrorCode(error.message);
		const code: LoginErrorCode =
			rawCode === 'inactive' || rawCode === 'email_unconfirmed'
				? 'invalid_credentials'
				: rawCode;
		return fail(code, 401);
	}

	resetRateLimit(rateLimitKey);

	if (wantsJson) {
		return new Response(JSON.stringify({ ok: true, redirectTo: '/dashboard' }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	return redirect('/dashboard', 303);
};
