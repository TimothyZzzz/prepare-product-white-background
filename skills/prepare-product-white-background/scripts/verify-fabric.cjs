'use strict'

// Recompute all bundled fabric measurements from pixels. No customer files are required.
const assert=require('node:assert/strict')
const path=require('node:path')
const fabric=require('./fabric-density.cjs')
const named=require('./texture-profiles.cjs')
const {measure}=require('./measure-fabric.cjs')
const {review}=require('./review-seams.cjs')

function checkSeams(asJSON) {
  const name='seat-front-shallow.png'
  const dir=path.resolve(__dirname,'../assets/examples/S0293')
  const sha256=asJSON('references/package-files.json')['assets/examples/S0293/'+name]
  const files=[0,1].map(key=>({key,name,w:797,h:195,sha256}))
  const points=[[9,87,10,87],[15,88,17,88],[21,88,23,88]]
  const lines=[
    {status:'多余缝线',points,part:[2,3],targetOnly:true},
    {status:'漏线',points,drawnOn:'target'},
    {status:'线太淡',points},
    {status:'漏线',points},
    {status:'线太淡',points},
    {status:'断线',points,part:[1,4]},
    {status:'位置偏移',points:[[0,0,9,87],[0,1,797,88]]}
  ]
  const doc={format:'seam-review/v1',style:'S0293',sku:'42083771',files,
    regions:[{id:4,source:0,target:1,lines}],
    removals:[{regionId:4,lineIndex:1,file:name,sha256,size:[797,195],part:[2,3],points:[[17,88],[23,88]]}]}
  const before=JSON.stringify(doc)
  const check=(d=doc)=>review(d,dir,dir,{sku:42083771,model:'S0293',keep:['4:3']}).items
  const rows=check()
  assert.equal(JSON.stringify(doc),before)
  assert.deepEqual(rows.map(r=>r.decision),['remove-only','review','keep','trace','check-contrast','review','review'])
  assert.deepEqual(rows[0].targetPoints,doc.removals[0].points)
  assert(!rows[0].sourcePoints && !rows[1].targetPoints)
  assert.equal(check({...doc,removals:[]})[0].decision,'review')
  const target=structuredClone(doc)
  target.regions[0].lines[3].points=[[9,87,10,87],[9,87,17,88],[21,88,23,88]]
  assert.match(check(target)[3].warning,/锚点重合/)
  target.regions[0].lines[3].points[2]=[9,87,23,88]
  assert.equal(check(target)[3].decision,'review')
  for(const patch of [{sha256:'f'.repeat(64)},{w:800},{name:'../'+name}])
    assert(check({...doc,files:[files[0],{...files[1],...patch}]}).every(t=>t.decision==='review'))
  assert.equal(check({...doc,files:[{...files[0],h:1},files[1]]})[3].decision,'review')
  assert.throws(()=>check({...doc,sku:'42083717'}),/SKU/)
  assert.throws(()=>review(doc,dir,dir,{keep:['3:99']}),/线号/)
}

module.exports=function verifyFabric({build,base,fixed,all,key,read,asJSON}){
  const list=Object.entries(asJSON('references/texture-profiles.json')).filter(([,p])=>p.material==='Fabric_麻布')
  const count={profiles:list.length,views:0,patches:0,regions:0,axes:0}
  const manifest=asJSON('references/package-files.json')
  const expected=['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back','Detail','WBG-Function (1)','WBG-Function (2)','AI场景图用']
  assert.equal(new Set(list.map(([,p])=>p.swatchSha256)).size,13)
  for(const [name,p] of list) {
    const id=p.referenceSwatch, angled=['fapi','fajb'].includes(id)
    assert(read('references/fabric-density.md').includes(id))
    assert.equal(p.scaleSource,id==='facr'?'calibrated':'family-start')
    assert.match(p.swatchSha256,/^[a-f0-9]{64}$/)
    for(const input of [{swatchCode:id.toUpperCase()},{textureName:name.toUpperCase()},
      {swatch:p.swatchFile},{material:name},{swatch:p.referenceSet+'/WBG-Material.png'},
      ...(p.aliases||[]).map(textureName=>({textureName}))])
      assert.equal(named.resolve(input)?.textureName,name,JSON.stringify(input))
    assert.equal(named.resolve({details:[{role:'camera',file:p.swatchFile}]}),null)
    assert.throws(()=>named.resolve({textureName:name,swatchCode:id==='fapi'?'fabl':'fapi'}),/纹理名/)
    assert.deepEqual(Object.keys(p.views).sort(),[...expected].sort())
    for(const view of expected){
      const params={textureName:name,view}
      const record=p.views[view], rule=fabric.forInput(params)
      assert.equal(key(rule.reference()),record.referenceFile)
      assert(all.has(record.referenceFile))
      if(!record.sheetPx)assert.equal(manifest[record.referenceFile],record.sourceSha256)
      const m=measure(undefined,undefined,params)
      assert.equal(m.view,view)
      assert.deepEqual(m.regions,record.regions)
      assert.deepEqual(m.medians,record.referenceMedians)
      assert.deepEqual(m.pitchPx,p.pitchPx.byView[view]??{})
      assert.deepEqual(Object.keys(m.weave),Object.keys(p.weave[view]||{}))
      for(const row of Object.values(m.color)) {
        assert.deepEqual(row.againstSameRegion,{deltaL:0,deltaAB:0})
        assert(Object.values(row.againstSwatch).every(Number.isFinite))
      }
      for(const v of Object.values(m.weave)) {
        assert(v.actual && Math.abs(v.normalDifferencePx)<=0.001 && Math.abs(v.angleDifferenceDeg)<=0.02)
        assert.equal(Math.abs(v.actual.angleDeg)>20,angled)
        assert(angled ? v.actual.normalPx<2.34 && v.actual.verticalPx>3.1 : Math.abs(v.actual.angleDeg)<2)
        count.axes++
      }
      count.views++
      count.patches+=m.patches.length
      count.regions+=Object.keys(m.regions).length
    }
    const check=build({...fixed,model:'S0293',sku:'other-'+id,swatchCode:id,details:[],view:'WBG-Front'},base)
    assert(check.ready,check.reason)
    assert(check.prompt.includes('shallow tonal join') && check.prompt.includes('Never assign fixed RGB'))
    assert.equal(check.prompt.includes('Do not rotate the swatch'),angled)
    assert(!check.prompt.includes('design, proportions, color, materials and functional details'))
    if(id==='fapi')assert.deepEqual(check.density.swatchMedianRgb,[235,163,192])
  }
  assert.deepEqual(count,{profiles:13,views:104,patches:1105,regions:390,axes:26})
  // Angle, spacing, no signal and mismatched direction are independent checks.
  const {compareWeave}=require('./fabric-weave.cjs')
  const diagonal={normalPx:2.32,angleDeg:43,verticalPx:3.17}
  const signal=degrees=>Float64Array.from({length:128*128},(_,k)=>{
    const r=degrees*Math.PI/180
    return Math.cos(2*Math.PI*((k>>7)*Math.cos(r)-(k%128)*Math.sin(r))/diagonal.normalPx)
  })
  assert.equal(compareWeave([new Float64Array(128*128)],diagonal).actual,null)
  for(const angle of [43,-43,0]){
    const res=compareWeave([signal(angle)],diagonal)
    assert(Math.abs(res.actual.angleDeg-angle)<0.05)
    assert(Math.abs(res.normalDifferencePx)<0.002)
    assert(Math.abs(res.angleDifferenceDeg-(angle-43))<0.05)
  }
  const board=fabric.comparison({swatchCode:'falg',width:165,height:128,rows:[{view:'正面',region:'seat'}]})
  assert.deepEqual([board.width,board.height],[128,128])
  assert.equal(board.rows[0].referenceView,'WBG-Front')
  assert.throws(()=>fabric.comparison({swatchCode:'fapi',rows:[{view:'Detail',magnification:2}]}),/sourceView/)
  const known=path.resolve(base,fixed.details.find(d=>d.role==='swatch').file)
  const sample=measure(undefined,undefined,{swatch:known,view:'正面'})
  assert.equal(sample.swatchVerification,'matched')
  assert.equal(sample.referenceSwatch,'fadg')
  assert.throws(()=>measure(undefined,undefined,{textureName:'fapi',swatch:known}),/纹理名/)
  assert.throws(()=>measure(undefined,undefined,{textureName:'facr',view:'WBG-Size-EU'}),/视图/)
  assert.throws(()=>fabric.comparison({swatchCode:'fapi',rows:[{view:'Detail',sourceView:'typo',magnification:2}]}),/sourceView/)
  const seamGuides=asJSON('references/prompts/S0293-seams.json')
  for(const [view,guide] of Object.entries(seamGuides)){
    const input={...fixed,sku:42083771,model:'S0293',swatchCode:'facr',details:[],view}
    const result=build(input,base)
    assert(result.ready && result.prompt.includes(guide))
    assert(build({...input,model:undefined},base).prompt.includes(guide))
    assert(!build({...input,sku:42083717,model:'S0287'},base).prompt.includes(guide))
  }
  checkSeams(asJSON)
  console.log('13 色麻布 104 个视图、1105 块原尺寸取样、390 组区域指标及 26 组方向与间距复测通过。')
  console.log('S0293 四视图浅缝、标记版本、范围、保留段与去线方向检查通过。')
}
