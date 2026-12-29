'use strict'

// Names, unique codes and original swatches identify a material. Camera photos,
// filenames of finished views and model numbers cannot select a colorway.
const path = require('node:path')
const fs = require('node:fs')
const {createHash} = require('node:crypto')
const {viewName, detailSample, detailRole} = require('./output-name.cjs')
const presets = require('../references/texture-profiles.json')
const base = require('../references/fabric-density.json')
const root = path.resolve(__dirname, '..')
const clean = v => typeof v === 'string' ? v.normalize('NFC').trim().toLowerCase() : ''
const leaf = value => clean(value).split(/[\\/]/).pop()
  .replace(/\.(?:jpe?g|png|tiff?|webp)$/iu, '')
  .replace(/_\d{8}$/u, '')
  .replace(/_(?:\[rgb\s*[\d ,\-]+\]|rgb\s*\[[\d ,\-]+\])$/iu, '')
  .replace(/^fabric_麻布_\d{8}_/iu,'fabric_麻布_')
const entries = Object.entries(presets).filter(([, p]) => p.material === base.material)
const aliases = new Map(), hashes = new Map(), evidence = Symbol('swatchEvidence')
const put = (id,name) => {
  const x = clean(id)
  if (aliases.has(x) && aliases.get(x) !== name) aliases.set(x,null)
  else aliases.set(x,name)
}
for (const [name,p] of entries) {
  if (!name.startsWith(p.material + '_' + p.referenceSwatch + '_')) throw Error('纹理名与材质或色号不符 ' + name)
  for(const a of [name,...(p.aliases || [])]){
    put(a,name)
    put(a.slice(p.material.length+1),name)
  }
  put(p.referenceSwatch,name)
  if (hashes.has(p.swatchSha256)) throw Error('请核对重复的原色样 ' + name)
  hashes.set(p.swatchSha256,name)
}

function swatchFiles(input) {
  return [input.swatch,...(Array.isArray(input.details) ? input.details.filter(d=>d?.role==='swatch').map(d=>d.file) : [])]
    .filter(x=>typeof x==='string' && x.trim())
}
function values(input) {
  const fields = o => [o.textureName,o.materialFamily,o.material,o.fabric,o.swatchCode,o.materialCode,o.code]
  const all = [...fields(input),...(input[evidence]?.names || [])]
  for(const f of swatchFiles(input)){
    all.push(f)
    if (/^(?:ai-)?wbg-material$/i.test(leaf(f))) {
      const dir = f.split(/[\\/]/).at(-2)
      if (aliases.has(leaf(dir))) all.push(dir)
    }
  }
  if (Array.isArray(input.details)) for (const d of input.details) if(d?.role==='swatch') all.push(...fields(d))
  return all.map(leaf).filter(Boolean)
}

// File contents can recover an approved swatch even after renaming it to WBG-Material.
function withSwatchEvidence(input,resolveFile) {
  const names = [], digests = []
  for (const f of new Set(swatchFiles(input))) {
    const file=resolveFile(f)
    if (!fs.statSync(file,{throwIfNoEntry:false})?.isFile()) continue
    const id=createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    digests.push(id)
    if (hashes.has(id)) names.push(hashes.get(id))
  }
  if (!digests.length) return input
  return {...input, [evidence]:{names,digests}}
}
const firstCode = v => v.replace(/^fabric_麻布_/iu,'').split(/[_. -]/,1)[0]
const known = new Set(base.swatchCodes)
function applies(input) {
  return values(input).some(v=>aliases.has(v)||known.has(firstCode(v))||/^fabric_麻布_/iu.test(v)) ||
    ['fabric_麻布','麻布'].includes(leaf(input.textureName))
}
function resolve(input) {
  const tokens=values(input)
  const found=new Set(tokens.map(v=>aliases.get(v)).filter(Boolean))
  if (!found.size) {
    if (tokens.some(v=>aliases.get(v)===null)) throw Error('同一色号对应多种纹理，请使用完整 textureName')
    return null
  }
  const name=[...found][0], profile=presets[name]
  const mismatch=tokens.some(v=>{
    const id=firstCode(v)
    if (known.has(id) && id!==profile.referenceSwatch) return true
    if (id!==profile.referenceSwatch || v===id) return false
    return aliases.get(v)!==name && (v.startsWith(id+'_')||v.startsWith('fabric_麻布_'+id+'_'))
  })
  if (found.size!==1 || mismatch) throw Error('纹理名与色样不一致，请核对 textureName、色号与原色样')
  const sources=input[evidence]?.digests || []
  const swatchVerification=!sources.length?'name-only':sources.every(v=>v===profile.swatchSha256)?'matched':'review'
  return {textureName:name, ...profile, swatchVerification}
}
const shortViews = {'前斜':'WBG-Angle-Main', '主图':'WBG-Angle-Main', '前斜主图':'WBG-Angle-Main',
  '正面':'WBG-Front', '侧面':'WBG-Side', '后面':'WBG-Back', '后斜':'WBG-Back', '背面':'WBG-Back', '细节':'Detail'}
function matchView(profile, ...views) {
  for (const v of views) {
    if (typeof v !== 'string' || !v) continue
    const raw = viewName(v.split(/[\\/]/).pop())
    const preferred = shortViews[raw] || raw
    const view = Object.keys(profile.views).find(k =>
      [clean(k), clean(k.replace(/^WBG-/,''))].includes(clean(preferred)))
    if (view) return view
  }
  return null
}
function select(profile,...views){
  return matchView(profile,...views)||'WBG-Angle-Main'
}
const active=(profile,view)=>({...profile,view,...profile.views[view]})
const reference=spec=>path.resolve(root,spec.referenceFile)
const fmt=x=>(Math.round((x+1e-8)*100)/100).toFixed(2)
function instruction(spec,image,hasSwatch){
  const front=spec.weave['WBG-Front'].seat, side=spec.weave['WBG-Side'].side
  const flat=spec.view==='WBG-Side'?side:front
  const diagonal=Math.abs(flat.angleDeg)>20
  const ref=spec.referenceSku || spec.referenceSet
  const source=spec.sheetPx?'These are separate native-size fabric crops. Ignore sample boundaries, blank space and grid layout.':'Use only comparable fabric areas. Ignore the example chair and its components.'
  const body=spec.view==='WBG-Side'?'the flat outer side':'the front-facing seat fascia'
  const flatGuide=['WBG-Front','WBG-Side'].includes(spec.view)
    ? 'On '+body+' at full size, the visible fine repeat measured perpendicular to the lines is about '+fmt(flat.normalPx)+' px.'
    : 'For scale, the same material in a flat frontal view measures about '+fmt(front.normalPx)+' px across the fine lines. Allow local foreshortening here.'
  return [
    'Use the exact textile '+spec.textureName+' across products. '+
      (spec.scaleSource==='family-start'?'Start with a base weave scale of ':'Use an absolute base weave scale of ')+spec.baseScale+
      ' once, equivalent to '+Math.round(spec.canvasPx*spec.baseScale)+' px per square swatch at '+spec.canvasPx+' px before projection.',
    ...(spec.scaleSource==='family-start'?['Match the final visible repeat to the assigned color reference.']:[]),
    'Use image '+image+' from '+ref+' ('+spec.view+') only to check the '+spec.colorEnglish+' hue, thread character, scale, fine contrast and sheen under comparable illumination. '+source,
    (hasSwatch?'Use the approved swatch':'Use the matching fabric in image '+image)+' for intrinsic color and yarn detail. Judge the actual pixels independently of the RGB text in a filename.',
    'Use the actual product photograph for illumination and occlusion. Do not copy the shadows, exposure or panel brightness from the textile reference. Never assign fixed RGB values to whole panels.',
    flatGuide,
    diagonal?'The reference shows a subtle diagonal component around '+Math.round(Math.abs(flat.angleDeg))+' degrees from horizontal on a flat face. Its vertical repeat near '+fmt(flat.verticalPx)+' px is a projection. Do not rotate the swatch or enlarge the weave to that vertical repeat.':
      'On flat upright faces the fine horizontal component remains nearly level. Keep local grain aligned with the actual cut panels.',
    'Keep natural pattern connectivity, woven irregularity and gentle microcontrast. Follow folds and curves. Avoid false stripes, tiled repeats, moire, a dotted grid and smooth plastic surfaces.',
    'Preserve the target camera, dimensions, seams, wood and hardware. Never transfer pockets, cup holders, supports or moving parts from another product.'
  ].join(' ')
}
function comparison(profile, input) {
  const size=Math.round(profile.canvasPx*profile.baseScale)
  const rows=(input.rows??[]).map(r=>{
    const detail=detailSample(r, input)
    if(detail && (!r.sourceView || detailRole(matchView(profile,r.sourceView))))
      throw Error('独立特写请用 sourceView 指明对应的整件来源视图')
    const magnification=r.magnification??(detail ? undefined : 1)
    if(!Number.isFinite(magnification)||magnification<=0)throw Error('请核对实际局部倍率 magnification')
    if(r.sourceView&&!matchView(profile,r.sourceView))throw Error('未识别来源视图，请检查 sourceView')
    const view=select(profile,r.sourceView,r.view,r.file,input.view)
    if(detailRole(view))throw Error('特写不使用旧拼版取样。请填写整件的 sourceView')
    const spec=active(profile,view)
    const region=r.region || (/坐面|座面/.test(r.label)?'top':/座垫|坐垫/.test(r.label)?'seat':
      /前框|底框|底座/.test(r.label)?'base':/扶手端面/.test(r.label)?'arm':/扶手|侧/.test(r.label)?'side':'back')
    const matches=spec.samples.filter(x=>x.region===region)
    const supplied=r.referenceX!=null||r.referenceY!=null
    if (supplied && ![r.referenceX,r.referenceY].every(Number.isInteger)) throw Error('参考坐标需要同时填写 X 和 Y')
    let area=matches[Math.floor(matches.length/2)]
    if(supplied) area=spec.sheetPx?matches.find(x=>x.sourceX===r.referenceX&&x.sourceY===r.referenceY):
      {x:r.referenceX,y:r.referenceY}
    if(!area)throw Error(view+' 未收录该取样框，请按部位选择 '+Object.keys(spec.regions).join('、')+' 或使用该区域已登记的原图坐标')
    return {...r,region,magnification,scale:profile.baseScale,densityFile:reference(spec),referenceView:view,
      referenceX:area.x,referenceY:area.y,...(spec.sheetPx?{samplePx:spec.referenceSamplePx,sourceX:area.sourceX,sourceY:area.sourceY}:{})}
  })
  // Keep each comparison entirely inside the selected original crop, including downsized details.
  const limit=Math.min(size,...rows.map(r=>Math.floor((r.samplePx||size)*r.magnification)))
  const width=Math.min(input.width??profile.referenceSamplePx,limit)
  const height=Math.min(input.height??profile.referenceSamplePx,limit)
  for(const r of rows){
    const w=Math.max(1,Math.round(width/r.magnification)),h=Math.max(1,Math.round(height/r.magnification))
    if(width<1||height<1||![r.referenceX,r.referenceY].every(v=>Number.isInteger(v)&&v>=0)||
        (r.samplePx?(w>r.samplePx||h>r.samplePx):(r.referenceX+w>profile.canvasPx||r.referenceY+h>profile.canvasPx)))
      throw Error('参考裁切框越界，请减小核对区域或重选坐标')
  }
  return {...input,textureName:profile.textureName,rows,width,height,
    title:input.title||profile.color+'麻布颜色与织纹对照',
    code:input.code||[input.sku,profile.referenceSwatch,'比例 '+profile.baseScale].filter(Boolean).join(' / '),
    note:input.note||(profile.referenceSku||profile.referenceSwatch)+' 只核对布色与细纹。光影按本款实拍，特写按实际倍率检查。'}
}
function forInput(input){
  const profile=resolve(input)
  if(!profile)return null
  const spec=active(profile,select(profile,input.view))
  return {spec,normalizedPixels:Math.round(spec.canvasPx*spec.baseScale),
    reference:()=>reference(spec),instruction:(image,hasSwatch)=>instruction(spec,image,hasSwatch),
    comparison:args=>comparison(profile,args)}
}
module.exports={applies,resolve,forInput,withSwatchEvidence,matchView}
