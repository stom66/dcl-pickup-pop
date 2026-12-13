import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Every Roomba in the scene, written by the server's `RoombaManager` a few
 * times a second. Clients ease their models toward these positions.
 */
export const SharedRoombas = engine.defineComponent(
	'Roombas',
	{
		roombas: Schemas.Array(Schemas.Map({
			id     : Schemas.Int,
			owner  : Schemas.String,
			x      : Schemas.Number,
			z      : Schemas.Number,
			heading: Schemas.Number,
		})),
	}
)
