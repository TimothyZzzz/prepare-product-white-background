'use strict'
// Read-only D1/D2 preflight. This entry point used to write a composite.
const fs = require('node:fs')
const path = require('node:path')
const {parseArgs} = require('node:util')
const {detailRole, outputName} = require('./output-name.cjs')
const {inspect, layout} = require('./detail-offline.cjs')
const usage = 'node scripts/layout-sofa-detail.cjs --check "AI-Detail(1).png" ["AI-Detail (2).png"]\n也可用 --white x,y 抽查单张成品的已知背景点。只读检查，四宫格已停用。'

function check(files, white=[]) {
  if (files.length<1 || files.length>2 || (white.length && files.length!==1)) throw Error(usage)
  const seen=new Set(), hashes=new Set()
  const results=files.map(file=>{
    const name=path.basename(file), role=detailRole(name)
    if (!role || name!==outputName(role)) return {file,problems:['文件名须为 AI-Detail(1).png 或 AI-Detail (2).png']}
    try {
      const {pixelHash,...r}=inspect(fs.readFileSync(file),white)
      if (seen.has(role)) r.problems.push('同一角色只能交付一张')
      if (hashes.has(pixelHash)) r.problems.push('与另一张的画面完全相同')
      seen.add(role)
      hashes.add(pixelHash)
      return {file,role,...r}
    } catch (e) {return {file,role,problems:[e.message]}}
  })
  return {checksOK:results.every(r=>!r.problems.length),manualReviewRequired:true,
    note:'仍需核对实拍、取景、材质和全部可见背景。抽样只代表指定的像素。',results}
}

function run(args) {
  if (!args.includes('--check')) throw Error(usage)
  const {values,positionals}=parseArgs({args,options:{check:{type:'boolean'},white:{type:'string',multiple:true}},allowPositionals:true})
  if (!values.check) throw Error(usage)
  const points=(values.white||[]).map(s=>{
    if (!/^\d+,\d+$/.test(s)) throw Error('坐标示例 --white 800,1550')
    return s.split(',').map(Number)
  })
  return check(positionals,points)
}

function cli(args) {
  try {
    const report=run(args)
    console.log(JSON.stringify(report,null,2))
    if (!report.checksOK) process.exitCode=1
  } catch (e) {
    console.error(e.message)
    process.exitCode=1
  }
}
module.exports={check,run,cli,layout}
if (require.main===module) cli(process.argv.slice(2))
