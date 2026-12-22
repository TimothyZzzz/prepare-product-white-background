'use strict'

// Same-model, same-view diagnostic only. The first entry is the real photograph.
// Box = [left, top, width, height] in the EXIF-oriented source, including feet.
// back, arms and base are measured pixel widths, not physical measurements.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

function measure(samples) {
  if (!Array.isArray(samples) || samples.length < 2) throw Error('需要同款正面实拍与至少一张待验图')
  const rows = samples.map((s, i) => {
    const bad = () => Error('第 ' + (i + 1) + ' 张缺少有效的整件外框或对应部位读数')
    if (!s || typeof s.file !== 'string' || !s.file.trim() || !Array.isArray(s.box) ||
        s.box.length !== 4 || !s.box.every(Number.isSafeInteger)) throw bad()
    const [x, y, w, h] = s.box
    if (x < 0 || y < 0 || w < 1 || h < 1 ||
        ![s.back, s.arms, s.base].every(n => Number.isFinite(n) && n > 0 && n <= w)) throw bad()
    return { name: s.name || (i ? '待验图 ' + i : '实拍'), file: s.file, box: s.box,
      backToBase: s.back / s.base, backToArms: s.back / s.arms, aspect: w / h }
  })
  const ref = rows[0]
  for (const r of rows.slice(1)) {
    const a = r.backToBase - ref.backToBase, b = r.backToArms - ref.backToArms
    r.delta = { backToBase: a, backToArms: b, aspect: r.aspect - ref.aspect }
    r.note = a < 0 && b < 0 ? '两项比例均下降，复核远端收窄和前端放大'
      : a < 0 || b < 0 ? '两项变化不一致，复查取点、偏转和遮挡'
        : '两项比例未下降，继续核对轮廓、宽高和自然纵深'
  }
  return rows
}

async function render(samples, dir, output) {
  const rows = measure(samples)
  if (path.extname(output).toLowerCase() !== '.png') throw Error('请提供新的 PNG 校样路径')
  const sharp = require(require.resolve('sharp', { paths: [__dirname, process.cwd(), path.dirname(process.execPath),
    path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')] }))
  const large = Math.max(...rows.map(r => r.aspect))
  const height = Math.min(650, Math.floor(570 / large))
  if (height < 100 || rows.length > 12) throw Error('请分组输出，并确认外框为完整单椅')
  const col = Math.max(510, Math.ceil(height * large) + 60), W = col * rows.length, H = height + 164
  const layers = [], marks = []
  function label(x, y, str, size, weight = 400) {
    const text = String(str).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    marks.push('<text x="' + x + '" y="' + y + '" font-family="Microsoft YaHei, Arial, sans-serif" font-size="' +
      size + '" font-weight="' + weight + '" text-anchor="middle" fill="#352e2b">' + text + '</text>')
  }
  const pct = x => (100*x).toFixed(1) + '%'
  for (const [i,r] of rows.entries()) {
    const [left, top, width, h] = r.box, mid = i * col + col / 2
    const src = sharp(path.resolve(dir, r.file)).autoOrient()
    // Take a small amount of real background on every side without rescaling the product.
    const meta = await src.metadata()
    const shape = meta.autoOrient || meta
    if (left + width > shape.width || top + h > shape.height)
      throw Error('第 ' + (i + 1) + ' 张的外框超出显示方向的原图')
    const pad = Math.max(0, Math.min(Math.round(15 * h / height), left, top,
      shape.width - left - width, shape.height - top - h))
    const fullH = Math.round(height * (1 + 2 * pad / h))
    const { data, info } = await src.extract({left:left-pad, top:top-pad, width:width+2*pad, height:h+2*pad})
      .resize({height:fullH}).flatten({background:'white'}).png().toBuffer({resolveWithObject:true})
    layers.push({input:data, left:Math.round(mid-info.width/2), top:74-Math.round((fullH-height)/2)})
    if (i) marks.push('<path d="M' + i*col + ' 22 v' + (H-44) + '" stroke="#ddd8d3" stroke-width="2"/>')
    label(mid, 46, r.name, 28, 600)
    label(mid, height+119, '靠背宽 / 底座宽   ' + pct(r.backToBase), 21, 600)
    label(mid, height+148, '靠背宽 / 扶手外宽   ' + pct(r.backToArms), 18)
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' + marks.join('') + '</svg>'
  layers.push({input:Buffer.from(svg),left:0,top:0})
  const bytes = await sharp({create:{width:W, height:H, channels:3, background:'white'}})
    .composite(layers).removeAlpha().png().toBuffer()
  await fs.promises.writeFile(output, bytes, {flag:'wx'})
  return rows
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2)
  Promise.resolve().then(() => {
    if (!input || !output) throw Error('node compare-front-perspective.cjs samples.json proof.png')
    return render(JSON.parse(fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, '')), path.dirname(input), output)
  }).then(rows => console.log(JSON.stringify(rows, null, 2))).catch(e => {
    console.error(e.message)
    process.exitCode = 1
  })
}
module.exports = {measure, render}
