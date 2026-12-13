// Writes the billboard pop sprite: a white shaded ball on a transparent
// background, tinted per colour by the material. The edge is hard so the
// material can use alpha test (no sorting of thousands of transparent quads).
// Usage: node scripts/gen-pop-sprite.js assets/images/pop-sprite.png
const zlib = require('zlib')
const fs   = require('fs')

const S   = 128
const out = process.argv[2]
const raw = Buffer.alloc((S * 4 + 1) * S)

// Light from the upper left, towards the viewer
const L = normalize([-0.45, 0.55, 0.7])

function normalize(v) {
	const l = Math.hypot(v[0], v[1], v[2])
	return [v[0] / l, v[1] / l, v[2] / l]
}

for (let y = 0; y < S; y++) {
	raw[y * (S * 4 + 1)] = 0
	for (let x = 0; x < S; x++) {
		const dx = ((x + 0.5) / S) * 2 - 1
		const dy = 1 - ((y + 0.5) / S) * 2
		const r2 = dx * dx + dy * dy
		const i  = y * (S * 4 + 1) + 1 + x * 4

		if (r2 > 0.97) {
			raw[i] = raw[i + 1] = raw[i + 2] = raw[i + 3] = 0
			continue
		}

		const nz      = Math.sqrt(1 - Math.min(1, r2))
		const diffuse = Math.max(0, dx * L[0] + dy * L[1] + nz * L[2])
		const rim     = Math.pow(1 - nz, 3)
		// Specular: reflect the view direction (0,0,1) about the normal
		const rz      = 2 * nz * nz - 1
		const rx      = 2 * nz * dx
		const ry      = 2 * nz * dy
		const spec    = Math.pow(Math.max(0, rx * L[0] + ry * L[1] + rz * L[2]), 40)

		// Base stays bright so the tint reads as a saturated colour
		const shade = Math.min(1, 0.55 + 0.45 * diffuse - 0.25 * rim)
		const v     = Math.round(255 * Math.min(1, shade + spec * 0.6))
		raw[i]     = v
		raw[i + 1] = v
		raw[i + 2] = v
		raw[i + 3] = 255
	}
}

const crcTable = []
for (let n = 0; n < 256; n++) {
	let c = n
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
	crcTable[n] = c >>> 0
}
function crc(buffer) {
	let c = 0xffffffff
	for (const value of buffer) c = crcTable[(c ^ value) & 255] ^ (c >>> 8)
	return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
	const length = Buffer.alloc(4)
	length.writeUInt32BE(data.length)
	const body = Buffer.concat([Buffer.from(type), data])
	const sum  = Buffer.alloc(4)
	sum.writeUInt32BE(crc(body))
	return Buffer.concat([length, body, sum])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(S, 0)
ihdr.writeUInt32BE(S, 4)
ihdr[8] = 8
ihdr[9] = 6
fs.writeFileSync(out, Buffer.concat([
	Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
	chunk('IHDR', ihdr),
	chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
	chunk('IEND', Buffer.alloc(0)),
]))
console.log('gen-pop-sprite: wrote', out)
