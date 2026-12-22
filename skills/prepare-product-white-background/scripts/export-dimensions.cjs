'use strict'
const fs = require('node:fs')
const path = require('node:path')
const dimensionLayer = require('./dimension-layer.cjs')
const font = require('../assets/fonts/poppins-dimensions.json')
function run(args) {
  if (args.length !== 2 || !/\.svg$/i.test(args[1]))
    throw Error('node scripts/export-dimensions.cjs measurements.json marks.svg')
  const data = JSON.parse(fs.readFileSync(args[0],'utf8').replace(/^\uFEFF/, ''))
  if (!data || !Array.isArray(data.specs) || !data.specs.length) throw Error('缺少 specs 标注记录')
  for (const spec of data.specs) {
    for (const p of [spec.a,spec.b,...(spec.kind==='leader' ? [spec.extra] : [])])
      if (!Array.isArray(p) || p.length!==2 || !p.every(Number.isFinite)) throw Error('需要数字坐标 [x,y]')
    for (const key of ['gap','size','rise','side'])
      if (spec[key] !== undefined && !Number.isFinite(spec[key])) throw Error('需要数字 '+key)
  }
  const {svg,checks} = dimensionLayer(font,data)
  if (/\b(NaN|Infinity)\b/.test(svg)) throw Error('存在无效几何数据')
  const file=path.resolve(args[1])
  fs.writeFileSync(file,'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600" viewBox="0 0 1600 1600">\n'+svg+'\n</svg>\n',{flag:'wx'})
  console.log(JSON.stringify({file,checks},null,2))
}
if (require.main === module) {
  try { run(process.argv.slice(2)) } catch(e) { console.error(e.message); process.exitCode = 1 }
}
