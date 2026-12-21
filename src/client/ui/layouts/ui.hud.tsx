import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs, { UiEntity, UiTransformProps } from '@dcl/sdk/react-ecs'
import { Background, GameIcon, Layer, ProgressBar, ProgressBarRadial, Text, ZoneType, alpha, atlasSpritesProgressRadialThick, easingFunctions, getRotatedUVs, getTheme, resolveTypographySize, scaleThemeFontSize, tweenValue } from '@stom66/dcl-ui-component-kit'

import { getLevelInfo, RAIN_COLORS } from 'src/shared/bubbles'
import { sumCounts } from 'src/shared/tanks'
import { UpgradeId } from 'src/shared/upgrades'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { AbilitySlot, PickTiming, PlayerAbilities, UpgradeOffer, UpgradeOption, UpgradePick } from 'src/client/bubbles/playerAbilities'
import { TankBanner, Tanks } from 'src/client/bubbles/tanks'
import { ScreenStage } from 'src/client/ui/screenStage'
import { upgradeCardRestCenter, upgradeCardSize } from 'src/client/ui/upgradeCardPlace'


// MARK: Vars
type CardId = UpgradeOption['upgrade']['id']
const cardHovers = new Map<CardId, { scale: number, target: number }>()

const HUD_WIDTH      = 560
const BAR_HEIGHT     = 16
const BADGE_SIZE     = 52
const SLOT_SIZE      = 68
const SLOT_ICON      = 32
const KEY_SIZE       = 22
const CARD_HOVER     = 1.2
const CARD_PULSE     = 0.1
const STRIPE_SCALE   = 1.5
const STRIPE_LOOP_MS = 4800 * STRIPE_SCALE
const FLASH_MS       = 500
const FLASH_DELAY_MS = 180
const PICK_HEIGHT    = 0.6
const PICK_SCALE     = 1.15
const PICK_DROP      = 420
const PICK_EXIT_RISE = 900
const PICK_PULSE     = 0.08
const PANEL_ALPHA    = 0.82
const ACCENT         = Color4.fromHexString('#7fd8ff')
const GOLD           = Color4.fromHexString('#ffd257')
const FULL_RED       = Color4.fromHexString('#ff4d4d')
const PACK_HEIGHT    = 34
const PACK_BAR       = 12
const PACK_ICON      = 40
const ROOT_MARGIN    = 18
const FULL_HEIGHT    = 52
const FULL_GAP       = 16
/** Kit virtual canvas; matches `SetupUiComponentKit` (desktop 1920×1080, mobile 1600×720). */
const VIRTUAL_CANVAS = {
	desktop: { width: 1920, height: 1080 },
	mobile : { width: 1600, height: 720 },
}
const SEGMENT_COLORS = RAIN_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))


// Use the same six colours as the backpack meter.
const UPGRADE_ICON_COLORS: Record<UpgradeId, Color4> = {
	[UpgradeId.REACH]         : SEGMENT_COLORS[0],
	[UpgradeId.SPEED]         : SEGMENT_COLORS[2],
	[UpgradeId.PULSE_RADIUS]  : SEGMENT_COLORS[5],
	[UpgradeId.PULSE_COOLDOWN]: SEGMENT_COLORS[4],
	[UpgradeId.BACKPACK]      : SEGMENT_COLORS[1],
	[UpgradeId.DEPOSIT_RANGE] : SEGMENT_COLORS[3],
	// Deposit range is shop-only, so Zoop cooldown can share its colour on the cards
	[UpgradeId.ZOOP_COOLDOWN] : SEGMENT_COLORS[3],
}
const STROKE_COLOR   = Color4.create(0, 0, 0, 1)
/** Offsets of the black copies behind outlined text; screen UI text has no outline of its own. */
const STROKE_OFFSETS = [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, -2], [0, 2], [-2, 0], [2, 0]]


// MARK: fitFontSize
/**
 * Base size for kit text inside the HUD's fixed-size boxes. Kit text adds a
 * share of the screen width to every size, which pushes short labels out of
 * their tiles on wide screens; this takes that share back off, so the text
 * renders at `px` with only the theme's platform scale applied.
 */
function fitFontSize(px: number): number {
	const platform = resolveTypographySize(1)
	const bonus    = scaleThemeFontSize(px) - resolveTypographySize(px)
	return Math.max(px * 0.5, px - bonus / platform)
}


// MARK: virtualCanvas
/** The kit's virtual canvas for this platform. */
function virtualCanvas(): { width: number, height: number } {
	return isMobile() ? VIRTUAL_CANVAS.mobile : VIRTUAL_CANVAS.desktop
}


// MARK: upgradePickOffset
/**
 * Where the chosen card is during the pick, relative to the middle of the
 * screen. `x` and `y` are 0 once it has risen and is holding.
 */
function upgradePickOffset(
	index    : number,
	count    : number,
	elapsedMs: number,
): { x: number, y: number, scale: number } {
	const startX = upgradeCardRestCenter(index, count).x - virtualCanvas().width / 2
	const grow   = easingFunctions.easeOutBack(progress(elapsedMs, PickTiming.RISE_START, PickTiming.ARRIVE))
	const exit   = easingFunctions.easeInBack(progress(elapsedMs, PickTiming.EXIT_START, PickTiming.END))
	const beat   = Math.sin(Math.PI * progress(elapsedMs, PickTiming.PULSE_START, PickTiming.PULSE_END))
	return {
		x    : startX * (1 - grow),
		y    : -PICK_EXIT_RISE * exit,
		scale: (1 + (PICK_SCALE - 1) * grow) * (1 + PICK_PULSE * beat),
	}
}


// MARK: progress
/** How far `t` is through the window from `start` to `end`, clamped to 0-1. */
function progress(
	t    : number,
	start: number,
	end  : number
): number {
	return Math.min(1, Math.max(0, (t - start) / (end - start)))
}


// MARK: faded
/** `color` with its alpha multiplied by `fade`. */
function faded(
	color: Color4,
	fade : number
): Color4 {
	return Color4.create(color.r, color.g, color.b, color.a * fade)
}


// MARK: strokedText
/**
 * One line of text with a black stroke. The Explorer draws no outline on
 * screen UI text, so black copies sit behind it at small offsets. Only for
 * short banner lines: every copy is another text node.
 */
function strokedText(
	key     : string,
	value   : string,
	fontSize: number,
	color   : Color4
): ReactEcs.JSX.Element {
	return (
		<UiEntity key={key} uiTransform={{ width: 'auto', height: '100%', positionType: 'relative' }}>
			{STROKE_OFFSETS.map(([x, y], index) => (
				<Text
					key         = {`${key}-stroke-${index}`}
					uiTransform = {{ positionType: 'absolute', position: { left: x, top: y }, width: '100%', height: '100%', minHeight: 0 }}
					value       = {value}
					fontSize    = {fontSize}
					fontColor   = {STROKE_COLOR}
					textAlign   = "middle-center"
				/>
			))}
			<Text
				key         = {`${key}-face`}
				uiTransform = {{ width: 'auto', height: '100%', minHeight: 0 }}
				value       = {value}
				fontSize    = {fontSize}
				fontColor   = {color}
				textAlign   = "middle-center"
			/>
		</UiEntity>
	)
}


// MARK: keyBadge
/** Small keycap showing which key triggers something. */
function keyBadge(
	key  : string,
	label: string,
	top  : number,
	left : number | undefined,
	scale: number = 1,
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<Text
			key          = {key}
			uiTransform  = {{
				positionType: 'absolute',
				position    : left === undefined ? { top } : { top, left },
				alignSelf   : left === undefined ? 'center' : 'auto',
				width       : KEY_SIZE * scale,
				height      : KEY_SIZE * scale,
				minHeight   : 0,
				borderRadius: 6,
				borderWidth : 2,
				borderColor : theme.colors.light,
				zIndex      : 5,
			}}
			uiBackground = {{ color: theme.colors.dark }}
			value        = {label}
			fontSize     = {fitFontSize(12 * scale)}
			fontColor    = {theme.colors.light}
			textAlign    = "middle-center"
		/>
	)
}


// MARK: tweenCardHover
/** Reverse from the current scale and ignore updates from superseded tweens. */
function tweenCardHover(
	id    : CardId,
	target: number,
): void {
	const current = cardHovers.get(id)
	if ((current?.target ?? 1) === target) return

	const hover = { scale: current?.scale ?? 1, target }
	cardHovers.set(id, hover)
	tweenValue(hover.scale, target, 0.2, (scale) => {
		hover.scale = scale
	}, () => {
		if (target === 1 && cardHovers.get(id) === hover) cardHovers.delete(id)
	}, easingFunctions.easeOutCubic)
}


// MARK: cardStripeUVs
/** Scroll left before rotation. One loop shifts both rotated axes by a full tile. */
function cardStripeUVs(
	width : number,
	height: number,
	phase : number,
): number[] {
	const left  = (phase % 1) * Math.SQRT2
	const right = left + 1 / STRIPE_SCALE
	const top   = height / width / STRIPE_SCALE
	return getRotatedUVs([left, 0, left, top, right, top, right, 0], 45, { x: 0, y: 0 })
}


// MARK: upgradeCardFace
/**
 * The face of one upgrade card: key, icon, name, the stat before and
 * after, and its rank. `baseScale` grows the box and its text together and
 * `fade` fades it; `place` adds layout, such as an absolute position.
 */
function upgradeCardFace(
	option   : UpgradeOption,
	waiting  : boolean,
	baseScale: number,
	fade     : number,
	place    : UiTransformProps,
	flashMs? : number,
): ReactEcs.JSX.Element {
	const offered = flashMs !== undefined
	const theme   = getTheme()
	const id      = option.upgrade.id
	const size    = upgradeCardSize()
	const elapsed = flashMs ?? 0
	const sweep   = progress(elapsed, 0, FLASH_MS)
	const pulse   = 1 + CARD_PULSE * Math.sin(Math.PI * sweep)
	const scale   = offered && !waiting ? Math.max(baseScale, pulse) : baseScale
	const height  = typeof place.height === 'number' ? place.height : size.height * scale
	const zoom    = Math.min(size.contentScale * scale, height / 168)
	const shine   = offered ? progress(baseScale, 1, CARD_HOVER) : 0
	const edge    = waiting ? theme.colors.secondary : Color4.lerp(GOLD, theme.colors.light, shine)
	const inset   = 2 + 4 * shine

	// Keep the UVs continuous if the pointer is already over the card.
	const phase   = sweep + (elapsed - sweep * FLASH_MS) / STRIPE_LOOP_MS
	const flash   = Math.min(1, sweep * 5, (1 - sweep) * 5)
	const opacity = Math.max(flash, Math.min(1, shine * 1.25))

	return (
		<UiEntity
			key          = {`hud-card-${id}`}
			uiTransform  = {{
				width         : size.width * scale,
				height,
				flexDirection : 'column',
				alignItems    : 'center',
				justifyContent: 'center',
				borderRadius  : 14 * scale,
				borderWidth   : inset,
				borderColor   : faded(edge, fade),
				pointerFilter : 'block',
				...place,
			}}
			uiBackground = {{ color: alpha(theme.colors.body, fade) }}
			onMouseEnter = {() => { if (offered && !waiting) tweenCardHover(id, CARD_HOVER) }}
			onMouseLeave = {() => { if (offered) tweenCardHover(id, 1) }}
			onMouseDown  = {() => PlayerAbilities.chooseUpgrade(id)}
		>
			{opacity > 0 && !waiting && (
				<Background
					key             = {`hud-card-${id}-stripes`}
					borderWidth     = {0}
					borderRadius    = {14 * scale - inset}
					backgroundColor = {alpha(Color4.White(), opacity)}
					uiTransform     = {{ pointerFilter: 'none' }}
					uiBackground    = {{
						texture    : { src: 'assets/images/ui/bg-gradient-two-stripes.png', wrapMode: 'repeat' },
						textureMode: 'stretch',
						uvs        : cardStripeUVs(size.width * scale - 2 * inset, size.height * scale - 2 * inset, phase),
					}}
				/>
			)}
			{offered && !waiting && keyBadge(`hud-card-${id}-key`, option.key, 10 * scale, undefined, 2 * scale)}
			<GameIcon key={`hud-card-${id}-icon`} icon={option.upgrade.icon} fontSize={76 * zoom} fontColor={faded(UPGRADE_ICON_COLORS[id], fade)} />
			<Text
				key         = {`hud-card-${id}-label`}
				uiTransform = {{ width: '100%', height: 22 * zoom, margin: { top: 16 * zoom }, minHeight: 0, alignSelf: 'center' }}
				value       = {option.upgrade.label}
				fontSize    = {fitFontSize(14 * zoom)}
				fontColor   = {faded(theme.colors.light, fade)}
				textAlign   = "middle-center"
			/>
			<Text
				key         = {`hud-card-${id}-change`}
				uiTransform = {{ width: '100%', height: 20 * zoom, minHeight: 0, alignSelf: 'center' }}
				value       = {`${option.before}  >  ${option.after}`}
				fontSize    = {fitFontSize(13 * zoom)}
				fontColor   = {faded(theme.colors.success, fade)}
				textAlign   = "middle-center"
			/>
			<Text
				key         = {`hud-card-${id}-rank`}
				uiTransform = {{ width: '100%', height: 16 * zoom, minHeight: 0, alignSelf: 'center' }}
				value       = {`Rank ${formatNumber(option.rank)} / ${formatNumber(option.upgrade.maxRank)}`}
				fontSize    = {fitFontSize(11 * zoom)}
				fontColor   = {faded(theme.colors.tertiary, fade)}
				textAlign   = "middle-center"
			/>
		</UiEntity>
	)
}


// MARK: upgradeCard
/** Keep the slot fixed while its card grows on hover. */
function upgradeCard(
	option : UpgradeOption,
	waiting: boolean,
	flashMs: number,
): ReactEcs.JSX.Element {
	const id      = option.upgrade.id
	const size    = upgradeCardSize()
	const hover   = cardHovers.get(id)

	return (
		<UiEntity
			key         = {`hud-card-${id}-slot`}
			uiTransform = {{
				width         : size.width,
				height        : size.height,
				margin        : { left: size.gap / 2, right: size.gap / 2 },
				alignItems    : 'center',
				justifyContent: 'center',
			}}
		>
			{upgradeCardFace(option, waiting, hover?.scale ?? 1, 1, { flexShrink: 0 }, flashMs)}
		</UiEntity>
	)
}


// MARK: pickedCard
/**
 * One card during the pick animation (`PickTiming`). It keeps its slot
 * in the row so the row never reflows. The chosen card's face is drawn
 * by `UpgradePickLayer`, centred on the screen. The others drop off the
 * bottom and fade.
 */
function pickedCard(
	option: UpgradeOption,
	pick  : UpgradePick,
): ReactEcs.JSX.Element {
	const id     = option.upgrade.id
	const chosen = id === pick.chosen
	const size   = upgradeCardSize()

	if (chosen) {
		return (
			<UiEntity
				key         = {`hud-card-${id}-slot`}
				uiTransform = {{ width: size.width, height: size.height, margin: { left: size.gap / 2, right: size.gap / 2 } }}
			/>
		)
	}

	const drop = easingFunctions.easeInBack(progress(pick.elapsedMs, 0, PickTiming.DROP_END))
	const dy   = -PICK_DROP * drop
	const fade = 1 - Math.min(1, Math.max(0, drop))
	const trim = size.height * (1 - PICK_HEIGHT) * progress(pick.elapsedMs, 0, PickTiming.DROP_END)

	return (
		<UiEntity
			key         = {`hud-card-${id}-slot`}
			uiTransform = {{ width: size.width, height: size.height, margin: { left: size.gap / 2, right: size.gap / 2 } }}
		>
			{upgradeCardFace(option, false, 1, fade, {
				positionType: 'absolute',
				height      : size.height - trim,
				position    : { left: 0, top: trim / 2 - dy },
			})}
		</UiEntity>
	)
}


// MARK: upgradePanel
/**
 * Level-up header and the upgrade cards, or, while `pick` is set, the
 * pick animation drawn from the cards as they were when picked.
 */
function upgradePanel(
	offer    : UpgradeOffer,
	pick     : UpgradePick | null,
	elapsedMs: number,
): ReactEcs.JSX.Element {
	const theme = getTheme()
	const extra = offer.points > 1 ? `   (${formatNumber(offer.points)} to spend)` : ''
	const fade  = pick === null ? 1 : 1 - progress(pick.elapsedMs, 0, PickTiming.DROP_END)
	const cards = pick === null
		? offer.options.map((option, index) => {
			const flashMs = index < 3 ? elapsedMs - index * FLASH_DELAY_MS : elapsedMs + FLASH_MS
			return upgradeCard(option, offer.waiting, flashMs)
		})
		: pick.options.map((option) => pickedCard(option, pick))

	return (
		<UiEntity
			key         = "hud-upgrades"
			uiTransform = {{ width: 'auto', height: 'auto', flexDirection: 'column', alignItems: 'center' }}
		>
			<Text
				key          = "hud-upgrades-title"
				uiTransform  = {{ positionType: 'absolute', position: { top: -60 - upgradeCardSize().height * (CARD_HOVER - 1) / 2 }, width: 'auto', height: 48, padding: { left: 24, right: 24 }, borderRadius: 24, minHeight: 0, alignSelf: 'center' }}
				uiBackground = {{ color: alpha(theme.colors.dark, PANEL_ALPHA * fade) }}
				value        = {`LEVEL UP!  Choose an upgrade${extra}`}
				fontSize     = {fitFontSize(26)}
				fontColor    = {faded(GOLD, fade)}
				textAlign    = "middle-center"
			/>
			<UiEntity
				key         = "hud-upgrades-cards"
				uiTransform = {{ width: 'auto', height: 'auto', flexDirection: 'row', justifyContent: 'center' }}
			>
				{cards}
			</UiEntity>
		</UiEntity>
	)
}


/**
 * Bottom-centre HUD, top to bottom: BACKPACK FULL (while the pack is full,
 * kept at least a third of the way up the screen), the tank launch banner, the ability hotbar with
 * radial cooldowns, the backpack meter (filled by colour), and the level
 * progress bar with a level badge. Reads the local predicted total so the
 * bar moves the moment a pop is collected.
 */
export class HudLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'hud', zone: ZoneType.BottomCenter, zIndex: 200 })
	}


	// MARK: hotbarSlot
	/** One ability: Duck radial cooldown ring around the icon, key badge, and label. */
	private hotbarSlot(slot: AbilitySlot): ReactEcs.JSX.Element {
		const theme = getTheme()
		const ready = slot.readiness >= 1

		return (
			<UiEntity
				key         = {`hud-slot-${slot.id}`}
				uiTransform = {{ width: SLOT_SIZE + 8, height: 'auto', flexDirection: 'column', alignItems: 'center' }}
			>
				<ProgressBarRadial
					key             = {`hud-slot-${slot.id}-ring`}
					progress        = {slot.readiness}
					width           = {SLOT_SIZE}
					atlas           = {atlasSpritesProgressRadialThick}
					fillColor       = {ready ? ACCENT : theme.colors.tertiary}
					backgroundColor = {alpha(theme.colors.dark, PANEL_ALPHA)}
				>
					<GameIcon
						key       = {`hud-slot-${slot.id}-icon`}
						icon      = {slot.icon}
						fontSize  = {SLOT_ICON}
						fontColor = {ready ? theme.colors.light : alpha(theme.colors.light, 0.3)}
					/>
					{!ready && (
						<Text
							key         = {`hud-slot-${slot.id}-timer`}
							uiTransform = {{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, minHeight: 0, alignSelf: 'center' }}
							value       = {`${slot.secondsLeft}`}
							fontSize    = {fitFontSize(22)}
							fontColor   = {theme.colors.light}
							textAlign   = "middle-center"
						/>
					)}
					{slot.key !== '' && keyBadge(`hud-slot-${slot.id}-key`, slot.key, -4, -4)}
				</ProgressBarRadial>
				<Text
					key         = {`hud-slot-${slot.id}-label`}
					uiTransform = {{ width: '100%', height: 18, margin: { top: 2 }, minHeight: 0, alignSelf: 'center' }}
					value       = {slot.label.toUpperCase()}
					fontSize    = {fitFontSize(11)}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-center"
				/>
			</UiEntity>
		)
	}


	// MARK: bannerRow
	/** Big launch message, shown for a few seconds after the player launches a tank. */
	private bannerRow(banner: TankBanner): ReactEcs.JSX.Element {
		const theme = getTheme()

		return (
			<UiEntity
				key          = "hud-banner"
				uiTransform  = {{ width: 'auto', height: 52, padding: { left: 28, right: 28 }, margin: { bottom: 16 }, borderRadius: 26, borderWidth: 3, borderColor: banner.color, alignSelf: 'center' }}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.9) }}
			>
				{strokedText('hud-banner-text', banner.text, fitFontSize(24), banner.color)}
			</UiEntity>
		)
	}


	// MARK: fullRow
	/**
	 * BACKPACK FULL, shown for as long as the pack is full. It sits at the top
	 * of the HUD column, so it is always above the level-up cards.
	 */
	private fullRow(): ReactEcs.JSX.Element {
		const theme = getTheme()

		return (
			<UiEntity
				key          = "hud-full"
				uiTransform  = {{ width: 'auto', height: FULL_HEIGHT, padding: { left: 28, right: 28 }, margin: { bottom: FULL_GAP }, borderRadius: FULL_HEIGHT / 2, borderWidth: 3, borderColor: FULL_RED, alignSelf: 'center' }}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.9) }}
			>
				{strokedText('hud-full-text', 'BACKPACK FULL', fitFontSize(24), FULL_RED)}
			</UiEntity>
		)
	}


	// MARK: packRow
	/**
	 * Backpack: an icon, a bar split into colour segments for what the server
	 * says is carried, and the count. Turns red with a prompt when that
	 * confirmed total fills the pack. Predicted pickups are left out, so a
	 * pickup the server rejects cannot mark an empty bar as full.
	 *
	 * Segments sit in a row, each as wide as its share of the pack. A stacked
	 * bar would let an empty front segment cover the colours behind it.
	 */
	private packRow(): ReactEcs.JSX.Element {
		const theme     = getTheme()
		const carried   = BubbleField.getCarried(getPlayer()?.userId)
		const held      = sumCounts(carried)
		const capacity  = Math.max(1, BubbleField.getLocalStats().backpackCapacity)
		const full      = BubbleField.isLocalPackFull()
		const scale     = held > capacity ? capacity / held : 1
		const segments: ReactEcs.JSX.Element[] = []

		for (let i = 0; i < SEGMENT_COLORS.length; i++) {
			const count = carried[i] ?? 0
			if (count <= 0) continue
			const share = (count * scale / capacity) * 100
			segments.push(
				<UiEntity
					key          = {`hud-pack-seg-${i}`}
					uiTransform  = {{ width: `${share}%`, height: '100%' }}
					uiBackground = {{ color: SEGMENT_COLORS[i] }}
				/>
			)
		}

		return (
			<UiEntity
				key         = "hud-pack"
				uiTransform = {{ width: HUD_WIDTH, height: PACK_HEIGHT, flexDirection: 'row', alignItems: 'center', margin: { bottom: 6 } }}
			>
				<UiEntity
					key          = "hud-pack-icon"
					uiTransform  = {{ width: PACK_ICON, height: PACK_ICON, borderRadius: PACK_ICON / 2, borderWidth: 2, borderColor: full ? FULL_RED : theme.colors.light, alignItems: 'center', justifyContent: 'center', margin: { right: 8 } }}
					uiBackground = {{ color: theme.colors.body }}
				>
					<GameIcon key="hud-pack-glyph" icon="backpack" fontSize={22} fontColor={full ? FULL_RED : theme.colors.light} />
				</UiEntity>
				<UiEntity
					key          = "hud-pack-panel"
					uiTransform  = {{ height: PACK_HEIGHT, flexGrow: 1, flexDirection: 'column', justifyContent: 'center', padding: { left: 12, right: 12 }, borderRadius: PACK_HEIGHT / 2, borderWidth: full ? 2 : 0, borderColor: FULL_RED }}
					uiBackground = {{ color: alpha(theme.colors.dark, PANEL_ALPHA) }}
				>
					<UiEntity key="hud-pack-labels" uiTransform={{ width: '100%', height: 14, flexDirection: 'row', margin: { bottom: 2 } }}>
						<Text
							key         = "hud-pack-title"
							uiTransform = {{ width: '60%', height: '100%', minHeight: 0, alignSelf: 'center' }}
							value       = {full ? 'PACK FULL - bank at the tanks' : 'BACKPACK'}
							fontSize    = {fitFontSize(11)}
							fontColor   = {full ? FULL_RED : theme.colors.tertiary}
							textAlign   = "middle-left"
						/>
						<Text
							key         = "hud-pack-count"
							uiTransform = {{ width: '40%', height: '100%', minHeight: 0, alignSelf: 'center' }}
							value       = {`${formatNumber(held)} / ${formatNumber(capacity)}`}
							fontSize    = {fitFontSize(11)}
							fontColor   = {theme.colors.light}
							textAlign   = "middle-right"
						/>
					</UiEntity>
					<UiEntity
						key          = "hud-pack-track"
						uiTransform  = {{ width: '100%', height: PACK_BAR, flexDirection: 'row', borderRadius: PACK_BAR / 2, overflow: 'hidden' }}
						uiBackground = {{ color: alpha(theme.colors.light, 0.12) }}
					>
						{segments}
					</UiEntity>
				</UiEntity>
			</UiEntity>
		)
	}


	// MARK: progressRow
	/** Level badge overlapping the left end of a slim progress bar, with counts above it. */
	private progressRow(total: number): ReactEcs.JSX.Element {
		const theme = getTheme()
		const info  = getLevelInfo(total)
		const left  = info.levelTarget - info.intoLevel

		return (
			<UiEntity
				key         = "hud-progress"
				uiTransform = {{ width: HUD_WIDTH, height: BADGE_SIZE, flexDirection: 'row', alignItems: 'center' }}
			>
				<UiEntity
					key          = "hud-progress-panel"
					uiTransform  = {{
						positionType  : 'absolute',
						position      : { left: BADGE_SIZE / 2, right: 0, top: 4, bottom: 4 },
						flexDirection : 'column',
						justifyContent: 'center',
						padding       : { left: BADGE_SIZE / 2 + 10, right: 14 },
						borderRadius  : (BADGE_SIZE - 8) / 2,
					}}
					uiBackground = {{ color: alpha(theme.colors.dark, PANEL_ALPHA) }}
				>
					<UiEntity
						key         = "hud-progress-labels"
						uiTransform = {{ width: '100%', height: 18, flexDirection: 'row', justifyContent: 'space-between', margin: { bottom: 2 } }}
					>
						<Text
							key         = "hud-progress-total"
							uiTransform = {{ width: '50%', height: '100%', minHeight: 0, alignSelf: 'center' }}
							value       = {`${formatNumber(total)} XP`}
							fontSize    = {fitFontSize(12)}
							fontColor   = {theme.colors.light}
							textAlign   = "middle-left"
						/>
						<Text
							key         = "hud-progress-next"
							uiTransform = {{ width: '50%', height: '100%', minHeight: 0, alignSelf: 'center' }}
							value       = {`${formatNumber(left)} to level ${formatNumber(info.level + 1)}`}
							fontSize    = {fitFontSize(12)}
							fontColor   = {theme.colors.tertiary}
							textAlign   = "middle-right"
						/>
					</UiEntity>
					<ProgressBar
						id              = {`hud-progress-bar-${info.level}`}
						value           = {info.intoLevel}
						maxValue        = {info.levelTarget}
						width           = "100%"
						height          = {BAR_HEIGHT}
						fillColor       = {ACCENT}
						backgroundColor = {alpha(theme.colors.light, 0.12)}
						borderWidth     = {0}
						lerpDuration    = {0.25}
					/>
				</UiEntity>
				<UiEntity
					key          = "hud-progress-badge"
					uiTransform  = {{
						width         : BADGE_SIZE,
						height        : BADGE_SIZE,
						flexDirection : 'column',
						alignItems    : 'center',
						justifyContent: 'center',
						borderRadius  : BADGE_SIZE / 2,
						borderWidth   : 3,
						borderColor   : ACCENT,
					}}
					uiBackground = {{ color: theme.colors.body }}
				>
					<Text
						key         = "hud-progress-badge-caption"
						uiTransform = {{ width: '100%', height: 12, minHeight: 0, alignSelf: 'center' }}
						value       = "LV"
						fontSize    = {fitFontSize(9)}
						fontColor   = {ACCENT}
						textAlign   = "middle-center"
					/>
					<Text
						key         = "hud-progress-badge-level"
						uiTransform = {{ width: '100%', height: 22, minHeight: 0, alignSelf: 'center' }}
						value       = {formatNumber(info.level)}
						fontSize    = {fitFontSize(20)}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
					/>
				</UiEntity>
			</UiEntity>
		)
	}


	// MARK: body
	protected body() {
		const total   = BubbleField.getLocalTotal()
		const banner  = Tanks.getBanner()
		const full    = getPlayer() !== null && BubbleField.isLocalPackFull()
		const canvas  = virtualCanvas().height
		// Keeps BACKPACK FULL about a third of the way up, higher when the stack is taller
		const minimum = Math.round(canvas / 3) - ROOT_MARGIN - FULL_GAP
		const slots   = PlayerAbilities.getSlots()

		return [
			<UiEntity
				key         = "hud-root"
				uiTransform = {{ width: 'auto', height: 'auto', flexDirection: 'column', alignItems: 'center', margin: { bottom: ROOT_MARGIN } }}
			>
				{full && this.fullRow()}
				<UiEntity
					key         = "hud-stack"
					uiTransform = {{ width: 'auto', height: 'auto', minHeight: full ? minimum : 0, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}
				>
					{banner !== null && !banner.unlock && this.bannerRow(banner)}
					<UiEntity
						key         = "hud-hotbar"
						uiTransform = {{ width: 'auto', height: 'auto', flexDirection: 'row', justifyContent: 'center', margin: { bottom: 8 } }}
					>
						{slots.map((slot) => this.hotbarSlot(slot))}
					</UiEntity>
					{this.packRow()}
					{this.progressRow(total)}
				</UiEntity>
			</UiEntity>,
		]
	}
}


/**
 * Show upgrades immediately at screen centre while notices are allowed.
 */
export class UpgradePromptLayer extends Layer {
	private openedAt?: number


	// MARK: constructor
	constructor() {
		super({
			id         : 'upgrade-prompt',
			zone       : ZoneType.Default,
			zIndex     : 300,
			uiTransform: { pointerFilter: 'none' },
		})
	}


	// MARK: body
	protected body() {
		if (!ScreenStage.allowsNotices()) {
			this.openedAt = undefined
			cardHovers.clear()
			return null
		}

		const offer = PlayerAbilities.getUpgradeOffer()
		const pick  = PlayerAbilities.getUpgradePick()
		const now   = Date.now()
		if (pick !== null || offer.waiting || offer.options.length === 0) {
			this.openedAt = undefined
			cardHovers.clear()
		} else {
			this.openedAt ??= now
		}
		if (pick === null && offer.options.length === 0) return null

		return upgradePanel(offer, pick, now - (this.openedAt ?? now))
	}
}


/**
 * The chosen upgrade card, on its own full-screen layer so the hold lands
 * on the middle of the screen. It rises from its slot, where the confetti
 * launched, holds and pulses, then flies off the top. Empty until a pick starts,
 * and hidden while a cinematic or a reward popup has the screen.
 */
export class UpgradePickLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'upgrade-pick',
			zone       : ZoneType.FullScreen,
			zIndex     : 400,
			uiTransform: { pointerFilter: 'none' },
		})
	}


	// MARK: body
	protected body() {
		if (!ScreenStage.allowsNotices()) return null

		const pick = PlayerAbilities.getUpgradePick()
		if (pick === null) return null

		const index  = pick.options.findIndex((option) => option.upgrade.id === pick.chosen)
		const option = pick.options[index]
		if (option === undefined) return null

		const canvas = virtualCanvas()
		const motion = upgradePickOffset(index, pick.options.length, pick.elapsedMs)
		const width  = upgradeCardSize().width * motion.scale
		const shrink = easingFunctions.easeOutCubic(progress(pick.elapsedMs, 0, PickTiming.ARRIVE))
		const height = upgradeCardSize().height * motion.scale * (1 - (1 - PICK_HEIGHT) * shrink)

		return upgradeCardFace(option, false, motion.scale, 1, {
			height,
			positionType : 'absolute',
			pointerFilter: 'none',
			position     : {
				left: (canvas.width - width) / 2 + motion.x,
				top : (canvas.height - height) / 2 + motion.y,
			},
		})
	}
}
