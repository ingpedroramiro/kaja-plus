import { getAppTimeZone, isValidTimeZone } from './format';
import { getPageSize } from './http';

export type TicketWidth = '58mm' | '80mm';

export interface BusinessSettings {
	id: number;
	business_name: string;
	address: string | null;
	phone: string | null;
	tax_id: string | null;
	ticket_footer: string | null;
	ticket_width: TicketWidth;
	tax_enabled: boolean;
	default_tax_rate: number;
	timezone: string;
	page_size: number;
	updated_at?: string | null;
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
	id: 1,
	business_name: 'Kaja+',
	address: null,
	phone: null,
	tax_id: null,
	ticket_footer: '¡Gracias por su compra!',
	ticket_width: '80mm',
	tax_enabled: false,
	default_tax_rate: 16,
	timezone: getAppTimeZone(),
	page_size: getPageSize(),
};

const SETTINGS_TTL_MS = 30_000;
let cachedSettings: { value: BusinessSettings; expiresAt: number } | null = null;

export function invalidateBusinessSettingsCache(): void {
	cachedSettings = null;
}

export async function getBusinessSettings(
	supabase: App.Locals['supabase'],
	options?: { bypassCache?: boolean }
): Promise<BusinessSettings> {
	if (!options?.bypassCache && cachedSettings && Date.now() < cachedSettings.expiresAt) {
		return cachedSettings.value;
	}

	const { data, error } = await supabase
		.from('business_settings')
		.select(
			'id, business_name, address, phone, tax_id, ticket_footer, ticket_width, tax_enabled, default_tax_rate, timezone, page_size, updated_at'
		)
		.eq('id', 1)
		.maybeSingle();

	if (error || !data) {
		return DEFAULT_BUSINESS_SETTINGS;
	}

	const rawTaxRate = Number(data.default_tax_rate);
	const defaultTaxRate =
		Number.isFinite(rawTaxRate) && rawTaxRate >= 0 && rawTaxRate <= 100 ? rawTaxRate : 16;
	const timezone = isValidTimeZone(data.timezone) ? data.timezone.trim() : getAppTimeZone();
	const pageSize = getPageSize(data.page_size, getPageSize());

	const resolved: BusinessSettings = {
		id: 1,
		business_name: data.business_name?.trim() || 'Kaja+',
		address: data.address ?? null,
		phone: data.phone ?? null,
		tax_id: data.tax_id ?? null,
		ticket_footer: data.ticket_footer ?? null,
		ticket_width: data.ticket_width === '58mm' ? '58mm' : '80mm',
		tax_enabled: Boolean(data.tax_enabled),
		default_tax_rate: defaultTaxRate,
		timezone,
		page_size: pageSize,
		updated_at: data.updated_at ?? null,
	};

	cachedSettings = {
		value: resolved,
		expiresAt: Date.now() + SETTINGS_TTL_MS,
	};

	return resolved;
}
