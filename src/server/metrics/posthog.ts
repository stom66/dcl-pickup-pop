import { EnvVar } from '@dcl/sdk/server'
import { signedFetch } from '~system/SignedFetch'


export namespace Posthog {

	const POSTHOG_HOST = 'https://eu.i.posthog.com'

	let apiKey      : string | null = null
	let readyPromise: Promise<void> | null = null


	// MARK: init
	/**
	 * Reads POSTHOG_API_KEY only. The ingestion host is fixed and must not
	 * be taken from an environment variable.
	 */
	export function init(): Promise<void> {
		if (readyPromise) return readyPromise

		readyPromise = EnvVar.get('POSTHOG_API_KEY').then((key) => {
			const trimmed = typeof key === 'string' ? key.trim() : ''
			if (!trimmed) {
				apiKey = null
				console.error('Posthog: init: POSTHOG_API_KEY is not set — metrics disabled')
				return
			}

			apiKey = trimmed
			console.log('Posthog: init: ready')
		}).catch((err) => {
			apiKey = null
			console.error('Posthog: init: failed to initialize PostHog', err)
		})

		return readyPromise
	}


	// MARK: ensureReady
	/**
	 * Resolves true when a usable API key is loaded.
	 */
	export async function ensureReady(): Promise<boolean> {
		if (readyPromise) {
			await readyPromise
		}
		return Boolean(apiKey)
	}


	// MARK: send
	function send(
		event     : string,
		distinctId: string,
		properties: Record<string, unknown>
	): void {
		if (!apiKey) {
			console.log('Posthog: send: skipped (unconfigured) event', event)
			return
		}

		const body = JSON.stringify({
			api_key    : apiKey,
			event      : event,
			distinct_id: distinctId,
			properties : properties,
			timestamp  : new Date().toISOString()
		})

		signedFetch({
			url : `${POSTHOG_HOST}/capture/`,
			init: {
				method : 'POST',
				headers: { 'Content-Type': 'application/json' },
				body   : body
			}
		}).then((response) => {
			const status = (response as { status?: number } | undefined)?.status
			if (typeof status === 'number' && status >= 400) {
				console.error(`Posthog: send: rejected event "${event}" status`, status)
			}
		}).catch((err) => {
			console.error(`Posthog: send: failed for event "${event}"`, err)
		})
	}


	// MARK: capture
	/**
	 * Sends a capture event once PostHog is configured.
	 */
	export function capture(
		distinctId : string,
		event      : string,
		properties?: Record<string, unknown>
	) {
		if (!apiKey) {
			console.log('Posthog: capture: skipped (unconfigured) event', event)
			return
		}

		console.log('Posthog: capture: event', event)
		send(event, distinctId, properties ?? {})
	}


	// MARK: identify
	/**
	 * Sends a `$identify` event once PostHog is configured.
	 */
	export function identify(
		distinctId : string,
		properties : Record<string, unknown>
	) {
		if (!apiKey) {
			console.log('Posthog: identify: skipped (unconfigured)')
			return
		}

		send('$identify', distinctId, properties)
	}
}
