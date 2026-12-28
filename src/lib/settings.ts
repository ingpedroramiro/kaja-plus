export type TicketWidth = '58mm' | '80mm';

export interface BusinessSettings {
	id: number;
	business_name: string;
	address: string | null;
	phone: string | null;
	tax_id: string | null;
	ticket_footer: string | null;
	ticket_width: TicketWidth;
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
};

export async function getBusinessSettings(
	supabase: App.Locals['supabase']
): Promise<BusinessSettings> {
	const { data, error } = await supabase
		.from('business_settings')
		.select('id, business_name, address, phone, tax_id, ticket_footer, ticket_width, updated_at')
		.eq('id', 1)
		.maybeSingle();

	if (error || !data) {
		return DEFAULT_BUSINESS_SETTINGS;
	}

	return {
		id: 1,
		business_name: data.business_name?.trim() || 'Kaja+',
		address: data.address ?? null,
		phone: data.phone ?? null,
		tax_id: data.tax_id ?? null,
		ticket_footer: data.ticket_footer ?? null,
		ticket_width: data.ticket_width === '58mm' ? '58mm' : '80mm',
		updated_at: data.updated_at ?? null,
	};
}
