'use strict'

// Match the material independently of the furniture model, camera and finish color.
const path = require('node:path')
const spec = require('../references/velvet-density.json')
const codes = new Set(spec.swatchCodes)
const normalizedPixels = Math.round(spec.canvasPx * spec.baseScale)
const family = /^(?:velvet(?:[_ -]绒布)?(?:[_ -]\d{8})?|绒布|天鹅绒)$/iu
const tokens = v => typeof v === 'string' ? v.trim().toLowerCase().split(/[\\/]/).map(s => s.trim()) : []
function isSwatch(value) {
  const parts = tokens(value)
  if (!parts.length) return false
  const prefix = parts.at(-1).split(/[_. -]/, 1)[0]
  return codes.has(prefix) || parts.some(s => family.test(s))
}

function applies(input) {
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
    'For all Velvet_绒布 colorways and models, apply a single absolute base velvet scale of ' +
      spec.baseScale + ' before surface projection. On a ' + spec.canvasPx + ' px full view, the normalized ' +
      spec.canvasPx + ' px swatch spans ' + normalizedPixels + ' px before foreshortening. Apply this scale once.',
    'Use image ' + index + ' only for short-pile fineness and subtle directional nap. Do not copy its grey hue, chair design, camera, pocket, wiring or feet.',
    'Follow ' + (hasSwatch ? 'the current approved swatch and product photos' : 'the current product evidence') +
      ' for the actual color, highlights, panel layout and pile direction.',
    'Keep dense soft fibers, gentle tonal variation and a diffuse velvet sheen. Turn the nap with the fabric on each curved panel.',
    'Preserve seams, piping, studs and the actual leg finish. Keep texture off hardware, wood and the background.',
    'Avoid enlarged grain, coarse weave, leather pores, repeating tiles, hard speckle, sharpening halos or flat blur.'
  ].join(' ')
}

function comparison(input) {
  if (!applies(input)) return input
  const rows = (input.rows ?? []).map(r => {
    const magnification = r.magnification ?? 1
    if (!Number.isFinite(magnification) || magnification <= 0) throw Error('请核对 Detail 的实际裁切倍率')
    const region = r.region || (/座垫|坐垫|坐面|座面/.test(r.label) ? 'seat' : /前框|底框|底座/.test(r.label) ? 'base' :
      /扶手|侧/.test(r.label) ? 'side' : 'back')
    const area = spec.samples.filter(s => s.region === region)[1]
    if (!area) throw Error('绒布参考区域可用 back、side、seat、base')
    return {...r, region, magnification, scale: spec.baseScale, densityFile: reference(),
      referenceX: r.referenceX ?? area.x, referenceY: r.referenceY ?? area.y}
  })
  // Show a real piece of the downsampled fabric. Never repeat or stretch it to fill a wider column.
  const limit = Math.min(normalizedPixels, ...rows.map(r => Math.floor(normalizedPixels * r.magnification)))
  return {...input, rows, width: Math.min(input.width ?? normalizedPixels, limit),
    height: Math.min(input.height ?? normalizedPixels, limit),
    title: input.title || 'Velvet 绒布密度核对',
    code: input.code || [input.sku, input.swatchCode, '比例 ' + spec.baseScale].filter(Boolean).join(' / '),
    note: input.note || '42060917 仅供核对绒面疏密。各色按原色样校色，细节按裁切倍率对照。'}
}

module.exports = {applies, reference, instruction, comparison, spec, normalizedPixels}
