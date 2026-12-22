'use strict'

// Examine only 128 px, plane-detrended flat regions of a 1600 px master.
// Directional energy is a cue for inspection. Seams, real pleats and light falloff need a human check.
const size = 128
const taper = Float64Array.from({length: size}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)))
const round = v => Math.round(v * 10000) / 10000

// Radix-2 Fourier transform of one row or column, in place.
function transform(re, im, origin, step) {
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const l = origin + i * step, r = origin + j * step
      const a = re[l], b = im[l]
      re[l] = re[r]
      im[l] = im[r]
      re[r] = a
      im[r] = b
    }
  }
  for (let half = 1; half < size; half *= 2) for (let k = 0; k < half; k++) {
    const c = Math.cos(-Math.PI * k / half), s = Math.sin(-Math.PI * k / half)
    for (let i = k; i < size; i += 2 * half) {
      const l = origin + i * step, r = l + half * step
      const a = re[r] * c - im[r] * s, b = re[r] * s + im[r] * c
      re[r] = re[l] - a
      re[l] += a
      im[r] = im[l] - b
      im[l] += b
    }
  }
}

function probe(residual, {x, y, label, region, magnification = 1}) {
  if (residual.length !== size ** 2) throw Error('绒面方向检查需要 128 × 128 px 的平坦区域')
  const re = Float64Array.from(residual, (v, i) => v * taper[i % size] * taper[Math.floor(i / size)])
  const im = new Float64Array(re.length)
  for (let i = 0; i < size; i++) transform(re, im, i * size, 1)
  for (let i = 0; i < size; i++) transform(re, im, i, size)

  // Exclude illumination gradients and use half the spectrum (real-valued input).
  // Angular moments distinguish parallel lines from crossed strokes. Radius is in cycles per patch.
  const bands = [9, 19, 31, 46, 64].map(end => ({end, power: 0, peak: 0, c2: 0, s2: 0, c4: 0, s4: 0}))
  for (let j = 0; j < size / 2; j++) for (let i = 0; i < size; i++) {
    const u = i < size / 2 ? i : i - size, r = Math.hypot(u, j)
    if ((!j && u < 0) || r < 2.3 || r >= size / 2) continue
    const index = j * size + i
    const w = re[index] ** 2 + im[index] ** 2
    const cos = (u * u - j * j) / (r * r), sin = 2 * u * j / (r * r)
    const b = bands.find(bin => r < bin.end)
    b.power += w
    b.peak = Math.max(b.peak, w)
    b.c2 += w * cos
    b.s2 += w * sin
    b.c4 += w * (cos * cos - sin * sin)
    b.s4 += 2 * w * cos * sin
  }
  const [broad, , grain, brush, fine] = bands
  const total = bands.reduce((n, b) => n + b.power, 0)
  const fraction = (n, d) => d > 0 ? n / d : 0
  const direction = b => fraction(Math.hypot(b.c2, b.s2), b.power)
  const broadAngle = (Math.atan2(broad.s2, broad.c2) * 90 / Math.PI + 270) % 180
  const crossed = fraction(Math.hypot(brush.c4, brush.s4), brush.power)
  const ratio = Math.sqrt(fraction(grain.power, fine.power))
  const reasons = []
  if (magnification !== 1) reasons.push('detail-scale')
  else if (total < 1e-6) reasons.push('insufficient-texture')
  else {
    // Relative energy floor avoids triggering on an essentially empty high-frequency band.
    if (bands.some((b, i) => b.power > 0.005 * total &&
      (b.peak / b.power > (i === 0 ? 0.40 : 0.12) || (i > 0 && direction(b) > 0.65))))
      reasons.push('periodic-lines')
    if (crossed >= 0.30 && ratio > 1.7 && brush.power > 0.01 * total) reasons.push('crossed-strokes')
  }
  return {x, y, label, region, broadAngle: round(broadAngle), alignment: round(direction(broad)),
    crossed: round(crossed), grainRatio: round(ratio), reasons}
}

function review(patches) {
  // A single broad streak may just be shading. Look for its direction in a separate nearby crop.
  const rows = patches.map(p => ({...p, reasons: [...p.reasons]}))
  const broad = rows.filter(p => p.alignment >= 0.55 && !p.reasons.includes('detail-scale'))
  for (const p of broad) {
    if (broad.some(q => {
      const distance = Math.hypot(p.x - q.x, p.y - q.y)
      const angle = Math.abs(p.broadAngle - q.broadAngle)
      return (!p.region || !q.region || p.region === q.region) && distance >= size * 0.75 &&
        distance <= size * 4 && Math.min(angle, 180 - angle) <= 18
    })) p.reasons.push('parallel-bands')
  }
  const flagged = rows.filter(p => p.reasons.length).length
  return {status: flagged ? 'review' : 'visual-check', flagged, patches: rows}
}
module.exports = {probe, review}
