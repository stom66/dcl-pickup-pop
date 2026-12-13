import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Example server-only component. Exists on the auth server; never synced to clients.
 */
export const ServerData = engine.defineComponent(
	'ServerData',
	{
		internalCounter: Schemas.Int,
	}
)
