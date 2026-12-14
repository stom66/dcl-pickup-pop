import { ComponentStore } from "src/shared/components/componentStore"
import { SharedScoreBoard } from "src/shared/components/definitions/shared.gameData"
import { isSameUserId } from "src/shared/utils/userId"


type ScoreEntry = {
	userId: string
	score : number
}


/**
 * Transient per-session scores on the shared scoreboard component.
 */
export namespace ScoreBoard {

	// MARK: readScores
	function readScores(): ScoreEntry[] {
		const board = ComponentStore.getOrNull(SharedScoreBoard)
		return [...(board?.scores ?? [])]
	}


	// MARK: writeScores
	function writeScores(scores: ScoreEntry[]): void {
		ComponentStore.createOrReplace(SharedScoreBoard, { scores })
	}


	// MARK: ensurePlayer
	/**
	 * Seeds a joining player at zero if they do not already have an entry.
	 */
	export function ensurePlayer(userId: string): void {
		const scores = readScores()
		if (scores.some((entry) => isSameUserId(entry.userId, userId))) return

		writeScores([...scores, { userId, score: 0 }])
	}


	// MARK: setScore
	/**
	 * Sets the player's score exactly, creating the entry if they have none.
	 * No-ops when the entry is already that score, so a checkpoint does not
	 * republish the scoreboard.
	 */
	export function setScore(
		userId: string,
		score : number
	): void {
		const next    = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0
		const scores  = readScores()
		const current = scores.find((entry) => isSameUserId(entry.userId, userId))
		if (current !== undefined && current.score === next) return

		const without = scores.filter((entry) => !isSameUserId(entry.userId, userId))
		writeScores([...without, { userId, score: next }])
	}


	// MARK: getScore
	/**
	 * Returns the player's current score, or 0 when they have no entry.
	 */
	export function getScore(userId: string): number {
		return readScores().find((entry) => isSameUserId(entry.userId, userId))?.score ?? 0
	}


	// MARK: applyDelta
	/**
	 * Adds `delta` to the player's score. Rejects a result below zero.
	 * Returns the new score, or null when the change is rejected.
	 */
	export function applyDelta(
		userId: string,
		delta : number
	): number | null {
		const scores  = readScores()
		const current = scores.find((entry) => isSameUserId(entry.userId, userId))?.score ?? 0
		const next    = current + delta

		if (next < 0) {
			console.log('ScoreBoard: applyDelta: rejected negative result for', userId, 'current', current, 'delta', delta)
			return null
		}

		const without = scores.filter((entry) => !isSameUserId(entry.userId, userId))
		writeScores([...without, { userId, score: next }])
		return next
	}


	// MARK: removePlayer
	/**
	 * Drops a leaving player's transient scoreboard entry.
	 */
	export function removePlayer(userId: string): void {
		writeScores(readScores().filter((entry) => !isSameUserId(entry.userId, userId)))
	}
}
