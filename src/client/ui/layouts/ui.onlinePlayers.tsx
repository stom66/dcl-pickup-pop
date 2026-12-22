import { AvatarBase, engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import ReactEcs from '@dcl/sdk/react-ecs'
import { AvatarIcon, Column, FontAwesome, Layer, ProgressBar, Row, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { AscensionSettings } from 'src/shared/ascension'
import { POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { clampUnlocked, ProgressionSettings } from 'src/shared/progression'
import { getTankCapacity } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { getLocalUserId } from 'src/client/localPlayer'
import { fitFontSize } from 'src/client/ui/fitFontSize'


type OnlineRow = {
	userId    : string
	name      : string
	ascensions: number
	/** `POP_COLORS` index of the newest unlocked tank. */
	color     : number
	/** Share of that colour's stage finished, 0 to 1. */
	progress  : number
	isLocal   : boolean
}


// MARK: Vars
/** Fits the kit's left strip on desktop and mobile. */
const WIDTH        = 336
const PADDING      = 12
const GAP          = 6
const ROW_HEIGHT   = 28
const AVATAR_SIZE  = 26
const NAME_WIDTH   = 130
const COUNT_WIDTH  = 42
const BAR_WIDTH    = WIDTH - 2 * PADDING - 3 * GAP - AVATAR_SIZE - NAME_WIDTH - COUNT_WIDTH
const BAR_HEIGHT   = 14
const BAR_BORDER   = 2
const NAME_MAX     = 14
const REFRESH_MS   = 500
/** Rows that fit the left strip on each platform. */
const MAX_ROWS     = { desktop: 10, mobile: 6 }
/** Brightness of a bar's border next to its fill. */
const BORDER_SHADE = 0.4
const GOLD         = Color4.fromHexString('#ffd257ff')
const FILL_COLORS  = POP_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))
const EDGE_COLORS  = FILL_COLORS.map((color) => Color4.create(color.r * BORDER_SHADE, color.g * BORDER_SHADE, color.b * BORDER_SHADE, 1))


// MARK: getStageProgress
/**
 * How far through a colour's stage a player is, from 0 to 1: the pops in
 * its launched tanks and its part-filled tank, out of every pop the stage
 * takes. The last colour's stage ends at ascension.
 */
function getStageProgress(
	color   : number,
	launched: number,
	fill    : number
): number {
	const tanks = color >= POP_COLORS.length - 1 ? AscensionSettings.UNLOCK_LAUNCHES : ProgressionSettings.TANKS_PER_STAGE
	return Math.max(0, Math.min(1, (launched + fill / getTankCapacity(color)) / tanks))
}


// MARK: readRows
/**
 * Everyone in the scene whose progress has synced, furthest first: by
 * ascensions, then newest colour, then progress through it.
 */
function readRows(): OnlineRow[] {
	const localId = getLocalUserId()
	const rows    = new Map<string, OnlineRow>()

	for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		const userId = normalizeUserId(identity.address)
		if (!userId || rows.has(userId)) continue
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, identity.address)
		if (stats === null) continue

		const color = clampUnlocked(stats.unlockedColors) - 1
		const name  = AvatarBase.getOrNull(entity)?.name || 'Guest'
		rows.set(userId, {
			userId,
			name      : name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name,
			ascensions: stats.ascensions ?? 0,
			color,
			progress  : getStageProgress(color, stats.launchesByColor?.[color] ?? 0, stats.tankFill?.[color] ?? 0),
			isLocal   : isSameUserId(userId, localId),
		})
	}

	// The id settles ties, so equal players do not swap places
	return Array.from(rows.values()).sort((a, b) =>
		b.ascensions - a.ascensions
		|| b.color - a.color
		|| b.progress - a.progress
		|| (a.userId < b.userId ? -1 : 1)
	)
}


// MARK: pickShown
/** The first `max` rows. The local player takes the last place when ranked below it. */
function pickShown(
	rows: OnlineRow[],
	max : number
): OnlineRow[] {
	const shown = rows.slice(0, max)
	const local = rows.find((row) => row.isLocal)
	if (local && !shown.includes(local)) shown[shown.length - 1] = local
	return shown
}


// MARK: playerRow
/** One line: avatar, name, ascension star and count, then the stage bar. */
function playerRow(row: OnlineRow): ReactEcs.JSX.Element {
	const theme = getTheme()
	const key   = `online-${row.userId}`

	return (
		<Row
			key         = {key}
			spacing     = {GAP}
			uiTransform = {{ width: '100%', height: ROW_HEIGHT, alignItems: 'center' }}
		>
			<AvatarIcon
				key          = {`${key}-avatar`}
				userId       = {row.userId}
				width        = {AVATAR_SIZE}
				height       = {AVATAR_SIZE}
				borderRadius = {AVATAR_SIZE / 2}
				uiTransform  = {{ minWidth: AVATAR_SIZE, minHeight: AVATAR_SIZE }}
			/>
			<Text
				key         = {`${key}-name`}
				uiTransform = {{ width: NAME_WIDTH, height: '100%', minHeight: 0, flexShrink: 0 }}
				value       = {row.name}
				fontSize    = {fitFontSize(12)}
				fontColor   = {row.isLocal ? GOLD : theme.colors.light}
				textAlign   = "middle-left"
				textWrap    = "nowrap"
			/>
			<Row
				key         = {`${key}-ascensions`}
				spacing     = {4}
				uiTransform = {{ width: COUNT_WIDTH, height: '100%', flexShrink: 0, alignItems: 'center', justifyContent: 'flex-start' }}
			>
				<FontAwesome icon="star" fontSize={fitFontSize(12)} fontColor={GOLD} />
				<Text
					key         = {`${key}-count`}
					uiTransform = {{ width: 'auto', height: '100%', minHeight: 0 }}
					value       = {formatNumber(row.ascensions)}
					fontSize    = {fitFontSize(12)}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-left"
					textWrap    = "nowrap"
				/>
			</Row>
			<ProgressBar
				key             = {`${key}-bar`}
				id              = {`${key}-bar`}
				value           = {row.progress}
				maxValue        = {1}
				width           = {BAR_WIDTH}
				height          = {BAR_HEIGHT}
				fillColor       = {FILL_COLORS[row.color]}
				backgroundColor = {alpha(theme.colors.light, 0.12)}
				borderColor     = {EDGE_COLORS[row.color]}
				borderWidth     = {BAR_BORDER}
				lerpDuration    = {0.25}
			/>
		</Row>
	)
}


/**
 * Left-hand leaderboard of the players online now. Each line shows an avatar,
 * a name, times ascended (star), and one bar for the colour they are working on:
 * how close they are to unlocking the next tank, or to ascending on the
 * last one. The bar takes that tank's colour, with a dark border.
 */
export class OnlinePlayersLayer extends Layer {

	private rows  : OnlineRow[] = []
	private readAt: number = 0


	// MARK: constructor
	constructor() {
		super({ id: 'online-players', zone: ZoneType.LeftTop, zIndex: 165 })
	}


	// MARK: body
	protected body() {
		// The UI draws every frame; the list only needs reading twice a second
		const now = Date.now()
		if (now - this.readAt >= REFRESH_MS) {
			this.readAt = now
			this.rows   = readRows()
		}
		if (this.rows.length === 0) return []

		const theme  = getTheme()
		const shown  = pickShown(this.rows, isMobile() ? MAX_ROWS.mobile : MAX_ROWS.desktop)
		const hidden = this.rows.length - shown.length

		return [
			<Column
				key          = "online-root"
				spacing      = {6}
				uiTransform  = {{
					width        : WIDTH,
					height       : 'auto',
					padding      : { left: PADDING, right: PADDING, top: 10, bottom: 12 },
					borderRadius : 18,
					pointerFilter: 'none',
				}}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
			>
				<Text
					key         = "online-header"
					uiTransform = {{ width: '100%', height: 18, minHeight: 0 }}
					value       = {`ONLINE (${formatNumber(this.rows.length)})`}
					fontSize    = {fitFontSize(12)}
					fontColor   = {theme.colors.tertiary}
					textAlign   = "middle-center"
				/>
				{shown.map((row) => playerRow(row))}
				{hidden > 0 && (
					<Text
						key         = "online-more"
						uiTransform = {{ width: '100%', height: 16, minHeight: 0 }}
						value       = {`+${formatNumber(hidden)} more`}
						fontSize    = {fitFontSize(11)}
						fontColor   = {theme.colors.tertiary}
						textAlign   = "middle-center"
					/>
				)}
			</Column>,
		]
	}
}
