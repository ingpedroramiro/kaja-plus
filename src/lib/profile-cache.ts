import type { UserProfile } from '../env';

const PROFILE_TTL_MS = 15_000;
const MAX_ENTRIES = 500;

interface CacheEntry {
	profile: UserProfile;
	expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export function getCachedProfile(userId: string): UserProfile | null {
	const entry = cache.get(userId);
	if (!entry) return null;
	if (Date.now() >= entry.expiresAt) {
		cache.delete(userId);
		return null;
	}
	return entry.profile;
}

export function setCachedProfile(userId: string, profile: UserProfile): void {
	if (cache.size >= MAX_ENTRIES) {
		const oldestKey = cache.keys().next().value;
		if (oldestKey) cache.delete(oldestKey);
	}
	cache.set(userId, {
		profile,
		expiresAt: Date.now() + PROFILE_TTL_MS,
	});
}

export function invalidateProfileCache(userId?: string | null): void {
	if (!userId) return;
	cache.delete(userId);
}
