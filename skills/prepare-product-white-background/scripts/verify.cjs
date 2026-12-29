'use strict'
// Read-only package checks. No shell, external services or installs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const file=p=>path.join(root,p)
const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
const read=p=>fs.readFileSync(file(p),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')
const asJSON=p=>JSON.parse(read(p))
const key=p=>path.relative(root,p).split(path.sep).join('/')
function verify(){
 const manifest=asJSON('references/package-files.json')
 const paths=Object.keys(manifest)
 const all=new Set([...paths,'references/package-files.json'])
 let links=0
 const errors=[]
 for (const p of paths) {
   if(!p||path.isAbsolute(p)||p.includes('\\')||p.split('/').some(s=>s==='.'||s==='..'||!s))throw Error('非法清单路径 '+p)
   try {
     const f=file(p)
     if(!fs.statSync(f).isFile()||key(fs.realpathSync(f)).startsWith('../'))throw Error('资源不在包内')
     if(hash(fs.readFileSync(f))!==manifest[p])throw Error('文件内容已变更')
   }catch(e){errors.push(p+'  '+e.message)}
 }
 if(errors.length)throw Error(errors.join('\n'))
 const skill=read('SKILL.md')
 const top=/^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: ("[^\n]+")\n---\n/.exec(skill)
 assert(top,'SKILL.md 头部格式无效')
 assert.equal(top[1],asJSON('package.json').name)
 const desc=JSON.parse(top[2])
 assert(top[1].length<=64&&desc.trim()&&desc.length<=1024&&!/[<>]/.test(desc),'名称或说明长度不符')
 assert(read('agents/openai.yaml').includes('$'+top[1]),'启动指令和名称不符')
 for(const p of paths){
   if(p.endsWith('.json'))asJSON(p)
   if(!p.endsWith('.md'))continue
   for(const hit of read(p).matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)){
     const [ref,anchor]=hit[1].split('#')
     if(/^https?:/.test(ref))continue
     const t=ref?key(path.resolve(path.dirname(file(p)),decodeURIComponent(ref))):p
     assert(all.has(t),p+' 引用未收录文件 '+t)
     if(anchor) {
       const headings=read(t).split('\n').filter(l=>/^#+ /.test(l)).map(l=>l.replace(/^#+ /,'').replaceAll(' ','-').toLowerCase())
       assert(headings.includes(decodeURIComponent(anchor).toLowerCase()),t+' 缺少标题 '+anchor)
     }
     links++
   }
 }
 console.log('文件完整性通过，共 '+(paths.length+1)+' 个文件，'+links+' 处文档引用。')
 const {build}=require('./build-prompt.cjs')
 const {outputName}=require('./output-name.cjs')
 for(const id of ['Detail','WBG-Angle (1)','WBG-Function (2)','WBG-Size-EU','WBG-Size-US','WBG-Size-Silhouette']){
    const n=id==='Detail'?'AI-Detail(1).png':'AI-'+id+'.png'
    assert.equal(outputName(id),n)
    assert.equal(outputName(n),n)
 }
 assert.equal(outputName('AI场景图用'),'AI-场景图用.png')
 const {swatchName} = require('./copy-material.cjs')
 for(const name of ['WBG-Material','WBG-Material.png','AI-WBG-Material.png','AI-AI-wbg-material.png'])
    assert.equal(outputName(name),'WBG-Material.png')
 assert.equal(outputName('AI-WBG-Material.JPEG'),'WBG-Material.JPEG')
 assert.equal(swatchName('original swatch [01].png'),'WBG-Material.png')
 assert.equal(swatchName('original color.JPG'),'WBG-Material.JPG')
 assert.throws(()=>swatchName('data.json'))
 assert(!build({view:'WBG-Material'},file('references')).ready)
 console.log('材质图命名、原扩展名及独立复制流程检查通过。')
 const {skuFolder,skuDirectory,deliveryPath,outputArgs}=require('./output-name.cjs')
 const skuRoot=path.resolve('S0287')
 for(const id of ['42083717',42083717]){
   const dir=skuDirectory(skuRoot,id)
   assert.equal(dir,path.join(skuRoot,'42083717'))
   assert.equal(skuDirectory(dir,id),dir)
   assert.deepEqual(deliveryPath(id,'AI-WBG-Front.png'),{
     outputFolder:'42083717',outputName:'AI-WBG-Front.png',relativePath:'42083717/AI-WBG-Front.png'
   })
   assert.equal(deliveryPath(id,'AI-WBG-Material.JPG').relativePath,'42083717/WBG-Material.JPG')
   assert.equal(deliveryPath(id,'Detail').relativePath,'42083717/AI-Detail(1).png')
 }
 assert.notEqual(skuDirectory(skuRoot,'42083716'),skuDirectory(skuRoot,'42083717'))
 assert.equal(deliveryPath('000102','WBG-Function (1)').relativePath,'000102/AI-WBG-Function (1).png')
 assert.equal(deliveryPath('42083717','AI场景图用').relativePath,'42083717/AI-场景图用.png')
 assert.equal(skuDirectory(skuRoot),skuRoot)
 assert.deepEqual(outputArgs(['--sku','42083717','WBG-Front']),{sku:'42083717',args:['WBG-Front']})
 assert.throws(()=>outputArgs(['--sku','42083716','--sku','42083717','WBG-Front']))
 for(const bad of [null,undefined,'','  ','..','.','../x','x/y','x\\y','S0287','D013577','NUL','C:','123.',-1,1.1])
    assert.throws(()=>skuFolder(bad))
 console.log('SKU 分目录、文件名、前导零及重复路径检查通过。')
 const {label}=require('./layout-silhouette.cjs')
 assert.equal(label.text,'180-185 cm')
 const {decodePNG}=require('./color-match/png-io.js')
 const stamp=decodePNG(fs.readFileSync(file('references/templates/height-180-185.png')))
 assert.deepEqual([stamp.width,stamp.height],[label.width,label.height])
 assert(label.left>=29 && label.top>=29 && label.left+stamp.width<=1570 && label.top+stamp.height<=1570)
 for(const ref of ['SKILL.md','references/wbg-size-silhouette.md','references/prompts/WBG-Size-Silhouette.txt'])assert(read(ref).includes(label.text),ref)
 assert(read('references/prompts/WBG-Size-Silhouette.txt').includes(label.text+' tall'))
 console.log('坐姿模特身高、标注模板和蓝框位置检查通过。')
 const {inspect}=require('./check-frame.cjs')
 const {decodeJPEG}=require('./color-match/png-io.js')
 const base=file('references')
 require('./verify-detail.cjs')({build,base,all,key,read,asJSON})
 for(const name of ['S0287-main','42071203-main','42071203-back']){
    const entry=asJSON('references/'+name+'.json'),result=build(entry,base)
    assert(result.ready&&result.prompt.includes('weak perspective'),name+' 未就绪 '+result.reason)
    assert(result.images.every(f=>all.has(key(f))),name+' 依赖包外路径')
    assert(!build({...entry,confirmed:false},base).ready)
 }
 const paint87=asJSON('references/S0287-main.json')
 const fixed87=build(paint87,base)
 assert(fixed87.ready && key(fixed87.images[4])==='assets/examples/S0287/supports/4583.png')
 assert.deepEqual(fixed87.legFinish,{legCode:'P280350892',mountedImages:[1],referenceImages:[5]})
 assert(!fixed87.prompt.includes('S0285 mounted turned feet'))
 // Unrelated camera and material tests below do not request a leg finish change.
 const fixed={...paint87,changeLegFinish:false,legCode:undefined,details:paint87.details.filter(d=>d.role!=='leg-finish')}
 assert.equal(fixed.model,'S0287')
 assert.equal(fixed.sku,'42083717')
 assert(!build({...fixed,sku:fixed.model},base).ready)
 assert(!build({...fixed,sku:'../wrong'},base).ready)
 assert.equal(build({...fixed,sku:42083717},base).relativePath,'42083717/AI-WBG-Angle-Main.png')
 for(const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back']){
    const r=build({...fixed,view,details:[]},base)
    assert(r.ready&&key(r.images[1])==='assets/templates/42074195/'+view+'.png',view+' 机位错误')
    assert.equal(r.outputName,'AI-'+view+'.png')
    assert.equal(r.outputFolder,fixed.sku)
    assert.equal(r.relativePath,'42083717/'+r.outputName)
    assert(r.prompt.includes('perpendicular to the floor') && r.prompt.includes('never exaggerate near-to-far'))
    assert.deepEqual(build({...fixed,view:r.outputName,details:[]},base),r)
    assert(!r.prompt.includes('S0281 rear arm junctions'))
    const material=build({...fixed,view,details:[fixed.details[0],fixed.details[1]]},base)
    assert(material.ready && material.prompt.includes('Image 4 is the approved material swatch'))
    assert(material.prompt.includes('pattern connectivity') && material.prompt.includes('fine weave'))
    assert(!r.prompt.includes('approved material swatch'))
 }
 const velvet=require('./velvet-density.cjs')
 const vs=velvet.spec
 assert.equal(vs.baseScale,0.08)
 assert.equal(velvet.normalizedPixels,128)
 assert.equal(vs.referenceSku,'42060917')
 assert(all.has(key(velvet.reference())))
 assert.equal(vs.surfaceReference.model,'S0283')
 assert(all.has(key(velvet.surfaceReference())))
 assert.equal(new Set(vs.swatchCodes).size,vs.swatchCodes.length)
 assert(vs.swatchCodes.length >= 15 && vs.swatchCodes.includes('vllg'))
 for (const id of vs.swatchCodes) {
   assert(velvet.applies({swatchCode:id.toUpperCase()}))
   assert(velvet.applies({details:[{role:'swatch',file:'samples/'+id+'_color.png'}]}))
   for (const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back']) {
     const task={...fixed,model:'other',sku:'test-'+id,view,swatchCode:id,details:[]}
     const r=build(task,base)
     assert(r.ready && r.density.material===vs.material && r.density.baseScale===0.08)
     assert.equal(r.density.referenceSku,vs.referenceSku)
     assert.equal(r.images[r.density.referenceImage-1],velvet.reference())
     assert.equal(key(r.images[1]),'assets/templates/42074195/'+view+'.png')
     assert(!r.images.includes(velvet.surfaceReference()))
     assert(r.prompt.includes('parallel bands') && r.prompt.includes('200% inspection'))
     assert(r.prompt.includes('absolute base velvet scale of 0.08') && r.prompt.includes('128 px'))
     assert(!r.prompt.includes('Judge scale from product photos') && !r.prompt.includes('PU grain density'))
   }
 }
 assert(velvet.applies({details:[{role:'swatch',file:'D:\\library\\Velvet_绒布_20260416\\new.png'}]}))
 assert(velvet.applies({swatch:'library/Velvet_绒布/unknown.png'}))
 assert(velvet.applies({materialFamily:'Velvet_绒布'}))
 for (const task of [{model:'S0283',sku:'42083690'},{swatchCode:'publ'},{materialFamily:'Shiny_pu'},
   {material:'烫金布'},{material:'麻布'},{main:'Velvet_绒布/source.png'},
   {details:[{role:'camera',file:'vllg_example.png'}]},{swatch:'NotVelvet_绒布/example.png'}])
   assert(!velvet.applies(task))
 const velTask={...fixed,sku:42083690,model:'S0283',materialFamily:vs.material,details:[fixed.details[0]]}
 const vr=build(velTask,base)
 assert(vr.ready && vr.density.referenceImage===velTask.details.length+3)
 assert(!build({...velTask,details:fixed.details},base).ready,'已登记的麻布原样不能当作绒布传入')
 assert(!vr.prompt.includes('approved material swatch'))
 assert.equal(vr.images.filter(x=>x===velvet.reference()).length,1)
 for(const view of ['WBG-Material','Detail','WBG-Size-EU','WBG-Size-Silhouette'])assert(!build({...velTask,view},base).ready)
 const testBoard=velvet.comparison({swatchCode:'vllg',width:320,height:220,rows:[
   {label:'坐垫前侧',scale:0.34},{region:'back',scale:0.21,magnification:1.285}]})
 assert(testBoard.rows.every(r=>r.scale===0.08 && r.densityFile===velvet.reference()))
 assert.equal(testBoard.rows[0].region,'seat')
 assert.equal(testBoard.rows[1].magnification,1.285)
 assert.deepEqual([testBoard.width,testBoard.height],[128,128])
 assert(testBoard.rows.every(r=>r.surfaceFile===velvet.surfaceReference() && vs.surfaceReference.samples.some(p=>
   p.region===r.region && p.x===r.surfaceX && p.y===r.surfaceY)))
 const measureVelvet=require('./measure-velvet.cjs').measure
 const refVelvet=measureVelvet()
 assert.deepEqual(refVelvet.medians,vs.referenceMedians)
 assert.equal(refVelvet.stripeReview.flagged,0)
 const sampleVelvet=measureVelvet(velvet.surfaceReference(),vs.surfaceReference.samples)
 assert.equal(sampleVelvet.stripeReview.status,'visual-check')
 assert.equal(sampleVelvet.stripeReview.patches.length,12)
 const {probe,review}=require('./velvet-stripes.cjs')
 const field=fn=>Float64Array.from({length:128**2},(_,i)=>fn(i%128,Math.floor(i/128)))
 const stripe=(u,v)=>field((x,y)=>Math.sin(2*Math.PI*(u*x+v*y)/128))
 for(const [u,v] of [[4,0],[0,16],[13,13],[-24,24],[0,38]]){
   const flags=review([probe(stripe(u,v),{x:0,y:0})])
   assert(flags.status==='review' && flags.patches[0].reasons.includes('periodic-lines'))
 }
 const stroke=t=>Math.cos(2*Math.PI*16*t/128)+0.75*Math.sin(2*Math.PI*25*t/128)+0.22*Math.cos(2*Math.PI*36*t/128)
 const crossField=field((x,y)=>stroke(x+y)+stroke(x-y))
 assert(probe(crossField,{x:0,y:0}).reasons.includes('crossed-strokes'))
 const aBand=probe(stripe(5,0),{x:0,y:0,region:'side'})
 assert(review([aBand,{...aBand,x:160}]).patches.every(p=>p.reasons.includes('parallel-bands')))
 assert(!review([aBand,{...aBand,x:160,region:'seat'}]).patches.some(p=>p.reasons.includes('parallel-bands')))
 assert(!review([aBand,aBand]).patches.some(p=>p.reasons.includes('parallel-bands')))
 assert(probe(field(()=>0),{x:0,y:0}).reasons.includes('insufficient-texture'))
 assert(probe(stripe(8,0),{x:0,y:0,magnification:1.285}).reasons.includes('detail-scale'))
 assert.throws(()=>probe(new Float64Array(10),{x:0,y:0}),/128/)
 let seed=807
 const randomNap=field(()=>((seed=seed*16807%2147483647)/2147483647-0.5))
 assert.equal(review([probe(randomNap,{x:0,y:0})]).status,'visual-check')
 console.log('S0283 绒面取样、纵横与斜纹、相邻明暗带、无纹理及特写倍率检查通过。')
 for(const p of ['SKILL.md','references/velvet-density.md','references/generation.md'])assert(read(p).includes('0.08'))
 console.log('Velvet_绒布 '+vs.swatchCodes.length+' 色四视图、跨款匹配、0.08 比例、特写与 42060917 取样复测通过。')

 const pink=require('./s0290-exposure.cjs')
 const referencePink=pink.reference()
 const pinkTask={...fixed,model:'S0290',sku:'42083748',swatchCode:'vlpi',materialFamily:vs.material,details:[]}
 assert.equal(pink.spec.targetRatio,1.10)
 assert(all.has(key(referencePink)))
 assert.deepEqual(pink.identify(fs.readFileSync(referencePink)),{view:'WBG-Front',state:'approved'})
 assert.throws(()=>pink.measure(referencePink,referencePink),/已经提亮/)
 for(const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back']){
   const task={...pinkTask,view}
   const r=build(task,base)
   assert(r.ready && r.density.baseScale===0.08 && r.exposure.mode==='match')
   assert(r.prompt.includes('10% higher mean linear-light luminance') && r.prompt.includes('1.10x'))
   assert.equal(r.images[r.exposure.referenceImage-1],referencePink)
   assert.equal(r.images[r.density.referenceImage-1],velvet.reference())
   assert.equal(r.images.filter(f=>f===referencePink).length,1)
   const saved=build({...task,sku:42083748,exposureApplied:true},base)
   assert.equal(saved.exposure.mode,'preserve')
   assert(!saved.prompt.includes('10% higher') && saved.prompt.includes('Do not lift it again'))
 }
 const reused=build({...pinkTask,view:'WBG-Front',main:referencePink},base)
 assert(reused.ready && reused.exposure.mode==='preserve' && reused.exposure.referenceImage===1)
 assert.equal(reused.images.filter(f=>f===referencePink).length,1)
 assert(pink.applies({sku:42083748,model:'s0290',swatchCode:'VLPI'}))
 for(const wrong of [{sku:'42083690'},{sku:'42083749'},{model:'S0283'},{swatchCode:'vllg'},
   {materialFamily:'Fabric_麻布'},{details:[{role:'swatch',file:'vllg_lightgrey.png'}]}])
   assert(!pink.applies({...pinkTask,...wrong}))
 for(const other of [{sku:'42083749'},{model:'S0283'},{swatchCode:'vllg'}]){
   const r=build({...pinkTask,...other},base)
   assert(r.ready && !r.exposure && !r.images.includes(referencePink) && !r.prompt.includes('10% higher'))
 }
 for(const view of ['WBG-Material','Detail','WBG-Size-EU','WBG-Size-Silhouette'])
   assert(!build({...pinkTask,view},base).ready)
 for(const doc of ['SKILL.md','references/velvet-density.md','references/generation.md','references/d013577-s0290.md'])
   assert(read(doc).includes('42083748') && read(doc).includes('10%'))
 console.log('S0290 粉色 42083748 的 10% 提亮、保留定稿、参考图去重和跨 SKU 隔离检查通过。')

 const fabricRule=require('./fabric-density.cjs')
 const specF=fabricRule.spec
 const fabricsByName=asJSON('references/texture-profiles.json')
 const namedFabric=Object.values(fabricsByName).filter(p=>p.material===specF.material)
 assert.equal(specF.material,'Fabric_麻布')
 assert.equal(specF.baseScale,0.34)
 assert.equal(fabricRule.normalizedPixels,544)
 assert.equal(specF.referenceSku,'42051375')
 assert(all.has(key(fabricRule.reference())))
 assert.equal(new Set(specF.swatchCodes).size,specF.swatchCodes.length)
 assert(specF.swatchCodes.includes('falg') && specF.swatchCodes.includes('fadg'))
 for (const id of specF.swatchCodes) {
   assert(fabricRule.applies({swatchCode:id.toUpperCase()}))
   assert(fabricRule.applies({details:[{role:'swatch',file:'samples/'+id+'_color.png'}]}))
   for (const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back']) {
     const r=build({...fixed,model:'other',sku:'test-'+id,view,swatchCode:id,details:[]},base)
     const isCream = id === 'facr'
     const expected = fabricRule.forInput({swatchCode:id,view})
     const registered = namedFabric.find(p=>p.referenceSwatch===id)
     if(registered) {
       assert.equal(r.density.referenceSet,registered.referenceSet)
       assert.equal(r.density.referenceSwatch,id)
       assert.equal(r.density.referenceView,view)
       assert.deepEqual(r.density.swatchMedianRgb,registered.swatchMedianRgb)
       assert.deepEqual(r.density.weave,registered.weave)
       assert.equal(key(r.images[r.density.referenceImage-1]),registered.views[view].referenceFile)
     } else assert.equal(expected.reference(),fabricRule.reference())
     assert(r.ready && r.density.material===specF.material && r.density.baseScale===(isCream ? 0.33 : 0.34))
     assert.equal(r.density.referenceSku,registered ? registered.referenceSku : specF.referenceSku)
     assert.equal(r.images[r.density.referenceImage-1],expected.reference())
     assert.equal(key(r.images[1]),'assets/templates/42074195/'+view+'.png')
     assert(r.prompt.includes((registered&&!isCream ? 'Start with a base weave scale of ' : 'absolute base weave scale of ')+(isCream ? '0.33' : '0.34')) && r.prompt.includes(isCream ? '528 px' : '544 px'))
     assert(!r.images.includes(velvet.reference()) && !r.prompt.includes('PU grain density'))
     assert(!r.prompt.includes('parallel bands') && !r.images.includes(velvet.surfaceReference()))
   }
 }
 assert(fabricRule.applies({details:[{role:'swatch',file:'D:\\library\\Fabric_麻布_20260421\\future.png'}]}))
 assert(fabricRule.applies({swatch:'library/Fabric_麻布/unknown.png'}))
 assert(fabricRule.applies({materialFamily:specF.material}))
 for(const task of [{model:'S0282',sku:'42083681'},{swatchCode:'vllg'},{materialFamily:'Shiny_pu'},
   {material:'烫金布'},{material:'fabric'},{main:'Fabric_麻布/source.png'},
   {details:[{role:'camera',file:'falg_example.png'}]},{swatch:'NotFabric_麻布/example.png'}])
   assert(!fabricRule.applies(task))
 const fTask={...fixed,sku:42083681,model:'S0282',materialFamily:specF.material}
 const fr=build(fTask,base)
 assert(fr.ready && fr.density.referenceImage===fixed.details.length+3)
 assert(fr.prompt.includes('Image 4 is the approved material swatch'))
 assert.equal(fr.density.swatchVerification,'matched')
 assert.equal(fr.density.referenceSwatch,'fadg')
 assert.equal(fr.images.filter(x=>x===fabricRule.forInput({swatchCode:'fadg'}).reference()).length,1)
 assert.equal(fr.images.includes(fabricRule.reference()),false)
 assert(!build({...fTask,swatchCode:'vllg'},base).ready)
 for(const view of ['WBG-Material','Detail','WBG-Size-EU','WBG-Size-Silhouette'])assert(!build({...fTask,view},base).ready)
 const boardF=fabricRule.comparison({swatchCode:'fabr',width:165,height:128,rows:[
   {label:'坐垫前侧',scale:0.54},{region:'back',scale:0.21,magnification:1.28}]})
 assert(boardF.rows.every(r=>r.scale===0.34 && r.densityFile===fabricRule.reference()))
 assert.equal(boardF.rows[0].region,'seat')
 assert.equal(boardF.rows[1].magnification,1.28)
 assert.deepEqual([boardF.width,boardF.height],[165,128])
 assert.deepEqual(require('./measure-fabric.cjs').measure().medians,specF.referenceMedians)
 for(const p of ['SKILL.md','references/fabric-density.md','references/generation.md'])assert(read(p).includes('0.34'))
 console.log('Fabric_麻布 '+specF.swatchCodes.length+' 色四视图、跨款匹配、默认 0.34 比例、特写与 42051375 取样复测通过。')
 require('./verify-fabric.cjs')({build,base,fixed,all,key,read,asJSON})
 const creamName='Fabric_麻布_facr_cream_米白'
 const creamRef='42051272'
 const creamFile='D:\\library\\Fabric_麻布_20260421\\facr_cream_米白_[RGB 218-204-178]_20260415.png'
 const storedCream=asJSON('references/texture-profiles.json')[creamName]
 assert.equal(storedCream.material,specF.material)
 assert.equal(storedCream.referenceSwatch,'facr')
 assert.equal(storedCream.swatchSha256,'0dd7dc38ed097c5cc4a48b0a42a91baa19853802ecaaee5213ba078a5e43b09c')
 for(const input of [{textureName:creamName},{swatchCode:'FACR'},{swatch:creamFile},{material:creamName},
       {details:[{role:'swatch',file:creamFile}]},{swatch:'facr_cream_米白.png'},
       {textureName:' Fabric_麻布_FACR_cream_米白 ',swatchCode:'facr'}]){
   assert(fabricRule.applies(input))
   const selected=fabricRule.forInput(input)
   assert.equal(selected.spec.textureName,creamName)
   assert.equal(selected.spec.referenceSku,creamRef)
   assert.equal(selected.spec.baseScale,0.33)
   assert.equal(selected.normalizedPixels,528)
 }
 for(const input of [{sku:42083771,model:'S0293'}, {color:'米白',product:'cream'}, {swatchCode:'fabr'},
     {textureName:'Fabric_麻布_facr2_cream_米白'}, {swatch:'facr2_cream_米白.png'},
     {details:[{file:creamFile,role:'camera'}]}, {materialFamily:'Fabric_麻布',color:'奶油色'}]){
   assert.equal(fabricRule.forInput(input).spec.referenceSku,'42051375')
 }
 const byName={...fixed,model:'unrelated',sku:'another-product',textureName:creamName,details:[]}
 for(const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back','Detail']){
   const rule=fabricRule.forInput({textureName:creamName, view:'AI-'+view+'.png'})
   assert.equal(key(rule.reference()),'assets/examples/Fabric/42051272/'+view+'.png')
   assert(all.has(key(rule.reference())))
   const calc=require('./measure-fabric.cjs').measure(undefined,undefined,{textureName:creamName,view})
   assert.deepEqual(calc.medians,rule.spec.referenceMedians)
   assert.deepEqual(calc.regions,rule.spec.regions)
   assert.deepEqual(calc.pitchPx,storedCream.pitchPx.byView[view] ?? {})
   if(view==='Detail')continue
   const built=build({...byName,view},base)
   assert(built.ready && built.density.textureName===creamName && built.density.referenceSku===creamRef)
   assert.equal(built.density.referenceView,view)
   const actualLight = built.density.lighting
   assert.equal(actualLight.source,'current-product-photo')
   assert.equal(actualLight.transferShadows,false)
   assert.equal(actualLight.regionRgb,'diagnostic-only')
   assert.deepEqual(built.density.libraryRgb,[218,204,178])
   assert(!built.density.regions && !built.prompt.includes("sRGB midtones"))
   assert(built.prompt.includes("Do not copy the shadows") && built.prompt.includes("Never shade an entire side"))
   for (const [k,p] of Object.entries(calc.regions)) {
     assert.deepEqual(built.density.weaveMetrics[k],{fineContrast:p.fineContrast,gradient:p.gradient})
     assert(!built.prompt.includes(p.medianRgb.map(Math.round).join("/")))
   }
   assert.deepEqual(built.density.pitchPx,calc.pitchPx)
   assert.equal(key(built.images[1]),'assets/templates/42074195/'+view+'.png')
   assert(built.prompt.includes(creamName) && built.prompt.includes('42051272') && !built.prompt.includes('42051375'))
   assert(!built.images.includes(fabricRule.reference()))
 }
 const wrongSample=build({...byName,swatchCode:'falg'},base)
 assert(!wrongSample.ready && wrongSample.reason.includes('纹理名'))
 assert(!build({...byName,swatchCode:'vllg'},base).ready)
 const nameBoard=fabricRule.comparison({swatch:creamFile,rows:[
   {view:'AI-WBG-Side.png',region:'side'},{file:'AI-WBG-Back.png',region:'base'},
   {view:'Detail',sourceView:'WBG-Front',region:'seat',magnification:1.55}]})
 assert(nameBoard.rows.every(r=>r.scale===0.33 && r.densityFile.includes(creamRef)))
 assert.deepEqual(nameBoard.rows.map(r=>path.basename(r.densityFile)),['WBG-Side.png','WBG-Back.png','WBG-Front.png'])
 assert.equal(nameBoard.rows[2].magnification,1.55)
 for(const p of ['SKILL.md','references/fabric-density.md','references/generation.md'])
   assert(read(p).includes(creamName) && read(p).includes('0.33') && read(p).includes(creamRef))
 console.log('米白按完整纹理名、色号及色样路径跨款复用。42051272 各视图颜色、0.33 比例和细纹指标复测通过。')
 const armCheck = require('./check-arm-light.cjs').measure
 const shadeData=Buffer.alloc(120*100*3,200)
 const areaOfArm={outer:[[0,0],[80,0],[80,98],[0,98]],lit:[85,10,26,73],patch:4}
 const pixelsArm={data:shadeData,width:120,height:100}
 assert.equal(armCheck(pixelsArm,areaOfArm).ratio,1)
 for(let y=0;y<100;y++)shadeData.fill(160,y*360,y*360+80*3)
 assert.equal(armCheck(pixelsArm,areaOfArm).ratio,.8)
 assert.throws(()=>armCheck(pixelsArm,{...areaOfArm,lit:[111,0,20,20]}))
 for (const view of ['WBG-Angle-Main','WBG-Front','WBG-Side','WBG-Back']) {
   const shot=build({...fixed,view},base)
   assert(shot.ready && shot.prompt.includes('diffuse fill and actual occlusion'))
   assert(shot.prompt.includes('both outlines independently ruler-straight'))
 }
 console.log('扶手外侧受光、照明与材质分离、四视图指令和局部取样检查通过。')
 const s0281=require('./s0281-density.cjs')
 const grain=s0281.spec
 assert.equal(grain.baseScale,0.21)
 assert.equal(grain.canvasPx,1600)
 assert.equal(grain.referenceSku,'42083673')
 assert.deepEqual(Object.values(grain.swatchBySku),['publ','pucr','pubr','pugr','puwi','pure','puca','puwh'])
 assert(read('SKILL.md').includes('0.21')&&read('references/d013577-s0281.md').includes('0.21'))
 assert(read('references/prompts/single-sofa/supports.txt').includes('wood fibers'))
 assert.deepEqual(grain.samples.map(s=>s.view).sort(),['WBG-Angle-Main','WBG-Back','WBG-Front','WBG-Side'])
 for(const view of new Set(grain.samples.map(r=>r.view))){
    const f=s0281.reference(view)
    assert(all.has(key(f)),view+' 缺少密度参照')
    const ref=decodePNG(fs.readFileSync(f))
    assert.deepEqual([ref.width,ref.height],[1600,1600])
    for(const sku of Object.keys(grain.swatchBySku)){
       // Only test routing here. No images are uploaded or generated.
       const task={...fixed,model:undefined,sku,product:'S0281 routing test.',view,details:[]}
       const r=build(task,base)
       assert(r.ready && r.density?.baseScale===0.21 && r.density.referenceSku==='42083673')
       assert.equal(r.images[r.density.referenceImage-1],f)
       assert.equal(key(r.images[1]),'assets/templates/42074195/'+view+'.png')
       assert(r.prompt.includes('base grain scale of 0.21')&&r.prompt.includes('grain spacing reference only'))
       assert(!r.prompt.includes('0.204')&&!r.prompt.includes('Judge scale from product photos'))
       const rear = view === 'WBG-Back'
       assert.equal(r.prompt.includes('S0281 rear arm junctions'),rear)
       if(rear){
          assert(r.prompt.includes('continuous rounded L')&&r.prompt.includes('No cross seam'))
          assert(r.prompt.includes('plain return')&&r.prompt.includes('short diagonal chamfer'))
          assert(!r.prompt.includes('center join'))
       }
    }
 }
 for(const sku of ['S0281','s0281-puwh','D013577/S0281','42083674',42083680])assert(s0281.applies({sku}))
 assert(s0281.applies({sku:'new-variant',model:'S0281'}))
 for(const sku of ['S0216','S0287','S02810','puwh','420836741','42083681'])assert(!s0281.applies({sku}))
 assert.throws(()=>s0281.comparison({sku:'42083680',views:['Detail']}),/sourceView/)
 assert.equal(s0281.comparison({sku:42083680}).rows.length,4)
 for(const name of ['AI-Detail.png','AI-Detail(1).png','AI-Detail (2).png']){
   const row={file:name,label:'扶手',x:64,y:202,sourceView:'WBG-Side',magnification:2.5}
   const [r]=s0281.comparison({sku:42083680,rows:[row]}).rows
   assert.equal(r.densityFile,s0281.reference('WBG-Side'))
   assert.equal(r.scale,0.21)
   assert.equal(r.magnification,2.5)
   assert.equal(r.referenceX,grain.samples.find(s=>s.view==='WBG-Side').x)
   assert.throws(()=>s0281.comparison({sku:42083680,rows:[{...row,sourceView:undefined}]}),/sourceView/)
   assert.throws(()=>s0281.comparison({sku:42083680,rows:[{...row,magnification:undefined}]}),/magnification/)
 }
 assert(!build({...fixed,sku:'S0281',view:'WBG-Material'},base).ready)
 const futureBack=build({...fixed,model:'S0281',sku:'new-variant',view:'AI-WBG-Back.png',details:[]},base)
 assert(futureBack.ready && futureBack.prompt.includes('S0281 rear arm junctions'))
 for(const id of [1266,1268,1270])assert(all.has('assets/examples/S0281/rear/'+id+'.png'))
 console.log('S0281 八色四视图、后斜转角与接缝、0.21 皮纹比例、特写按实测倍率取样和漆木纹理提示通过。')
 // Test source roles and model routing with unaltered whole-chair photos. No generation.
 const photo85=n=>'@assets/examples/S0285/source/'+n+'.jpg'
 const details85={role:'leg-finish',legCode:'P280350891',file:'@assets/examples/S0285/supports/4585.png',
   use:'the restrained black paint and fine wood grain'}
 const rear85={file:photo85(1252),use:'the actual upper backrest corners and the cover hems'}
 const case85={sku:42083701,model:'S0285',profile:'fixed-sofa',layout:'single',legCode:'P280350891',
   confirmed:true,product:'Light grey velvet fixed armchair.',preserve:'Keep the actual assembled profile.',
   materialFamily:'Velvet_绒布',swatchCode:'vllg',changeLegFinish:true}
 const shot85={...case85,view:'AI-WBG-Back.png',main:photo85(1250),details:[rear85,details85]}
 const turns=read('references/prompts/S0285/turned-feet.txt').trim()
 const corners=read('references/prompts/S0285/WBG-Back-junction.txt').trim()
 assert(turns.includes('seat rail') && turns.includes('waist ring') && turns.includes('near and far'))
 assert(corners.includes('piping disappears') && corners.includes('vertical folded hems') && corners.includes('far side'))
 const examples85={'WBG-Angle-Main':1258,'WBG-Front':1244,'WBG-Side':1256,'WBG-Back':1250}
 for(const [view,id] of Object.entries(examples85)){
   const rear=view==='WBG-Back'
   const details=rear?[rear85,details85]:[details85]
   const job={...case85,main:photo85(id),view,details}
   const r=build(job,base), idx=rear?4:3
   assert(r.ready && r.prompt.includes(turns) && !r.prompt.includes('S0281 rear arm junctions'))
   assert.equal(r.prompt.includes(corners),rear)
   assert.equal(r.prompt.includes('At both rear arm junctions'),rear)
   assert(!r.prompt.includes('center join'))
   assert.equal(key(r.images[0]),'assets/examples/S0285/source/'+id+'.jpg')
   assert.equal(key(r.images[1]),'assets/templates/42074195/'+view+'.png')
   if (rear) assert.equal(key(r.images[2]),'assets/examples/S0285/source/1252.jpg')
   assert.equal(key(r.images[idx-1]),'assets/examples/S0285/supports/4585.png')
   assert.deepEqual(r.legFinish,{legCode:'P280350891',mountedImages:[1],referenceImages:[idx]})
   assert(r.prompt.includes('Image '+idx+' is the matching leg detail photograph for finish only'))
   assert(r.prompt.includes('For leg color, wood grain and sheen use only image '+idx))
   assert.equal(r.relativePath,'42083701/AI-'+view+'.png')
   assert(r.density.baseScale===0.08 && r.density.referenceImage===idx+1 && r.images.length===idx+1)
   assert.deepEqual(build({...job,view:r.outputName,profile:'single-sofa',model:' s0285 ',sku:'42083701'},base),r)
 }
 const backOnly=build({...shot85,changeLegFinish:false,details:[rear85]},base)
 assert(backOnly.ready && backOnly.prompt.includes(corners) && !backOnly.legFinish)
 assert(!backOnly.prompt.includes(turns) && backOnly.prompt.includes('Leave the existing leg finish'))
 const onlySKU=build({...shot85,model:undefined,changeLegFinish:undefined,legCode:undefined},base)
 assert(onlySKU.ready && onlySKU.prompt.includes(corners) && onlySKU.prompt.includes(turns))
 const local85=build({...shot85,main:photo85(1252),
   details:[details85,{file:shot85.main,role:'mounted-leg',use:'mounted rail cutoffs in the rear view'}]},base)
 assert(local85.ready && local85.prompt.includes('assembled chair in image 4') && local85.legFinish.mountedImages[0]===4)
 for(const [patch,why] of [
   [{details:[rear85],changeLegFinish:undefined,legCode:undefined},'leg-finish'],
   [{model:'other',sku:'701',details:[]},'leg-finish'],
   [{main:'@assets/examples/S0287/black-legs/WBG-Angle-Main.png'},'mounted-leg'],
   [{details:[details85,{...paint87.details[2],role:'mounted-leg'}]},'mounted-leg'],
   [{legCode:'P280350892'},'脚号'],
   [{changeLegFinish:false},'保留漆面'],
   [{details:[{...details85,legCode:'P280350892'}]},'脚号'],
   [{details:[{...details85,file:paint87.details[2].file}]},'脚号'],
   [{details:[{...details85,file:photo85(1244)}]},'脚部细节'],
   [{details:[{...details85,file:'@assets/examples/S0285/supports/4600.png'}]},'脚部细节'],
   [{details:[{...details85,file:'@assets/examples/S0287/black-legs/WBG-Angle-Main.png'}]},'脚部细节'],
   [{details:[{...details85,file:shot85.main}]},'重复'],
   [{details:[{...details85,file:'missing-test-image.png'}]},'缺少参考文件']
 ]){
   const r=build({...shot85,...patch},base)
   assert(!r.ready && r.images.length===0 && String(r.reason).includes(why),JSON.stringify(patch)+' '+r.reason)
 }
 const other85=build({...shot85,sku:'other',legCode:undefined,changeLegFinish:false,details:[rear85]},base)
 assert(other85.ready && other85.prompt.includes(corners) && !other85.prompt.includes(turns) && !other85.legFinish)
 for(const r of [fixed87,futureBack,build({...fixed,model:'S02850',view:'WBG-Back',details:[]},base),
   build({...fixed,model:'S0285',sku:'other',profile:undefined,layout:'set',details:[],
     reference:'@assets/cameras/D011792/42040987/WBG-Back.png',view:'WBG-Back'},base)]){
   assert(r.ready && !r.prompt.includes(corners) && !r.prompt.includes(turns))
 }
 console.log('整椅实拍定脚型与遮挡，细节实拍定漆色与木纹，S0285 四视图、后背近远转角和错图拦截通过。')

 const recline=asJSON('references/42071203-main.json')
 const ref='@assets/cameras/D011792/42040987/WBG-Back.png'
 const sample=build({...recline,reference:ref},base)
 assert(sample.ready&&all.has(key(sample.images[1])))
 const upright=build({...recline,model:'S0285',view:'WBG-Back',reference:ref},base)
 assert(upright.ready && !upright.prompt.includes(corners) && !upright.prompt.includes(turns))
 assert(!build({...fixed,view:'WBG-Function (1)'},base).ready)
 assert(!build({...recline,reference:'@assets/templates/42074195/WBG-Back.png'},base).ready)
 const im=decodeJPEG(fs.readFileSync(sample.images[0]))
 assert(im.width>0&&im.height>0)
 console.log('机位模板、传图顺序、JPEG 解码和图型限制通过。')
 const report=inspect(file('assets/cameras/D011792/42040987/WBG-Front.png'),{})
 assert(!report.warning&&all.has(key(report.template)),'蓝框模板未加载')
 const r=report.results[0]
 assert(r.checked&&r.verdict==='pass'&&!r.review,'已知合格样本的构图结果异常')
 console.log('蓝框检测通过，已加载随包模板。')
 const font=asJSON('assets/fonts/poppins-dimensions.json')
 assert.equal(font.fileHash.toLowerCase(),manifest['assets/fonts/Poppins-Bold.ttf'])
 const layer=require('./dimension-layer.cjs'),data=asJSON('references/measure-example.json')
 const marks=layer(font,data)
 assert(marks.svg.includes('dimension-marks')&&marks.checks.length===data.specs.length)
 assert.throws(()=>layer(font,{...data,market:'US',soldUS:false}),/unconfirmed/)
 assert(layer(font,{...data,market:'US',soldUS:true,specs:[{...data.specs[0],value:'32 in'}]}).svg.includes('32 in'))
 // Check SVG strokes, including older exterior heights tagged secondary.
 const measure=(spec,market='EU')=>layer(font,{...data,market,soldUS:true,specs:[spec]})
 const leg=data.specs.find(v=>v.id==='leg-height')
 const single={id:'arm-height',kind:'secondary',value:'59 cm',a:[160,1250],b:[160,500]}
 assert(!measure(leg).svg.includes('stroke-dasharray'))
 assert(!measure(single).svg.includes('stroke-dasharray'))
 assert(!measure({...leg,placement:undefined,value:'4 in'},'US').svg.includes('stroke-dasharray'))
 assert(measure({...single,kind:'overall',placement:'internal'}).svg.includes('stroke-dasharray'))
 assert(!measure({...single,id:'projected-span',placement:'external'}).svg.includes('stroke-dasharray'))
 assert.throws(()=>measure({...leg,id:'leg-diameter',value:'Ø 6 cm'}),/height only/)
 assert.throws(()=>measure({...leg,id:'leg-width'}),/height only/)
 assert.throws(()=>measure({...leg,b:[310,1138]}),/height only/)
 assert.throws(()=>measure({...leg,value:'Ø 6 cm'}),/height only/)
 assert.throws(()=>measure({...leg,placement:'unknown'}),/placement/)
 console.log('尺寸标注通过，已检查外部实线、内部虚线、椅脚只标高度及 EU 和 US 单位。')
 // A straight centreline alone must not approve symmetric bowed sides.
 const {checkStraightEdges}=require('./support-edges.cjs')
 const checkFoot=(curve, reverse=false, opt={})=>{
   const info={width:160,height:170,channels:3},pixels=Buffer.alloc(160*170*3,255)
   for(let y=10;y<160;y++){
     const radius=reverse?25+(y-10)/10:40-(y-10)/10
     const shift=curve?4*Math.sin((y-10)/150*Math.PI):0
     const r=Math.round(radius+shift)
     pixels.fill(30,(160*y+80-r)*3,(160*y+80+r)*3)
   }
   if (opt.outline) {
     for(let y=10;y<160;y++){
       const r=Math.round(40-(y-10)/10)
       pixels.fill(255,(y*160+82-r)*3,(y*160+78+r)*3)
       pixels.fill(65,(y*160+62)*3,(y*160+64)*3)
     }
   }
   return checkStraightEdges(pixels,info,{left:40,right:120,top:10,bottom:160,profile:'square-taper',checkVertical:true,...opt})
 }
 const still=checkFoot(false)
 assert.equal(still.status,'straight')
 assert(still.left.slope>0 && still.right.slope<0)
 const outlined=checkFoot(false,false,{outline:true})
 assert(outlined.status==='straight' && outlined.left.slope>0.08)
 const bow=checkFoot(true)
 assert(bow.status==='review' && bow.left.maxPx>1 && bow.right.maxPx>1)
 assert.equal(checkFoot(false,true).status,'review')
 assert.equal(checkFoot(false,false,{ridgeVisible:true}).status,'review')
 const ridgePoints=[[70,25],[71,55],[72,85],[73,115],[74,145]]
 assert.equal(checkFoot(false,false,{ridgePoints}).status,'straight')
 assert.equal(checkFoot(false,false,{ridgePoints:ridgePoints.map(([x,y],i)=>[i===2?x+5:x,y])}).status,'review')
 console.log('方锥脚双侧直线、对称弯边、反向收口和转角棱线检查通过。')
 // A round taper can lean without bending. Begin each edge at its own emergence from the rail.
 const roundFoot=(defect='',extra={})=>{
   const info={width:240,height:200,channels:3},pixels=Buffer.alloc(240*200*3,255)
   for (let y=21;y<180;y++) {
     const center=77+.28*(y-36),r=defect==='reverse'?26+.07*(y-36):37-.07*(y-36)
     const kink=defect==='kink' && y<28?4*(28-y)/7:0
     const bow=defect==='bow'?4*Math.sin((y-21)*Math.PI/159):0
     const l=Math.round(center-r-bow-kink),right=Math.round(center+r+bow)
     if (defect==='gap' && y===104) continue
     pixels.fill(34,(240*y+l)*3,(240*y+(y<49?200:right))*3)
   }
   return checkStraightEdges(pixels,info,{left:40,right:114,top:36,bottom:180,profile:'round-taper',
     axisY:36,axisSlope:.28,...extra})
 }
 const slanted=roundFoot()
 assert.equal(slanted.status,'straight')
 assert(slanted.left.slope>slanted.right.slope && slanted.right.slope>0)
 assert.deepEqual([slanted.left.segment[0][1],slanted.right.segment[0][1]],[21.5,49.5])
 assert.equal(roundFoot('',{leftRows:[21,166],rightRows:[49,168]}).status,'straight')
 assert.equal(roundFoot('',{leftRows:[30,166]}).status,'review')
 assert.equal(roundFoot('',{checkVertical:true}).status,'review')
 assert.equal(roundFoot('',{axisSlope:NaN}).status,'review')
 assert.equal(roundFoot('',{edgeRows:[55,161]}).status,'review')
 assert.equal(roundFoot('reverse').status,'review')
 assert.equal(roundFoot('gap').status,'review')
 const kink=roundFoot('kink'), bowed=roundFoot('bow')
 assert(kink.status==='review' && kink.left.maxPx>1 && kink.left.worst[1]<28 && kink.right.status==='straight')
 assert(bowed.status==='review' && bowed.left.maxPx>1 && bowed.right.maxPx>1)
 assert.equal(checkFoot(false,false,{profile:'round-taper'}).status,'straight')
 assert(read('scripts/compare-supports.cjs').includes("'round-taper'"))
 assert(read('references/single-sofa.md').includes('round-taper'))
 console.log('圆锥脚分侧起点、真实外撇、上端短折、双边弯曲与漏测拦截通过。')
 console.log('自检通过。请用当前 SKU 的实拍核对实际生产图。')
}
try { verify() } catch(e) {console.error('自检未通过\n'+e.message);process.exitCode=1}
