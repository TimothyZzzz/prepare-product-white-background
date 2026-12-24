'use strict'

// Measure the apparent repeat on flat 128 px patches of a 1600 px product image.
const {transform} = require('./spectrum.cjs')
const side = 128, n = side * 4, half = n / 2
const win = Float64Array.from({length:side}, (_,i) => Math.sin(Math.PI * i / (side - 1)) ** 2)
const round = (x,k=3) => Number(x.toFixed(k))

function dominantWeave(patches) {
  if (!patches.length) return null
  const p = new Float64Array(n * (half + 1)), re = new Float64Array(n*n), im = new Float64Array(n*n)
  for (const patch of patches) {
    if (patch.length !== side*side) throw Error('麻布织纹检查需要 128 × 128 px 的平整布面')
    re.fill(0)
    im.fill(0)
    for (let y=0;y<side;y++) {
      for (let x=0;x<side;x++) re[y*n+x] = patch[y*side+x] * win[y] * win[x]
      transform(re, im, y*n, 1, n)
    }
    for (let x=0;x<=half;x++) {
      transform(re, im, x, n, n)
      for (let y=0;y<n;y++) {
        const u = y*n+x
        p[y*(half+1)+x] += re[u]**2 + im[u]**2
      }
    }
  }
  // Real input has conjugate symmetry. Search only one half of the 2-D spectrum.
  let peak=0, sum=0, cells=0, px=0, py=0
  for (let y=1;y<n;y++) {
    const v = (y<half ? y : y-n)/n
    if (Math.abs(v) <= 0.005) continue
    for (let x=0;x<=half;x++) {
      const r2 = (x/n)**2+v*v
      if (r2 <= 0.21**2 || r2 >= 0.48**2) continue
      const power = p[y*(half+1)+x]
      sum+=power
      cells++
      if (power>peak) { peak=power; px=x; py=y }
    }
  }
  if (sum<1e-8) return null
  const salience = peak*cells/sum
  // Weak noisy peaks should be inspected, never promoted to an accept/reject threshold.
  if (salience<10) return null
  const log = (x,y) => Math.log(p[(x<0 ? n-y : y)*(half+1)+Math.abs(x)] + 1e-14)
  const offset = (a,b,c) => Math.max(-.5, Math.min(.5, .5*(a-c)/(a+c-2*b+1e-14)))
  const center=log(px,py)
  const fx = (px + offset(log(px-1,py),center,log(px+1,py)))/n
  const fy = ((py<half ? py : py-n) + offset(log(px,py-1),center,log(px,py+1)))/n
  return {angleDeg:round(Math.atan(-fx/fy)*180/Math.PI,2),
    normalPx:round(1/Math.hypot(fx,fy)), verticalPx:round(1/Math.abs(fy)), salience:round(salience,1)}
}

function lab(rgb) {
  const [r,g,b] = rgb.map(x=>x/255).map(t=>t<=0.04045 ? t/12.92 : ((t+0.055)/1.055)**2.4)
  const d=6/29
  const f=t=>t>d**3 ? Math.cbrt(t) : t/(3*d*d)+4/29
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047)
  const y=f(.2126729*r+.7151522*g+.0721750*b)
  const z=f((.0193339*r+.1191920*g+.9503041*b)/1.08883)
  return [116*y-16,500*(x-y),200*(y-z)]
}

function colorDifference(rgb, referenceRgb) {
  const a=lab(rgb), b=lab(referenceRgb)
  return {deltaL:round(a[0]-b[0]),deltaAB:round(Math.hypot(a[1]-b[1],a[2]-b[2]))}
}

function compareWeave(patches, reference) {
  const actual = dominantWeave(patches)
  if (!actual) return {actual:null,reference,note:'主峰不清晰，换一块平整布面并按原图目检'}
  const diff = (actual.angleDeg-reference.angleDeg+270)%180-90
  return {actual, reference, angleDifferenceDeg:round(diff,2),
    normalDifferencePx:round(actual.normalPx-reference.normalPx)}
}

module.exports={dominantWeave, compareWeave, colorDifference}
