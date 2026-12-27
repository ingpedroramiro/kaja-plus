import type { APIRoute } from 'astro';
import { invalidateProfileCache } from '../../../lib/profile-cache';

export const POST: APIRoute = async ({ locals, redirect }) => {
	invalidateProfileCache(locals.user?.id);
	await locals.supabase.auth.signOut();
	return redirect('/login', 303);
};
