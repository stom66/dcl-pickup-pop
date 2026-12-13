import { isSameUserId } from "src/shared/utils/userId"


// List of user IDs to block from metrics tracking
// Mostly known bots and other non-human players


// MARK: isBlockedPlayer
/**
 * Returns true when the wallet should be excluded from metrics.
 */
export function isBlockedPlayer(userId: string): boolean {
	return blockedUserIds.some((blockedUserId) => isSameUserId(blockedUserId, userId))
}

const blockedUserIds = [
	"0x5c61f3a6bee08f43f886bf20adac296495ee77a2", // Schneeflocke1 - bot (there's Schneeflocke1 through Schneeflocke99)
	//"0xcec7e38e088a87d77f2b60fcae6840d00e018155", // stom - for testing
]
