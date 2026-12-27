import type { AppRole } from './auth';

export function formatDate(iso?: string | null): string {
	if (!iso) return 'N/D';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'N/D';
	return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' }).format(date);
}

export function formatDateTime(iso?: string | null): string {
	if (!iso) return 'N/D';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'N/D';
	return new Intl.DateTimeFormat('es-MX', {
		dateStyle: 'short',
		timeStyle: 'short',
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
