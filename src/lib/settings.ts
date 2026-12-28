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
};

export async function getBusinessSettings(
	supabase: App.Locals['supabase']
): Promise<BusinessSettings> {
	const { data, error } = await supabase
		.from('business_settings')
		.select(
			'id, business_name, address, phone, tax_id, ticket_footer, ticket_width, tax_enabled, default_tax_rate, updated_at'
		)
		.eq('id', 1)
		.maybeSingle();

	if (error || !data) {
		return DEFAULT_BUSINESS_SETTINGS;
	}

	const rawTaxRate = Number(data.default_tax_rate);
	const defaultTaxRate =
		Number.isFinite(rawTaxRate) && rawTaxRate >= 0 && rawTaxRate <= 100 ? rawTaxRate : 16;

	return {
		id: 1,
		business_name: data.business_name?.trim() || 'Kaja+',
		address: data.address ?? null,
		phone: data.phone ?? null,
		tax_id: data.tax_id ?? null,
		ticket_footer: data.ticket_footer ?? null,
		ticket_width: data.ticket_width === '58mm' ? '58mm' : '80mm',
		tax_enabled: Boolean(data.tax_enabled),
		default_tax_rate: defaultTaxRate,
		updated_at: data.updated_at ?? null,
	};
}
