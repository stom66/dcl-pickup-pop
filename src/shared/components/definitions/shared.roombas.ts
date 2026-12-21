import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Every Roomba in the scene, written by the server's `RoombaManager` a few
 * times a second. Clients tween their models from one snapshot to the next.
 * `color` is the `POP_COLORS` index of the pops it collects. `kicks` goes up
 * by one each time the server accepts a kick, so clients play the punt only
 * then, never for a big move caused by lag.
 */
export const SharedRoombas = engine.defineComponent(
	'Roombas',
	{
		roombas: Schemas.Array(Schemas.Map({
			id     : Schemas.Int,
			owner  : Schemas.String,
			color  : Schemas.Int,
			x      : Schemas.Number,
			z      : Schemas.Number,
			heading: Schemas.Number,
			kicks  : Schemas.Int,
		})),
	}
)
