'use strict'

// S0281 shares one grain pitch across colorways. A PU swatch code alone is not a model ID.
const path = require('node:path')
const {viewName, outputName, detailRole, detailSample} = require('./output-name.cjs')
const spec = require('../references/s0281-density.json')
const views = new Set(spec.samples.map(s => s.view))

function applies(input) {
  const model = String(input.model ?? '').trim()
  const sku = String(input.sku ?? '').trim()
  if (model) return model.toUpperCase() === spec.model
  return Object.hasOwn(spec.swatchBySku, sku) || /(?:^|[\s_/-])S0281(?:$|[\s_/-])/i.test(sku)
}

function reference(view) {
  const name = viewName(view)
  // Additional catalog angles use the main view only to gauge texture pitch.
  return path.join(__dirname, '..', spec.referenceFolder, outputName(views.has(name) ? name : 'WBG-Angle-Main'))
}

function instruction(index, hasSwatch) {
  const color = hasSwatch ? 'the current SKU swatch and its product photos' : 'the approved current SKU evidence'
  return [
    'Use the same fine PU grain density for every S0281 colorway.',
    'Use an absolute base grain scale of ' + spec.baseScale + ' on the original swatch normalized to ' +
      spec.canvasPx + ' px square. Apply this scale once, before surface projection.',
    'Image ' + index + ' is the black S0281 grain spacing reference only. Use the specified scale when judging fine differences.',
    'Use ' + color + ' for color, grain character, luster and relief. Do not copy the black tone, camera, trim or construction from the density example.',
    'Keep closely spaced, irregular branching grooves on the back, arms, cushion, base and side panels wherever visible.',
    'Follow curvature and perspective, stop at seams and keep piping, studs and feet clean. Avoid large cracks, regular dots, tiled grain and smoothing the grain away.'
  ].join(' ')
}

// Keep the swatch and the approved full-chair density example in separate columns.
// Use the original crop size for both chairs. Allow different positions when framing shifts.
function comparison(input) {
  if (!applies(input)) return input
  const filter = input.views?.map(viewName)
  if ((filter?.some(detailRole) || detailRole(input.view)) && !input.rows?.length)
    throw Error('独立特写请按实际位置填写 rows、sourceView 和 magnification')
  const rows = input.rows ?? spec.samples.filter(s => !filter || filter.includes(s.view)).map(s => ({
    file: path.join(input.folder || '.', outputName(s.view)), label: s.label, view: s.location, x: s.x, y: s.y
  }))
  return {
    ...input,
    title: input.title || 'S0281   包面纹理密度核对',
    code: input.code || [input.sku, spec.swatchBySku[input.sku], '比例 ' + spec.baseScale].filter(Boolean).join(' / '),
    note: input.note || '黑色定稿仅供对照纹路疏密。比较同部位、同倍率的包面，新色的色相与光泽按本色样核对。',
    width: input.width ?? 236,
    height: input.height ?? 168,
    rows: rows.map(r => {
      const detail = detailSample(r, input)
      const supplied = r.sourceView || r.referenceView
      const view = viewName(supplied || path.basename(r.file || ''))
      if (!views.has(view) || (detail && !supplied))
        throw Error('S0281 请用 sourceView 指定对应的整椅四视图之一。自定义文件名可用 referenceView')
      const magnification = r.magnification ?? (detail ? undefined : 1)
      if (!Number.isFinite(magnification) || magnification <= 0)
        throw Error('请填写实际局部倍率 magnification，无法确定时按实拍目检')
      if ((r.referenceX != null || r.referenceY != null) &&
          ![r.referenceX, r.referenceY].every(v => Number.isInteger(v) && v >= 0))
        throw Error('请同时指定参考取样左上角的非负整数 referenceX 和 referenceY')
      const area = detail ? spec.samples.find(s => s.view === view) : r
      return {...r, scale: spec.baseScale, densityFile: reference(view), referenceView: view,
        referenceX: r.referenceX ?? area.x, referenceY: r.referenceY ?? area.y, magnification}
    })
  }
}

module.exports = {applies, reference, instruction, comparison, spec}
