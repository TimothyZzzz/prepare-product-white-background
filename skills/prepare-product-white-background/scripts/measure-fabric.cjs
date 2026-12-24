'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {compareWeave,colorDifference} = require('./fabric-weave.cjs')
const {parseArgs} = require('node:util')
const fabric = require('./fabric-density.cjs')
const {withSwatchEvidence,matchView} = require('./texture-profiles.cjs')
const {measure: measurePatches} = require('./measure-density.cjs')

function median(values) {
  const x = values.slice().sort((a,b) => a-b)
  return Number(((x[Math.floor((x.length-1)/2)] + x[Math.floor(x.length/2)]) / 2).toFixed(4))
}
// Compare the most visible near-horizontal threads on matching front-facing areas only.
// A Hann window limits the effect of crop edges. This is pixel pitch, not a physical thread count.
function verticalPitch(patches, side) {
  const win = Array.from({length:side}, (_,i) => Math.sin(Math.PI * i / (side - 1)) ** 2)
  const bins = []
  // Include the ~3.18 px vertical projection of oblique fine repeats.
  for (let bin = 336; bin < 630; bin++) {
    const omega = 2 * Math.PI * bin / (side * 10)
    const cos = win.map((w,i) => w * Math.cos(omega * i))
    const sin = win.map((w,i) => w * Math.sin(omega * i))
    let power = 0
    for (const data of patches) for (let x=0; x<side; x+=3) {
      let a = 0, b = 0
      for (let y=0; y<side; y++) {
        const v = data[y * side + x]
        a += cos[y] * v
        b += sin[y] * v
      }
      power += a * a + b * b
    }
    bins.push({period:Number((side * 10 / bin).toFixed(3)), power:power / patches.length / side})
  }
  if (!bins.some(b=>b.power>1e-8)) return null
  const peaks = bins.filter(({power},i) => i>0 && i<bins.length-1 &&
    power>bins[i-1].power && power>=bins[i+1].power)
  return peaks.sort((a,b) => b.power-a.power)[0]?.period ?? null
}
function measure(file, areas, input = {}) {
  if (input.swatch) {
    if (!fs.statSync(input.swatch,{throwIfNoEntry:false})?.isFile()) throw Error('找不到指定原色样')
    input=withSwatchEvidence(input,file=>path.resolve(file))
  }
  const rule = fabric.forInput(input), spec = rule.spec
  if (input.swatch && !spec.textureName && !fabric.applies(input)) throw Error('无法识别该原样，请提供已核实的麻布纹理名')
  if (spec.textureName && input.view && !matchView(spec,input.view))
    throw Error('请明确指定面料参考视图，可用 '+Object.keys(spec.views).join('、'))
  if (input.textureName && !spec.textureName && !fabric.applies(input)) throw Error('未识别此麻布纹理，请核对名称')
  const ref = !file || path.resolve(file) === path.resolve(rule.reference())
  if (!ref && !areas && spec.textureName) throw Error('检测新产品请按此视图提供取样点')
  const referencePitchPx = spec.pitchPx?.byView?.[spec.view] ?? {}
  const signals = new Map(), pitchPx = {}
  const collect = (data, {region}) => {
    if (!Object.hasOwn(referencePitchPx,region)) return
    if (!signals.has(region)) signals.set(region, [])
    signals.get(region).push(data)
  }
  const referenceOnly = ref && spec.sheetPx ? {...spec, canvasPx:spec.sheetPx} : spec
  const result = measurePatches(file ?? rule.reference(), areas ?? spec.samples, referenceOnly, spec.textureName ? collect : undefined)
  for (const [region, data] of signals) pitchPx[region] = verticalPitch(data, spec.referenceSamplePx)
  if (!spec.textureName) return result
  const regions = {}
  for (const region of new Set(result.patches.map(p => p.region))) {
    if (!region || !Object.hasOwn(spec.regions,region)) throw Error('请按 ' + spec.view + ' 填写 region，可选 ' + Object.keys(spec.regions).join('、'))
    const rows = result.patches.filter(p => p.region === region)
    regions[region] = {medianRgb:[0,1,2].map(c => median(rows.map(p => p.rgb[c]))),
      fineContrast:median(rows.map(p => p.fineContrast)), gradient:median(rows.map(p => p.gradient))}
  }
  const weave = {}, color = {}
  for (const [region, r] of Object.entries(regions)) {
    const reference = spec.weave?.[spec.view]?.[region]
    if (reference) weave[region] = compareWeave(signals.get(region) || [], reference)
    const rgb = r.medianRgb, other = spec.regions[region].medianRgb
    color[region] = {againstSameRegion:colorDifference(rgb,other),
      againstSwatch:colorDifference(rgb,spec.swatchMedianRgb)}
  }
  return {...result,textureName:spec.textureName,view:spec.view,referenceSku:spec.referenceSku,
    referenceSet:spec.referenceSet, referenceSwatch:spec.referenceSwatch, swatchMedianRgb:spec.swatchMedianRgb,
    scaleSource:spec.scaleSource, swatchVerification:spec.swatchVerification,
    ...(spec.swatchVerification==='review'?{review:'核对原样版本，比较基准仍为已登记的色样。'}:{}), color, weave,
    baseScale:spec.baseScale, normalizedPixels:rule.normalizedPixels, regions, referenceRegions:spec.regions, pitchPx, referencePitchPx,
    lighting:spec.lighting, note:'仅比较相近受光部位。明度差为实测减参考，色度差单列。normalPx 垂直于主细纹量，verticalPx 沿画面纵向量。参考图不决定机位和阴影。'}
}
if (require.main === module) {
  try {
    const {values,positionals} = parseArgs({options:{texture:{type:'string'}, view:{type:'string'}, swatch:{type:'string'}}, allowPositionals:true})
    if (![0,2].includes(positionals.length)) throw Error('用法为 node scripts/measure-fabric.cjs [--texture 完整纹理名] [--swatch 色样.png] [--view 视图] [成品.png 取样点.json]')
    const [image, areas] = positionals
    const input = {textureName:values.texture,swatch:values.swatch,view:values.view ?? image}
    const result = measure(image, areas ? JSON.parse(fs.readFileSync(areas, 'utf8').replace(/^\uFEFF/, '')) : undefined, input)
    console.log(JSON.stringify(result, null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = {measure}
