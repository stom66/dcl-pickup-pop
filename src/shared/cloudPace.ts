/**
 * Cloud pace: each cloud drifts at a pace that changes every 20-40 seconds,
 * from still to fast. Everything comes from the server clock and a fixed
 * hash, so the server and every client agree where each cloud is without
 * syncing anything.
 *
 * Time is cut into cycles of `CYCLE_S`. Each cycle holds `SEGMENTS` spells
 * of one pace each. The paces in a cycle are scaled so the cycle covers
 * exactly `CYCLE_S * TARGET_MEAN` of path time, which keeps the path time
 * at any cycle start in closed form. Pace changes are eased by averaging
 * the stepped path time over a `RAMP_S` window.
 */
export const CloudPaceSettings = {
	CYCLE_S     : 120,
	SEGMENTS    : 4,
	/** Each spell lasts 30 s, plus or minus this, so spells run 20-40 s. */
	JITTER_S    : 10,
	/** Seconds over which a cloud eases from one pace to the next. */
	RAMP_S      : 3,
	/** Average pace over a cycle, near the unscaled mean of `PACES`. */
	TARGET_MEAN : 0.75,
	/** A cycle that would barely move, below this share of the target, gets its still spells woken up. */
	MIN_SHARE   : 0.25,
} as const


type Pace = {
	speed : number
	weight: number
}


// Still, slow, normal, fast. Weights sum to 1.
const PACES: Pace[] = [
	{ speed: 0,   weight: 0.25 },
	{ speed: 0.5, weight: 0.25 },
	{ speed: 1,   weight: 0.30 },
	{ speed: 1.6, weight: 0.20 },
]


type CyclePlan = {
	cycle : number
	ends  : number[]
	speeds: number[]
}


// Last few plans per cloud, since every frame asks for the same cycle
const cache = new Map<number, CyclePlan[]>()
const CACHE_SIZE = 3


// MARK: getCloudPathTime
/**
 * Path time, in seconds, for a cloud at a server timestamp. Feed it to the
 * cloud's path in place of plain seconds. `cloudId` is any stable integer:
 * the colour index for a base cloud, a value from its seed for a summoned one.
 */
export function getCloudPathTime(
	cloudId     : number,
	serverTimeMs: number
): number {
	const t    = serverTimeMs / 1000
	const half = CloudPaceSettings.RAMP_S / 2
	const a    = t - half
	const b    = t + half

	// Average the stepped path time over [a, b]. Spells are far longer than
	// the window, so it crosses at most one pace change.
	const cut = findBoundary(cloudId, a, b)
	if (cut === null) {
		return (stepPathTime(cloudId, a) + stepPathTime(cloudId, b)) / 2
	}
	const ua = stepPathTime(cloudId, a)
	const uc = stepPathTime(cloudId, cut)
	const ub = stepPathTime(cloudId, b)
	return ((cut - a) * (ua + uc) / 2 + (b - cut) * (uc + ub) / 2) / CloudPaceSettings.RAMP_S
}


// MARK: stepPathTime
/**
 * Path time with instant pace changes. Continuous and piecewise linear.
 */
function stepPathTime(
	cloudId: number,
	t      : number
): number {
	const C     = CloudPaceSettings.CYCLE_S
	const cycle = Math.floor(t / C)
	const local = t - cycle * C
	const plan  = getPlan(cloudId, cycle)

	let u     = cycle * C * CloudPaceSettings.TARGET_MEAN
	let start = 0
	for (let i = 0; i < plan.ends.length; i++) {
		const end = plan.ends[i]
		if (local <= end) return u + (local - start) * plan.speeds[i]
		u    += (end - start) * plan.speeds[i]
		start = end
	}
	return u
}


// MARK: findBoundary
/**
 * The pace change inside (a, b), if there is one.
 */
function findBoundary(
	cloudId: number,
	a      : number,
	b      : number
): number | null {
	const C     = CloudPaceSettings.CYCLE_S
	const cycle = Math.floor(a / C)
	for (let k = cycle; k <= cycle + 1; k++) {
		const plan = getPlan(cloudId, k)
		const base = k * C
		// A cycle start is a boundary too: the last end of the previous cycle
		if (base > a && base < b) return base
		for (const end of plan.ends) {
			const at = base + end
			if (at > a && at < b) return at
		}
	}
	return null
}


// MARK: getPlan
/**
 * Spell ends (seconds into the cycle) and scaled paces for one cycle.
 */
function getPlan(
	cloudId: number,
	cycle  : number
): CyclePlan {
	let list = cache.get(cloudId)
	if (!list) {
		list = []
		cache.set(cloudId, list)
	}
	for (const plan of list) {
		if (plan.cycle === cycle) return plan
	}

	const plan = buildPlan(cloudId, cycle)
	list.push(plan)
	if (list.length > CACHE_SIZE) list.shift()
	return plan
}


// MARK: buildPlan
function buildPlan(
	cloudId: number,
	cycle  : number
): CyclePlan {
	const S      = CloudPaceSettings
	const random = mulberry32(hash(cloudId, cycle))
	const base   = S.CYCLE_S / S.SEGMENTS

	// Jitters come in opposite pairs, so the spells always fill the cycle
	const lengths: number[] = []
	for (let i = 0; i < S.SEGMENTS; i += 2) {
		const j = (random() * 2 - 1) * S.JITTER_S
		lengths.push(base + j)
		if (i + 1 < S.SEGMENTS) lengths.push(base - j)
	}

	const raw = lengths.map(() => pickPace(random()))

	let distance = sumDistance(lengths, raw)
	const target = S.CYCLE_S * S.TARGET_MEAN
	if (distance < target * S.MIN_SHARE) {
		for (let i = 0; i < raw.length; i++) {
			if (raw[i] === 0) raw[i] = 1
		}
		distance = sumDistance(lengths, raw)
	}

	const scale  = target / distance
	const ends   : number[] = []
	let at = 0
	for (const length of lengths) {
		at += length
		ends.push(at)
	}
	ends[ends.length - 1] = S.CYCLE_S

	return { cycle, ends, speeds: raw.map((speed) => speed * scale) }
}


// MARK: sumDistance
function sumDistance(
	lengths: number[],
	speeds : number[]
): number {
	let total = 0
	for (let i = 0; i < lengths.length; i++) total += lengths[i] * speeds[i]
	return total
}


// MARK: pickPace
function pickPace(roll: number): number {
	let acc = 0
	for (const pace of PACES) {
		acc += pace.weight
		if (roll < acc) return pace.speed
	}
	return PACES[PACES.length - 1].speed
}


// MARK: hash
function hash(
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
function mulberry32(seed: number): () => number {
	let s = seed >>> 0
	return () => {
		s     = (s + 0x6d2b79f5) >>> 0
		let r = Math.imul(s ^ (s >>> 15), 1 | s)
		r     = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
		return ((r ^ (r >>> 14)) >>> 0) / 4294967296
	}
}
