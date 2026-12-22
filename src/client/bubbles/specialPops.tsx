import { Billboard, BillboardMode, EasingFunction, engine, Entity, Font, Material, MeshRenderer, TextShape, Transform, Tween } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FontAwesome, Text, getTheme, resolveFontAwesomeIcon, showToast } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { getRainFallDuration, ReindeerSettings } from 'src/shared/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedSpecialPops } from 'src/shared/components/definitions/shared.specialPops'
import { FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { describeLuckyReward, LuckyReward, SpecialPopKind, SpecialPopSettings as SP } from 'src/shared/specialPops'
import { NotifySpecialPopCollectedPayload } from 'src/shared/types/shared-types'
import { clockSync } from 'src/shared/utils/clockSync'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { isSameUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { getLocalUserId } from 'src/client/localPlayer'


type View = {
	ball : Entity
	glyph: Entity
}


// MARK: Vars
const GOLD        = Color4.fromHexString('#ffc21aff')
const LUCKY       = Color4.fromHexString('#3dff7aff')
const GLYPH_LIFT  = 0.9
const GLYPH_SIZE  = 4
const STAR_GLYPH  = resolveFontAwesomeIcon('star', 'solid')?.glyph ?? '*'
const LUCK_GLYPH  = resolveFontAwesomeIcon('clover', 'solid')?.glyph ?? '+'


/**
 * Golden and lucky pops on the client: a glowing ball that falls from its
 * cloud, spins where it lands, with a star (golden) or clover (lucky)
 * floating above. Walking into one sends a collect request; it disappears
 * for this player at once and stays for everyone else until they collect
 * it too or it expires. The server's reply shows what it gave.
 */
export namespace SpecialPops {

	const views     = new Map<number, View>()
	const collected = new Set<number>()


	// MARK: init
	export function init(): void {
		engine.addSystem(update, undefined, 'SpecialPops.update')
	}


	// MARK: update
	function update(): void {
		const now  = Date.now() - clockSync.getOffset()
		const live = ComponentStore.getOrNull(SharedSpecialPops)?.pops ?? []
		const seen = new Set<number>()

		for (const pop of live) {
			seen.add(pop.id)
			if (collected.has(pop.id) || Number(pop.expiresAt) <= now) continue
			if (!views.has(pop.id)) views.set(pop.id, createView(pop.kind as SpecialPopKind, pop.x, pop.z, Number(pop.landAt) - now))
			if (now >= Number(pop.landAt) && isInReach(pop.x, pop.z)) {
				collected.add(pop.id)
				removeView(pop.id)
				ClientMessaging.requestSpecialPopCollect(pop.id)
			}
		}

		for (const id of Array.from(views.keys())) {
			if (!seen.has(id) || collected.has(id)) removeView(id)
		}
		for (const id of Array.from(collected)) {
			if (!seen.has(id)) collected.delete(id)
		}
	}


	// MARK: isInReach
	function isInReach(
		x: number,
		z: number
	): boolean {
		const position = Transform.getOrNull(engine.PlayerEntity)?.position
		if (!position) return false
		const reach = BubbleField.getLocalStats().pickupDiameter / 2 + SP.SIZE / 2
		const dx    = position.x - x
		const dz    = position.z - z
		return dx * dx + dz * dz <= reach * reach
	}


	// MARK: createView
	function createView(
		kind    : SpecialPopKind,
		x       : number,
		z       : number,
		fallLeft: number
	): View {
		const color = kind === SpecialPopKind.GOLDEN ? GOLD : LUCKY
		const landY = BS.FLOOR_Y + SP.SIZE / 2
		const end   = Vector3.create(x, landY, z)

		const ball = engine.addEntity()
		Transform.create(ball, { position: end, scale: Vector3.create(SP.SIZE, SP.SIZE, SP.SIZE) })
		MeshRenderer.setSphere(ball)
		Material.setPbrMaterial(ball, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: 2,
			metallic         : kind === SpecialPopKind.GOLDEN ? 0.9 : 0.2,
			roughness        : 0.25,
		})
		if (fallLeft > 50) {
			Tween.setMove(ball, Vector3.create(x, (CHRISTMAS_REINDEER ? ReindeerSettings.HEIGHT + ReindeerSettings.TAIL_LIFT : BS.FLOOR_Y + BS.CLOUD_HEIGHT), z), end, Math.min(fallLeft, getRainFallDuration()), EasingFunction.EF_EASEINQUAD)
		}

		const glyph = engine.addEntity()
		Transform.create(glyph, { parent: ball, position: Vector3.create(0, GLYPH_LIFT / SP.SIZE, 0), scale: Vector3.create(1 / SP.SIZE, 1 / SP.SIZE, 1 / SP.SIZE) })
		TextShape.create(glyph, {
			text        : kind === SpecialPopKind.GOLDEN ? STAR_GLYPH : LUCK_GLYPH,
			fontSize    : GLYPH_SIZE,
			font        : Font.F_SANS_SERIF,
			fontSrc     : FONT_AWESOME_SOLID,
			textColor   : color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(glyph, { billboardMode: BillboardMode.BM_Y })

		return { ball, glyph }
	}


	// MARK: removeView
	function removeView(id: number): void {
		const view = views.get(id)
		if (!view) return
		engine.removeEntity(view.glyph)
		engine.removeEntity(view.ball)
		views.delete(id)
	}


	// MARK: handleCollected
	/**
	 * The server's answer to a collect: for the local player, a sound,
	 * confetti and a toast saying what it gave.
	 */
	export function handleCollected(data: NotifySpecialPopCollectedPayload): void {
		if (!isSameUserId(data.userId, getLocalUserId())) return

		const golden = data.kind === SpecialPopKind.GOLDEN
		const parts  : string[] = []
		if (!golden && data.reward) parts.push(describeLuckyReward(data.reward as LuckyReward))
		if (data.xp > 0)   parts.push(`+${formatNumber(data.xp)} XP`)
		if (data.pops > 0) parts.push(`+${formatNumber(data.pops)} pops`)

		if (golden) PopAudio.playGolden()
		else        PopAudio.playLucky()
		ScreenParticles.confetti({ x: 0.5, y: 0.3 }, 32)
		showToast({
			position: 'top',
			duration: 2.5,
			width   : 420,
			height  : 64,
			content : () => toastContent(golden, parts.join('   ')),
		})
	}


	// MARK: toastContent
	function toastContent(
		golden: boolean,
		text  : string
	): ReactEcs.JSX.Element {
		const theme = getTheme()
		const color = golden ? GOLD : LUCKY
		return (
			<UiEntity
				key          = "special-pop-toast"
				uiTransform  = {{ width: 420, height: 64, flexDirection: 'row', alignItems: 'center', padding: { left: 16, right: 16 }, borderRadius: 32, borderWidth: 3, borderColor: color }}
				uiBackground = {{ color: theme.colors.body }}
			>
				<FontAwesome icon={golden ? 'star' : 'clover'} fontSize={30} fontColor={color} />
				<UiEntity uiTransform={{ flexGrow: 1, height: '100%', flexDirection: 'column', justifyContent: 'center', margin: { left: 14 } }}>
					<Text value={golden ? 'GOLDEN POP!' : 'LUCKY POP!'} fontSize={18} fontColor={color} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 24 }} />
					<Text value={text} fontSize={14} fontColor={theme.colors.light} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 20 }} />
				</UiEntity>
			</UiEntity>
		)
	}
}
