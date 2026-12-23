import { IntroSpec, QuestionSpec } from './lib/shared/series'

// PROJECT FILE - what players are asked. See docs/FEEDBACK.md. Everything in lib/ is the upstream module.

// The module's own debug panel. Off: Debug > UI tests has a Feedback prompt button instead.
export const DEBUG = false

// Local preview only: draws the mobile layout on desktop.
export const PREVIEW_MOBILE = false

// Questions from ask() go only to players who said yes to the prompt or pressed the button.
export const ASK_PARTICIPANTS_ONLY = true

// The "do you want to give feedback?" prompt. With no `avatar`, it shows the world owner's face.
export const INTRO: IntroSpec | null = {
	title: 'Do you want to give some feedback?',
	text : "You've been popping for a few minutes now. Tell us what you think of oPop! and help make it better. It's three quick questions, and you can skip any of them.",
}

// Once live, never change a question's text under its id: new wording, new id.
export const QUESTIONS = {
	popLoop: {
		text         : 'How enjoyable is collecting pops and filling the tanks?',
		scale        : 'ENJOY',
		commentPrompt: 'What makes it more or less fun? (optional)',
	},
	nextStep: {
		text         : 'How clear is what to do next?',
		scale        : 'CLEAR',
		commentPrompt: 'What helped or confused you? (optional)',
	},
	anythingElse: {
		text         : 'Is there anything you would change, add or fix?',
		commentOnly  : true,
		commentPrompt: 'Ideas, bugs, anything at all',
	},
} satisfies Record<string, QuestionSpec>
