/**
 * Deterministic random numbers, for values the server and every client must
 * agree on without syncing them, such as cloud pace and the rain's drift.
 */


// MARK: hashPair
/**
 * Mixes two integers into a 32-bit unsigned seed.
 */
export function hashPair(
	a: number,
	b: number
): number {
	let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b)
	h     = Math.imul(h ^ (b | 0), 0xc2b2ae35)
	h    ^= h >>> 16
	h     = Math.imul(h, 0x27d4eb2f)
	h    ^= h >>> 15
	return h >>> 0
}


// MARK: mulberry32
/**
 * A seeded generator returning values in [0, 1).
 */
export function mulberry32(seed: number): () => number {
	let s = seed >>> 0
	return () => {
		s     = (s + 0x6d2b79f5) >>> 0
		let r = Math.imul(s ^ (s >>> 15), 1 | s)
		r     = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
		return ((r ^ (r >>> 14)) >>> 0) / 4294967296
	}
}
