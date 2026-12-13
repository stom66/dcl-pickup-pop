import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Example client-only component. Seeded after main-entity discovery; never synced.
 */
export const ClientData = engine.defineComponent(
	'ClientLocalState',
	{
		lastInteractionAt: Schemas.Int64,
	}
)
