'use strict'

// Same-size, seam-free 128 px crops. Use normalized contrast and gradients to compare rendered fabric detail.
const fs = require('node:fs')
const {decodePNG} = require('./color-match/png-io.js')
const round = value => Math.round(value * 10000) / 10000
const radius = 4
const weights = Array.from({length: 2 * radius + 1}, (_, k) => Math.exp(-0.5 * ((k - radius) / 1.2) ** 2))
const sum = weights.reduce((s, v) => s + v, 0)
const kernel = weights.map(v => v / sum)

function sample(image, area, spec, onResidual) {
  const {x, y, label} = area
  const side = spec.referenceSamplePx
  if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n + side <= spec.canvasPx))
    throw Error('取样点须为成品左上角起算的整数坐标，取样框不得越界')
  const a = new Float64Array(side * side), filtered = new Float64Array(a.length)
  const center = (side - 1) / 2
  const counts = spec.textureName ? Array.from({length:3}, () => new Uint32Array(256)) : null
  let mean = 0, dx = 0, dy = 0
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const k = ((y + j) * image.width + x + i) * 4
    if (image.data[k + 3] !== 255) throw Error('请避开透明区')
    if (counts) for (let c=0;c<3;c++) counts[c][image.data[k+c]]++
    const luma = 0.2126 * image.data[k] + 0.7152 * image.data[k + 1] + 0.0722 * image.data[k + 2]
    a[j * side + i] = luma
    mean += luma
    dx += luma * (i - center)
    dy += luma * (j - center)
  }
  mean /= a.length
  if (mean <= 0) throw Error('纯黑采样区无法归一化')
  const slope = 12 / (a.length * (side * side - 1))
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++)
    a[j * side + i] -= mean + slope * (dx * (i - center) + dy * (j - center))

  if (onResidual) onResidual(a, area)

  // Ignore four pixels around the patch so every Gaussian neighborhood stays inside the same material.
  for (let j = 0; j < side; j++) for (let i = radius; i < side - radius; i++) {
    const k = j * side + i
    for (let t = -radius; t <= radius; t++) filtered[k] += a[k + t] * kernel[t + radius]
  }
  let fine = 0, grad = 0
  for (let j = radius; j < side - radius; j++) for (let i = radius; i < side - radius; i++) {
    const k = j * side + i
    let smooth = 0
    for (let t = -radius; t <= radius; t++) smooth += filtered[k + t * side] * kernel[t + radius]
    fine += (a[k] - smooth) ** 2
    grad += ((a[k] - a[k + 1]) ** 2 + (a[k] - a[k + side]) ** 2) / 2
  }
  const normalized = v => round(Math.sqrt(v) * 145 / mean / (side - 2 * radius))
  const patch = {label, x, y, luma: round(mean), fineContrast: normalized(fine), gradient: normalized(grad)}
  if (counts) {
    patch.region = area.region
    patch.rgb = counts.map(channel => {
      let n = 0, lo = -1
      for (let v=0; v<256; v++) {
        n += channel[v]
        if (lo === -1 && n * 2 >= a.length) lo = v
        if (n * 2 > a.length) return (lo + v) / 2
      }
    })
  }
  return patch
}

function measure(file, areas, spec, onResidual) {
  const side = spec.referenceSamplePx
  const img = decodePNG(fs.readFileSync(file))
  if (img.width !== spec.canvasPx || img.height !== spec.canvasPx) throw Error('请使用 1600 × 1600 PNG 原图')
  if (!Array.isArray(areas) || !areas.length) throw Error('请提供当前视图的平坦包面取样坐标')
  const patches = areas.map(area => sample(img, area, spec, onResidual))
  const median = key => {
    const v = patches.map(p => p[key]).sort((a, b) => a - b)
    return round((v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2)
  }
  return {file, patchSize: side, patches, medians: {fineContrast: median('fineContrast'), gradient: median('gradient')}}
}
module.exports = {measure}
