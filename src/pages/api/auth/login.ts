import type { APIRoute } from 'astro';
import { translateAuthError } from '../../../lib/auth';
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

	const fail = (message: string, status: number) => {
		if (wantsJson) {
			return new Response(JSON.stringify({ error: message }), {
				status,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		return redirect(
			`/login?error=${encodeURIComponent(message)}&identifier=${encodeURIComponent(identifier)}`,
			303
		);
	};

	if (!identifier || !password) {
		return fail('Ingresa tu usuario o correo electrónico y contraseña.', 400);
	}

	let emailToSignIn = identifier;

	if (!identifier.includes('@')) {
		const adminClient = createSupabaseAdminClient();
		if (!adminClient) {
			return fail(
				'El inicio de sesión con usuario requiere configurar SUPABASE_SECRET_KEY en el servidor (.env). Mientras tanto, ingresa con tu correo electrónico.',
				503
			);
		}

		const normalizedUsername = identifier.toLowerCase();
		const { data: profile, error: lookupError } = await adminClient
			.from('profiles')
			.select('email, is_active')
			.ilike('username', normalizedUsername)
			.maybeSingle();

		if (lookupError || !profile?.email) {
			return fail('Usuario, correo o contraseña incorrectos.', 401);
		}

		if (profile.is_active === false) {
			return fail('Tu cuenta está desactivada. Contacta al administrador.', 403);
		}

		emailToSignIn = profile.email;
	}

	const { error } = await locals.supabase.auth.signInWithPassword({
		email: emailToSignIn,
		password,
	});

	if (error) {
		const message = identifier.includes('@')
			? translateAuthError(error.message)
			: error.message.toLowerCase().includes('invalid login credentials')
				? 'Usuario, correo o contraseña incorrectos.'
				: translateAuthError(error.message);
		return fail(message, 401);
	}

	if (wantsJson) {
		return new Response(JSON.stringify({ ok: true, redirectTo: '/dashboard' }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	}

	return redirect('/dashboard', 303);
};
