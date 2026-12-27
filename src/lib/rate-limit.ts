export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

interface RateLimitEntry {
	count: number;
	resetAt: number;
}

const MAX_KEYS = 5000;
const CLEANUP_INTERVAL_MS = 60 * 1000;

const entries = new Map<string, RateLimitEntry>();
let lastCleanupAt = Date.now();

function cleanupExpired(now: number): void {
	for (const [key, entry] of entries) {
		if (now >= entry.resetAt) {
			entries.delete(key);
		}
	}
	lastCleanupAt = now;
}

function enforceMaxKeys(now: number): void {
	if (entries.size < MAX_KEYS) return;
	cleanupExpired(now);
	// Si aún supera el límite, descartamos las entradas más antiguas (orden de inserción del Map).
	while (entries.size >= MAX_KEYS) {
		const oldestKey = entries.keys().next().value;
		if (oldestKey === undefined) break;
		entries.delete(oldestKey);
	}
}

export function checkRateLimit(
	key: string,
	maxAttempts = 10,
	windowMs = 15 * 60 * 1000
): RateLimitResult {
	const now = Date.now();

	if (now - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
		cleanupExpired(now);
	}

	const existing = entries.get(key);

	if (!existing || now >= existing.resetAt) {
		if (existing) {
			entries.delete(key);
		}
		enforceMaxKeys(now);
		entries.set(key, { count: 1, resetAt: now + windowMs });
		return {
			allowed: true,
			remaining: Math.max(0, maxAttempts - 1),
			retryAfterSeconds: 0,
		};
	}

	if (existing.count >= maxAttempts) {
		const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
		return {
			allowed: false,
			remaining: 0,
			retryAfterSeconds,
		};
	}

	existing.count += 1;
	return {
		allowed: true,
		remaining: Math.max(0, maxAttempts - existing.count),
		retryAfterSeconds: 0,
	};
}

export function resetRateLimit(key: string): void {
	entries.delete(key);
}
