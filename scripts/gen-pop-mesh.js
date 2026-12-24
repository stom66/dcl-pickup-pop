// Writes a low-poly icosphere (subdivision 1, 80 tris, diameter 1) as
// assets/gltf/pops/pop.bin plus one pop_<i>.gltf per colour.
// Colours must match RAIN_COLORS in src/shared/bubbles.ts, in order (white last).
// The white one is the rainbow storm pop: the same mesh with UVs added
// (pop_rainbow.bin) and a rainbow gradient texture (pop_rainbow.png).
// Usage: node scripts/gen-pop-mesh.js assets/gltf/pops
const fs   = require('fs')
const path = require('path')
const zlib = require('zlib')

const outDir = process.argv[2]
fs.mkdirSync(outDir, { recursive: true })

const t = (1 + Math.sqrt(5)) / 2
let verts = [
	[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
	[0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
	[t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
].map(norm)
let faces = [
	[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
	[1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
	[3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
	[4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
]

function norm(v) {
	const l = Math.hypot(v[0], v[1], v[2])
	return [v[0] / l, v[1] / l, v[2] / l]
}

// One subdivision
const cache = new Map()
function mid(a, b) {
	const key = a < b ? `${a}_${b}` : `${b}_${a}`
	if (cache.has(key)) return cache.get(key)
	const va = verts[a], vb = verts[b]
	verts.push(norm([(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2]))
	cache.set(key, verts.length - 1)
	return verts.length - 1
}
const next = []
for (const [a, b, c] of faces) {
	const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
	next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca])
}
faces = next

const R      = 0.5
const nV     = verts.length
const pos    = new Float32Array(nV * 3)
const nrm    = new Float32Array(nV * 3)
for (let i = 0; i < nV; i++) {
	for (let k = 0; k < 3; k++) {
		pos[i * 3 + k] = verts[i][k] * R
		nrm[i * 3 + k] = verts[i][k]
	}
}
const idx = new Uint16Array(faces.length * 3)
faces.forEach((f, i) => { idx[i * 3] = f[0]; idx[i * 3 + 1] = f[1]; idx[i * 3 + 2] = f[2] })

const posBytes = Buffer.from(pos.buffer)
const nrmBytes = Buffer.from(nrm.buffer)
const idxBytes = Buffer.from(idx.buffer)
const bin      = Buffer.concat([posBytes, nrmBytes, idxBytes])
fs.writeFileSync(path.join(outDir, 'pop.bin'), bin)

const colors   = ['#ff2626', '#ff6a00', '#fff23a', '#1fd93a', '#1f6bff', '#b02cff', '#ffffff']
const EMISSIVE = 0.15
function hex(h) {
	const n = parseInt(h.slice(1), 16)
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255))
}

// glTF colour factors are linear; the hex values are sRGB
function toLinear(c) {
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

// Rainbow pop. UVs are projected along a tilted axis, so there is no seam and
// no vertex is duplicated. The texture loops (purple blends back to red) and
// goes round 1.5 times, so every side shows the whole rainbow and none looks
// like a plain red pop.
const RAINBOW      = colors.length - 1
const RAINBOW_AXIS = norm([0.5, 0.8, 0.35])
const RAINBOW_SPAN = 1.5
const TEX_W        = 128
const TEX_H        = 16

const uv = new Float32Array(nV * 2)
for (let i = 0; i < nV; i++) {
	const along = verts[i][0] * RAINBOW_AXIS[0] + verts[i][1] * RAINBOW_AXIS[1] + verts[i][2] * RAINBOW_AXIS[2]
	uv[i * 2]     = (1 - along) / 2 * RAINBOW_SPAN
	uv[i * 2 + 1] = 0.5
}
const uvBytes    = Buffer.from(uv.buffer)
const rainbowBin = Buffer.concat([bin, uvBytes])
fs.writeFileSync(path.join(outDir, 'pop_rainbow.bin'), rainbowBin)
fs.writeFileSync(path.join(outDir, 'pop_rainbow.png'), rainbowPng())

/** The tank colours as one looping gradient, blended in linear light. */
function rainbowPng() {
	const row = Buffer.alloc(1 + TEX_W * 3)
	for (let x = 0; x < TEX_W; x++) {
		const t    = x / TEX_W * RAINBOW
		const from = hex(colors[Math.floor(t)])
		const to   = hex(colors[(Math.floor(t) + 1) % RAINBOW])
		for (let k = 0; k < 3; k++) row[1 + x * 3 + k] = Math.round(toSrgb(from[k] + (to[k] - from[k]) * (t % 1)) * 255)
	}
	const head = Buffer.alloc(13)
	head.writeUInt32BE(TEX_W, 0)
	head.writeUInt32BE(TEX_H, 4)
	head.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		pngChunk('IHDR', head),
		pngChunk('IDAT', zlib.deflateSync(Buffer.concat(Array(TEX_H).fill(row)))),
		pngChunk('IEND', Buffer.alloc(0)),
	])
}

function pngChunk(type, data) {
	const body = Buffer.concat([Buffer.from(type), data])
	let crc = 0xffffffff
	for (const byte of body) {
		crc ^= byte
		for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
	}
	const out = Buffer.alloc(body.length + 8)
	out.writeUInt32BE(data.length, 0)
	body.copy(out, 4)
	out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4)
	return out
}

function toSrgb(c) {
	return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
}

colors.forEach((c, i) => {
	const rgb  = hex(c)
	const gltf = {
		asset      : { version: '2.0', generator: 'pickup-pop popMesh.js' },
		scene      : 0,
		scenes     : [{ nodes: [0] }],
		nodes      : [{ name: 'pop', mesh: 0 }],
		meshes     : [{ name: 'pop', primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
		materials  : [{
			name                : `pop_${i}`,
			pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 0.6 },
			emissiveFactor      : rgb.map((v) => v * EMISSIVE),
		}],
		buffers    : [{ uri: 'pop.bin', byteLength: bin.length }],
		bufferViews: [
			{ buffer: 0, byteOffset: 0, byteLength: posBytes.length, target: 34962 },
			{ buffer: 0, byteOffset: posBytes.length, byteLength: nrmBytes.length, target: 34962 },
			{ buffer: 0, byteOffset: posBytes.length + nrmBytes.length, byteLength: idxBytes.length, target: 34963 },
		],
		accessors  : [
			{ bufferView: 0, componentType: 5126, count: nV, type: 'VEC3', min: [-R, -R, -R], max: [R, R, R] },
			{ bufferView: 1, componentType: 5126, count: nV, type: 'VEC3' },
			{ bufferView: 2, componentType: 5123, count: idx.length, type: 'SCALAR' },
		],
	}
	if (i === RAINBOW) {
		gltf.buffers[0] = { uri: 'pop_rainbow.bin', byteLength: rainbowBin.length }
		gltf.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: uvBytes.length, target: 34962 })
		gltf.accessors.push({ bufferView: 3, componentType: 5126, count: nV, type: 'VEC2' })
		gltf.meshes[0].primitives[0].attributes.TEXCOORD_0 = 3
		gltf.images   = [{ uri: 'pop_rainbow.png' }]
		gltf.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
		gltf.textures = [{ source: 0, sampler: 0 }]
		gltf.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }
		gltf.materials[0].emissiveTexture = { index: 0 }
	}
	fs.writeFileSync(path.join(outDir, `pop_${i}.gltf`), JSON.stringify(gltf, null, '\t') + '\n')
})

// Self-check: winding faces outward, indices in range, 4-byte alignment
let inward = 0
for (const [a, b, c] of faces) {
	const A = verts[a], B = verts[b], C = verts[c]
	const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
	const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]]
	const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
	const centre = [A[0] + B[0] + C[0], A[1] + B[1] + C[1], A[2] + B[2] + C[2]]
	if (n[0] * centre[0] + n[1] * centre[1] + n[2] * centre[2] < 0) inward++
}
console.log(JSON.stringify({ verts: nV, tris: faces.length, inward, maxIndex: Math.max(...idx), binBytes: bin.length, idxOffsetAligned: (posBytes.length + nrmBytes.length) % 4 === 0 }))
