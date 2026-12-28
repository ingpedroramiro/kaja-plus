import { escapeHtml as esc } from './http';

export interface DraftDeliveryItem {
	product_id: string | null;
	product_name: string;
	quantity: number;
	unit: string;
}

/**
 * Agrega un producto a la lista borrador; si el `product_id` ya existe,
 * suma la cantidad en el mismo renglón para evitar duplicados.
 */
export function addOrMergeDraftItem(
	list: DraftDeliveryItem[],
	item: DraftDeliveryItem
): void {
	const name = item.product_name.trim();
	const qty = Number(item.quantity);
	if (!name || !Number.isFinite(qty) || qty <= 0) return;

	const cleanQty = Math.round(qty * 1000) / 1000;
	const unit = item.unit.trim() || 'pza';
	const existing = item.product_id
		? list.find((entry) => entry.product_id === item.product_id)
		: null;

	if (existing) {
		existing.quantity = Math.round((existing.quantity + cleanQty) * 1000) / 1000;
	} else {
		list.push({
			product_id: item.product_id,
			product_name: name,
			quantity: cleanQty,
			unit,
		});
	}
}

export function renderDraftItemsList(
	listEl: HTMLElement | null,
	emptyEl: HTMLElement | null,
	items: DraftDeliveryItem[],
	editable: boolean,
	removeAttr: string,
	onChange: () => void
): void {
	if (!listEl) return;
	emptyEl?.classList.toggle('hidden', items.length > 0);
	listEl.innerHTML = items
		.map(
			(it, idx) =>
				`<li class="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
					<span class="truncate font-medium text-slate-800">${esc(it.product_name)}</span>
					<span class="flex shrink-0 items-center gap-2">
						<span class="font-mono font-semibold text-slate-600">${esc(it.quantity)} ${esc(it.unit)}</span>
						${editable ? `<button type="button" ${removeAttr}="${idx}" class="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50" aria-label="Quitar producto">×</button>` : ''}
					</span>
				</li>`
		)
		.join('');

	if (editable) {
		listEl.querySelectorAll<HTMLButtonElement>(`[${removeAttr}]`).forEach((btn) => {
			btn.addEventListener('click', () => {
				const idx = Number(btn.getAttribute(removeAttr));
				if (Number.isInteger(idx) && idx >= 0) {
					items.splice(idx, 1);
					onChange();
				}
			});
		});
	}
}
