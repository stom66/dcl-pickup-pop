import { POP_COLORS } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { PlayerRewards } from "src/shared/components/definitions/shared.playerRewards"
import { VERSION } from "src/shared/data/version"
import { getRoombaSpeed } from "src/shared/gadgets"
import { PlayerStatsEnum } from "src/shared/metrics/playerStats"
import { formatDuration, getNextGiftMinutes, getOfflinePops, getRewardXp, giftOfferId, isHourGift, isReturningReward, maxGiftAccrualSeconds, RewardKind, RewardOffer, RewardSettings, utcDay } from "src/shared/rewards"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { formatNumber } from "src/shared/utils/formatNumber"
import { normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { PlayerActivityManager } from "src/server/managers/playerActivityManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"


/** Saved per player under `playerRewards`. */
export type PlayerRewardsState = {
	pending    : RewardOffer[]
	/** Server time the player was last known to be in the scene. */
	lastSeenAt : number
	/** UTC day the gift counters below belong to. */
	giftDay    : number
	/** Seconds played on `giftDay`. */
	giftSeconds: number
	/** Gifts given on `giftDay`. */
	giftsGiven : number
	/** Playtime gift ids already offered on `giftDay`, kept after they are claimed. */
	giftIds    : string[]
	/** Server time the rest window ends; 0 when none is open. */
	restLeaveBy: number
	/** True when they left during the rest window and the bonus is waiting on the next visit. */
	restArmed  : boolean
}


type RewardsSession = {
	userId    : string
	backed    : PlayerBackedState<PlayerRewardsState>
	offered   : boolean
	/** Server time play was last counted. 0 until this visit is counting. */
	countedAt : number
	/** Seconds played since the last write into `giftSeconds`. */
	unsaved   : number
	/** Reward ids already granted this visit. A repeat claim does not pay again. */
	claimedIds: Set<string>
	/** Playtime gift ids already offered this visit, including ones still waiting on the async save. */
	mintedIds : Set<string>
}


/**
 * Claimable rewards (`src/shared/rewards.ts`). On joining, a player is
 * offered a daily login reward, a streak reward, an update reward and
 * what their Roombas collected while they were away, as each applies.
 * Playtime gifts are offered as they play. Offers wait in a queue on the
 * synced `PlayerRewards` component until claimed, and are saved, so leaving
 * does not lose them. Playtime gifts are the exception: one left unclaimed is
 * lost at the first login on a later UTC day. Claiming the 60-minute gift opens a rest window;
 * leaving in that window and staying away an hour doubles the next visit's
 * returning rewards. Storage is written at checkpoints by
 * `PlayerSessionManager`.
 */
export namespace RewardsManager {

	const STORAGE_KEY = 'playerRewards'
	const sessions    = new Map<string, RewardsSession>()
	let onClaimed     : ((userId: string) => void) | null = null
	let adminGiftCount = 0


	// MARK: setOnClaimed
	/** Called after a claim, so the save can be brought forward. */
	export function setOnClaimed(listener: (userId: string) => void): void {
		onClaimed = listener
	}


	// MARK: createDefault
	function createDefault(): PlayerRewardsState {
		return { pending: [], lastSeenAt: 0, giftDay: 0, giftSeconds: 0, giftsGiven: 0, giftIds: [], restLeaveBy: 0, restArmed: false }
	}


	// MARK: normalize
	function normalize(raw: unknown): PlayerRewardsState {
		const state = createDefault()
		if (!raw || typeof raw !== 'object') return state
		const record = raw as Record<string, unknown>

		state.lastSeenAt  = readNumber(record.lastSeenAt)
		state.giftDay     = readNumber(record.giftDay)
		state.giftSeconds = readNumber(record.giftSeconds)
		state.giftsGiven  = readNumber(record.giftsGiven)
		state.restLeaveBy = readNumber(record.restLeaveBy)
		state.restArmed   = record.restArmed === true
		if (Array.isArray(record.giftIds)) {
			for (const id of record.giftIds) {
				if (typeof id !== 'string' || !id.startsWith('gift-')) continue
				if (state.giftIds.includes(id)) continue
				state.giftIds.push(id)
			}
		}

		const kinds = Object.values(RewardKind) as string[]
		if (Array.isArray(record.pending)) {
			for (const item of record.pending) {
				if (!item || typeof item !== 'object') continue
				const offer = item as Record<string, unknown>
				if (typeof offer.id !== 'string' || !kinds.includes(offer.kind as string)) continue
				if (state.pending.some((other) => other.id === offer.id)) continue
				state.pending.push({
					id     : offer.id,
					kind   : offer.kind as RewardKind,
					title  : typeof offer.title === 'string' ? offer.title : '',
					message: typeof offer.message === 'string' ? offer.message : '',
					xpShare: Math.min(5, readNumber(offer.xpShare)),
					xp     : readNumber(offer.xp),
					pops   : POP_COLORS.map((_c, i) => Array.isArray(offer.pops) ? readNumber(offer.pops[i]) : 0),
					ascensions: Math.min(100, Math.max(0, Math.floor(readNumber(offer.ascensions)))),
				})
			}
		}
		return state
	}


	// MARK: readNumber
	function readNumber(value: unknown): number {
		return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
	}


	// MARK: createSession
	function createSession(userId: string): RewardsSession {
		const key = normalizeUserId(userId)
		const session: RewardsSession = {
			userId,
			backed    : undefined as unknown as PlayerBackedState<PlayerRewardsState>,
			offered   : false,
			countedAt : 0,
			unsaved   : 0,
			claimedIds: new Set<string>(),
			mintedIds : new Set<string>(),
		}
		session.backed = new PlayerBackedState<PlayerRewardsState>({
			userId,
			key          : STORAGE_KEY,
			createDefault: createDefault,
			normalize    : normalize,
			writeOnUpdate: false,
			onPublish    : (state) => {
				if (sessions.get(key) !== session) return
				publish(session, state)
			},
		})
		return session
	}


	// MARK: publish
	function publish(
		session: RewardsSession,
		state  : PlayerRewardsState
	): void {
		if (ComponentStore.getOrNull(PlayerRewards, session.userId) === null) return

		const next     = getNextGiftMinutes(state.giftDay === utcDay(Date.now()) ? state.giftsGiven : 0)
		const played   = state.giftSeconds + session.unsaved
		const nextGift = next === null ? 0 : Date.now() + Math.max(0, next * 60 - played) * 1000

		ComponentStore.createOrReplace(PlayerRewards, {
			pending    : state.pending.map((offer) => ({ ...offer, pops: [...offer.pops], ascensions: offer.ascensions ?? 0 })),
			nextGiftAt : nextGift,
			restLeaveBy: state.restLeaveBy,
		}, session.userId)
	}


	// MARK: sessionStart
	/**
	 * Loads the player's rewards and offers this visit's login rewards.
	 * Call once their activity (with this visit counted) and progress have
	 * loaded.
	 */
	export async function sessionStart(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return

		let session = sessions.get(key)
		if (!session) {
			session = createSession(userId)
			sessions.set(key, session)
		}

		await session.backed.init()
		if (!session.backed.isLoaded() || session.offered) return

		// Before anything below can return early, so an old gift is never claimable
		dropOldGifts(session, utcDay(Date.now()))

		// Remember gifts already offered before this visit counts any play,
		// so a stale read of the async save cannot offer them again.
		rememberMinted(session, session.backed.get(), utcDay(Date.now()))

		const previous = PlayerActivityManager.getPrevious(userId)
		if (previous === null) return
		session.offered = true

		const now     = Date.now()
		const today   = utcDay(now)
		const current = PlayerActivityManager.get(userId)
		const offers  : RewardOffer[] = []
		const share   = RewardSettings.XP_SHARE
		const empty   = POP_COLORS.map(() => 0)
		const returning = previous.lastPlayedAt > 0

		if (returning && utcDay(previous.lastPlayedAt) !== today) {
			offers.push({ id: `daily-${today}`, kind: RewardKind.DAILY, title: 'Daily reward', message: 'Welcome back! Here\'s your reward for visiting today.', xpShare: share, xp: 0, pops: empty })

			const streak = current.currentPlayStreak
			if (streak >= 2) {
				offers.push({ id: `streak-${today}`, kind: RewardKind.STREAK, title: `${streak}-day streak!`, message: `You've visited ${streak} days in a row. Keep it going!`, xpShare: share, xp: 0, pops: empty })
			}
		}

		if (returning && previous.dataVersion !== VERSION) {
			offers.push({ id: `update-${VERSION}`, kind: RewardKind.UPDATE, title: 'There\'s been an update!', message: 'Popop has been updated since your last visit. Here\'s a gift to celebrate.', xpShare: share, xp: 0, pops: empty })
		}

		const saved     = session.backed.get()
		const away      = saved.lastSeenAt > 0 ? (now - saved.lastSeenAt) / 1000 : 0
		const restBonus = restBonusEarned(saved, away)
		if (away >= RewardSettings.OFFLINE_MIN_MINUTES * 60 && PlayerProgressManager.isReady(userId)) {
			const progress = PlayerProgressManager.get(userId)
			const pops     = getOfflinePops(progress.roombasByColor, getRoombaSpeed(progress.roombaSpeedRank, progress.perks), away)
			const total    = pops.reduce((sum, count) => sum + count, 0)
			if (total > 0) {
				const capped = away > RewardSettings.OFFLINE_MAX_HOURS * 3600 ? ` (up to ${RewardSettings.OFFLINE_MAX_HOURS}h counted)` : ''
				offers.push({
					id     : `offline-${now}`,
					kind   : RewardKind.OFFLINE,
					title  : 'Your Roombas kept busy!',
					message: `While you were away for ${formatDuration(away)}${capped}, your Roombas collected ${formatNumber(total)} pops.`,
					xpShare: 0,
					xp     : total,
					pops,
				})
			}
		}

		if (restBonus) applyRestBonus(offers)

		session.backed.update((state) => {
			const ids     = new Set(state.pending.map((offer) => offer.id))
			const pending = [...state.pending, ...offers.filter((offer) => !ids.has(offer.id))]
			if (restBonus) {
				const fresh = new Set(offers.map((offer) => offer.id))
				applyRestBonus(pending.filter((offer) => !fresh.has(offer.id)))
			}
			const sameDay = state.giftDay === today
			const gifts   = reconcileGiftClock(
				pending,
				sameDay ? state.giftSeconds : 0,
				sameDay ? state.giftsGiven : 0,
				sameDay ? state.giftIds : [],
				today
			)
			rememberMinted(session, { ...state, giftDay: today, giftsGiven: gifts.giftsGiven, giftIds: gifts.giftIds, pending }, today)
			return stripClaimed(session, {
				...state,
				pending,
				lastSeenAt : now,
				giftDay    : today,
				giftSeconds: gifts.giftSeconds,
				giftsGiven : gifts.giftsGiven,
				giftIds    : gifts.giftIds,
				restLeaveBy: 0,
				restArmed  : false,
			})
		})
		// Count from this moment. Anything the server did before the player
		// was here is not play time, and storage writes land after this.
		session.countedAt = now
		if (offers.length > 0) console.log('RewardsManager: sessionStart: offered', userId, offers.map((offer) => offer.id), restBonus ? 'rest bonus' : '')
	}


	// MARK: dropOldGifts
	/**
	 * Removes unclaimed playtime gifts from earlier UTC days. A gift is
	 * claimed on its own day or lost, so it cannot be granted, or open the
	 * rest window, on a later visit.
	 */
	function dropOldGifts(
		session: RewardsSession,
		today  : number
	): void {
		const isOld = (offer: RewardOffer) => offer.kind === RewardKind.GIFT && !offer.id.startsWith(`gift-${today}-`)
		const old   = session.backed.get().pending.filter(isOld)
		if (old.length === 0) return

		session.backed.update((state) => ({ ...state, pending: state.pending.filter((offer) => !isOld(offer)) }))
		console.log('RewardsManager: dropOldGifts: dropped', session.userId, old.map((offer) => offer.id))
	}


	// MARK: restBonusEarned
	/**
	 * True when this visit earns the rest bonus: they left during the rest
	 * window and stayed away at least `REST_MIN_HOURS`.
	 */
	function restBonusEarned(
		state: PlayerRewardsState,
		away : number
	): boolean {
		const leftInWindow = state.restArmed || (state.restLeaveBy > 0 && state.lastSeenAt > 0 && state.lastSeenAt <= state.restLeaveBy)
		return leftInWindow && away >= RewardSettings.REST_MIN_HOURS * 3600
	}


	// MARK: applyRestBonus
	/**
	 * Doubles returning offers already built for this visit, and notes it
	 * on each one.
	 */
	function applyRestBonus(offers: RewardOffer[]): void {
		const multiplier = RewardSettings.REST_MULTIPLIER
		for (const offer of offers) {
			if (!isReturningReward(offer.kind)) continue
			offer.xpShare  *= multiplier
			offer.xp       *= multiplier
			offer.pops      = offer.pops.map((count) => count * multiplier)
			offer.message   = `${offer.message} Doubled because you took a break.`
			if (offer.kind === RewardKind.OFFLINE) {
				const total   = offer.pops.reduce((sum, count) => sum + count, 0)
				offer.title   = 'Your Roombas kept busy!'
				offer.message = offer.message.replace(
					/collected [\d,]+ pops/,
					`collected ${formatNumber(total)} pops`
				)
			}
		}
	}


	// MARK: expireRestWindow
	/**
	 * Closes the rest window when the player is still here after it ends.
	 */
	function expireRestWindow(session: RewardsSession): void {
		const state = session.backed.get()
		if (state.restLeaveBy <= 0 || Date.now() < state.restLeaveBy) return
		session.backed.update((current) => stripClaimed(session, { ...current, restLeaveBy: 0 }))
	}


	// MARK: armRestOnLeave
	/**
	 * If the rest window is still open, marks the bonus as waiting on the
	 * next visit and closes the window.
	 */
	function armRestOnLeave(session: RewardsSession): void {
		const state = session.backed.get()
		if (state.restLeaveBy <= 0) return
		if (Date.now() > state.restLeaveBy) {
			session.backed.update((current) => stripClaimed(session, { ...current, restLeaveBy: 0, restArmed: false }))
			return
		}
		session.backed.update((current) => stripClaimed(session, { ...current, restLeaveBy: 0, restArmed: true }))
		console.log('RewardsManager: armRestOnLeave:', session.userId)
	}


	// MARK: accruePlay
	/**
	 * Counts this player's own time in the scene toward today's gifts, and
	 * offers a gift when the next one is reached. The clock starts when this
	 * visit's rewards are ready, and follows the wall clock, so a long server
	 * frame cannot grant the time the server has been up. A stalled tick
	 * counts at most one gift-line of that gap, so several gifts cannot
	 * arrive together. Kept in memory between gifts so the component is not
	 * resent every second.
	 */
	export function accruePlay(userId: string): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.offered || !session.backed.isLoaded() || session.countedAt <= 0) return

		expireRestWindow(session)

		const now     = Date.now()
		const elapsed = Math.floor((now - session.countedAt) / 1000)
		if (elapsed <= 0) return
		// The gap is consumed either way. Only a short step is play: a
		// stalled tick must not cross several gift lines at once.
		const seconds = Math.min(elapsed, maxGiftAccrualSeconds())
		session.countedAt += elapsed * 1000
		session.unsaved  += seconds

		const state = session.backed.get()
		const today = utcDay(now)
		const given = state.giftDay === today ? state.giftsGiven : 0
		const next  = getNextGiftMinutes(given)
		if (state.giftDay === today && (next === null || state.giftSeconds + session.unsaved < next * 60)) return

		flushPlayTime(session, true)
	}


	// MARK: rememberMinted
	/**
	 * Records playtime gifts this visit must not offer again: ones saved
	 * for today, and any still waiting in the queue.
	 */
	function rememberMinted(
		session: RewardsSession,
		state  : Pick<PlayerRewardsState, 'giftDay' | 'giftsGiven' | 'giftIds' | 'pending'>,
		today  : number
	): void {
		for (const id of state.giftIds) session.mintedIds.add(id)
		if (state.giftDay === today) {
			for (let i = 0; i < state.giftsGiven; i++) {
				const minutes = RewardSettings.GIFT_MINUTES[i]
				if (minutes !== undefined) session.mintedIds.add(giftOfferId(today, minutes))
			}
		}
		for (const offer of state.pending) {
			if (offer.kind === RewardKind.GIFT) session.mintedIds.add(offer.id)
		}
	}


	// MARK: stripClaimed
	/**
	 * Drops rewards this visit has already granted. The save that removes
	 * them is async, so a later write must not publish them again.
	 */
	function stripClaimed(
		session: RewardsSession,
		state  : PlayerRewardsState
	): PlayerRewardsState {
		if (session.claimedIds.size === 0) return state
		const pending = state.pending.filter((offer) => !session.claimedIds.has(offer.id))
		if (pending.length === state.pending.length) return state
		return { ...state, pending }
	}


	// MARK: reconcileGiftClock
	/**
	 * Drops play time that passed a gift line when that gift was never
	 * offered. A counter left over from a fast clock then cannot mint the
	 * whole stack on login, and the player can still earn each gift by playing.
	 * Ids already offered stay given after they are claimed, so the clock
	 * cannot rewind onto a gift they have already had.
	 */
	function reconcileGiftClock(
		pending    : RewardOffer[],
		giftSeconds: number,
		giftsGiven : number,
		giftIds    : readonly string[],
		today      : number
	): { giftSeconds: number, giftsGiven: number, giftIds: string[] } {
		const known = new Set<string>(giftIds)
		for (let i = 0; i < giftsGiven; i++) {
			const minutes = RewardSettings.GIFT_MINUTES[i]
			if (minutes !== undefined) known.add(giftOfferId(today, minutes))
		}

		let given = 0
		let minutes = getNextGiftMinutes(given)
		while (minutes !== null) {
			const id = giftOfferId(today, minutes)
			if (!known.has(id) && !pending.some((offer) => offer.id === id)) break
			known.add(id)
			given  += 1
			minutes = getNextGiftMinutes(given)
		}

		const next     = getNextGiftMinutes(given)
		const previous = given > 0 ? (RewardSettings.GIFT_MINUTES[given - 1] ?? 0) * 60 : 0
		const seconds  = next !== null && giftSeconds >= next * 60 ? previous : giftSeconds
		return { giftSeconds: seconds, giftsGiven: given, giftIds: Array.from(known) }
	}


	// MARK: flushPlayTime
	/**
	 * Moves unsaved play time into the saved state, rolling the counters
	 * over at a new UTC day, and offers the one gift this accrual just
	 * reached. A later line that the same step also passed waits, so a
	 * clock jump cannot hand over the rest of the ladder together.
	 */
	function flushPlayTime(
		session  : RewardsSession,
		withGifts: boolean
	): void {
		const seconds   = session.unsaved
		session.unsaved = 0
		const today     = utcDay(Date.now())

		session.backed.update((state) => {
			const sameDay = state.giftDay === today
			const next    = stripClaimed(session, {
				...state,
				pending    : [...state.pending],
				lastSeenAt : Date.now(),
				giftDay    : today,
				giftSeconds: (sameDay ? state.giftSeconds : 0) + seconds,
				giftsGiven : sameDay ? state.giftsGiven : 0,
				giftIds    : sameDay ? state.giftIds.filter((id) => id.startsWith(`gift-${today}-`)) : [],
			})
			if (!sameDay) session.mintedIds.clear()
			for (const id of next.giftIds) session.mintedIds.add(id)
			if (!withGifts) return next

			// A threshold only mints a gift when this accrual crosses it. Time
			// already stored stays put; session start drops any of it that
			// never produced a gift. One new gift per flush.
			const before = next.giftSeconds - seconds
			let minutes  = getNextGiftMinutes(next.giftsGiven)
			while (minutes !== null && before < minutes * 60 && next.giftSeconds >= minutes * 60) {
				const id      = giftOfferId(today, minutes)
				const offered = session.mintedIds.has(id) || next.giftIds.includes(id) || next.pending.some((offer) => offer.id === id)
				if (!offered) {
					next.pending.push({
						id,
						kind   : RewardKind.GIFT,
						title  : `${minutes}-minute gift!`,
						message: `Thanks for playing ${minutes} minutes today. Here's a gift!`,
						xpShare: RewardSettings.GIFT_XP_SHARE,
						xp     : 0,
						pops   : POP_COLORS.map(() => 0),
					})
					next.giftIds.push(id)
					session.mintedIds.add(id)
					next.giftsGiven  = next.giftsGiven + 1
					next.giftSeconds = minutes * 60
					console.log('RewardsManager: flushPlayTime: offered', session.userId, id)
					break
				}
				next.giftsGiven += 1
				minutes = getNextGiftMinutes(next.giftsGiven)
			}
			// Still past a line this step did not cross: that time was not
			// play between gifts. Pull the clock back so the line can be
			// earned, and so the tick does not keep publishing "gift ready".
			const upcoming = getNextGiftMinutes(next.giftsGiven)
			if (upcoming !== null && next.giftSeconds >= upcoming * 60) {
				const previous   = next.giftsGiven > 0 ? (RewardSettings.GIFT_MINUTES[next.giftsGiven - 1] ?? 0) * 60 : 0
				next.giftSeconds = previous
			}
			return next
		})
	}


	// MARK: claim
	/**
	 * Grants a pending reward: its XP, and its pops into the backpack.
	 * Reward pops may overflow the pack, so none are lost.
	 */
	export function claim(
		userId: string,
		id    : string
	): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded() || typeof id !== 'string') return
		if (!BubbleManager.isProgressReady(userId)) {
			console.log('RewardsManager: claim: rejected, progress not loaded', userId)
			return
		}

		if (session.claimedIds.has(id)) return

		const offer = session.backed.get().pending.find((entry) => entry.id === id)
		if (!offer) {
			console.log('RewardsManager: claim: no such pending reward', userId, id)
			return
		}

		// Record it before the async save, so a second claim cannot pay again
		// while the first removal is still queued, and cannot put the offer back.
		session.claimedIds.add(id)
		publish(session, stripClaimed(session, session.backed.get()))
		session.backed.update((state) => {
			const next = stripClaimed(session, state)
			if (!isHourGift(offer)) return next
			next.restLeaveBy = Date.now() + RewardSettings.REST_LEAVE_MINUTES * 60 * 1000
			next.restArmed   = false
			console.log('RewardsManager: claim: rest window opened', userId, next.restLeaveBy)
			return next
		})

		const xp = getRewardXp(offer, ScoreBoard.getScore(userId))
		BubbleManager.grantXp(userId, xp)
		let added = 0
		offer.pops.forEach((count, color) => {
			if (count > 0) added += BubbleManager.addCarried(userId, color, count)
		})
		const ascensions = grantAscensions(userId, offer.ascensions ?? 0)
		console.log('RewardsManager: claim:', userId, id, 'xp', xp, 'pops', added, 'ascensions', ascensions)
		onClaimed?.(userId)
	}


	// MARK: grantAscensions
	/**
	 * Adds ascensions to a player's count (perk points, star badge and the
	 * ascensions board follow it). Returns how many were added.
	 */
	function grantAscensions(
		userId: string,
		count : number
	): number {
		const add = Math.max(0, Math.floor(count))
		if (add <= 0) return 0
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return 0
		stats.ascensions = (stats.ascensions ?? 0) + add
		PlayerStatsTracker.raiseTo(userId, PlayerStatsEnum.ASCENSIONS, stats.ascensions)
		return add
	}


	// MARK: offerAdminGift
	/**
	 * Queues an admin gift for a player in the scene: flat XP and
	 * ascensions, shown in the reward popup and granted when they claim it.
	 * Returns false when their rewards are not loaded yet.
	 */
	export function offerAdminGift(
		userId    : string,
		xp        : number,
		ascensions: number
	): boolean {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded()) {
			console.log('RewardsManager: offerAdminGift: rejected, rewards not loaded', userId)
			return false
		}

		const offer: RewardOffer = {
			id        : `admin-${Date.now()}-${adminGiftCount++}`,
			kind      : RewardKind.ADMIN,
			title     : 'You\'ve received an admin gift!',
			message   : 'Either you did something very right, or he did something very wrong. Either way, congratulations.',
			xpShare   : 0,
			xp        : Math.max(0, Math.round(xp)),
			pops      : POP_COLORS.map(() => 0),
			ascensions: Math.max(0, Math.floor(ascensions)),
		}
		session.backed.update((state) => stripClaimed(session, { ...state, pending: [...state.pending, offer] }))
		console.log('RewardsManager: offerAdminGift:', userId, offer.id, 'xp', offer.xp, 'ascensions', offer.ascensions)
		return true
	}


	// MARK: persist
	/**
	 * Saves the player's rewards, with play time so far and when they were last seen.
	 */
	export async function persist(userId: string): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded()) return
		if (session.offered) flushPlayTime(session, true)
		expireRestWindow(session)
		await session.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Saves the player's rewards and stops tracking them.
	 */
	export async function sessionEnd(userId: string): Promise<void> {
		const key     = normalizeUserId(userId)
		const session = sessions.get(key)
		if (!session) return

		if (session.backed.isLoaded()) armRestOnLeave(session)
		await persist(userId)
		if (sessions.get(key) === session) sessions.delete(key)
	}
}
