'use strict'

// Read-only composition check for one exported image or one flat SKU directory.
const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { skuDirectory } = require('./output-name.cjs')

function inspect(target, options) {
  const app = options.app ? path.resolve(options.app) : path.join(__dirname, 'color-match')
  const core = require(path.join(app, 'color-core.js'))
  const io = require(path.join(app, 'png-io.js'))
  const file = skuDirectory(target, options.sku)
  const isDir = fs.statSync(file).isDirectory()
  const dir = isDir ? file : path.dirname(file)
  const names = fs.readdirSync(dir, { withFileTypes: true })
    .filter(x => x.isFile() && /\.(png|jpe?g)$/i.test(x.name)).map(x => x.name).sort()
  const template = /蓝框|构图模板|template|blue[-_ ]?frame|模板/i
  const local = names.filter(n => template.test(n) && /\.png$/i.test(n))
  if (!options.frame && local.length > 1) throw Error('发现多张项目模板，请用 --frame 指定本次模板')
  const src = options.frame ? path.resolve(options.frame)
    : local.length ? path.join(dir, local[0]) : path.join(app, '蓝框模板.png')
  let detected, warning
  try {
    const img = io.decodePNG(fs.readFileSync(src))
    detected = core.frameTemplateRect(core.buildGrid(img.data, img.width, img.height, 1024), {})
    if (!detected) warning = '模板未识别，已使用内置坐标'
  } catch (e) {
    warning = '模板读取失败，已使用内置坐标。' + e.message
  }
  const { x0, y0, x1, y1 } = detected || core.BUILTIN_FRAME
  const params = {
    composeFrame: { x0, y0, x1, y1 }, composeEnabled: true,
    composePressTol: 0.5, composeFitTol: 1, composeFillMin: 20, composeMinPressPixels: 8
  }
  const results = (isDir ? names : [path.basename(file)]).map(name => {
    const full = path.join(dir, name)
    const role = core.classifyFile(name, params).role
    const result = { name, role }
    if (full === src || template.test(name) || !core.DEFAULT_PARAMS.composeRoles.includes(role)) {
      return { ...result, checked: false, reason: '模板或不参与构图检查的角色' }
    }
    try {
      const p = core.paramsForRole(role, params)
      p.fileName = name
      const img = io.decodeImage(fs.readFileSync(full))
      const analysis = core.analyzeImage(img, p)
      const check = analysis.composition
      if (!check || !check.checked) {
        return { ...result, checked: false, review: true, reason: check?.label || '未执行构图检查' }
      }
      const { verdict, detail, margins, fill, pressPixels, frame, bbox } = check
      const record = { ...result, checked: true, verdict, detail, margins, fill, pressPixels, frame, bbox }
      // Retain the original verdict. Inspect the silhouette independently when the
      // removal of blue pixels changes the product boundary by more than fit tolerance.
      if (analysis.productMask && !analysis.blueFrame?.found) {
        const { w, h } = analysis.grid
        const mask = analysis.productMask
        const original = core.bboxOfMask(core.erodeMask(mask, w, h, 1), w, h) || core.bboxOfMask(mask, w, h)
        const dx = (frame.x1 - frame.x0) * params.composeFitTol / 100
        const dy = (frame.y1 - frame.y0) * params.composeFitTol / 100
        const fits = box => (box.x0 - frame.x0 <= dx && frame.x1 - box.x1 <= dx) ||
          (box.y0 - frame.y0 <= dy && frame.y1 - box.y1 <= dy)
        if (original && (bbox.x0 - original.x0 > dx || original.x1 - bbox.x1 > dx ||
            bbox.y0 - original.y0 > dy || original.y1 - bbox.y1 > dy || fits(original) !== fits(bbox))) {
          record.review = true
          record.beforeBlueRemoval = original
          record.reason = '去除蓝色像素使轮廓缩小或改变贴合结果，先核对实物边界，勿直接放大'
        }
      } else if (analysis.blueFrame?.found) {
        record.review = true
        record.reason = '疑似成品带有蓝框，检查模板是否已移除'
      }
      return record
    } catch (e) {
      return { ...result, checked: false, review: true, reason: e.message }
    }
  })
  return { template: detected ? src : 'builtin', warning, params, results }
}

if (require.main === module) {
  try {
    const { values, positionals } = parseArgs({
      options: { sku: { type: 'string', multiple: true }, app: { type: 'string' }, frame: { type: 'string' } },
      allowPositionals: true
    })
    if (positionals.length !== 1) throw Error('node check-frame.cjs <图片或目录> [--sku 42083717] [--frame 模板.png] [--app ColorMatch目录]')
    if (values.sku?.length > 1) throw Error('每次检查一个 SKU ID')
    const report = inspect(positionals[0], { ...values, sku: values.sku?.[0] })
    console.log(JSON.stringify(report, null, 2))
    if (report.warning || !report.results.some(r => r.checked) || report.results.some(r => r.review)) process.exitCode = 2
    else if (report.results.some(r => r.checked && r.verdict !== 'pass')) process.exitCode = 1
  } catch (e) {
    console.error('构图未检查。' + e.message)
    process.exitCode = 2
  }
}
module.exports = { inspect }
