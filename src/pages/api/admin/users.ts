import type { APIRoute } from 'astro';
import { USER_ROLES } from '../../../lib/auth';
import { createSupabaseAdminClient } from '../../../lib/supabase';

const ALLOWED_ROLES = new Set<string>(USER_ROLES);
const USERNAME_REGEX = /^[a-z0-9._-]{3,30}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROFILE_COLUMNS = 'id, email, full_name, username, role, is_active, created_at, updated_at';

function json(body: Record<string, unknown>, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

function requireAdmin(locals: App.Locals) {
	if (!locals.user) {
		return json({ error: 'No autenticado.' }, 401);
	}
	if (locals.profile?.role !== 'admin') {
		return json({ error: 'Se requiere rol de administrador.' }, 403);
	}
	return null;
}

export const POST: APIRoute = async ({ request, locals }) => {
	const authError = requireAdmin(locals);
	if (authError) return authError;

	const adminClient = createSupabaseAdminClient();
	if (!adminClient) {
		return json(
			{ error: 'Falta SUPABASE_SECRET_KEY en el servidor para crear usuarios.' },
			503
		);
	}

	const body = await request.json().catch(() => null);
	const email = String(body?.email ?? '').trim().toLowerCase();
	const rawUsername = String(body?.username ?? '').trim().toLowerCase();
	const fullName = String(body?.full_name ?? '').trim();
	const role = String(body?.role ?? 'cajero').trim();
	const password = String(body?.password ?? '');

	if (!email || !EMAIL_REGEX.test(email)) {
		return json({ error: 'Ingresa un correo electrónico válido.' }, 400);
	}
	if (rawUsername && !USERNAME_REGEX.test(rawUsername)) {
		return json(
			{ error: 'Usuario inválido. Usa de 3 a 30 caracteres (a-z, 0-9, ., _, -).' },
			400
		);
	}
	if (!ALLOWED_ROLES.has(role)) {
		return json(
			{ error: 'Rol inválido. Usa admin, cajero, almacen o repartidor.' },
			400
		);
	}
	if (password.length < 6) {
		return json({ error: 'La contraseña temporal debe tener al menos 6 caracteres.' }, 400);
	}

	// Validar duplicado de username antes de crear en Auth
	if (rawUsername) {
		const { data: existingUsername } = await adminClient
			.from('profiles')
			.select('id')
			.ilike('username', rawUsername)
			.maybeSingle();

		if (existingUsername) {
			return json({ error: 'Ese nombre de usuario ya está en uso.' }, 409);
		}
	}

	const { data: created, error: createError } = await adminClient.auth.admin.createUser({
		email,
		password,
		email_confirm: true,
		user_metadata: {
			full_name: fullName,
			...(rawUsername ? { username: rawUsername } : {}),
		},
	});

	if (createError || !created.user) {
		const msg = createError?.message?.toLowerCase() ?? '';
		if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
			return json({ error: 'Ya existe una cuenta con ese correo electrónico.' }, 409);
		}
		return json({ error: 'No se pudo crear el usuario en Supabase Auth.' }, 500);
	}

	const { data: profile, error: profileError } = await adminClient
		.from('profiles')
		.upsert(
			{
				id: created.user.id,
				email,
				full_name: fullName,
				username: rawUsername || null,
				role,
				is_active: true,
			},
			{ onConflict: 'id' }
		)
		.select(PROFILE_COLUMNS)
		.single();

	if (profileError) {
		await adminClient.auth.admin.deleteUser(created.user.id).catch(() => {});
		const isDuplicate = profileError.code === '23505';
		return json(
			{
				error: isDuplicate
					? 'Ese nombre de usuario ya está en uso.'
					: 'Se creó el acceso pero falló al guardar el perfil. Intenta de nuevo.',
			},
			isDuplicate ? 409 : 500
		);
	}

	return json({ ok: true, user: profile }, 201);
};

export const PATCH: APIRoute = async ({ request, locals }) => {
	const authError = requireAdmin(locals);
	if (authError) return authError;

	const body = await request.json().catch(() => null);
	const userId = String(body?.id ?? '').trim();
	const role = body?.role !== undefined ? String(body.role).trim() : undefined;
	const fullName = body?.full_name !== undefined ? String(body.full_name).trim() : undefined;
	const rawUsername =
		body?.username !== undefined ? String(body.username).trim().toLowerCase() : undefined;
	const isActive =
		typeof body?.is_active === 'boolean' ? body.is_active : undefined;
	const newPassword =
		body?.new_password !== undefined && String(body.new_password) !== ''
			? String(body.new_password)
			: undefined;

	if (!userId) {
		return json({ error: 'Falta el ID del usuario.' }, 400);
	}
	if (role !== undefined && !ALLOWED_ROLES.has(role)) {
		return json(
			{ error: 'Rol inválido. Usa admin, cajero, almacen o repartidor.' },
			400
		);
	}
	if (rawUsername !== undefined && rawUsername !== '' && !USERNAME_REGEX.test(rawUsername)) {
		return json(
			{ error: 'Usuario inválido. Usa de 3 a 30 caracteres (a-z, 0-9, ., _, -).' },
			400
		);
	}
	if (newPassword !== undefined && newPassword.length < 6) {
		return json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' }, 400);
	}

	const isSelf = userId === locals.user!.id;
	if (isSelf && role !== undefined && role !== 'admin') {
		return json({ error: 'No puedes quitarte tu propio rol de administrador.' }, 400);
	}
	if (isSelf && isActive === false) {
		return json({ error: 'No puedes desactivar tu propia cuenta.' }, 400);
	}

	const updates: {
		role?: string;
		full_name?: string;
		username?: string | null;
		is_active?: boolean;
	} = {};
	if (role !== undefined) updates.role = role;
	if (fullName !== undefined) updates.full_name = fullName;
	if (rawUsername !== undefined) updates.username = rawUsername === '' ? null : rawUsername;
	if (isActive !== undefined) updates.is_active = isActive;

	if (Object.keys(updates).length === 0 && newPassword === undefined) {
		return json({ error: 'No hay campos para actualizar.' }, 400);
	}

	// Operaciones de Auth Admin (ban por baja lógica o cambio de contraseña)
	if (isActive !== undefined || newPassword !== undefined) {
		const adminClient = createSupabaseAdminClient();
		if (!adminClient) {
			return json(
				{ error: 'Falta SUPABASE_SECRET_KEY en el servidor para esta operación.' },
				503
			);
		}

		const authUpdate: { ban_duration?: string; password?: string } = {};
		if (isActive !== undefined) {
			authUpdate.ban_duration = isActive ? 'none' : '876000h';
		}
		if (newPassword !== undefined) {
			authUpdate.password = newPassword;
		}

		const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(
			userId,
			authUpdate
		);

		if (authUpdateError) {
			return json(
				{ error: 'No se pudo actualizar el acceso del usuario en Supabase Auth.' },
				500
			);
		}
	}

	if (Object.keys(updates).length > 0) {
		const { data, error } = await locals.supabase
			.from('profiles')
			.update(updates)
			.eq('id', userId)
			.select(PROFILE_COLUMNS)
			.single();

		if (error) {
			const isDuplicate = error.code === '23505';
			return json(
				{
					error: isDuplicate
						? 'Ese nombre de usuario ya está en uso.'
						: 'No se pudo actualizar el usuario. Intenta de nuevo.',
				},
				isDuplicate ? 409 : 500
			);
		}

		return json({ ok: true, user: data }, 200);
	}

	const { data: currentProfile } = await locals.supabase
		.from('profiles')
		.select(PROFILE_COLUMNS)
		.eq('id', userId)
		.single();

	return json({ ok: true, user: currentProfile }, 200);
};
