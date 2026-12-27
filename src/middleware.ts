import { defineMiddleware } from 'astro:middleware';
import { createSupabaseServerClient } from './lib/supabase';

const PROTECTED_PREFIXES = [
	'/dashboard',
	'/admin',
	'/categorias',
	'/productos',
	'/inventario',
	'/pos',
	'/caja',
	'/ventas',
	'/entregas',
	'/reportes',
];
const ADMIN_PREFIXES = ['/admin', '/api/admin', '/reportes', '/api/reports-csv'];
const CSRF_PROTECTED_PREFIXES = [
	'/api/auth/logout',
	'/api/admin',
	'/api/categories',
	'/api/products',
	'/api/inventory',
	'/api/sales',
	'/api/cash-register',
	'/api/deliveries',
];
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function matchesPrefix(pathname: string, prefix: string): boolean {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isCrossOriginRequest(request: Request, expectedOrigin: string): boolean {
	const secFetchSite = request.headers.get('sec-fetch-site');
	if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
		return true;
	}
	const origin = request.headers.get('origin');
	if (origin && origin !== expectedOrigin) {
		return true;
	}
	return false;
}

export const onRequest = defineMiddleware(
	async ({ request, cookies, locals, url, redirect }, next) => {
		const normalizedPath = url.pathname.replace(/\/+/g, '/');

		// Defensa CSRF adicional para mutaciones JSON (security.checkOrigin de Astro no las cubre).
		const needsCsrfCheck = CSRF_PROTECTED_PREFIXES.some((prefix) =>
			matchesPrefix(normalizedPath, prefix)
		);
		if (
			needsCsrfCheck &&
			UNSAFE_METHODS.has(request.method) &&
			isCrossOriginRequest(request, url.origin)
		) {
			return new Response(JSON.stringify({ error: 'Origen no autorizado.' }), {
				status: 403,
				headers: { 'Content-Type': 'application/json' },
			});
		}

		const pendingHeaders: Record<string, string> = {};
		const supabase = createSupabaseServerClient({
			request,
			cookies,
			onHeaders(headers) {
				Object.assign(pendingHeaders, headers);
			},
		});

		locals.supabase = supabase;
		locals.user = null;
		locals.session = null;
		locals.profile = null;

		const rawCookies = request.headers.get('Cookie') ?? '';
		const hasSupabaseCookie = rawCookies.includes('sb-');

		// Solo contactamos a Supabase Auth si existe una cookie de sesión.
		if (hasSupabaseCookie) {
			const {
				data: { user },
				error: userError,
			} = await supabase.auth.getUser();

			if (!userError && user) {
				locals.user = user;

				const { data: profile } = await supabase
					.from('profiles')
					.select('id, email, full_name, username, role, is_active, created_at, updated_at')
					.eq('id', user.id)
					.maybeSingle();

				if (profile && profile.is_active === false) {
					await supabase.auth.signOut();
					if (normalizedPath.startsWith('/api/')) {
						return new Response(
							JSON.stringify({
								error: 'Tu cuenta está desactivada. Contacta al administrador.',
							}),
							{
								status: 403,
								headers: { 'Content-Type': 'application/json' },
							}
						);
					}
					return redirect('/login?error=inactive', 302);
				}

				locals.profile = profile ?? null;
			}
		}

		const isProtected = PROTECTED_PREFIXES.some((prefix) =>
			matchesPrefix(normalizedPath, prefix)
		);
		const isAdminRoute = ADMIN_PREFIXES.some((prefix) =>
			matchesPrefix(normalizedPath, prefix)
		);

		if (isProtected || isAdminRoute) {
			if (!locals.user) {
				if (normalizedPath.startsWith('/api/')) {
					return new Response(JSON.stringify({ error: 'No autenticado.' }), {
						status: 401,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				return redirect('/login', 302);
			}

			if (!locals.profile || locals.profile.is_active === false) {
				if (normalizedPath.startsWith('/api/')) {
					return new Response(
						JSON.stringify({
							error: 'Tu cuenta no está activa o no tiene un perfil válido.',
						}),
						{
							status: 403,
							headers: { 'Content-Type': 'application/json' },
						}
					);
				}
				return redirect('/login?error=inactive', 302);
			}
		}

		if (isAdminRoute && locals.profile?.role !== 'admin') {
			if (normalizedPath.startsWith('/api/')) {
				return new Response(
					JSON.stringify({ error: 'Se requiere rol de administrador.' }),
					{
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					}
				);
			}
			return redirect('/dashboard', 302);
		}

		if (
			normalizedPath === '/login' &&
			locals.user &&
			locals.profile &&
			locals.profile.is_active !== false
		) {
			return redirect('/dashboard', 302);
		}

		const response = await next();

		// Propagar cabeceras anti-caché emitidas por @supabase/ssr cuando se escriben cookies.
		for (const [key, value] of Object.entries(pendingHeaders)) {
			response.headers.set(key, value);
		}

		return response;
	}
);
