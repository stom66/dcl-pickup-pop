let loadingNow = ''


// MARK: setLoadingNow
/**
 * Sets the current loading-stage label shown after the status delay.
 */
export function setLoadingNow(stage: string) {
	loadingNow = stage
}


// MARK: getLoadingNow
/**
 * Returns the current loading stage, or a fallback if none has been set.
 */
export function getLoadingNow() {
	return loadingNow === '' ? 'something amazing, I guess...' : loadingNow
}
