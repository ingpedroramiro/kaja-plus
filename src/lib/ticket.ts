import { PAYMENT_METHOD_LABELS, type PaymentMethod } from './catalog.ts';
import { escapeHtml } from './http.ts';

export interface TicketBusinessSettings {
	business_name?: string | null;
	address?: string | null;
	phone?: string | null;
	tax_id?: string | null;
	ticket_footer?: string | null;
	timezone?: string | null;
}

export interface TicketSaleItem {
	product_name?: string;
	unit_price?: number;
	quantity?: number;
	unit?: string;
	line_total?: number;
}

export interface TicketSalePayment {
	method?: string;
	amount?: number;
	reference?: string | null;
}

export interface TicketSaleData {
	folio?: number;
	subtotal?: number;
	discount?: number;
	tax_amount?: number;
	total?: number;
	payment_method?: string;
	amount_received?: number | null;
	change_amount?: number | null;
	status?: string;
	created_at?: string;
	cashier?: string;
	customer_name?: string | null;
}

const fmtMoney = (n: number) =>
	new Intl.NumberFormat('es-MX', {
		style: 'currency',
		currency: 'MXN',
		minimumFractionDigits: 2,
	}).format(Number.isFinite(n) ? n : 0);

const fmtQty = (n: number) => String(Math.round((Number.isFinite(n) ? n : 0) * 1000) / 1000);

const fmtDate = (iso?: string | null, timeZone?: string | null) => {
	if (!iso) return 'N/D';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return 'N/D';
	try {
		return new Intl.DateTimeFormat('es-MX', {
			dateStyle: 'short',
			timeStyle: 'short',
			...(timeZone ? { timeZone } : {}),
		}).format(d);
	} catch {
		return new Intl.DateTimeFormat('es-MX', {
			dateStyle: 'short',
			timeStyle: 'short',
		}).format(d);
	}
};

const getMethodLabel = (method?: string | null) => {
	if (!method) return 'N/D';
	return PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method;
};

/**
 * Construye el HTML imprimible (58mm / 80mm) de un comprobante de venta.
 * Reutilizado por POS y el historial de Ventas para mantener consistencia total.
 */
export function buildSaleTicketHtml(params: {
	business: TicketBusinessSettings;
	sale: TicketSaleData;
	items: TicketSaleItem[];
	payments?: TicketSalePayment[];
	subtitle?: string;
}): string {
	const { business, sale, items, payments = [], subtitle } = params;
	const methodLabel = getMethodLabel(sale.payment_method);
	const taxAmount = Number(sale.tax_amount ?? 0);
	const totalAmount = Number(sale.total ?? 0);
	const netBase = Math.max(0, Math.round((totalAmount - taxAmount) * 100) / 100);

	const rowsHtml = items
		.map(
			(i) =>
				`<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;"><span>${escapeHtml(fmtQty(Number(i.quantity ?? 0)))} x ${escapeHtml(i.product_name ?? 'Producto')}</span><span>${fmtMoney(Number(i.line_total ?? 0))}</span></div>`
		)
		.join('');

	const paymentsHtml =
		payments.length > 0
			? payments
					.map(
						(p) =>
							`<div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;"><span>· ${escapeHtml(getMethodLabel(p.method))}${p.reference ? ` (${escapeHtml(p.reference)})` : ''}:</span><span>${fmtMoney(Number(p.amount ?? 0))}</span></div>`
					)
					.join('')
			: '';

	return `
		<div style="text-align:center;margin-bottom:8px;">
			<div style="font-size:16px;font-weight:700;">${escapeHtml(business.business_name || 'Kaja+')}</div>
			${business.address ? `<div style="font-size:10px;">${escapeHtml(business.address)}</div>` : ''}
			${business.phone ? `<div style="font-size:10px;">Tel: ${escapeHtml(business.phone)}</div>` : ''}
			${business.tax_id ? `<div style="font-size:10px;">RFC: ${escapeHtml(business.tax_id)}</div>` : ''}
			${subtitle ? `<div style="margin-top:4px;">${escapeHtml(subtitle)}</div>` : ''}
			<div style="margin-top:4px;">Folio #${escapeHtml(sale.folio ?? '')}</div>
			<div>${fmtDate(sale.created_at, business.timezone)}</div>
			<div>Atendió: ${escapeHtml(sale.cashier || 'Cajero')}</div>
			${sale.customer_name ? `<div>Cliente: ${escapeHtml(sale.customer_name)}</div>` : ''}
			${sale.status === 'cancelada' ? '<div style="font-weight:700;margin-top:4px;">*** CANCELADA ***</div>' : ''}
		</div>
		<hr style="border:none;border-top:1px dashed #64748b;margin:8px 0;" />
		${rowsHtml}
		<hr style="border:none;border-top:1px dashed #64748b;margin:8px 0;" />
		<div style="display:flex;justify-content:space-between;"><span>Subtotal:</span><span>${fmtMoney(Number(sale.subtotal ?? 0))}</span></div>
		${Number(sale.discount ?? 0) > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Descuento:</span><span>-${fmtMoney(Number(sale.discount ?? 0))}</span></div>` : ''}
		${taxAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;"><span>Base gravable:</span><span>${fmtMoney(netBase)}</span></div><div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;"><span>IVA incluido:</span><span>${fmtMoney(taxAmount)}</span></div>` : ''}
		<div style="display:flex;justify-content:space-between;font-weight:700;font-size:14px;margin-top:4px;"><span>TOTAL:</span><span>${fmtMoney(totalAmount)}</span></div>
		<div style="display:flex;justify-content:space-between;margin-top:4px;"><span>Pago (${escapeHtml(methodLabel)}):</span><span>${fmtMoney(Number(sale.amount_received ?? totalAmount))}</span></div>
		${paymentsHtml}
		${Number(sale.change_amount ?? 0) > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Cambio:</span><span>${fmtMoney(Number(sale.change_amount ?? 0))}</span></div>` : ''}
		${business.ticket_footer ? `<div style="text-align:center;margin-top:10px;font-size:10px;">${escapeHtml(business.ticket_footer)}</div>` : ''}
	`;
}
