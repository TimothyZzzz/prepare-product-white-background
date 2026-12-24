'use strict'
// Use matching real views to check the light on a chair. Do not copy absolute exposure from other upholstery.
const fs = require('node:fs')
const path = require('node:path')
const round = x => Number(x.toFixed(4))
function measure({data,width,height}, {outer,lit,patch = 26}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || data.length !== width*height*3) throw Error('需要三通道 RGB 原图')
  if (!Array.isArray(outer) || outer.length !== 4 || outer.some(p => !Array.isArray(p) || p.length !== 2 ||
      !p.every(Number.isFinite) || p[0] < 0 || p[1] < 0 || p[0] >= width || p[1] >= height))
    throw Error('outer 按左上、右上、右下、左下填写扶手外侧的四角')
  if (!Array.isArray(lit) || lit.length !== 4 || !Number.isInteger(patch) || patch < 1)
    throw Error('lit 为邻近受光面 [x,y,宽,高]，patch 为取样边长')
  function mean([x,y,w,h]) {
    if (![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 || x+w>width || y+h>height)
      throw Error('取样越界，请检查实拍与成品各自的坐标或减小 patch')
    let sum = 0
    for (let b=y; b<y+h; b++) for (let a=x; a<x+w; a++) {
      const k = 3*(b*width+a)
      sum += .2126*data[k] + .7152*data[k+1] + .0722*data[k+2]
    }
    return sum/(w*h)
  }
  const grid = []
  for (let r=0; r<7; r++) {
    const row = [], v = (r+.5)/7
    for (let c=0; c<8; c++) {
      const u = (c+.5)/8
      const [x,y] = [0,1].map(k => Math.round((1-v)*((1-u)*outer[0][k]+u*outer[1][k]) +
        v*((1-u)*outer[3][k]+u*outer[2][k])))
      row.push(mean([x-Math.floor(patch/2),y-Math.floor(patch/2),patch,patch]))
    }
    grid.push(row)
  }
  const outside = grid.flat().reduce((s,n) => s+n,0)/56, nearby = mean(lit)
  if (nearby <= 0 || outside <= 0) throw Error('请避开纯黑与无细节区域')
  return {outerMean:round(outside),litMean:round(nearby),ratio:round(outside/nearby),grid:grid.map(row=>row.map(round))}
}
async function check(input, base = process.cwd()) {
  const sharp = require(require.resolve('sharp', {paths:[__dirname, process.cwd(), path.dirname(process.execPath)]}))
  const result = {}
  for (const id of ['photo','product','before']) {
    const entry = input[id]
    if (id === 'before' && !entry) continue
    if (!entry?.file) throw Error('请提供同机位实拍 photo 和成品 product')
    const {data,info} = await sharp(path.resolve(base,entry.file)).rotate().removeAlpha().toColourspace('srgb')
      .raw().toBuffer({resolveWithObject:true})
    result[id] = {file:entry.file,...measure({data,width:info.width,height:info.height},entry)}
  }
  result.note = 'ratio 为扶手外侧与本图相邻受光面亮度之比，仅用于核对明暗关系。依据同款光源、遮挡与反射判断，不能按其他产品或固定比值压暗整面。'
  return result
}
if (require.main === module) {
  const file = process.argv[2]
  if (!file) throw Error('用法为 node scripts/check-arm-light.cjs 取样.json')
  const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/,''))
  check(input,path.dirname(path.resolve(file))).then(result => console.log(JSON.stringify(result,null,2)))
    .catch(e => {console.error(e.message);process.exitCode=1})
}
module.exports = {measure,check}
