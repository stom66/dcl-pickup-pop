import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Scene-wide bubble rain settings and counters. Individual bubbles are not
 * entities on the server and are never synced as components; they travel as
 * batched `NOTIFY_BUBBLES_*` messages. `epoch` changes whenever the server
 * starts a new field, so clients drop what they hold and ask for a snapshot.
 */
export const SharedBubbleField = engine.defineComponent(
	'BubbleField',
	{
		epoch         : Schemas.Int,
		spawnRate     : Schemas.Number,
		maxBubbles    : Schemas.Int,
		liveCount     : Schemas.Int,
		/** Rain multiplier from players present and the best rain perk; see `getRainScale`. */
		rateScale     : Schemas.Number,
		totalSpawned  : Schemas.Int64,
		totalCollected: Schemas.Int64,
	}
)
