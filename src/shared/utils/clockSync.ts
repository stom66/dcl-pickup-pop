/*
Estimates the clock offset between this client and the server so server
timestamps can be converted to local time.

The SDK does not yet expose a native player-time offset, so this samples
the difference from periodic `NOTIFY_SERVER_TIME` heartbeats.

Each sample is (client receive time - server sentAt): clock skew plus that
message's delivery delay. Delay only makes a sample too high, so samples
well above the current average are rejected and samples well below reset
the history.
*/


export type ClockSync = ReturnType<typeof createClockSync>
export type ClockSyncListener = (offset: number) => void

const MAX_SAMPLES       = 5
const OUTLIER_THRESHOLD = 5000


// MARK: averageOffset
function averageOffset(samples: number[]): number {
	return samples.reduce((sum, val) => sum + val, 0) / samples.length
}


// MARK: createClockSync
const createClockSync = () => {
	let clockOffset = 0
	const offsetSamples: number[] = []
	const listeners    : ClockSyncListener[] = []


	// MARK: notifyListeners
	function notifyListeners(): void {
		for (const listener of listeners.slice()) {
			listener(clockOffset)
		}
	}


	return {
		// MARK: updateOffset
		/**
		 * Records a server timestamp sample and updates the mean offset.
		 */
		updateOffset(serverTime: number): void {
			const clientTime = Date.now()
			const newOffset  = clientTime - serverTime

			if (offsetSamples.length > 0) {
				const currentAvg = averageOffset(offsetSamples)
				const delta      = newOffset - currentAvg

				if (delta > OUTLIER_THRESHOLD) {
					console.log(
						'clockSync: updateOffset: rejecting outlier offset sample:',
						Math.round(newOffset),
						'ms (deviation:',
						Math.round(delta),
						'ms)'
					)
					return
				}

				if (delta < -OUTLIER_THRESHOLD) {
					console.log(
						'clockSync: updateOffset: resetting offset history: old average',
						Math.round(currentAvg),
						'ms, new sample',
						Math.round(newOffset),
						'ms'
					)
					offsetSamples.length = 0
				}
			}

			offsetSamples.push(newOffset)
			if (offsetSamples.length > MAX_SAMPLES) offsetSamples.shift()

			clockOffset = averageOffset(offsetSamples)

			console.log(
				'clockSync: updateOffset: clock offset updated:',
				Math.round(clockOffset),
				'ms (',
				Math.round(clockOffset / 1000),
				's) - samples:',
				offsetSamples.length
			)
			notifyListeners()
		},


		// MARK: getOffset
		/**
		 * Returns the current mean offset in milliseconds (client minus server).
		 */
		getOffset(): number {
			return clockOffset
		},


		// MARK: toLocalTime
		/**
		 * Converts a server timestamp to an estimated local millisecond time.
		 */
		toLocalTime(serverTimestamp: number): number {
			return serverTimestamp + clockOffset
		},


		// MARK: onChange
		/**
		 * Subscribes to offset updates. Returns an unsubscribe function.
		 */
		onChange(listener: ClockSyncListener): () => void {
			listeners.push(listener)
			return () => {
				const idx = listeners.indexOf(listener)
				if (idx !== -1) listeners.splice(idx, 1)
			}
		}
	}
}

export const clockSync = createClockSync()
