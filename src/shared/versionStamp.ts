/** Deploy stamp in the committed `version.ts`. A real deploy replaces it. */
const PLACEHOLDER_STAMP = 197012311159


// MARK: getVersionStamp
/**
 * The UTC deploy time inside a version such as `v-202612220157-3b7c914`, as
 * the number 202612220157. A later deploy always has a higher number, even
 * one that puts older code back. Null when the text is not a version.
 */
export function getVersionStamp(version: unknown): number | null {
	if (typeof version !== 'string') return null
	const match = /^v-(\d{12})-/.exec(version)
	return match ? Number(match[1]) : null
}


// MARK: isPlaceholderVersion
/** True for a build the deploy action did not stamp, such as a local one. */
export function isPlaceholderVersion(version: string): boolean {
	const stamp = getVersionStamp(version)
	return stamp === null || stamp === PLACEHOLDER_STAMP
}
