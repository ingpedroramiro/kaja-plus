import { defineMiddleware } from 'astro:middleware';
import { createSupabaseServerClient } from './lib/supabase';

const PROTECTED_PREFIXES = ['/dashboard', '/admin'];
const ADMIN_PREFIXES = ['/admin', '/api/admin'];

export const onRequest = defineMiddleware(async ({ request, cookies, locals, url, redirect }, next) => {
	const supabase = createSupabaseServerClient({ request, cookies });
	locals.supabase = supabase;
	locals.user = null;
	locals.session = null;
	locals.profile = null;

	// Verificamos el JWT contra Supabase Auth (no confiamos solo en la cookie cruda).
	const {
		data: { user },
		error: userError,
	} = await supabase.auth.getUser();

	if (!userError && user) {
		locals.user = user;

		const {
			data: { session },
		} = await supabase.auth.getSession();
		locals.session = session ?? null;

		const { data: profile } = await supabase
			.from('profiles')
			.select('id, email, full_name, username, role, is_active, created_at, updated_at')
			.eq('id', user.id)
			.maybeSingle();

		if (profile && profile.is_active === false) {
			await supabase.auth.signOut();
			if (url.pathname.startsWith('/api/')) {
				return new Response(
					JSON.stringify({ error: 'Tu cuenta está desactivada. Contacta al administrador.' }),
					{
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					}
				);
			}
			return redirect(
				`/login?error=${encodeURIComponent('Tu cuenta está desactivada. Contacta al administrador.')}`,
				302
			);
		}

		locals.profile = profile ?? null;
	}

	const isProtected = PROTECTED_PREFIXES.some(
		(prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)
	);

	if (isProtected && !locals.user) {
		return redirect('/login', 302);
	}

	const isAdminRoute = ADMIN_PREFIXES.some(
		(prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)
	);

	if (isAdminRoute) {
		if (!locals.user) {
			if (url.pathname.startsWith('/api/')) {
				return new Response(JSON.stringify({ error: 'No autenticado.' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			return redirect('/login', 302);
		}
		if (locals.profile?.role !== 'admin') {
			if (url.pathname.startsWith('/api/')) {
				return new Response(JSON.stringify({ error: 'Se requiere rol de administrador.' }), {
					status: 403,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			return redirect('/dashboard', 302);
		}
	}

	if (url.pathname === '/login' && locals.user) {
		return redirect('/dashboard', 302);
	}

	return next();
});
