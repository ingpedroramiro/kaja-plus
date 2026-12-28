import type { AppRole } from './auth';

export const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const PHONE_REGEX = /^[0-9+\-\s()]{3,40}$/;

export function json(body: Record<string, unknown>, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

export function requireAuth(locals: App.Locals): Response | null {
	if (!locals.user) {
		return json({ error: 'No autenticado.' }, 401);
	}
	if (!locals.profile || locals.profile.is_active === false) {
		return json({ error: 'Tu cuenta no está activa o no tiene un perfil válido.' }, 403);
	}
	return null;
}

export function requireRole(
	locals: App.Locals,
	allowedRoles: readonly AppRole[],
	errorMessage = 'No tienes permiso para realizar esta acción.'
): Response | null {
	const authError = requireAuth(locals);
	if (authError) return authError;
	if (!allowedRoles.includes(locals.profile!.role)) {
		return json({ error: errorMessage }, 403);
	}
	return null;
}

export function requireAdmin(locals: App.Locals): Response | null {
	return requireRole(locals, ['admin'], 'Se requiere rol de administrador.');
}

export function isValidDateParam(value?: string | null): value is string {
	return Boolean(value && DATE_ISO_REGEX.test(value));
}

export function getPageSize(raw?: string | number | null, fallback = 20): number {
	const hasExplicit = raw !== undefined && raw !== null && String(raw).trim() !== '';
	const value = hasExplicit
		? raw
		: (typeof process !== 'undefined' ? process.env?.DEFAULT_PAGE_SIZE : undefined);
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < 5 || parsed > 200) {
		return fallback;
	}
	return parsed;
}

export function sanitizeFilenamePart(value?: string | null, fallback = 'todos'): string {
	if (!value) return fallback;
	const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
	return cleaned || fallback;
}

export function sanitizePhoneHref(phone?: string | null): string | null {
	if (!phone) return null;
	const trimmed = phone.trim();
	if (!PHONE_REGEX.test(trimmed)) return null;
	return `tel:${trimmed.replace(/\s+/g, '')}`;
}

/**
 * Construye un enlace seguro `https://wa.me/...` a partir de un teléfono.
 * Si tiene exactamente 10 dígitos (formato local México), antepone `52`.
 */
export function sanitizeWhatsAppHref(
	phone?: string | null,
	message?: string | null
): string | null {
	if (!phone) return null;
	const trimmed = phone.trim();
	if (!PHONE_REGEX.test(trimmed)) return null;
	const digits = trimmed.replace(/\D/g, '');
	if (digits.length < 10 || digits.length > 15) return null;
	const fullNumber = digits.length === 10 ? `52${digits}` : digits;
	const base = `https://wa.me/${fullNumber}`;
	const cleanMsg = message?.trim();
	return cleanMsg ? `${base}?text=${encodeURIComponent(cleanMsg)}` : base;
}

/**
 * Serializa datos JSON para incrustarlos de forma segura dentro de un
 * `<script type="application/json" set:html={...}>` en Astro, evitando
 * cierres prematuros de `</script>` y caracteres de control JS.
 */
export function safeJsonForScript(data: unknown): string {
	return JSON.stringify(data)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

/**
 * Escapa contenido de texto antes de insertarlo en plantillas HTML.
 */
export function escapeHtml(value: unknown): string {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function mapPgErrorStatus(code?: string): number {
	switch (code) {
		case '23505':
			return 409;
		case '23503':
		case '22023':
		case '22P02':
			return 400;
		case '42501':
			return 403;
		case 'P0002':
			return 404;
		default:
			return 500;
	}
}
