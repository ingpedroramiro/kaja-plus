import { createServerClient, parseCookieHeader, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';

function getSupabaseEnv() {
	const supabaseUrl =
		import.meta.env.PUBLIC_SUPABASE_URL ?? process.env.PUBLIC_SUPABASE_URL;
	const supabasePublishableKey =
		import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
		process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

	if (!supabaseUrl || !supabasePublishableKey) {
		throw new Error(
			'Faltan variables de entorno de Supabase: PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_PUBLISHABLE_KEY.'
		);
	}

	return { supabaseUrl, supabasePublishableKey };
}

export function createSupabaseServerClient({
	request,
	cookies,
	onHeaders,
}: {
	request: Request;
	cookies: AstroCookies;
	onHeaders?: (headers: Record<string, string>) => void;
}) {
	const { supabaseUrl, supabasePublishableKey } = getSupabaseEnv();
	const isHttps =
		request.url.startsWith('https://') ||
		request.headers.get('x-forwarded-proto') === 'https';

	return createServerClient(supabaseUrl, supabasePublishableKey, {
		cookies: {
			getAll() {
				return parseCookieHeader(request.headers.get('Cookie') ?? '').map(
					({ name, value }) => ({ name, value: value ?? '' })
				);
			},
			setAll(
				cookiesToSet: { name: string; value: string; options: CookieOptions }[],
				headers?: Record<string, string>
			) {
				for (const { name, value, options } of cookiesToSet) {
					cookies.set(name, value, {
						...options,
						path: options.path ?? '/',
						httpOnly: true,
						sameSite: 'lax',
						secure: isHttps,
					});
				}
				if (headers && onHeaders) {
					onHeaders(headers);
				}
			},
		},
	});
}

/**
 * Cliente privilegiado solo para operaciones del lado servidor
 * (p. ej. resolver username -> email en /api/auth/login o gestión de usuarios admin).
 * Nunca debe exponerse al navegador ni usar prefijo PUBLIC_.
 */
export function createSupabaseAdminClient() {
	const supabaseUrl =
		import.meta.env.PUBLIC_SUPABASE_URL ?? process.env.PUBLIC_SUPABASE_URL;
	const secretKey =
		import.meta.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SECRET_KEY;

	if (!supabaseUrl || !secretKey) {
		return null;
	}

	return createClient(supabaseUrl, secretKey, {
		auth: {
			autoRefreshToken: false,
			persistSession: false,
		},
	});
}
