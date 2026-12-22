'use strict'

// D013577 / S0290. This module assembles instructions and measures pairs, never writes images.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {decodePNG} = require('./color-match/png-io.js')
const velvet = require('./velvet-density.cjs')
const spec = require('../references/s0290-exposure.json')
const reference = () => path.resolve(__dirname, '..', spec.referenceFile)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const applies = velvet.pinkTarget

function identify(bytes) {
  const sha = digest(bytes)
  for (const [view, pair] of Object.entries(spec.views)) {
    if (pair.approved === sha) return {view, state: 'approved'}
    if (pair.baseline === sha) return {view, state: 'baseline'}
  }
  return {state: 'unknown'}
}

// Append at the end so existing camera, swatch and density indices remain stable.
function attach(input, images) {
  const file = reference()
  const main = identify(fs.readFileSync(images[0]))
  const preserve = main.state === 'approved' || input.exposureApplied === true
  const frontHash = spec.views['WBG-Front'].approved
  let index = images.findIndex(f => f === file ||
    (fs.existsSync(f) && fs.statSync(f).isFile() && digest(fs.readFileSync(f)) === frontHash))
  if (index < 0) index = images.push(file) - 1
  return {sku: spec.sku, swatchCode: spec.swatchCode, referenceImage: index + 1, file,
    mode: preserve ? 'preserve' : main.state === 'baseline' ? 'adjust-once' : 'match',
    targetRatio: spec.targetRatio, relativeTo: 'unadjusted pink upholstery', sourceState: main.state}
}

function instruction(e) {
  const lighting = e.mode === 'preserve'
    ? 'The dusty pink velvet is already exposure-approved. Keep its exact brightness. Do not lift it again.'
    : 'Match the approved dusty pink velvet lightness. Its target is 10% higher mean linear-light luminance (1.10x, about +0.1375 EV) than the unadjusted vlpi studio rendering. Apply this lift only once to unadjusted pink upholstery and matching piping. If the source already matches, keep the current exposure.'
  return [
    e.referenceImage === 1
      ? 'For SKU 42083748 the source is the approved vlpi front. Preserve both the product and its pink exposure.'
      : 'For SKU 42083748 only, image ' + e.referenceImage + ' is the final vlpi lightness target, already adjusted. Use it only to judge the pink velvet exposure. Retain the requested camera and all panel geometry.',
    lighting,
    'Preserve the vlpi hue, the existing subtle nap and soft sheen, seam shadows, folds and highlight detail. Keep the pale oak legs and white background unchanged. No global brightening, tint or saturation boost.'
  ].join(' ')
}

const linear = Float64Array.from({length: 256}, (_, n) =>
  n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4)
const luminance = (r,g,b) => 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]

// Both readings use the same positions, chosen once from the original pink pixels.
// Only compare aligned 1600 px masters. A visual review of tone and texture is still required.
function measure(baseline, candidate) {
  const src = fs.readFileSync(baseline), dst = fs.readFileSync(candidate)
  const from = identify(src), to = identify(dst)
  if (from.state === 'approved') throw Error('基准图已经提亮，请回到提亮前的同角度原图，禁止叠加')
  if (from.view && to.view && from.view !== to.view) throw Error('两张图的角度不同')
  const a = decodePNG(src), b = decodePNG(dst)
  if ([a,b].some(i => i.width !== 1600 || i.height !== 1600)) throw Error('同角度复测需使用 1600 × 1600 PNG')
  let before = 0, after = 0, pixels = 0, whiteChanged = 0, woodChanged = 0, clipped = 0
  for (let i = 0; i < a.data.length; i += 4) {
    const r = a.data[i], g = a.data[i+1], u = a.data[i+2]
    const R = b.data[i], G = b.data[i+1], B = b.data[i+2]
    if (a.data[i+3] !== 255 || b.data[i+3] !== 255) throw Error('请使用不透明白底图')
    if (r !== R || g !== G || u !== B) {
      if (r + g + u === 765) whiteChanged++
      if (g - u > 10 && r - g > 5) woodChanged++
    }
    if (r - g < 25 || u < g || r - u < 14 || g <= 34 || g >= 221) continue
    before += luminance(r,g,u)
    after += luminance(R,G,B)
    if (R === 255 && r < 255) clipped++
    pixels++
  }
  if (!pixels) throw Error('在基准图中没有识别到粉色包面')
  const ratio = after / before
  const matches = from.state === 'baseline' && Math.abs(ratio - spec.targetRatio) < 0.001 &&
    !whiteChanged && !woodChanged && !clipped
  return {from, to, pixels, before: before / pixels, after: after / pixels, ratio,
    whiteChanged, woodChanged, clipped, status: matches ? 'visual-check' : 'review'}
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2)
    if (args.length !== 2) throw Error('用法为 node scripts/s0290-exposure.cjs 提亮前.png 定稿.png')
    console.log(JSON.stringify(measure(...args), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = {spec, reference, applies, attach, instruction, identify, measure}
