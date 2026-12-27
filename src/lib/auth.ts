export const USER_ROLES = ['admin', 'cajero', 'almacen', 'repartidor'] as const;
export type AppRole = (typeof USER_ROLES)[number];

export const ROLE_LABELS: Record<AppRole, string> = {
	admin: 'Administrador',
	cajero: 'Cajero',
	almacen: 'Almacén',
	repartidor: 'Repartidor',
};

export function getRoleLabel(role?: string | null): string {
	if (!role) return 'Cajero';
	return ROLE_LABELS[role as AppRole] ?? role;
}

export interface JwtClaims {
	sub?: string;
	email?: string;
	role?: string;
	iss?: string;
	iat?: number;
	exp?: number;
}

/**
 * Decodifica el payload del JWT solo para mostrar metadata informativa en UI.
 * Nunca sustituye la verificacion en servidor via `supabase.auth.getUser()`.
 */
export function decodeJwtPayload(token: string): JwtClaims | null {
	try {
		const parts = token.split('.');
		if (parts.length !== 3) return null;
		const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
		const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
		const json = Buffer.from(padded, 'base64').toString('utf8');
		return JSON.parse(json) as JwtClaims;
	} catch {
		return null;
	}
}

export function formatUnixDate(unixSeconds?: number): string {
	if (!unixSeconds) return 'N/D';
	return new Intl.DateTimeFormat('es-MX', {
		dateStyle: 'medium',
		timeStyle: 'medium',
	}).format(new Date(unixSeconds * 1000));
}

export function translateAuthError(message?: string): string {
	if (!message) return 'No se pudo iniciar sesión. Intenta de nuevo.';
	const normalized = message.toLowerCase();

	if (normalized.includes('invalid login credentials')) {
		return 'Correo o contraseña incorrectos.';
	}
	if (normalized.includes('email not confirmed')) {
		return 'Tu correo aún no ha sido confirmado en Supabase.';
	}
	if (normalized.includes('too many requests') || normalized.includes('rate limit')) {
		return 'Demasiados intentos. Espera un momento e intenta de nuevo.';
	}
	if (normalized.includes('invalid email')) {
		return 'El formato del correo electrónico no es válido.';
	}
	if (normalized.includes('banned')) {
		return 'Tu cuenta está desactivada. Contacta al administrador.';
	}
	if (normalized.includes('network') || normalized.includes('fetch')) {
		return 'Error de conexión con el servidor de autenticación.';
	}
	return 'No se pudo iniciar sesión. Verifica tus credenciales.';
}
