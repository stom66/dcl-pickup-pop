import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Golden and lucky pops on the ground now (`src/shared/specialPops.ts`).
 * Only the server writes it. Each player hides the ones they have collected.
 */
export const SharedSpecialPops = engine.defineComponent(
	'SharedSpecialPops',
	{
		pops: Schemas.Array(Schemas.Map({
			id       : Schemas.Int,
			kind     : Schemas.String,
			x        : Schemas.Number,
			z        : Schemas.Number,
			/** Server time it lands. */
			landAt   : Schemas.Int64,
			/** Server time it disappears. */
			expiresAt: Schemas.Int64,
		})),
	}
)
