'use strict'
// Inspect originals in memory. Keep the former layout entry point safe for older callers.
const {createHash} = require('node:crypto')
const {inflateSync, crc32} = require('node:zlib')
const {decodePNG} = require('./color-match/png-io.js')
const signature = Buffer.from('89504e470d0a1a0a','hex')

function layout() {
  throw Error('四宫格已停用。请按 D1 和 D2 分别制作单张特写，再用 --check 检查成品')
}

// A gap that cuts across the entire frame in both directions separates four panels.
// Real upholstery and white corners alone are never evidence of a contact sheet.
function analyze({width, height, data}) {
  const occupiedX = new Uint8Array(width), occupiedY = new Uint8Array(height)
  const halves = [0,0,0,0]
  let pixels = 0
  for (let y=0, p=0; y<height; y++) for (let x=0; x<width; x++, p+=4) {
    if (data[p] === 255 && data[p+1] === 255 && data[p+2] === 255) continue
    occupiedX[x] = occupiedY[y] = 1
    halves[Number(x >= width/2)+2*Number(y >= height/2)]++
    pixels++
  }
  function divider(occupied) {
    let n=0
    for (let i=Math.floor(occupied.length*0.46); i<occupied.length*0.54; i++) {
      n = occupied[i] ? 0 : n + 1
      if (n >= Math.max(2,Math.floor(occupied.length*0.003))) return true
    }
    return false
  }
  const grid = halves.every(v=>v>width*height*0.001) && divider(occupiedX) && divider(occupiedY)
  return {grid, blank: pixels === 0}
}

function gridSource(bytes) {
  // Fast path for the old square PNG deliveries. Other formats still need visual review.
  if (bytes.length < 33 || !bytes.subarray(0,8).equals(signature)) return false
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20)
  if (w !== h || w < 320 || w > 3200 || bytes[28] !== 0) return false
  return analyze(decodePNG(bytes)).grid
}

function inspect(bytes, white = []) {
  if (bytes.length < 33 || !bytes.subarray(0,8).equals(signature) ||
      bytes.toString('ascii',12,16) !== 'IHDR') throw Error('请提供实际 PNG 原图')
  const problems = [], width=bytes.readUInt32BE(16), height=bytes.readUInt32BE(20)
  if (width!==1600 || height!==1600) throw Error('画布须为 1600 × 1600 px')
  if (bytes[24]!==8 || bytes[25]!==2) problems.push('请导出 8 位 RGB，不带透明通道')
  let srgb=false, profile=false, ppi=null, ended=false
  for (let i=8; i+12<=bytes.length;) {
    const n=bytes.readUInt32BE(i), type=bytes.toString('ascii',i+4,i+8), end=i+8+n
    if (end+4 > bytes.length) throw Error('PNG 数据不完整')
    if (crc32 && crc32(bytes.subarray(i+4,end)) !== bytes.readUInt32BE(end))
      throw Error('PNG 数据校验失败 '+type)
    const b=bytes.subarray(i+8,end)
    if (type==='sRGB' && n===1 && b[0]<=3) srgb=true
    if (type==='iCCP') {
      const k=b.indexOf(0)
      if (k<1 || b[k+1]!==0) throw Error('嵌入的色彩配置无法识别')
      const raw=inflateSync(b.subarray(k+2),{maxOutputLength:4*1024*1024})
      profile=raw.toString('ascii',16,20)==='RGB ' && /sRGB|IEC\s*61966/i.test(raw.toString('latin1').replaceAll('\0',''))
      if (!profile) problems.push('嵌入的 ICC 需核实为 sRGB')
    }
    if (type==='pHYs' && n===9 && b[8]===1)
      ppi=[b.readUInt32BE(0),b.readUInt32BE(4)].map(v=>Math.round(v*0.0254*100)/100)
    if (type==='tRNS') problems.push('请移除透明色设置')
    if (type==='acTL') problems.push('请导出单帧静态图')
    if (type==='IEND') {ended=true; break}
    i=end+4
  }
  if (!ended) throw Error('PNG 缺少结束块')
  if (!srgb && !profile) problems.push('缺少可识别的 sRGB 标记')
  if (!ppi || ppi.some(v=>Math.abs(v-300)>0.05)) problems.push('请两轴均按 300 ppi 导出')
  const image=decodePNG(bytes), {grid,blank}=analyze(image)
  if (grid) problems.push('检出贯穿的白色十字间隔，疑似旧四宫格')
  if (blank) problems.push('整张图为空白')
  const samples = white.map(([x,y])=>{
    if (![x,y].every(v=>Number.isInteger(v) && v>=0 && v<1600)) throw Error('背景坐标须为 0 至 1599 的整数')
    const p=(y*width+x)*4
    const rgb=Array.from(image.data.slice(p,p+3))
    if (rgb.some(v=>v!==255) || image.data[p+3]!==255) problems.push('指定的背景点 '+x+','+y+' 不是纯白')
    return {x,y,rgb}
  })
  return {width,height,ppi,srgb:srgb||profile,grid,samples,problems,
    pixelHash:createHash('sha256').update(image.data).digest('hex')}
}

module.exports={inspect,gridSource,layout}
if (require.main===module) require('./layout-sofa-detail.cjs').cli(process.argv.slice(2))
