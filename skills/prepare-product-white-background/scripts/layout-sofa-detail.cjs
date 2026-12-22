'use strict'

// Arrange four already reviewed close-ups, in reading order. Never sample the reference product.
const fs = require('node:fs')
const path = require('node:path')
const {outputName, skuDirectory, outputArgs} = require('./output-name.cjs')
let sharp
try { sharp = require("sharp") } catch { /* use the included offline renderer */ }

const size = 1600
const width = 771
const height = 770
const radius = 65
const positions = [[12, 15], [817, 15], [12, 815], [817, 815]]
const mask = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
  '<rect width="100%" height="100%" rx="' + radius + '" fill="white"/></svg>'
)

async function layout(tiles) {
  if (tiles.length !== positions.length) throw Error('需要左上、右上、左下、右下四张已选好构图的近景')
  if (!sharp) return require("./detail-offline.cjs").layout(tiles, { size, width, height, radius, positions })
  const layers = []
  for (const [i, file] of tiles.entries()) {
    const [left, top] = positions[i]
    const tile = await sharp(file).rotate()
      .resize(width, height, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#F3F3F3' }).toColourspace('srgb').ensureAlpha()
      .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
    layers.push({ input: tile, left, top })
  }
  const canvas = sharp({ create: { width: size, height: size, channels: 3, background: '#FFFFFF' } })
  return canvas.composite(layers).removeAlpha().withMetadata({ density: 300 }).png().toBuffer()
}

async function run(argv) {
  const {args, sku} = outputArgs(argv)
  if (args.length !== 5 || (sku === undefined && !/\.png$/i.test(args[4])))
    throw Error('node layout-sofa-detail.cjs --sku 42083717 左上.png 右上.png 左下.png 右下.png "成品父目录"')
  const files = args.slice(0, 4).map(f => fs.realpathSync(f))
  const output = sku === undefined
    ? path.resolve(path.dirname(args[4]), outputName(path.basename(args[4])))
    : path.join(skuDirectory(args[4], sku), outputName('Detail'))
  if (new Set(files).size !== 4) throw Error('四格需要四份不同的局部取景')
  const data = await layout(files)
  fs.mkdirSync(path.dirname(output), {recursive:true})
  fs.writeFileSync(output, data, { flag: 'wx' })
  console.log(output)
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(e => {
    console.error(e.code === 'EEXIST' ? '请将新稿输出到新路径，避免覆盖现有文件' : e.message)
    process.exitCode = 1
  })
}
module.exports = { layout }
