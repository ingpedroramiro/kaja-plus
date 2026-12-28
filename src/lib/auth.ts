export const USER_ROLES = ['admin', 'cajero', 'almacen', 'repartidor'] as const;
export type AppRole = (typeof USER_ROLES)[number];

export const USERNAME_REGEX = /^[a-z0-9._-]{3,30}$/;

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

export function canManageCatalog(role?: string | null): boolean {
	return role === 'admin' || role === 'almacen';
}

export function canViewInventory(role?: string | null): boolean {
	return role === 'admin' || role === 'almacen' || role === 'cajero';
}

export function canUsePos(role?: string | null): boolean {
	return role === 'admin' || role === 'cajero';
}

export function canUseCashRegister(role?: string | null): boolean {
	return role === 'admin' || role === 'cajero';
}

export function canManageAllCashRegisters(role?: string | null): boolean {
	return role === 'admin';
}

export function canOperateCashRegister(
	role?: string | null,
	userId?: string | null,
	openedBy?: string | null
): boolean {
	if (!role || !userId || !openedBy) return false;
	if (role === 'admin') return true;
	return role === 'cajero' && openedBy === userId;
}

export function canManageCustomers(role?: string | null): boolean {
	return role === 'admin' || role === 'cajero' || role === 'almacen';
}

export const LOGIN_ERROR_MESSAGES = {
	missing_fields: 'Ingresa tu usuario o correo electrónico y contraseña.',
	invalid_credentials: 'Usuario, correo o contraseña incorrectos.',
	inactive: 'Tu cuenta está desactivada. Contacta al administrador.',
	email_unconfirmed: 'Tu correo aún no ha sido confirmado. Revisa tu bandeja o contacta al administrador.',
	rate_limited: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
	invalid_email: 'El formato del correo electrónico no es válido.',
	network: 'Error de conexión con el servidor de autenticación.',
	missing_secret_key:
		'Por el momento no se puede iniciar sesión con usuario. Ingresa con tu correo electrónico o contacta al administrador.',
	unknown: 'No se pudo iniciar sesión. Verifica tus credenciales.',
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERROR_MESSAGES;

export function getLoginErrorMessage(code?: string | null): string | null {
	if (!code) return null;
	return LOGIN_ERROR_MESSAGES[code as LoginErrorCode] ?? null;
}

export function getLoginErrorCode(message?: string): LoginErrorCode {
	if (!message) return 'unknown';
	const normalized = message.toLowerCase();

	if (normalized.includes('invalid login credentials')) return 'invalid_credentials';
	if (normalized.includes('banned')) return 'inactive';
	if (normalized.includes('email not confirmed')) return 'email_unconfirmed';
	if (normalized.includes('too many requests') || normalized.includes('rate limit')) {
		return 'rate_limited';
	}
	if (normalized.includes('invalid email')) return 'invalid_email';
	if (normalized.includes('network') || normalized.includes('fetch')) return 'network';
	return 'unknown';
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
	return LOGIN_ERROR_MESSAGES[getLoginErrorCode(message)];
}
