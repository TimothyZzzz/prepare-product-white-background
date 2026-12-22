'use strict'

const fs = require('node:fs')
const {spec, reference} = require('./velvet-density.cjs')
const {measure: measurePatches} = require('./measure-density.cjs')
const {probe, review} = require('./velvet-stripes.cjs')

function measure(file = reference(), areas = spec.samples) {
  const observations = []
  const result = measurePatches(file, areas, spec, (values, area) => observations.push(probe(values, area)))
  return {...result, stripeReview: review(observations)}
}
if (require.main === module) {
  try {
    const [image, areas] = process.argv.slice(2)
    if (Boolean(image) !== Boolean(areas)) throw Error('用法为 node scripts/measure-velvet.cjs 成品.png 取样点.json，省略两个参数复测内置参考')
    const result = image ? measure(image, JSON.parse(fs.readFileSync(areas, 'utf8').replace(/^\uFEFF/, ''))) : measure()
    console.log(JSON.stringify(result, null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = {measure}
