export const PRODUCT_UNITS = ['pza', 'kg', 'lt', 'caja', 'paq'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const DECIMAL_UNITS = ['kg', 'lt'] as const;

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
	tax_rate?: number | null;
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

export function allowsDecimalQuantity(unit: string): boolean {
	return (DECIMAL_UNITS as readonly string[]).includes(unit);
}

export function getQuantityStep(unit: string): '0.001' | '1' {
	return allowsDecimalQuantity(unit) ? '0.001' : '1';
}

export function isValidQuantityForUnit(value: number, unit: string): boolean {
	if (!Number.isFinite(value)) return false;
	if (allowsDecimalQuantity(unit)) return true;
	return Number.isInteger(value);
}

export function isLowStock(product: Pick<Product, 'stock' | 'min_stock' | 'is_active'>): boolean {
	return product.is_active && Number(product.stock) <= Number(product.min_stock);
}

export const MOVEMENT_TYPES = [
	'entrada',
	'salida',
	'ajuste',
	'merma',
	'venta',
	'cancelacion',
	'devolucion',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MANUAL_MOVEMENT_TYPES = ['entrada', 'salida', 'ajuste', 'merma'] as const;
export type ManualMovementType = (typeof MANUAL_MOVEMENT_TYPES)[number];

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
	entrada: 'Entrada',
	salida: 'Salida',
	ajuste: 'Ajuste',
	merma: 'Merma',
	venta: 'Venta',
	cancelacion: 'Cancelación',
	devolucion: 'Devolución',
};

export function isManualMovementType(value: string): value is ManualMovementType {
	return (MANUAL_MOVEMENT_TYPES as readonly string[]).includes(value);
}

export const PAYMENT_METHODS = ['efectivo', 'tarjeta', 'transferencia', 'mixto'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
	efectivo: 'Efectivo',
	tarjeta: 'Tarjeta',
	transferencia: 'Transferencia',
	mixto: 'Mixto',
};

export function isPaymentMethod(value: string): value is PaymentMethod {
	return (PAYMENT_METHODS as readonly string[]).includes(value);
}

/**
 * Agrupa partidas de venta por `product_id` sumando sus cantidades (redondeadas a 3 decimales)
 * para evitar renglones duplicados antes de enviar al RPC `create_sale`.
 */
export function aggregateSaleItems(
	items: ReadonlyArray<{ product_id: string; quantity: number }>
): Array<{ product_id: string; quantity: number }> {
	const totals = new Map<string, number>();
	for (const item of items) {
		const id = String(item.product_id ?? '').trim();
		const qty = Number(item.quantity ?? 0);
		if (!id || !Number.isFinite(qty) || qty <= 0) continue;
		const next = Math.round(((totals.get(id) ?? 0) + qty) * 1000) / 1000;
		totals.set(id, next);
	}
	return Array.from(totals.entries()).map(([product_id, quantity]) => ({
		product_id,
		quantity,
	}));
}
