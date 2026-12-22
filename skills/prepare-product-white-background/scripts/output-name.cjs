'use strict'
const path = require('node:path')
const {parseArgs} = require('node:util')

// Names belong to exports. Keep view IDs unchanged for template and camera lookup.
function viewName(value) {
  if (typeof value !== 'string') return ''
  const stem = value.trim().replace(/\.(?:png|jpe?g)$/i, '').replace(/^(?:AI-)+/i, '')
  return stem === '场景图用' ? 'AI场景图用' : stem
}

function outputName(value) {
  const view = viewName(value)
  if (!view || /[\\/:*?"<>|\x00-\x1f]/.test(view) || /^\.+$/.test(view))
    throw Error('请传入图型名或图片文件名，路径单独指定')
  const ext = value.trim().match(/\.(?:png|jpe?g)$/i)?.[0] || '.png'
  if (/^WBG-Material$/i.test(view)) return 'WBG-Material' + ext
  const stem = view === 'AI场景图用' ? '场景图用' : view
  return 'AI-' + stem + ext
}

// An SKU selects the destination directory. It never becomes part of a view ID or file stem.
function skuFolder(value) {
  const id = typeof value === 'string' ? value.trim()
    : Number.isSafeInteger(value) && value >= 0 ? String(value) : ''
  if (!id || id.endsWith('.') || /[\\/:*?"<>|\x00-\x1f]/.test(id) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(id))
    throw Error('请传入已核实的 SKU ID，目录路径另行指定')
  // These are project / factory identifiers in the D013577 SKU table.
  if (/^(?:D013577|S0216|S028[1235-9]|S029[023])$/i.test(id))
    throw Error('请使用「SKU明细」中目标颜色的 SKU ID，工厂型号填在 model 中')
  return id
}

function skuDirectory(parent, sku) {
  const dir = path.resolve(parent)
  if (sku === undefined) return dir // Explicit legacy path, e.g. a separate proof directory.
  const id = skuFolder(sku)
  return path.basename(dir) === id ? dir : path.join(dir, id)
}

function deliveryPath(sku, view) {
  const outputFolder = skuFolder(sku)
  const name = outputName(view)
  return {outputFolder, outputName: name, relativePath: outputFolder + '/' + name}
}

function outputArgs(args) {
  const {values, positionals} = parseArgs({args, options: {sku: {type:'string', multiple:true}}, allowPositionals:true})
  if (values.sku?.length > 1) throw Error('每次指定一个 SKU ID，不同款色请分别输出')
  const sku = values.sku === undefined ? undefined : skuFolder(values.sku[0])
  return {sku, args:positionals}
}

if (require.main === module) {
  try {
    const {sku, args} = outputArgs(process.argv.slice(2))
    if (!args.length) throw Error('node output-name.cjs --sku 42083717 WBG-Front Detail "WBG-Function (1)"')
    console.log(args.map(view => sku === undefined ? outputName(view) : deliveryPath(sku, view).relativePath).join('\n'))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = {outputName, viewName, skuFolder, skuDirectory, deliveryPath, outputArgs}

