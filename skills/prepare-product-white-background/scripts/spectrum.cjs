'use strict'

// Radix-2 Fourier transform of one row or column, in place.
function transform(re, im, origin, step, size) {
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
module.exports = {transform}
