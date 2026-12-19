import { AvatarAnchorPointType, AvatarAttach, Billboard, BillboardMode, engine, Entity, Font, PlayerIdentityData, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { resolveFontAwesomeIcon } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { normalizeUserId } from 'src/shared/utils/userId'


type BadgeView = {
	root : Entity
	pivot: Entity
	star : Entity
	count: Entity
	shown: number
}


// MARK: Vars
const GOLD        = Color4.fromHexString('#ffd257ff')
const BADGE_LIFT  = 0.45
const STAR_SIZE   = 2
const COUNT_SIZE  = 2
const GAP         = 0.16
const CHECK_MS    = 500


/**
 * A badge over each ascended player's name tag: a gold star with the
 * number of times they have ascended (`PlayerBubbleStats.ascensions`).
 * Players who have never ascended get none.
 */
export namespace AscensionBadges {

	const views   = new Map<string, BadgeView>()
	let elapsed   = 0
	let didInit   = false


	// MARK: init
	/**
	 * Starts the badge system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'AscensionBadges.update')
	}


	// MARK: update
	/** Adds, updates and removes badges a couple of times a second. */
	function update(dt: number): void {
		elapsed += dt * 1000
		if (elapsed < CHECK_MS) return
		elapsed = 0

		const present = new Set<string>()
		for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			const key   = normalizeUserId(identity.address)
			const count = ComponentStore.getOrNull(PlayerBubbleStats, identity.address)?.ascensions ?? 0
			if (!key || count <= 0) continue
			present.add(key)

			let view = views.get(key)
			if (!view) {
				view = createBadge(identity.address)
				views.set(key, view)
			}
			if (view.shown !== count) {
				view.shown = count
				TextShape.getMutable(view.count).text = formatNumber(count)
			}
		}

		for (const [key, view] of views) {
			if (present.has(key)) continue
			engine.removeEntity(view.count)
			engine.removeEntity(view.star)
			engine.removeEntity(view.pivot)
			engine.removeEntity(view.root)
			views.delete(key)
		}
	}


	// MARK: createBadge
	function createBadge(address: string): BadgeView {
		const root = engine.addEntity()
		Transform.create(root, {})
		AvatarAttach.create(root, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })

		// The star and the count side by side, turned to face the camera together
		const pivot = engine.addEntity()
		Transform.create(pivot, { parent: root, position: Vector3.create(0, BADGE_LIFT, 0) })
		Billboard.create(pivot, { billboardMode: BillboardMode.BM_Y })

		const icon = resolveFontAwesomeIcon('star', 'solid')
		const star = engine.addEntity()
		Transform.create(star, { parent: pivot, position: Vector3.create(-GAP, 0, 0) })
		TextShape.create(star, {
			text        : icon?.glyph ?? '*',
			fontSize    : STAR_SIZE,
			textColor   : GOLD,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			fontSrc     : icon?.fontSrc,
		})

		const count = engine.addEntity()
		Transform.create(count, { parent: pivot, position: Vector3.create(GAP, 0, 0) })
		TextShape.create(count, {
			text        : '',
			fontSize    : COUNT_SIZE,
			textColor   : GOLD,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})

		return { root, pivot, star, count, shown: -1 }
	}
}
