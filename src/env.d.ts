/// <reference types="astro/client" />
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import type { AppRole } from './lib/auth';

type UserRole = AppRole;

interface UserProfile {
	id: string;
	email: string | null;
	full_name: string | null;
	username: string | null;
	role: UserRole;
	is_active: boolean;
	created_at: string;
	updated_at: string;
}

declare global {
	namespace App {
		interface Locals {
			supabase: SupabaseClient;
			user: User | null;
			session: Session | null;
			profile: UserProfile | null;
		}
	}
}

interface ImportMetaEnv {
	readonly PUBLIC_SUPABASE_URL: string;
	readonly PUBLIC_SUPABASE_PUBLISHABLE_KEY: string;
	readonly SUPABASE_SECRET_KEY?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

export type { UserProfile, UserRole };
