import { engine } from "@dcl/sdk/ecs"


const reported = new Set<string>()


// MARK: installWriteGuard
/**
 * Refuses every synced write that comes from a client. The SDK accepts writes
 * to any entity without a validator, including ones a modified client invents,
 * and sends them on to every player. Clients here never write synced state:
 * they send `REQUEST_*` messages, which do not pass through this check.
 *
 * Call once on the server, from `main()`. No component can be defined after
 * that, so one pass covers all of them. The server's own writes are not
 * validated. Each component has one global slot, so do not call
 * `X.validateBeforeChange(cb)` without an entity anywhere else. The vendored
 * `src/scene-feedback/lib` does so for its own heartbeat, with the same rule.
 */
export function installWriteGuard(): void {
	for (const component of engine.componentsIter()) {
		component.validateBeforeChange(({ senderAddress }) => {
			if (!reported.has(senderAddress)) {
				reported.add(senderAddress)
				console.log('writeGuard: refused a synced write from', senderAddress, component.componentName)
			}
			return false
		})
	}
}
