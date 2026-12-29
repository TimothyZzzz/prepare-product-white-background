'use strict'

// Match the material independently of the furniture model, camera and finish color.
const path = require('node:path')
const {detailSample} = require('./output-name.cjs')
const named = require('./texture-profiles.cjs')
const spec = require('../references/fabric-density.json')
const codes = new Set(spec.swatchCodes)
const normalizedPixels = Math.round(spec.canvasPx * spec.baseScale)
const family = /^(?:fabric[_ -]麻布(?:[_ -]\d{8})?|麻布)$/iu
const tokens = v => typeof v === 'string' ? v.trim().toLowerCase().split(/[\\/]/).map(s => s.trim()) : []
function isSwatch(value) {
  const parts = tokens(value)
  if (!parts.length) return false
  const prefix = parts.at(-1).split(/[_. -]/, 1)[0]
  return codes.has(prefix) || parts.some(s => family.test(s))
}

function applies(input) {
  if (named.applies(input)) return true
  if ([input.materialFamily, input.material, input.fabric, input.swatchCode, input.materialCode,
      input.code, input.swatch].some(isSwatch)) return true
  return Array.isArray(input.details) && input.details.some(d =>
    d?.role === 'swatch' && [d.file, d.materialFamily, d.material, d.code, d.swatchCode].some(isSwatch))
}

function reference() {
  return path.resolve(__dirname, '..', spec.referenceFile)
}

function instruction(index, hasSwatch) {
  return [
    'For this Fabric_麻布 without a named calibration, use a single absolute base weave scale of ' + spec.baseScale +
      '. Normalize the original square swatch to ' + spec.canvasPx + ' px. One swatch spans ' + normalizedPixels +
      ' px on a ' + spec.canvasPx + ' px full view before projection. Apply the scale once.',
    'Use image ' + index + ' only for the spacing of the fine interwoven warp and weft. Keep the current product geometry and camera.',
    'Use ' + (hasSwatch ? 'the approved current swatch' : 'the verified current fabric') +
      ' for the actual hue, lightness, thread character, motifs and sheen. Preserve the observed pattern size separately from yarn pitch.',
    'Keep slight natural thread variation. Align the yarn with the grain of each cut fabric panel. Foreshorten on receding surfaces and wrap at curves.',
    'Keep seams, piping, wood and hardware clean. Avoid a coarse grid, moire, repeated patches, flat blur, velvet nap or leather grain.',
    'Do not inherit the reference chair, grey color, footrest, side pocket, arm profile or feet.'
  ].join(' ')
}

function comparison(input) {
  const calibrated = named.forInput(input)
  if (calibrated) return calibrated.comparison(input)
  if (!applies(input)) return input
  const rows = (input.rows ?? []).map(r => {
    const magnification = r.magnification ?? (detailSample(r, input) ? undefined : 1)
    if (!Number.isFinite(magnification) || magnification <= 0) throw Error('请核对实际局部倍率 magnification')
    const region = r.region || (/座垫|坐垫|坐面|座面/.test(r.label) ? 'seat' : /前框|底框|底座/.test(r.label) ? 'base' :
      /扶手|侧/.test(r.label) ? 'side' : 'back')
    const area = spec.samples.filter(s => s.region === region)[1]
    if (!area) throw Error('麻布参考区域可用 back、side、seat、base')
    return {...r, region, magnification, scale: spec.baseScale, densityFile: reference(),
      referenceX: r.referenceX ?? area.x, referenceY: r.referenceY ?? area.y}
  })
  // Show a real piece of the downsampled fabric. Never repeat or stretch it to fill a wider column.
  const limit = Math.min(normalizedPixels, ...rows.map(r => Math.floor(normalizedPixels * r.magnification)))
  return {...input, rows, width: Math.min(input.width ?? normalizedPixels, limit),
    height: Math.min(input.height ?? normalizedPixels, limit),
    title: input.title || 'Fabric 麻布密度核对',
    code: input.code || [input.sku, input.swatchCode, '比例 ' + spec.baseScale].filter(Boolean).join(' / '),
    note: input.note || '42051375 只用于核对织纹疏密。各色按原色样校色，细节按裁切倍率对照。'}
}

function forInput(input) {
  return named.forInput(input) ?? module.exports
}

module.exports = {applies, forInput, reference, instruction, comparison, spec, normalizedPixels}
