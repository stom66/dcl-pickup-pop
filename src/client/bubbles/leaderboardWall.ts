import { engine, Entity, Material, MeshRenderer, TextAlignMode, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { resolveFontAwesomeIcon } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { LeaderboardAscensions, LeaderboardPops } from 'src/shared/components/definitions/shared.leaderboard'
import { LeaderboardWallSettings as LW } from 'src/shared/shop'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { isSameUserId } from 'src/shared/utils/userId'

import { BOARD_BOTTOM, createBoardGlyph, createBoardPanel, createBoardRoot, createBoardText, FACE_Z, isLocalPlayerInShop, setBoardVisible, setTextIfChanged } from 'src/client/bubbles/shopBoardKit'
import { getLocalUserId } from 'src/client/localPlayer'


type BoardRow = {
	userId     : string
	displayName: string
	level      : number
	ascensions : number
	pops       : number
	rank       : number
}

type RowView = {
	rank      : Entity
	avatar    : Entity
	name      : Entity
	level     : Entity
	star      : Entity
	ascensions: Entity
	pops      : Entity
	userId    : string
}

type BoardView = {
	read: () => readonly BoardRow[]
	rows: RowView[]
}


// MARK: Vars
const ROW_COUNT      = 10
const TITLE_Y        = 0.45
const HEADER_Y       = 1.05
const ROWS_TOP       = 1.35
const AVATAR_SIZE    = 0.32
const NAME_MAX       = 16
const STAR_GLYPH     = resolveFontAwesomeIcon('star', 'solid')?.glyph ?? '*'
const UPDATE_SECONDS = 1
const WHITE          = Color4.White()
const GOLD           = Color4.fromHexString('#ffd257ff')
const STAR           = Color4.fromHexString('#d9a6ff')
const HEADER         = Color4.create(0.6, 0.62, 0.68, 1)
const PODIUM         = [Color4.fromHexString('#ffd257ff'), Color4.fromHexString('#d6dde6ff'), Color4.fromHexString('#e0a066ff')]

/** Column positions across a board, from its centre, in metres. */
const COL = {
	rank      : -2.9,
	avatar    : -2.45,
	name      : -2.2,
	level     : 0.85,
	star      : 1.45,
	ascensions: 1.7,
	pops      : 3.0,
} as const


/**
 * The leaderboards in the shop, side by side on the west wall north of
 * the door: most pops collected, and most ascensions. Each row shows the
 * player's avatar, name, level, ascensions (star) and all-time pops; the
 * local player's name is gold. Redraws from the synced board components
 * and hides while the player is outside the shop.
 */
export namespace LeaderboardWall {

	const boards  : BoardView[] = []
	const entities: Entity[]    = []
	let visible   : boolean | null = null
	let elapsed   = UPDATE_SECONDS
	let didInit   = false


	// MARK: init
	/**
	 * Builds both boards and starts their system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		boards.push(createBoard(LW.CENTER_Z[0], 'TOP POPPERS', () => ComponentStore.getOrNull(LeaderboardPops)?.rows ?? []))
		boards.push(createBoard(LW.CENTER_Z[1], 'MOST ASCENDED', () => ComponentStore.getOrNull(LeaderboardAscensions)?.rows ?? []))

		engine.addSystem(update, undefined, 'LeaderboardWall.update')
	}


	// MARK: createBoard
	function createBoard(
		z    : number,
		title: string,
		read : () => readonly BoardRow[]
	): BoardView {
		const root = createBoardRoot(LW.X, z, LW.LIFT)
		const top  = BOARD_BOTTOM + LW.HEIGHT
		entities.push(...createBoardPanel(root, LW.WIDTH, LW.HEIGHT))
		entities.push(createBoardText(root, title, 0, top - TITLE_Y, 3.2, GOLD))

		const headerY = top - HEADER_Y
		entities.push(
			createBoardText(root, '#',      COL.rank,  headerY, 1.2, HEADER),
			createBoardText(root, 'PLAYER', COL.name,  headerY, 1.2, HEADER, TextAlignMode.TAM_MIDDLE_LEFT),
			createBoardText(root, 'LVL',    COL.level, headerY, 1.2, HEADER),
			createBoardGlyph(root, 'star',  COL.star + 0.12, headerY, 1.5, STAR),
			createBoardText(root, 'POPS',   COL.pops,  headerY, 1.2, HEADER, TextAlignMode.TAM_MIDDLE_RIGHT),
		)

		const rowHeight = (LW.HEIGHT - ROWS_TOP - 0.15) / ROW_COUNT
		const rows: RowView[] = []
		for (let index = 0; index < ROW_COUNT; index++) {
			const y = top - ROWS_TOP - rowHeight * (index + 0.5)
			rows.push(createRow(root, y))
		}
		return { read, rows }
	}


	// MARK: createRow
	function createRow(
		root: Entity,
		y   : number
	): RowView {
		const avatar = engine.addEntity()
		Transform.create(avatar, {
			parent  : root,
			position: Vector3.create(COL.avatar, y, FACE_Z),
			scale   : Vector3.create(AVATAR_SIZE, AVATAR_SIZE, 1),
		})
		VisibilityComponent.create(avatar, { visible: false })

		const row: RowView = {
			rank      : createBoardText(root, '', COL.rank, y, 1.3, WHITE),
			avatar,
			name      : createBoardText(root, '', COL.name, y, 1.3, WHITE, TextAlignMode.TAM_MIDDLE_LEFT),
			level     : createBoardText(root, '', COL.level, y, 1.3, WHITE),
			star      : createBoardGlyph(root, 'star', COL.star, y, 1.3, STAR),
			ascensions: createBoardText(root, '', COL.ascensions, y, 1.3, WHITE, TextAlignMode.TAM_MIDDLE_LEFT),
			pops      : createBoardText(root, '', COL.pops, y, 1.3, WHITE, TextAlignMode.TAM_MIDDLE_RIGHT),
			userId    : '',
		}
		entities.push(row.rank, row.name, row.level, row.star, row.ascensions, row.pops)
		return row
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
			for (const board of boards) for (const row of board.rows) setAvatarVisible(row, inShop && row.userId !== '')
		}
		if (!inShop) return

		const localId = getLocalUserId()
		for (const board of boards) {
			const data = board.read()
			board.rows.forEach((row, index) => drawRow(row, data[index], localId))
		}
	}


	// MARK: drawRow
	function drawRow(
		row    : RowView,
		data   : BoardRow | undefined,
		localId: string | undefined
	): void {
		if (!data) {
			for (const entity of [row.rank, row.name, row.level, row.ascensions, row.pops]) setTextIfChanged(entity, '')
			setTextIfChanged(row.star, '')
			if (row.userId !== '') {
				row.userId = ''
				setAvatarVisible(row, false)
			}
			return
		}

		if (!isSameUserId(row.userId, data.userId)) {
			row.userId = data.userId
			MeshRenderer.setPlane(row.avatar)
			Material.setBasicMaterial(row.avatar, { texture: Material.Texture.Avatar({ userId: data.userId }) })
			setAvatarVisible(row, true)
		}

		const isLocal = isSameUserId(data.userId, localId)
		const name    = data.displayName.length > NAME_MAX ? `${data.displayName.slice(0, NAME_MAX - 1)}…` : data.displayName
		setTextIfChanged(row.rank, formatNumber(data.rank), PODIUM[data.rank - 1] ?? WHITE)
		setTextIfChanged(row.name, name || 'Guest', isLocal ? GOLD : WHITE)
		setTextIfChanged(row.level, formatNumber(data.level))
		setTextIfChanged(row.star, STAR_GLYPH)
		setTextIfChanged(row.ascensions, formatNumber(data.ascensions))
		setTextIfChanged(row.pops, formatNumber(Math.floor(data.pops)))
	}


	// MARK: setAvatarVisible
	function setAvatarVisible(
		row    : RowView,
		visible: boolean
	): void {
		VisibilityComponent.createOrReplace(row.avatar, { visible })
	}
}
