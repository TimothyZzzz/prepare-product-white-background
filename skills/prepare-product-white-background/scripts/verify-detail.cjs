'use strict'
// Use the packaged sources in place. Never generate, upload or rewrite product images.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {viewName,outputName,detailRole}=require('./output-name.cjs')
const {run,layout}=require('./layout-sofa-detail.cjs')
const {gridSource}=require('./detail-offline.cjs')
const fabric=require('./fabric-density.cjs'),velvet=require('./velvet-density.cjs')
module.exports=function verifyDetail({build,base,all,key,read,asJSON}){
  const first=asJSON('references/S0287-D1.json'),second=asJSON('references/S0287-D2.json')
  for(const [role,id,aliases,job] of [
    ['D1','Detail',['D1','Detail-01','AI-Detail.png','AI-Detail (1).png','AI-Detail(1).png'],first],
    ['D2','Detail (2)',['D2','Detail-02','AI-Detail(2).png','AI-Detail (2).png'],second]
  ]){
    const name=role==='D1'?'AI-Detail(1).png':'AI-Detail (2).png'
    for(const alias of aliases){
      assert.equal(detailRole(alias),role)
      assert.equal(outputName(alias),name)
      assert.equal(viewName(alias),id)
    }
    const result=build(job,base)
    assert(result.ready,result.reason)
    assert.equal(result.role,role)
    assert.equal(result.outputName,name)
    assert.equal(result.relativePath,job.sku+'/'+name)
    assert.equal(result.images.length,job.details.length+2)
    assert.equal(result.density.referenceImage,result.images.length)
    assert.equal(result.density.referenceView,'WBG-Angle-Main')
    assert(result.images.every(f=>all.has(key(f)) && !/assets\/(templates|cameras)\//.test(key(f))))
    assert(result.prompt.includes(job.feature)&&result.prompt.includes(job.camera))
    assert(!result.prompt.includes('Maximize') && !result.prompt.includes('Image 2 is the camera'))
    assert.deepEqual(build({...job,view:name},base),result)
    for(const profile of ['fixed-sofa',undefined,'recliner']){
      const folder=profile==='fixed-sofa'?'single-sofa/':profile?'recliner/':''
      const template=read('references/prompts/'+folder+id+'.txt').trim()
      const r=build({...job,profile},base)
      assert(r.ready,r.reason)
      assert(r.prompt.replace(/\r\n/g,'\n').startsWith(template))
      for(const check of ['one independent','85–100 mm','30–45','1600 × 1600','300 ppi','#FFFFFF','sRGB','collage'])
        assert(template.includes(check),folder+id+' 缺少 '+check)
    }
    for(const skip of [{feature:''},{feature:'swatch'},{confirmed:false},{camera:''},
          {reference:job.main},{main:'../assets/templates/42074195/AI-Detail.png'},
          {main:'../assets/examples/S0281/publ/AI-Detail.png'},
          {main:'../assets/examples/S0287/fabric.png',details:[]},
          {missing:['原片']},{sourceView:'Detail'},{details:[{file:job.details[0].file,role:'camera',use:'old crop'}]}]){
      const r=build({...job,...skip},base)
      assert(!r.ready && r.images.length===0)
    }
    const row={file:'sku/'+name,sourceView:'WBG-Front',region:'seat',magnification:2}
    assert.throws(()=>fabric.comparison({swatchCode:'facr',rows:[{...row,sourceView:undefined}]}),/sourceView/)
    assert.throws(()=>fabric.comparison({swatchCode:'facr',rows:[{...row,magnification:undefined}]}),/magnification/)
    assert.throws(()=>velvet.comparison({swatchCode:'vllg',rows:[{...row,magnification:undefined}]}),/magnification/)
    const m=fabric.comparison({swatchCode:'facr',rows:[row]}).rows[0]
    assert.equal(m.referenceView,'WBG-Front')
    assert.equal(m.scale,0.33)
    const v=velvet.comparison({swatchCode:'vllg',rows:[row]}).rows[0]
    assert(v.magnification===2 && v.scale===0.08)
  }
  assert(!build(first,base).legFinish)
  const proof=build(second,base)
  assert.deepEqual(proof.legFinish,{legCode:'P280350892',mountedImages:[1],referenceImages:[4]})
  assert(proof.prompt.includes('Image 4 is the matching leg detail photograph for finish only'))
  assert(proof.prompt.includes('only the assembled chair in image 1'))
  assert(!build({...second,details:second.details.slice(0,-1)},base).ready)
  assert(!build({...second,distinct:false},base).ready)
  assert(!build({...second,feature:' '+first.feature.toUpperCase()},base).ready)
  // Synthetic routing test, no image generation or external sources.
  for(const seed of [first,second]){
    const task={...seed,model:'S0216',swatchCode:'spbl',materialFamily:undefined,legCode:undefined,changeLegFinish:false,details:[]}
    const target=build({...task,sku:'42083671'},base)
    const control=build({...task,sku:'42083672'},base)
    assert(target.ready && control.ready)
    assert(target.prompt.includes('silver-white') && !control.prompt.includes('silver-white'))
  }
  const seam=build({...first,model:'S0293',sku:'42083771',details:[],swatchCode:'facr'},base)
  assert(seam.ready && seam.prompt.includes('No added horizontal stitch row'))
  const old=path.resolve(base,'../assets/templates/42074195/AI-Detail.png')
  assert.throws(()=>layout([]),/四宫格/)
  assert.throws(()=>run(['a','b','c','d','result']),/四宫格/)
  assert(gridSource(fs.readFileSync(old)))
  const report=run(['--check',old])
  assert(!report.checksOK && report.manualReviewRequired && report.results[0].problems.some(x=>x.includes('文件名')))
  for(const name of ['AI-Detail (1).png','AI-Detail(2).png'])
    assert(run(['--check',name]).results[0].problems.some(x=>x.includes('文件名')))
  assert(!run(['--check','Detail.png']).checksOK)
  assert.throws(()=>run(['--check',old,old,'--white','10,10']),/white/)
  assert.throws(()=>run(['--check',old,'--white','bad']),/坐标/)
  console.log('D1、D2 独立取景、六份提示词、实拍分工、材质倍率、命名及旧拼版拦截通过。')
}
