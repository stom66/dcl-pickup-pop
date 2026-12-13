import { IS_DEV } from "src/shared/settings"

export { ClientEvents } from "src/client/clientEvents"
export { ServerEvents } from "src/server/serverEvents"

export type Listener<T = any> = (data: T) => void
export type EventBus = ReturnType<typeof createEventBus>


// MARK: createEventBus
const createEventBus = () => {
	const listeners = new Map<string, Listener[]>()

	return {
		// MARK: on
		on<T = any>(event: string, listener: Listener<T>): () => void {
			if (!listeners.has(event)) listeners.set(event, [])
			listeners.get(event)!.push(listener)
			return () => {
				const arr = listeners.get(event)
				if (arr) {
					const idx = arr.indexOf(listener)
					if (idx !== -1) arr.splice(idx, 1)
				}
			}
		},

		// MARK: off
		off<T = any>(event: string, listener: Listener<T>): void {
			const arr = listeners.get(event)
			if (arr) {
				const idx = arr.indexOf(listener)
				if (idx !== -1) arr.splice(idx, 1)
			}
		},

		// MARK: emit
		emit<T = any>(event: string, data: T): void {
			const arr = listeners.get(event)
			if (IS_DEV) { console.log("eventBus: emit: event", event, "data", data) }

			if (!arr) return
			const snapshot = arr.slice()
			for (const fn of snapshot) fn(data)
		},

		// MARK: clear
		clear(event?: string): void {
			if (event) {
				listeners.delete(event)
			} else {
				listeners.clear()
			}
		}
	}
}

export const eventBus = createEventBus()
