import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Whether this session's server has been replaced by a newer deploy.
 * `newerVersion` is empty while this server is the latest one.
 */
export const SharedServerVersion = engine.defineComponent(
	'ServerVersion',
	{
		newerVersion: Schemas.String,
	}
)
