import { ColliderLayer, engine, Entity, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { ACHIEVEMENTS, AchievementDef, formatAchievementProgress, getAchievementPops } from 'src/shared/achievements'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerAchievements } from 'src/shared/components/definitions/shared.playerAchievements'
import { PlayerStatsAllTime } from 'src/shared/components/definitions/shared.playerStats'
import { PlayerStatsRecord } from 'src/shared/metrics/playerStats'
import { AchievementWallSettings as AW } from 'src/shared/shop'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BOARD_BOTTOM, createBoardGlyph, createBoardPanel, createBoardRoot, createBoardText, FACE_Z, isLocalPlayerInShop, setBoardVisible, setTextIfChanged } from 'src/client/bubbles/shopBoardKit'


type Tile = {
	achievement: AchievementDef
	plate      : Entity
	icon       : Entity
	title      : Entity
	progress   : Entity
	unlocked   : boolean | null
}


// MARK: Vars
const TITLE_HEIGHT   = 0.75
const GRID_MARGIN    = 0.15
const TILE_GAP       = 0.08
const UPDATE_SECONDS = 0.5
const WHITE          = Color4.White()
const GOLD           = Color4.fromHexString('#ffd257ff')
const DIM            = Color4.create(0.45, 0.47, 0.52, 1)
const FAINT          = Color4.create(0.6, 0.62, 0.68, 1)
const PLATE_LOCKED   = Color4.create(0.12, 0.13, 0.16, 1)
const PLATE_UNLOCKED = Color4.create(0.24, 0.2, 0.08, 1)


/**
 * The achievements wall in the shop: one tile per achievement, for the
 * local player. A reached tile lights up gold with its icon in colour; a
 * locked one is grey with its progress ("1.2K / 2.5K"). Pointing at a tile
 * shows its description. Redraws from the synced `PlayerAchievements` and
 * `PlayerStatsAllTime`, and hides while the player is outside the shop.
 */
export namespace AchievementWall {

	const tiles   : Tile[]   = []
	const entities: Entity[] = []
	let counter   : Entity | null = null
	let visible   : boolean | null = null
	let elapsed   = 0
	let didInit   = false


	// MARK: init
	/**
	 * Builds the wall and starts its system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		const root = createBoardRoot(AW.X, AW.CENTER_Z, AW.LIFT)
		entities.push(...createBoardPanel(root, AW.WIDTH, AW.HEIGHT))

		const top = BOARD_BOTTOM + AW.HEIGHT
		entities.push(createBoardText(root, 'ACHIEVEMENTS', 0, top - TITLE_HEIGHT / 2, 4, GOLD))
		counter = createBoardText(root, '', AW.WIDTH / 2 - 0.3, top - TITLE_HEIGHT / 2, 2, WHITE, TextAlignMode.TAM_MIDDLE_RIGHT)
		entities.push(counter)

		const rows  = Math.ceil(ACHIEVEMENTS.length / AW.COLUMNS)
		const tileW = (AW.WIDTH - GRID_MARGIN * 2) / AW.COLUMNS
		const tileH = (AW.HEIGHT - TITLE_HEIGHT - GRID_MARGIN) / rows
		ACHIEVEMENTS.forEach((achievement, index) => {
			const column = index % AW.COLUMNS
			const row    = Math.floor(index / AW.COLUMNS)
			const x      = -AW.WIDTH / 2 + GRID_MARGIN + tileW * (column + 0.5)
			const y      = top - TITLE_HEIGHT - tileH * (row + 0.5)
			tiles.push(createTile(root, achievement, x, y, tileW - TILE_GAP, tileH - TILE_GAP))
		})

		engine.addSystem(update, undefined, 'AchievementWall.update')
	}


	// MARK: createTile
	function createTile(
		root       : Entity,
		achievement: AchievementDef,
		x          : number,
		y          : number,
		width      : number,
		height     : number
	): Tile {
		const plate = engine.addEntity()
		Transform.create(plate, {
			parent  : root,
			position: Vector3.create(x, y, FACE_Z),
			scale   : Vector3.create(width, height, 1),
		})
		MeshRenderer.setPlane(plate)
		MeshCollider.setPlane(plate, ColliderLayer.CL_POINTER)
		pointerEventsSystem.onPointerDown(
			{ entity: plate, opts: { button: InputAction.IA_POINTER, hoverText: `${achievement.description}. Reward: ${formatNumber(getAchievementPops(achievement.target))} pops`, maxDistance: 16 } },
			() => {}
		)

		const left     = x - width / 2
		const icon     = createBoardGlyph(root, achievement.icon, left + 0.32, y, 3, DIM)
		const title    = createBoardText(root, achievement.title, left + 0.62, y + height * 0.16, 1.15, DIM, TextAlignMode.TAM_MIDDLE_LEFT)
		const progress = createBoardText(root, '', left + 0.62, y - height * 0.2, 0.95, FAINT, TextAlignMode.TAM_MIDDLE_LEFT)

		entities.push(plate, icon, title, progress)
		const tile: Tile = { achievement, plate, icon, title, progress, unlocked: null }
		paintPlate(tile, false)
		return tile
	}


	// MARK: paintPlate
	function paintPlate(
		tile    : Tile,
		unlocked: boolean
	): void {
		const color = unlocked ? PLATE_UNLOCKED : PLATE_LOCKED
		Material.setPbrMaterial(tile.plate, {
			albedoColor      : color,
			emissiveColor    : unlocked ? Color3.create(GOLD.r, GOLD.g, GOLD.b) : Color3.Black(),
			emissiveIntensity: unlocked ? 0.15 : 0,
			roughness        : 0.8,
			metallic         : 0,
		})
	}


	// MARK: update
	function update(dt: number): void {
		elapsed += dt
		if (elapsed < UPDATE_SECONDS) return
		elapsed = 0

		const inShop = isLocalPlayerInShop()
		if (inShop !== visible) {
			visible = inShop
			setBoardVisible(entities, inShop)
		}
		if (!inShop) return

		const userId = getPlayer()?.userId
		if (!userId) return

		const unlocked = new Set(ComponentStore.getOrNull(PlayerAchievements, userId)?.ids ?? [])
		const stats    = (ComponentStore.getOrNull(PlayerStatsAllTime, userId) ?? {}) as PlayerStatsRecord

		for (const tile of tiles) {
			const isUnlocked = unlocked.has(tile.achievement.id)
			if (tile.unlocked !== isUnlocked) {
				tile.unlocked = isUnlocked
				paintPlate(tile, isUnlocked)
				const tint = Color4.fromHexString(`${tile.achievement.tint}ff`)
				setTextIfChanged(tile.icon, TextShape.get(tile.icon).text, isUnlocked ? tint : DIM)
				setTextIfChanged(tile.title, tile.achievement.title, isUnlocked ? WHITE : DIM)
			}
			setTextIfChanged(
				tile.progress,
				isUnlocked ? 'UNLOCKED' : formatAchievementProgress(tile.achievement, stats),
				isUnlocked ? GOLD : FAINT
			)
		}

		if (counter !== null) setTextIfChanged(counter, `${formatNumber(unlocked.size)} / ${formatNumber(ACHIEVEMENTS.length)}`)
	}
}
