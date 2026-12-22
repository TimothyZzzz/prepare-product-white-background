'use strict'
// A comparison board for visual inspection. It never writes to the source assets.
const fs = require('node:fs')
const path = require('node:path')
const s0281 = require('./s0281-density.cjs')
const velvet = require('./velvet-density.cjs')
const fabric = require('./fabric-density.cjs')
const sharp = require(require.resolve('sharp', {paths: [__dirname, process.cwd(), path.dirname(process.execPath)]}))
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

async function compare(input, base = process.cwd()) {
  const familyRule = fabric.applies(input) ? fabric : velvet.applies(input) ? velvet : null
  if (familyRule === fabric && velvet.applies(input)) throw Error('麻布与绒布信息冲突，请核对目标面料和色号')
  input = (familyRule ?? s0281).comparison(input)
  const {swatch, rows, title, code = '', zoom = 1, width = 320, height = 220} = input
  if (![1, 2].includes(zoom) || ![width, height].every(x => Number.isInteger(x) && x > 0) ||
      !title || !swatch || !Array.isArray(rows) || !rows.length) throw Error('需要标题、原色样、取样区和 1 或 2 倍放大比例')
  const old = rows.some(r => r.before)
  if (old && !rows.every(r => r.before)) throw Error('返修核对时各行都须填写修改前的同一视图')
  const src = file => sharp(path.resolve(base, file)).toColourspace('srgb')
  const ref = await src(swatch).metadata()
  const density = Boolean(familyRule) || s0281.applies(input)
  const labels = ['原色样', '色样缩放参考', ...(density ? [familyRule ? familyRule.spec.referenceSku : '黑色定稿 · 疏密参考'] : []),
    ...(familyRule === velvet ? ['S0283 绒面'] : []), ...(old ? ['修改前'] : []), old ? '修改后' : '待验收成品']
  const W = width * zoom, H = height * zoom
  const gap = 14, left = 154, top = 149, rowH = H + gap
  const col = familyRule ? Math.max(128, W) : W
  const w = left + (col + gap) * labels.length + 20, h = top + rowH * rows.length + 60
  const text = (x, y, s, size, weight = 400, fill = '#233341', anchor = 'start') =>
    '<text x="' + x + '" y="' + y + '" font-family="Microsoft YaHei, Arial, sans-serif" font-size="' + size +
    '" font-weight="' + weight + '" fill="' + fill + '" text-anchor="' + anchor + '">' + esc(s) + '</text>'
  const layers = []
  const green = '#106956'
  const group = [text(34, 52, title, 30, 700), text(w - 34, 49, code, 20, 500, green, 'end'),
    '<path d="M34 79H' + (w - 34) + '" stroke="#bfccd6"/>',
    text(34, 121, '查看 ' + 100 * zoom + '%', 17, 500, '#516572')]
  labels.forEach((s, i) => group.push(text(left + (col + gap) * i + col / 2, 122, s,
    familyRule && col < 160 ? 16 : 20, 600, i === labels.length - 1 ? green : '#233341', 'middle')))
  async function part(file, rect, down = false) {
    let im = src(file).extract(rect)
    if (down) im = im.resize(width, height, {fit: 'fill', kernel: 'lanczos3'})
    let b = await im.png().toBuffer()
    if (zoom === 2) b = await sharp(b).resize(W, H, {kernel:'nearest'}).png().toBuffer()
    return b
  }
  // Use one complete swatch for the 1600 px calibration. Detail magnifies the same patch.
  async function familySwatch(r) {
    const size = Math.round(familyRule.normalizedPixels * r.magnification)
    const origin = (center, n, cut) => Math.max(0, Math.min(size - cut, Math.round(center / n * size - cut / 2)))
    const region = {left: origin(r.cx ?? ref.width / 2, ref.width, width),
      top: origin(r.cy ?? ref.height / 2, ref.height, height), width, height}
    const baseTile = await src(swatch).resize(familyRule.normalizedPixels, familyRule.normalizedPixels,
      {fit: 'fill', kernel: 'lanczos3'}).png().toBuffer()
    let tile = sharp(baseTile)
    if (size !== familyRule.normalizedPixels) tile = tile.resize(size, size, {kernel: 'lanczos3'})
    const b = await tile.extract(region).png().toBuffer()
    return zoom === 1 ? b : sharp(b).resize(W, H, {kernel: 'nearest'}).png().toBuffer()
  }
  for (const [i, r] of rows.entries()) {
    if (!r.file || !r.label || ![r.x, r.y].every(x => Number.isInteger(x) && x >= 0) ||
        !Number.isFinite(r.scale) || r.scale <= 0) throw Error('第 ' + (i + 1) + ' 行缺少视图、部位、坐标或参考比例')
    const y = top + rowH * i, band = y + H / 2
    group.push(text(34, band - 29, String(i + 1).padStart(2, '0'), 15, 600, green),
      text(34, band + 3, r.label, 19, 600), text(34, band + 34, r.view || '', 15, 400, '#516572'))
    const sample = s => {
      const rw = Math.round(width / s), rh = Math.round(height / s)
      return {left: Math.floor((r.cx ?? ref.width / 2) - rw / 2), top: Math.floor((r.cy ?? ref.height / 2) - rh / 2), width: rw, height: rh}
    }
    const rect = {left: r.x, top: r.y, width, height}
    const cells = [await part(swatch, sample(1)),
      familyRule ? await familySwatch(r) : await part(swatch, sample(r.scale), true)]
    if (density) {
      const m = await src(r.file).metadata()
      const canvas = (familyRule ?? s0281).spec.canvasPx
      if (m.width !== canvas || m.height !== canvas)
        throw Error((familyRule ? familyRule.spec.material : 'S0281') + ' 同倍率对照请使用原尺寸 1600 × 1600 成品')
      const mag = familyRule ? r.magnification : 1
      const cut = {width: Math.max(1, Math.round(width / mag)), height: Math.max(1, Math.round(height / mag))}
      cells.push(await part(r.densityFile, {left: r.referenceX ?? r.x, top: r.referenceY ?? r.y, ...cut}, mag !== 1))
      if (familyRule === velvet)
        cells.push(await part(r.surfaceFile, {left: r.surfaceX, top: r.surfaceY, ...cut}, mag !== 1))
    }
    if (old) cells.push(await part(r.before, rect))
    cells.push(await part(r.file, rect))
    cells.forEach((b, j) => layers.push({input:b, left:left + (col + gap) * j + Math.floor((col - W) / 2), top:y}))
  }
  group.push(text(34, h - 24, input.note || '按同一显示倍率查看。色样缩放仅作外观参考，保留原图光照。', 16, 400, '#516572'))
  layers.push({input:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' + group.join('') + '</svg>'), left:0, top:0})
  return sharp({create:{width:w, height:h, channels:3, background:'#ffffff'}}).composite(layers).removeAlpha().png().toBuffer()
}
if (require.main === module) {
  const [file, dest] = process.argv.slice(2)
  if (!file || !dest || !/\.png$/i.test(dest)) throw Error('node scripts/compare-material.cjs 取样.json 对照.png')
  const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  compare(input, path.dirname(path.resolve(file))).then(b => fs.writeFileSync(dest, b, {flag:'wx'})).catch(e => {
    console.error(e.message)
    process.exitCode = 1
  })
}
module.exports = {compare}
