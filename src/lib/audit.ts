export interface AuditLogInput {
	action: string;
	entityType: string;
	entityId?: string | null;
	details?: Record<string, unknown>;
}

/**
 * Registra un evento en `public.audit_logs` de forma tolerante a fallos
 * (nunca interrumpe la operación principal si el log falla).
 */
export async function logAuditEvent(
	locals: App.Locals,
	input: AuditLogInput
): Promise<void> {
	const actorId = locals.user?.id;
	if (!actorId) return;

	try {
		const { error } = await locals.supabase.from('audit_logs').insert({
			actor_id: actorId,
			action: input.action.trim().slice(0, 80),
			entity_type: input.entityType.trim().slice(0, 60),
			entity_id: input.entityId ? String(input.entityId).slice(0, 120) : null,
			details: input.details ?? {},
		});
		if (error) {
			console.error('Error registrando audit_log:', {
				action: input.action,
				code: error.code,
			});
		}
	} catch (err) {
		console.error('Excepción registrando audit_log:', err);
	}
}
