import { isSameUserId } from "src/shared/utils/userId"


/**
 * PROJECT FILE — wallets allowed to use debug requests outside development.
 * The template author's wallet stays on the list in every project made from
 * the template; add project admins below it. The client reads this list only
 * to decide what to show: the server checks it again for every debug request.
 */
const ADMIN_USER_IDS: string[] = [
	"0xCEC7e38e088A87D77F2B60Fcae6840D00E018155", // stom
]


// MARK: isAdmin
/**
 * True when the wallet is on the admin list, ignoring case. On the server,
 * only pass the sender id from a message's `context.from`.
 */
export function isAdmin(userId: string | null | undefined): boolean {
	return ADMIN_USER_IDS.some((adminUserId) => isSameUserId(adminUserId, userId))
}
