// MARK: normalizeUserId
/**
 * Case-folds a wallet or guest id. `onEnterScene`, `getPlayer`, and the
 * `context.from` of a net message can report the same player with different
 * casing, so use this for every map key and comparison. Returns '' for a missing id.
 */
export function normalizeUserId(userId: string | null | undefined): string {
	return (userId ?? '').toLowerCase()
}


// MARK: isSameUserId
/**
 * True when both ids are present and name the same player, ignoring case.
 */
export function isSameUserId(
	a: string | null | undefined,
	b: string | null | undefined
): boolean {
	const left = normalizeUserId(a)
	return left !== '' && left === normalizeUserId(b)
}
