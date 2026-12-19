import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs, { UiEntity, UiTransformProps } from '@dcl/sdk/react-ecs'
import { GameIcon, Layer, ProgressBar, ProgressBarRadial, Pulse, Text, ZoneType, alpha, atlasSpritesProgressRadialThick, easingFunctions, getTheme, resolveTypographySize, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { getLevelInfo, RAIN_COLORS } from 'src/shared/bubbles'
import { sumCounts } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { AbilitySlot, PickTiming, PlayerAbilities, UpgradeOffer, UpgradeOption, UpgradePick } from 'src/client/bubbles/playerAbilities'
import { TankBanner, Tanks } from 'src/client/bubbles/tanks'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'
import { upgradeCardLift, upgradeCardRise, upgradePanelSpace, upgradePromptTop } from 'src/client/ui/upgradeCardPlace'


// MARK: Vars
const HUD_WIDTH      = 560
const BAR_HEIGHT     = 16
const BADGE_SIZE     = 52
const SLOT_SIZE      = 68
const SLOT_ICON      = 32
const KEY_SIZE       = 22
const CARD_WIDTH     = 132
const CARD_HEIGHT    = 132
const CARD_GAP       = 10
const CARD_NUDGE     = 1.08
const PICK_SCALE     = 1.6
const PICK_DROP      = 420
const PICK_EXIT_RISE = 900
const PICK_PULSE     = 0.22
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
	rise     : number,
): { x: number, y: number, scale: number } {
	const startX = (index - (count - 1) / 2) * (CARD_WIDTH + CARD_GAP)
	const grow   = easingFunctions.easeOutBack(progress(elapsedMs, PickTiming.RISE_START, PickTiming.ARRIVE))
	const exit   = easingFunctions.easeInBack(progress(elapsedMs, PickTiming.EXIT_START, PickTiming.END))
	const beat   = Math.sin(Math.PI * progress(elapsedMs, PickTiming.PULSE_START, PickTiming.PULSE_END))
	return {
		x    : startX * (1 - grow),
		y    : rise * (1 - grow) - PICK_EXIT_RISE * exit,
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
	left : number
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<Text
			key          = {key}
			uiTransform  = {{
				positionType: 'absolute',
				position    : { top, left },
				width       : KEY_SIZE,
				height      : KEY_SIZE,
				minHeight   : 0,
				borderRadius: 6,
				borderWidth : 2,
				borderColor : theme.colors.light,
				zIndex      : 5,
			}}
			uiBackground = {{ color: theme.colors.dark }}
			value        = {label}
			fontSize     = {fitFontSize(12)}
			fontColor    = {theme.colors.light}
			textAlign    = "middle-center"
		/>
	)
}


// MARK: upgradeCardFace
/**
 * The face of one upgrade card: key, icon, name, the stat before and
 * after, and its rank. `scale` grows the box and its text together and
 * `fade` fades it; `place` adds layout, such as an absolute position.
 */
function upgradeCardFace(
	option : UpgradeOption,
	waiting: boolean,
	scale  : number,
	fade   : number,
	place  : UiTransformProps
): ReactEcs.JSX.Element {
	const theme = getTheme()
	const id    = option.upgrade.id

	return (
		<UiEntity
			key          = {`hud-card-${id}`}
			uiTransform  = {{
				width         : CARD_WIDTH * scale,
				height        : CARD_HEIGHT * scale,
				flexDirection : 'column',
				alignItems    : 'center',
				justifyContent: 'center',
				borderRadius  : 14 * scale,
				borderWidth   : 2,
				borderColor   : faded(waiting ? theme.colors.secondary : GOLD, fade),
				pointerFilter : 'block',
				...place,
			}}
			uiBackground = {{ color: alpha(theme.colors.body, (waiting ? 0.5 : 0.92) * fade) }}
			onMouseDown  = {() => PlayerAbilities.chooseUpgrade(id)}
		>
			{scale === 1 && fade === 1 && keyBadge(`hud-card-${id}-key`, option.key, 6, 6)}
			<GameIcon key={`hud-card-${id}-icon`} icon={option.upgrade.icon} fontSize={34 * scale} fontColor={faded(GOLD, fade)} />
			<Text
				key         = {`hud-card-${id}-label`}
				uiTransform = {{ width: '100%', height: 22 * scale, margin: { top: 4 * scale }, minHeight: 0, alignSelf: 'center' }}
				value       = {option.upgrade.label}
				fontSize    = {fitFontSize(14 * scale)}
				fontColor   = {faded(theme.colors.light, fade)}
				textAlign   = "middle-center"
			/>
			<Text
				key         = {`hud-card-${id}-change`}
				uiTransform = {{ width: '100%', height: 20 * scale, minHeight: 0, alignSelf: 'center' }}
				value       = {`${option.before}  >  ${option.after}`}
				fontSize    = {fitFontSize(13 * scale)}
				fontColor   = {faded(theme.colors.success, fade)}
				textAlign   = "middle-center"
			/>
			<Text
				key         = {`hud-card-${id}-rank`}
				uiTransform = {{ width: '100%', height: 16 * scale, minHeight: 0, alignSelf: 'center' }}
				value       = {`Rank ${formatNumber(option.rank)} / ${formatNumber(option.upgrade.maxRank)}`}
				fontSize    = {fitFontSize(11 * scale)}
				fontColor   = {faded(theme.colors.tertiary, fade)}
				textAlign   = "middle-center"
			/>
		</UiEntity>
	)
}


// MARK: promptLift
/**
 * How far the upgrade row has moved toward the centre of the screen.
 * 0 while it sits in the HUD, 1 once it has arrived. A pick keeps the
 * lift it had when the card was clicked.
 */
function promptLift(
	offer: UpgradeOffer,
	pick : UpgradePick | null,
): number {
	if (pick !== null) return pick.lift
	return upgradeCardLift(offer.shownMs)
}


// MARK: upgradeCard
/**
 * One offered upgrade. Pulses with the kit `Pulse` while `idle` (left
 * unpicked for a while).
 */
function upgradeCard(
	option : UpgradeOption,
	waiting: boolean,
	idle   : boolean,
): ReactEcs.JSX.Element {
	const id = option.upgrade.id

	return (
		<Pulse
			key           = {`hud-card-${id}-pulse`}
			id            = {`hud-card-${id}-pulse`}
			playing       = {idle}
			looping       = {true}
			duration      = {0.35}
			burstCount    = {2}
			burstInterval = {1.5}
			scaleMin      = {1}
			scaleMax      = {CARD_NUDGE}
			uiTransform   = {{ margin: { left: CARD_GAP / 2, right: CARD_GAP / 2 } }}
		>
			{upgradeCardFace(option, waiting, 1, 1, {})}
		</Pulse>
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

	if (chosen) {
		return (
			<UiEntity
				key         = {`hud-card-${id}-slot`}
				uiTransform = {{ width: CARD_WIDTH, height: CARD_HEIGHT, margin: { left: CARD_GAP / 2, right: CARD_GAP / 2 } }}
			/>
		)
	}

	const drop = easingFunctions.easeInBack(progress(pick.elapsedMs, 0, PickTiming.DROP_END))
	const dy   = -PICK_DROP * drop
	const fade = 1 - Math.min(1, Math.max(0, drop))

	return (
		<UiEntity
			key         = {`hud-card-${id}-slot`}
			uiTransform = {{ width: CARD_WIDTH, height: CARD_HEIGHT, margin: { left: CARD_GAP / 2, right: CARD_GAP / 2 } }}
		>
			{upgradeCardFace(option, false, 1, fade, {
				positionType: 'absolute',
				position    : { left: 0, top: -dy },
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
	offer: UpgradeOffer,
	pick : UpgradePick | null,
): ReactEcs.JSX.Element {
	const theme = getTheme()
	const extra = offer.points > 1 ? `   (${formatNumber(offer.points)} to spend)` : ''
	const fade  = pick === null ? 1 : 1 - progress(pick.elapsedMs, 0, PickTiming.DROP_END)
	const cards = pick === null
		? offer.options.map((option) => upgradeCard(option, offer.waiting, offer.idle))
		: pick.options.map((option) => pickedCard(option, pick))

	return (
		<UiEntity
			key         = "hud-upgrades"
			uiTransform = {{ width: 'auto', height: 'auto', flexDirection: 'column', alignItems: 'center', margin: { bottom: 14 } }}
		>
			<Text
				key          = "hud-upgrades-title"
				uiTransform  = {{ width: 'auto', height: 30, padding: { left: 16, right: 16 }, borderRadius: 15, margin: { bottom: 8 }, minHeight: 0, alignSelf: 'center' }}
				uiBackground = {{ color: alpha(theme.colors.dark, PANEL_ALPHA * fade) }}
				value        = {`LEVEL UP!  Choose an upgrade${extra}`}
				fontSize     = {fitFontSize(15)}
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
 * kept at least a third of the way up the screen), the tank launch banner, upgrade cards
 * (only while the player has points to spend, and no cinematic or reward popup
 * has the screen; after 30 seconds unpicked the row lifts to the centre and
 * leaves this column), the ability hotbar with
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
		const offer   = PlayerAbilities.getUpgradeOffer()
		const pick    = PlayerAbilities.getUpgradePick()
		const notices = ScreenStage.allowsNotices()
		const lift    = promptLift(offer, pick)
		const raised  = lift > 0
		const total   = BubbleField.getLocalTotal()
		const banner  = Tanks.getBanner()
		const full    = getPlayer() !== null && BubbleField.isLocalPackFull()
		const canvas  = virtualCanvas().height
		// Keeps BACKPACK FULL about a third of the way up, higher when the stack is taller
		const minimum = Math.round(canvas / 3) - ROOT_MARGIN - FULL_GAP
		const slots   = PlayerAbilities.getSlots()
		ScreenParticles.setPackAnchor(ROOT_MARGIN + BADGE_SIZE + PACK_HEIGHT / 2, HUD_WIDTH, canvas, PACK_ICON / 2)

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
					{banner !== null && this.bannerRow(banner)}
					{notices && (pick !== null || offer.options.length > 0) && !raised && upgradePanel(offer, pick)}
					{notices && (pick !== null || offer.options.length > 0) && raised && (
						<UiEntity
							key         = "hud-upgrades-gap"
							uiTransform = {{ width: 1, height: upgradePanelSpace(), pointerFilter: 'none' }}
						/>
					)}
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
 * The upgrade prompt once it has started its move to the centre. The card
 * row eases up out of the HUD column. Hidden until then, and while a
 * cinematic or a reward popup has the screen. Clicks pass through
 * everywhere except the cards.
 */
export class UpgradePromptLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'upgrade-prompt',
			zone       : ZoneType.FullScreen,
			zIndex     : 300,
			uiTransform: { pointerFilter: 'none' },
		})
	}


	// MARK: body
	protected body() {
		if (!ScreenStage.allowsNotices()) return null

		const offer = PlayerAbilities.getUpgradeOffer()
		const pick  = PlayerAbilities.getUpgradePick()
		const lift  = promptLift(offer, pick)
		if (lift <= 0) return null
		if (pick === null && offer.options.length === 0) return null

		const banner = Tanks.getBanner() !== null
		const canvas = virtualCanvas()

		return (
			<UiEntity
				key         = "upgrade-prompt"
				uiTransform = {{
					positionType : 'absolute',
					position     : { top: upgradePromptTop(PlayerAbilities.getSlots().length, lift, banner), left: 0 },
					width        : canvas.width,
					height       : 'auto',
					flexDirection: 'column',
					alignItems   : 'center',
					pointerFilter: 'none',
				}}
			>
				{upgradePanel(offer, pick)}
			</UiEntity>
		)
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
		const banner = Tanks.getBanner() !== null
		const motion = upgradePickOffset(index, pick.options.length, pick.elapsedMs, upgradeCardRise(PlayerAbilities.getSlots().length, pick.lift, banner))
		const width  = CARD_WIDTH * motion.scale
		const height = CARD_HEIGHT * motion.scale

		return upgradeCardFace(option, false, motion.scale, 1, {
			positionType : 'absolute',
			pointerFilter: 'none',
			position     : {
				left: (canvas.width - width) / 2 + motion.x,
				top : (canvas.height - height) / 2 + motion.y,
			},
		})
	}
}
