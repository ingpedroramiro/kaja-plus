export const PRODUCT_UNITS = ['pza', 'kg', 'lt', 'caja', 'paq'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const UNIT_LABELS: Record<ProductUnit, string> = {
	pza: 'Pieza (pza)',
	kg: 'Kilogramo (kg)',
	lt: 'Litro (lt)',
	caja: 'Caja',
	paq: 'Paquete (paq)',
};

export interface Category {
	id: string;
	name: string;
	description: string | null;
	is_active: boolean;
	created_at: string;
	updated_at: string;
}

export interface Product {
	id: string;
	category_id: string | null;
	sku: string | null;
	barcode: string | null;
	name: string;
	description: string | null;
	unit: ProductUnit;
	cost_price: number;
	sale_price: number;
	stock: number;
	min_stock: number;
	is_active: boolean;
	created_at: string;
	updated_at: string;
	categories?: {
		id: string;
		name: string;
		is_active: boolean;
	} | null;
}

const currencyFormatter = new Intl.NumberFormat('es-MX', {
	style: 'currency',
	currency: 'MXN',
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('es-MX', {
	minimumFractionDigits: 0,
	maximumFractionDigits: 3,
});

export function formatCurrency(value: number | string | null | undefined): string {
	const num = Number(value ?? 0);
	return currencyFormatter.format(Number.isFinite(num) ? num : 0);
}

export function formatQuantity(value: number | string | null | undefined): string {
	const num = Number(value ?? 0);
	return numberFormatter.format(Number.isFinite(num) ? num : 0);
}

export function isValidUnit(unit: string): unit is ProductUnit {
	return (PRODUCT_UNITS as readonly string[]).includes(unit);
}

export function isLowStock(product: Pick<Product, 'stock' | 'min_stock' | 'is_active'>): boolean {
	return product.is_active && Number(product.stock) <= Number(product.min_stock);
}
