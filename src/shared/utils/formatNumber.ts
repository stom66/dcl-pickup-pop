// MARK: formatNumber
/**
 * A number with thousands separators, such as `1,234` or `1,234.5`.
 * Pass `decimals` to fix the fraction digits, matching `toFixed`.
 */
export function formatNumber(
	value   : number,
	decimals?: number
): string {
	if (!Number.isFinite(value)) return `${value}`

	const negative = value < 0
	const abs      = Math.abs(value)
	const raw      = decimals === undefined ? `${abs}` : abs.toFixed(decimals)
	const [whole, fraction] = raw.split('.')
	const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
	const body    = fraction !== undefined ? `${grouped}.${fraction}` : grouped
	return negative ? `-${body}` : body
}
