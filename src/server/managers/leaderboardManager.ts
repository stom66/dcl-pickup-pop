import { engine } from "@dcl/sdk/ecs"

import { Leaderboard, LeaderboardEntry, LeaderboardScore } from "src/shared/classes/leaderboard"
import { LeaderboardAllTime } from "src/shared/classes/leaderboard.allTime"
import { LeaderboardWeekly } from "src/shared/classes/leaderboard.weekly"
import { PlayerBoard, PlayerBoardRow, PlayerBoardSubmission } from "src/shared/classes/playerBoard"
import { ComponentStore } from "src/shared/components/componentStore"
import { LeaderboardAscensions, LeaderboardPops } from "src/shared/components/definitions/shared.leaderboard"


export const PlayerBoardSettings = {
	/** Rows kept and shown on each board. */
	ROWS            : 10,
	/** Seconds between writes of a changed board to scene storage. */
	SAVE_INTERVAL   : 60,
} as const


export namespace LeaderboardManager {

	const leaderboards: { [key: string]: Leaderboard } = {}
	const playerBoards: PlayerBoard[] = []
	let saveElapsed = 0


	// MARK: init
	/**
	 * Creates scene Storage-backed leaderboard instances and seeds synced
	 * components: the template's score boards (unused by Popop), and the
	 * player boards for pops and ascensions shown in the shop.
	 */
	export function init(): void {
		leaderboards.alltime = new LeaderboardAllTime()
		leaderboards.weekly  = new LeaderboardWeekly()

		playerBoards.push(new PlayerBoard(
			'boardPops',
			(a, b) => b.pops - a.pops || b.ascensions - a.ascensions,
			PlayerBoardSettings.ROWS,
			(rows) => ComponentStore.createOrReplace(LeaderboardPops, { rows: toComponentRows(rows) })
		))
		playerBoards.push(new PlayerBoard(
			'boardAscensions',
			(a, b) => b.ascensions - a.ascensions || b.pops - a.pops,
			PlayerBoardSettings.ROWS,
			(rows) => ComponentStore.createOrReplace(LeaderboardAscensions, { rows: toComponentRows(rows) })
		))

		engine.addSystem(saveTick, undefined, 'LeaderboardManager.saveTick')
	}


	// MARK: toComponentRows
	function toComponentRows(rows: PlayerBoardRow[]) {
		return rows.map(({ userId, displayName, level, ascensions, pops, rank }) => ({ userId, displayName, level, ascensions, pops, rank }))
	}


	// MARK: saveTick
	/**
	 * Writes changed player boards at most once per `SAVE_INTERVAL`.
	 */
	function saveTick(dt: number): void {
		saveElapsed += dt
		if (saveElapsed < PlayerBoardSettings.SAVE_INTERVAL) return
		saveElapsed = 0

		for (const board of playerBoards) void board.persist()
	}


	// MARK: clearPlayerBoards
	/**
	 * Empties the pops and ascensions boards and writes them.
	 */
	export async function clearPlayerBoards(): Promise<void> {
		await Promise.all(playerBoards.map((board) => board.clear()))
	}


	// MARK: submitPlayer
	/**
	 * Puts a player's current level, ascensions and all-time pops on every
	 * player board they make. Memory only; saved by `saveTick`.
	 */
	export async function submitPlayer(entry: PlayerBoardSubmission): Promise<void> {
		await Promise.all(playerBoards.map((board) => board.submit(entry)))
	}


	// MARK: submitScores
	/**
	 * Submits scores to a named leaderboard (`alltime` or `weekly`).
	 */
	export async function submitScores(
		boardName: string,
		scores   : LeaderboardScore[]
	): Promise<void> {
		const board = leaderboards[boardName]
		if (!board) {
			console.error(`LeaderboardManager: submitScores: unknown board "${boardName}"`)
			return
		}
		await board.submitScores(scores)
	}


	// MARK: getLeaderboardAllTime
	/**
	 * Returns the all-time leaderboard entries held in memory.
	 */
	export async function getLeaderboardAllTime(): Promise<LeaderboardEntry[]> {
		return await leaderboards.alltime.read()
	}


	// MARK: getLeaderboardWeekly
	/**
	 * Returns the weekly leaderboard entries held in memory.
	 */
	export async function getLeaderboardWeekly(): Promise<LeaderboardEntry[]> {
		return await leaderboards.weekly.read()
	}
}
