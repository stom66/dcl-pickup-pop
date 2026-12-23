import { Layer, ZoneType } from '@stom66/dcl-ui-component-kit'

import { PlayerFeedback } from 'src/client/playerFeedback'
import { menuButton } from 'src/client/ui/menus'


// MARK: Vars
const FEEDBACK_SLOT = 2      // left of Stats


// MARK: FeedbackLayer
/**
 * Speech bubble button in the top-right menu that opens the feedback
 * questions. `src/scene-feedback` draws the questions themselves.
 */
export class FeedbackLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'feedback', zone: ZoneType.TopRight, zIndex: 450 })
	}


	// MARK: body
	protected body() {
		return [
			menuButton('feedback-button', FEEDBACK_SLOT, 'comment', 'FEEDBACK', () => { void PlayerFeedback.openForm() }),
		]
	}
}
