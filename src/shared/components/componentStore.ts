import { DeepReadonly, Entity, MapComponentDefinition } from "@dcl/sdk/ecs"
import { isServer } from "@dcl/sdk/network"

import { ComponentManager } from "src/shared/components/componentManager"
import { EntityKey, MAIN_GROUP_ID } from "src/shared/components/registry"


/**
 * Read / write / watch helpers. Resolves the main entity, or the keyed entity
 * for `key` when the component belongs to a keyed group. Write access follows
 * the registry `mode`. Every call throws for a component missing from `registry.ts`.
 */
export namespace ComponentStore {

	// MARK: canWrite
	function canWrite(component: MapComponentDefinition<any>): boolean {
		const mode = ComponentManager.getRegistration(component).mode
		if (mode === 'client') return !isServer()
		return isServer()
	}


	// MARK: getOrNull
	/**
	 * Returns component data, or null if the entity is not available.
	 */
	export function getOrNull<T>(
		component: MapComponentDefinition<T>,
		key?     : EntityKey
	): DeepReadonly<T> | null {
		const entity = ComponentManager.resolveEntity(component, key)
		if (entity === undefined) return null
		return component.getOrNull(entity)
	}


	// MARK: getMutableOrNull
	/**
	 * Returns mutable component data, or null when this side cannot write it.
	 */
	export function getMutableOrNull<T>(
		component: MapComponentDefinition<T>,
		key?     : EntityKey
	): T | null {
		if (!canWrite(component)) return null

		const entity = ComponentManager.resolveEntity(component, key)
		if (entity === undefined) return null
		return component.getMutableOrNull(entity)
	}


	// MARK: createOrReplace
	/**
	 * Creates or replaces component data. Returns null when this side cannot write it.
	 */
	export function createOrReplace<T>(
		component: MapComponentDefinition<T>,
		value    : Partial<T>,
		key?     : EntityKey
	): T | null {
		if (!canWrite(component)) return null

		const entity = ComponentManager.resolveEntity(component, key)
		if (entity === undefined) return null
		return component.createOrReplace(entity, value)
	}


	// MARK: onChange
	/**
	 * Calls `listener` with the current value, then again on every change.
	 * A subscription made before the entity exists attaches when it arrives,
	 * and a keyed subscription follows the key if its entity is recreated.
	 * Returns an unsubscribe function.
	 */
	export function onChange<T>(
		component: MapComponentDefinition<T>,
		listener : (data: T | undefined) => void,
		key?     : EntityKey
	): () => void {
		const groupId = ComponentManager.getRegistration(component).entityGroup
		let active    = true
		let attached  : Entity | undefined

		const attach = (entity: Entity): void => {
			if (!active || attached === entity) return
			attached = entity

			listener(component.getOrNull(entity) as T | undefined)
			// The SDK has no way to remove an onChange callback, so a
			// cancelled or superseded subscription goes quiet instead.
			component.onChange(entity, (current) => {
				if (!active || attached !== entity) return
				listener(current as T | undefined)
			})
		}

		if (groupId === MAIN_GROUP_ID) {
			ComponentManager.onReady(() => attach(ComponentManager.getMainEntity()))
			return () => { active = false }
		}

		if (key === undefined) {
			console.error(`ComponentStore: onChange: ${component.componentName} is in group "${groupId}" and needs a key`)
			return () => {}
		}

		const stopWatching = ComponentManager.onKeyedEntity(groupId, (entity, entityKey) => {
			if (ComponentManager.isSameKey(entityKey, key)) attach(entity)
		})

		return () => {
			active = false
			stopWatching()
		}
	}
}
