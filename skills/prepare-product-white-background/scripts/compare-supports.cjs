'use strict'

// Visual QA only. The first entry supplies the reference. All coordinates refer
// to the displayed, EXIF-oriented picture, before any crop or normalization.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const sharp = require(require.resolve('sharp', { paths: [
  __dirname, process.cwd(), path.dirname(process.execPath), path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')
] }))

const {checkStraightEdges} = require('./support-edges.cjs')
const needsEdges = s => s.checkStraightEdges === true || s.profile === 'square-taper' || s.profile === 'round-taper'

function measure(samples) {
  if (!Array.isArray(samples) || samples.length < 2) throw Error('需要同机位实拍和至少一张待验图')
  return samples.map((s, i) => {
    const { left, right, top, bottom } = s || {}
    if (!s || typeof s.file !== 'string' || !s.file.trim() ||
        ![left, right, top, bottom].every(Number.isFinite) ||
        left < 0 || top < 0 || right <= left || bottom <= top)
      throw Error('第 ' + (i + 1) + ' 项的路径或取点无效')
    return { file: s.file, name: s.name || (i ? '待验图 ' + i : '实拍'),
      width: right - left, height: bottom - top, ratio: (bottom - top) / (right - left) }
  })
}

function xml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Opt in only for verified upright supports on a plain light catalog background.
// Measure both outside edges so taper, round ends and outline drawings are handled alike.
function checkVerticalAxis(data, info, s) {
  const width = s.right - s.left, height = s.bottom - s.top, cx = (s.left + s.right) / 2
  const start = Math.floor(cx - width * 0.76), end = Math.ceil(cx + width * 0.76)
  const review = reason => ({status: 'review', reason})
  if (start < 0 || end >= info.width || width < 8 || height < 16)
    return review('脚身两侧留白不足或分辨率太低，请人工核对')
  const sections = []
  // Leave the upper quarter clear of diagonal upholstery rails and their outlines.
  for (const fraction of [0.26, 0.38, 0.5, 0.64, 0.78, 0.9]) {
    const cy = Math.floor(s.top + height * fraction)
    const centers = []
    for (let y = cy - 1; y <= cy + 1; y++) {
      const tone = x => {
        const p = (info.width * y + x) * info.channels
        return Math.min(data[p], data[p+1], data[p+2])
      }
      const edge = (outside, step) => {
        // A sloping rail may enter the far end of the search strip. Stay
        // outside the upper leg and require a clean light run before scanning.
        if (needsEdges(s) && tone(outside)<235) {
          while ((cx-outside)*step > width*.56 && tone(outside)<235) outside+=step
          if ((cx-outside)*step <= width*.56 || tone(outside+step)<235 || tone(outside+2*step)<235) return null
        }
        const bg = tone(outside)
        if (bg < 235) return null
        let x = outside
        while ((cx - x) * step > 0 && tone(x) > bg - 30) x += step
        if ((cx - x) * step <= 0) return null
        const inside = Math.min(tone(x), tone(x+step), tone(x+2*step), tone(x+3*step))
        if (bg - inside < 50) return null
        const half = (bg + inside) / 2
        while (tone(x) > half && (cx - x) * step > 0) x += step
        const before = tone(x-step)
        if (before <= half || tone(x) > half) return null
        return x + 0.5 - step * (half - tone(x)) / (before - tone(x))
      }
      const l = edge(start, 1), r = edge(end, -1)
      if (l === null || r === null || r-l < width * 0.4 || r-l > width * 1.25)
        return review('截面不清晰或轮廓受遮挡，请放大核对')
      centers.push((l+r)/2)
    }
    sections.push({y: cy + 0.5, x: centers.sort((a,b) => a-b)[1]})
  }
  const xs = sections.map(p => p.x)
  const spreadPx = Math.max(...xs) - Math.min(...xs)
  const offsetPx = Math.max(...xs.map(x => Math.abs(x-cx)))
  // One source pixel allows for raster rounding, never for intentional splay.
  return {status: spreadPx <= 1 && offsetPx <= 1 ? 'aligned' : 'review',
    spreadPx, offsetPx, mountX: cx, sections}
}

async function compare(samples, base = process.cwd(), {alignFloor = false} = {}) {
  const rows = measure(samples)
  const tallest = Math.max(...rows.map(s => s.ratio))
  const common = Math.min(136, 420 / tallest)
  const gap = 16, pad = 20, header = 60, railY = 92
  const floorY = railY + Math.ceil(common * tallest)
  const panel = 280, height = floorY + 40
  const withEdges = samples.some(needsEdges)
  const W = pad * 2 + panel * rows.length + gap * (rows.length - 1), H = header + height + (withEdges ? 102 : 60)
  const layers = []
  let marks = ''
  for (const [i, row] of rows.entries()) {
    const s = samples[i], scale = common / row.width
    const {data, info} = await sharp(path.resolve(base, row.file)).rotate()
      .flatten({background: 'white'}).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject: true})
    if (s.right > info.width || s.bottom > info.height) throw Error('取点超出图像范围 ' + row.file)
    // Crop before resizing. A foot near the original edge can have white space
    // outside that image. Floor registration is for comparing the same leg across images.
    const x = (s.left + s.right) / 2 - panel / (2 * scale)
    const y = alignFloor ? s.bottom - floorY / scale : s.top - railY / scale
    const left = Math.max(0, Math.floor(x)), top = Math.max(0, Math.floor(y))
    const width = Math.min(info.width, Math.ceil(x + panel / scale)) - left
    const h = Math.min(info.height, Math.ceil(y + height / scale)) - top
    const sw = Math.max(1, Math.round(width * scale))
    const tile = await sharp(data, {raw: info}).extract({left, top, width, height: h})
      .resize(sw).png().toBuffer({resolveWithObject: true})
    const zoom = sw / width
    const mount = alignFloor ? floorY - row.height * zoom : railY
    const dx = Math.round(panel / 2 - ((s.left + s.right) / 2 - left) * zoom)
    const dy = Math.round(mount - (s.top - top) * zoom)
    const crop = {left: Math.max(0, -dx), top: Math.max(0, -dy),
      width: Math.min(sw, panel - dx) - Math.max(0, -dx),
      height: Math.min(tile.info.height, height - dy) - Math.max(0, -dy)}
    const px = pad + i * (panel + gap)
    layers.push({input: await sharp(tile.data).extract(crop).png().toBuffer(),
      left: px + Math.max(0, dx), top: header + Math.max(0, dy)})
    const cx = px + panel / 2
    marks += '<text x="' + cx + '" y="39" font-size="22" font-weight="bold">' + xml(row.name) + '</text>'
    let caption = '高宽比  ' + row.ratio.toFixed(2)
    if (s.checkVertical === true) {
      const axis = checkVerticalAxis(data, info, s)
      row.axis = axis
      const ink = axis.status === 'aligned' ? '#039a83' : '#dd5931'
      const topY = header + mount
      caption = axis.sections ? '中点横向跨度  ' + axis.spreadPx.toFixed(2) + ' px' : '需人工核对'
      marks += '<path d="M' + cx + ' ' + (topY-8) + 'v' + (row.height*zoom+16) +
        '" stroke="' + ink + '" stroke-width="1.5" stroke-dasharray="5 4"/>'
      for (const point of axis.sections || []) {
        const x = cx + (point.x - axis.mountX) * zoom
        const y = topY + (point.y - s.top) * zoom
        marks += '<circle cx="' + x + '" cy="' + y + '" r="2.4" fill="' + ink + '" stroke="white" stroke-width="0.8"/>'
      }
    }
    if (needsEdges(s)) {
      const edges = checkStraightEdges(data, info, s)
      row.edges = edges
      row.status = edges.status === 'straight' && (!row.axis || row.axis.status === 'aligned') ? 'pass' : 'review'
      const ink = row.status === 'pass' ? '#007867' : '#c54124'
      const value = part => part?.segment ? part.maxPx.toFixed(2) : '待核'
      const infoLine = '左 ' + value(edges.left) + '  右 ' + value(edges.right) +
        (edges.ridge ? '  棱 ' + value(edges.ridge) : '') + ' px'
      const note = row.status === 'pass' ? '已检查直段' : '需人工复核'
      for (const part of [edges.left,edges.right,edges.ridge]) {
        if (!part?.segment) continue
        const point = ([x,y])=>[cx+(x-(s.left+s.right)/2)*zoom,header+mount+(y-s.top)*zoom]
        const [from,to]=part.segment.map(point)
        const color = part.status === 'straight' ? '#097ba8' : '#c54124'
        marks += '<path d="M'+from.join(' ')+'L'+to.join(' ')+'" stroke="'+color+'" stroke-width="1.35" fill="none"/>'
        if (part.status !== 'straight') {
          const [x,y]=point(part.worst)
          marks += '<circle cx="'+x+'" cy="'+y+'" r="4" fill="none" stroke="#dc3019" stroke-width="2"/>'
        }
      }
      marks += '<text x="'+cx+'" y="'+(H-35)+'" font-size="16" fill="'+ink+'">'+infoLine+'</text>'
      marks += '<text x="'+cx+'" y="'+(H-11)+'" font-size="16" fill="'+ink+'">'+note+'</text>'
    }
    marks += '<text x="' + cx + '" y="' + (H - (withEdges ? 62 : 23)) + '" font-size="19">' + caption + '</text>'
    const floor = alignFloor || row.axis || row.edges ? row.height * zoom : rows[0].ratio * common
    for (const [offset, color] of [[0, '#356989'], [floor, '#047d68']]) {
      const py = header + Math.round(mount + offset)
      marks += '<path d="M' + px + ' ' + py + 'h44 M' + (px+panel-44) + ' ' + py + 'h44" stroke="' + color + '" stroke-width="2"/>'
    }
  }
  const overlay = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' +
    '<g fill="#28323b" text-anchor="middle" font-family="Microsoft YaHei, sans-serif">' + marks + '</g></svg>'
  layers.push({input: Buffer.from(overlay), left: 0, top: 0})
  const png = await sharp({create: {width: W, height: H, channels: 3, background: 'white'}})
    .composite(layers).removeAlpha().png().toBuffer()
  return {rows, png}
}

async function run(args) {
  const alignFloor = args[0] === '--align-floor'
  if (alignFloor) args = args.slice(1)
  if (args.length !== 2 || !/\.png$/i.test(args[1])) throw Error('node compare-supports.cjs [--align-floor] 取点.json 对照.png')
  const samples = JSON.parse(fs.readFileSync(args[0], 'utf8').replace(/^\uFEFF/, ''))
  const {rows, png} = await compare(samples, path.dirname(path.resolve(args[0])), {alignFloor})
  fs.writeFileSync(args[1], png, {flag: 'wx'})
  console.log(JSON.stringify({samples: rows, preview: path.resolve(args[1])}, null, 2))
}

if (require.main === module) run(process.argv.slice(2)).catch(e => {
  console.error(e.code === 'EEXIST' ? '对照图已存在，请另选输出路径' : e.message)
  process.exitCode = 1
})
module.exports = {measure, compare, checkVerticalAxis, checkStraightEdges}
