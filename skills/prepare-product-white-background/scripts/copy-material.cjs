'use strict'

// The operator chooses the approved SKU swatch. Never infer a color from a filename search.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {outputName, skuDirectory, outputArgs} = require('./output-name.cjs')

function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function swatchName(source) {
  const ext = path.extname(source)
  if (!/^\.(?:png|jpe?g)$/i.test(ext)) throw Error('请选择核准的 PNG 或 JPEG 色样原文件')
  return outputName('WBG-Material' + ext)
}

function copyMaterial(source, directory, sku) {
  const src = path.resolve(source)
  const dir = skuDirectory(directory, sku)
  const name = swatchName(src)
  const target = path.join(dir, name)
  const info = fs.statSync(src)
  if (!info.isFile() || !info.size) throw Error('色样源文件为空或不可用')
  const sha256 = digest(src)
  fs.mkdirSync(dir, {recursive:true})
  const matches = fs.readdirSync(dir).filter(n => /^(?:AI-)*WBG-Material\.(?:png|jpe?g)$/i.test(n))
  if (matches.some(n => n !== name))
    throw Error('输出目录已有其他材质图，请先核对版本和命名 ' + matches.join(', '))
  const created = !matches.length
  if (created) fs.copyFileSync(src, target, fs.constants.COPYFILE_EXCL)
  if (!fs.lstatSync(target).isFile() || digest(target) !== sha256)
    throw Error('目标材质图与核准色样不一致，请复核 ' + target)
  return {source:src, file:target, bytes:info.size, sha256, created}
}

if (require.main === module) {
  try {
    const {args, sku} = outputArgs(process.argv.slice(2))
    if (args.length !== 2)
      throw Error('node scripts/copy-material.cjs --sku 42083717 "色样原文件" "成品父目录"')
    console.log(JSON.stringify(copyMaterial(args[0], args[1], sku), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}

module.exports = {copyMaterial, swatchName}
