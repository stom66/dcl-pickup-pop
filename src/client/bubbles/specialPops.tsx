import { Billboard, BillboardMode, EasingFunction, engine, Entity, Font, Material, MeshRenderer, TextShape, TextureWrapMode, Transform, Tween } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector2, Vector3 } from '@dcl/sdk/math'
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
	ball  : Entity
	glyph : Entity
	landAt: number
	/** The glyph's current size, 1 at rest. */
	size  : number
	/** True until a rainbow ball's gradient has been set moving. */
	still : boolean
}

type SpecialPopStyle = {
	/** Toast heading. */
	title   : string
	/** Kit icon in the toast. */
	icon    : string
	/** The same icon as a font glyph, floating over the ball. */
	glyph   : string
	color   : Color4
	metallic: number
	/** Wears the moving rainbow gradient instead of `color`, which still tints the icon. */
	rainbow?: boolean
	/** What the pop does, for the toast. Golden and lucky pops list their reward instead. */
	effect  : string
	play    : () => void
}


// MARK: Vars
const GLYPH_LIFT  = 1.75
const GLYPH_SIZE  = 12
/**
 * Thickens the icon's black border to about three times what a `TextShape`
 * outline can give (it stops growing at `TEXT_OUTLINE_WIDTH`'s limit): black
 * copies of the icon behind it, set out in a circle of this radius, in metres.
 */
const BORDER_RADIUS = 0.08
const BORDER_COPIES = 8
const BORDER_BACK   = 0.03
/** On the ground, the glyph beats twice every `PULSE_EVERY_MS`, each beat `PULSE_BEAT_MS` long. */
const PULSE_EVERY_MS = 2000
const PULSE_BEAT_MS  = 220
/** Extra size at the top of a beat. */
const PULSE_SWELL    = 0.6
/** Loops left to right, so it can scroll without a seam. */
const RAINBOW_TEXTURE = 'assets/gltf/pops/pop_rainbow.png'
const RAINBOW_GLOW    = 1
/** Gradient lengths scrolled per second. */
const RAINBOW_SPEED   = 0.25
/** Wait after landing before the scroll replaces the fall: an entity holds one Tween. */
const RAINBOW_WAIT_MS = 150

const STYLES: Record<SpecialPopKind, SpecialPopStyle> = {
	[SpecialPopKind.GOLDEN]: {
		title   : 'GOLDEN POP!',
		icon    : 'star',
		glyph   : resolveFontAwesomeIcon('star', 'solid')?.glyph ?? '*',
		color   : Color4.fromHexString('#ffc21aff'),
		metallic: 0.9,
		effect  : '',
		play    : () => PopAudio.playGolden(),
	},
	[SpecialPopKind.LUCKY]: {
		title   : 'LUCKY POP!',
		icon    : 'clover',
		glyph   : resolveFontAwesomeIcon('clover', 'solid')?.glyph ?? '+',
		color   : Color4.fromHexString('#3dff7aff'),
		metallic: 0.2,
		effect  : '',
		play    : () => PopAudio.playLucky(),
	},
	[SpecialPopKind.SPEED]: {
		title   : 'SPEED POP!',
		icon    : 'bolt',
		glyph   : resolveFontAwesomeIcon('bolt', 'solid')?.glyph ?? '!',
		color   : Color4.fromHexString('#2f8dffff'),
		metallic: 0.2,
		effect  : `Double speed for ${SP.SPEED_MS / 1000}s!`,
		play    : () => PopAudio.playPower(),
	},
	[SpecialPopKind.RANGE]: {
		title   : 'RANGE POP!',
		icon    : 'magnet',
		glyph   : resolveFontAwesomeIcon('magnet', 'solid')?.glyph ?? 'O',
		color   : Color4.fromHexString('#ff5a3cff'),
		metallic: 0.2,
		effect  : `Double range for ${SP.RANGE_MS / 1000}s!`,
		play    : () => PopAudio.playPower(),
	},
	[SpecialPopKind.ICE]: {
		title   : 'ICE POP!',
		icon    : 'snowflake',
		glyph   : resolveFontAwesomeIcon('snowflake', 'solid')?.glyph ?? '*',
		color   : Color4.fromHexString('#a6f3ffff'),
		metallic: 0.4,
		effect  : `Cooldowns halved for ${SP.ICE_MS / 1000}s!`,
		play    : () => PopAudio.playPower(),
	},
	[SpecialPopKind.INK]: {
		title   : 'INK POP!',
		icon    : 'droplet',
		glyph   : resolveFontAwesomeIcon('droplet', 'solid')?.glyph ?? 'o',
		color   : Color4.fromHexString('#ff3dd8ff'),
		metallic: 0,
		rainbow : true,
		effect  : `Every pop becomes your best colour for ${SP.INK_MS / 1000}s!`,
		play    : () => PopAudio.playPower(),
	},
	[SpecialPopKind.CLOUD]: {
		title   : 'CLOUD SEED!',
		icon    : 'cloud-rain',
		glyph   : resolveFontAwesomeIcon('cloud-rain', 'solid')?.glyph ?? '~',
		color   : Color4.fromHexString('#dfe6ffff'),
		metallic: 0.2,
		effect  : `Your own rain cloud for ${SP.CLOUD_MS / 1000}s!`,
		play    : () => PopAudio.playPower(),
	},
}


/**
 * Special pops on the client: a glowing ball that falls from its cloud,
 * with its kind's icon (`STYLES`) floating above. Once landed, the icon
 * beats twice every two seconds to catch the eye. Walking into one sends a
 * collect request; it disappears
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
			if (!views.has(pop.id)) views.set(pop.id, createView(pop.kind as SpecialPopKind, pop.x, pop.z, Number(pop.landAt), now))
			if (now >= Number(pop.landAt) && isInReach(pop.x, pop.z)) {
				collected.add(pop.id)
				removeView(pop.id)
				ClientMessaging.requestSpecialPopCollect(pop.id)
			}
		}

		for (const view of views.values()) {
			beat(view, now)
			if (view.still && now >= view.landAt + RAINBOW_WAIT_MS) scrollRainbow(view)
		}

		for (const id of Array.from(views.keys())) {
			if (!seen.has(id) || collected.has(id)) removeView(id)
		}
		for (const id of Array.from(collected)) {
			if (!seen.has(id)) collected.delete(id)
		}
	}


	// MARK: beat
	/** Swells a landed pop's glyph twice, then leaves it alone until the next pair. */
	function beat(
		view: View,
		now : number
	): void {
		const age   = now - view.landAt
		const phase = age < 0 ? Infinity : age % PULSE_EVERY_MS
		const size  = phase < PULSE_BEAT_MS * 2
			? 1 + PULSE_SWELL * Math.sin((phase % PULSE_BEAT_MS) / PULSE_BEAT_MS * Math.PI)
			: 1
		if (size === view.size) return
		view.size = size
		const scale = size / SP.SIZE
		Transform.getMutable(view.glyph).scale = Vector3.create(scale, scale, scale)
	}


	// MARK: scrollRainbow
	/** Starts a landed ball's gradient moving, in place of its finished fall. */
	function scrollRainbow(view: View): void {
		view.still = false
		const { position } = Transform.get(view.ball)
		Transform.getMutable(view.ball).position = Vector3.create(position.x, BS.FLOOR_Y + SP.SIZE / 2, position.z)
		Tween.setTextureMoveContinuous(view.ball, Vector2.create(1, 0), RAINBOW_SPEED)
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
		kind  : SpecialPopKind,
		x     : number,
		z     : number,
		landAt: number,
		now   : number
	): View {
		const fallLeft = landAt - now
		const { color, glyph: symbol, metallic, rainbow = false } = STYLES[kind]
		const texture = rainbow ? Material.Texture.Common({ src: RAINBOW_TEXTURE, wrapMode: TextureWrapMode.TWM_REPEAT }) : undefined
		const landY = BS.FLOOR_Y + SP.SIZE / 2
		const end   = Vector3.create(x, landY, z)

		const ball = engine.addEntity()
		Transform.create(ball, { position: end, scale: Vector3.create(SP.SIZE, SP.SIZE, SP.SIZE) })
		MeshRenderer.setSphere(ball)
		Material.setPbrMaterial(ball, {
			texture,
			emissiveTexture  : texture,
			albedoColor      : rainbow ? Color4.White() : color,
			emissiveColor    : rainbow ? Color3.White() : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: rainbow ? RAINBOW_GLOW : 2,
			metallic,
			roughness        : 0.25,
		})
		if (fallLeft > 50) {
			Tween.setMove(ball, Vector3.create(x, (CHRISTMAS_REINDEER ? ReindeerSettings.HEIGHT + ReindeerSettings.TAIL_LIFT : BS.FLOOR_Y + BS.CLOUD_HEIGHT), z), end, Math.min(fallLeft, getRainFallDuration()), EasingFunction.EF_EASEINQUAD)
		}

		const glyph = engine.addEntity()
		Transform.create(glyph, { parent: ball, position: Vector3.create(0, GLYPH_LIFT / SP.SIZE, 0), scale: Vector3.create(1 / SP.SIZE, 1 / SP.SIZE, 1 / SP.SIZE) })
		TextShape.create(glyph, {
			text        : symbol,
			fontSize    : GLYPH_SIZE,
			font        : Font.F_SANS_SERIF,
			fontSrc     : FONT_AWESOME_SOLID,
			textColor   : color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(glyph, { billboardMode: BillboardMode.BM_Y })
		createBorder(glyph, symbol)

		return { ball, glyph, landAt, size: 1, still: rainbow }
	}


	// MARK: createBorder
	/** Black copies of the icon behind it, as its children so they turn and beat with it. */
	function createBorder(
		glyph : Entity,
		symbol: string
	): void {
		for (let i = 0; i < BORDER_COPIES; i++) {
			const angle = i / BORDER_COPIES * Math.PI * 2
			const copy  = engine.addEntity()
			Transform.create(copy, { parent: glyph, position: Vector3.create(Math.cos(angle) * BORDER_RADIUS, Math.sin(angle) * BORDER_RADIUS, BORDER_BACK) })
			TextShape.create(copy, {
				text        : symbol,
				fontSize    : GLYPH_SIZE,
				font        : Font.F_SANS_SERIF,
				fontSrc     : FONT_AWESOME_SOLID,
				textColor   : Color4.Black(),
				outlineWidth: TEXT_OUTLINE_WIDTH,
				outlineColor: Color3.Black(),
			})
		}
	}


	// MARK: removeView
	function removeView(id: number): void {
		const view = views.get(id)
		if (!view) return
		engine.removeEntityWithChildren(view.ball)
		views.delete(id)
	}


	// MARK: handleCollected
	/**
	 * The server's answer to a collect: for the local player, a sound,
	 * confetti and a toast saying what it gave.
	 */
	export function handleCollected(data: NotifySpecialPopCollectedPayload): void {
		if (!isSameUserId(data.userId, getLocalUserId())) return

		const style = STYLES[data.kind as SpecialPopKind]
		if (!style) return

		const parts: string[] = []
		if (style.effect) parts.push(style.effect)
		if (data.reward) parts.push(describeLuckyReward(data.reward as LuckyReward))
		if (data.xp > 0)   parts.push(`+${formatNumber(data.xp)} XP`)
		if (data.pops > 0) parts.push(`+${formatNumber(data.pops)} pops`)

		style.play()
		ScreenParticles.confetti({ x: 0.5, y: 0.3 }, 32)
		showToast({
			position: 'top',
			duration: 2.5,
			width   : 420,
			height  : 64,
			content : () => toastContent(style, parts.join('   ')),
		})
	}


	// MARK: toastContent
	function toastContent(
		style: SpecialPopStyle,
		text : string
	): ReactEcs.JSX.Element {
		const theme = getTheme()
		const color = style.color
		return (
			<UiEntity
				key          = "special-pop-toast"
				uiTransform  = {{ width: 420, height: 64, flexDirection: 'row', alignItems: 'center', padding: { left: 16, right: 16 }, borderRadius: 32, borderWidth: 3, borderColor: color }}
				uiBackground = {{ color: theme.colors.body }}
			>
				<FontAwesome icon={style.icon} fontSize={30} fontColor={color} />
				<UiEntity uiTransform={{ flexGrow: 1, height: '100%', flexDirection: 'column', justifyContent: 'center', margin: { left: 14 } }}>
					<Text value={style.title} fontSize={18} fontColor={color} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 24 }} />
					<Text value={text} fontSize={14} fontColor={theme.colors.light} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 20 }} />
				</UiEntity>
			</UiEntity>
		)
	}
}
