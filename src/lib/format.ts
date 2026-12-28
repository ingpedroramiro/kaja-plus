import type { AppRole } from './auth';

const DEFAULT_APP_TIMEZONE = 'America/Mexico_City';

export const COMMON_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
	{ value: 'America/Mexico_City', label: 'Ciudad de México / Centro (UTC-6)' },
	{ value: 'America/Monterrey', label: 'Monterrey / Noreste (UTC-6)' },
	{ value: 'America/Cancun', label: 'Cancún / Sureste (UTC-5)' },
	{ value: 'America/Mazatlan', label: 'Mazatlán / Pacífico (UTC-7)' },
	{ value: 'America/Chihuahua', label: 'Chihuahua (UTC-6)' },
	{ value: 'America/Hermosillo', label: 'Hermosillo / Sonora (UTC-7)' },
	{ value: 'America/Tijuana', label: 'Tijuana / Noroeste (UTC-8 / UTC-7)' },
	{ value: 'America/Bogota', label: 'Bogotá / Colombia (UTC-5)' },
	{ value: 'America/Lima', label: 'Lima / Perú (UTC-5)' },
	{ value: 'America/Santiago', label: 'Santiago / Chile' },
	{ value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires / Argentina (UTC-3)' },
	{ value: 'America/New_York', label: 'Nueva York / Este EE. UU.' },
	{ value: 'America/Los_Angeles', label: 'Los Ángeles / Pacífico EE. UU.' },
	{ value: 'UTC', label: 'UTC (Tiempo Universal Coordinado)' },
];

export function isValidTimeZone(value?: string | null): value is string {
	if (!value || typeof value !== 'string') return false;
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > 64) return false;
	try {
		new Intl.DateTimeFormat('es-MX', { timeZone: trimmed }).format(new Date());
		return true;
	} catch {
		return false;
	}
}

export function getAppTimeZone(): string {
	const envTz =
		typeof process !== 'undefined' && process.env?.APP_TIMEZONE
			? process.env.APP_TIMEZONE.trim()
			: '';
	return isValidTimeZone(envTz) ? envTz : DEFAULT_APP_TIMEZONE;
}

export function getDateStringInTimeZone(date = new Date(), timeZone = getAppTimeZone()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(date);
}

export function getTimeZoneOffset(dateStr: string, timeZone = getAppTimeZone()): string {
	const refDate = new Date(`${dateStr}T12:00:00Z`);
	if (Number.isNaN(refDate.getTime())) return '-06:00';
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		timeZoneName: 'longOffset',
	}).formatToParts(refDate);
	const tzName = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
	const match = tzName.match(/GMT([+-]\d{2}:\d{2})/);
	if (match) return match[1];
	if (tzName === 'GMT') return '+00:00';
	return '-06:00';
}

export function getDateRangeBoundsIso(
	dateStr: string,
	timeZone = getAppTimeZone()
): { startIso: string; endIso: string } {
	const offset = getTimeZoneOffset(dateStr, timeZone);
	return {
		startIso: `${dateStr}T00:00:00.000${offset}`,
		endIso: `${dateStr}T23:59:59.999${offset}`,
	};
}

export function getTodayStartIso(timeZone = getAppTimeZone()): string {
	const today = getDateStringInTimeZone(new Date(), timeZone);
	return getDateRangeBoundsIso(today, timeZone).startIso;
}

export function formatDate(iso?: string | null, timeZone = getAppTimeZone()): string {
	if (!iso) return 'N/D';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'N/D';
	return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone }).format(date);
}

export function formatDateTime(iso?: string | null, timeZone = getAppTimeZone()): string {
	if (!iso) return 'N/D';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'N/D';
	return new Intl.DateTimeFormat('es-MX', {
		dateStyle: 'short',
		timeStyle: 'short',
		timeZone,
	}).format(date);
}

export function getInitials(name?: string | null, email?: string | null): string {
	const source = (name || email || 'U').trim();
	const parts = source.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) {
		return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	}
	return source.slice(0, 2).toUpperCase();
}

export function getRoleBadgeClass(role?: AppRole | string | null): string {
	switch (role) {
		case 'admin':
			return 'bg-kaja-primary/10 text-kaja-primary border-kaja-primary/20 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-400/30';
		case 'almacen':
			return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/30';
		case 'repartidor':
			return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-400/30';
		default:
			return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/30';
	}
}
