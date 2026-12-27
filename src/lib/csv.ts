export function csvEscape(value: unknown): string {
	let str = String(value ?? '');
	// Defensa contra CSV formula injection al abrir en Excel / hojas de cálculo
	if (/^[=+\-@\t\r]/.test(str)) {
		str = `'${str}`;
	}
	if (/[",\n\r]/.test(str)) {
		return `"${str.replace(/"/g, '""')}"`;
	}
	return str;
}

export function buildCsvResponse(
	headers: string[],
	rows: unknown[][],
	filename: string
): Response {
	const lines = [
		headers.map(csvEscape).join(','),
		...rows.map((row) => row.map(csvEscape).join(',')),
	];
	const csv = `\uFEFF${lines.join('\r\n')}`;

	return new Response(csv, {
		status: 200,
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store',
		},
	});
}
