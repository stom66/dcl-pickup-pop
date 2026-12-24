import { ADMIN_TARGET_EVERYONE, AdminAction, AdminSettings } from "src/shared/admin"
import { getLevelsXp } from "src/shared/rewards"
import { SpecialPopKind } from "src/shared/specialPops"
import { isSameUserId } from "src/shared/utils/userId"

import { PlayerSessionManager } from "src/server/managers/playerSessionManager"
import { RewardsManager } from "src/server/managers/rewardsManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { SpecialPopManager } from "src/server/managers/specialPopManager"
import { WeatherManager } from "src/server/managers/weatherManager"


/**
 * Runs admin menu requests (`src/shared/admin.ts`). The caller has already
 * checked the sender is on the admin list. Gifts go to players in the
 * scene as admin gift popups; the rest change the shared sky for everyone.
 */
export namespace AdminManager {

	// MARK: run
	export function run(
		adminId: string,
		action : string,
		target : string,
		amount : number
	): void {
		console.log('AdminManager: run:', adminId, action, target, amount)
		switch (action) {
			case AdminAction.GIFT_XP_LEVELS: {
				const levels = Math.floor(amount)
				if (!(AdminSettings.XP_LEVELS as readonly number[]).includes(levels)) {
					console.log('AdminManager: run: rejected, not a level pack', levels)
					return
				}
				for (const userId of targets(target)) {
					RewardsManager.offerAdminGift(userId, getLevelsXp(ScoreBoard.getScore(userId), levels), 0)
				}
				return
			}
			case AdminAction.GIFT_ASCENSIONS:
				for (const userId of targets(target)) {
					RewardsManager.offerAdminGift(userId, 0, AdminSettings.ASCENSIONS)
				}
				return
			case AdminAction.CLOUD:
				WeatherManager.adminCloud(adminId)
				return
			case AdminAction.LIGHTNING:
				WeatherManager.adminLightning()
				return
			case AdminAction.SPECIAL_RUSH:
			case AdminAction.SPECIAL_DROP: {
				const kind = Object.values(SpecialPopKind).find((value) => value === target)
				if (kind === undefined) {
					console.log('AdminManager: run: rejected, not a special pop', target)
					return
				}
				if (action === AdminAction.SPECIAL_RUSH) SpecialPopManager.startRush(kind)
				else                                     SpecialPopManager.spawn(kind)
				return
			}
			default:
				console.log('AdminManager: run: unknown action', action)
		}
	}


	// MARK: targets
	/** Players in the scene the gift goes to: one, or everyone for `ADMIN_TARGET_EVERYONE`. */
	function targets(target: string): string[] {
		const active = PlayerSessionManager.listActive()
		if (target === ADMIN_TARGET_EVERYONE) return active
		const match = active.filter((userId) => isSameUserId(userId, target))
		if (match.length === 0) console.log('AdminManager: targets: not in the scene', target)
		return match
	}
}
