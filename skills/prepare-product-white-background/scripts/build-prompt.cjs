'use strict'

// Compose one view from evidence already checked by the operator. No uploads or generation here.
const fs = require('node:fs')
const path = require('node:path')
const s0281 = require('./s0281-density.cjs')
const velvet = require('./velvet-density.cjs')
const pink = require('./s0290-exposure.cjs')
const fabric = require('./fabric-density.cjs')
const {withSwatchEvidence} = require('./texture-profiles.cjs')
const {deliveryPath, viewName, detailRole} = require('./output-name.cjs')
const chairViews = new Set(['WBG-Angle-Main', 'WBG-Back', 'WBG-Front', 'WBG-Side'])
const allowed = new Set([...chairViews, 'WBG-Angle (1)', 'WBG-Angle (2)', 'AI场景图用'])
const prompts = path.resolve(__dirname, '../references/prompts')

function build(input, base = process.cwd()) {
  const {layout, product, main, details = [], camera, preserve} = input
  const sku = Number.isSafeInteger(input.sku) && input.sku >= 0 ? String(input.sku)
    : typeof input.sku === 'string' ? input.sku.trim() : input.sku
  const view = viewName(input.view)
  let {reference} = input
  const resolveFile = name => name.startsWith('@assets/')
    ? path.resolve(__dirname, '../assets', name.slice(8)) : path.resolve(base, name)
  const stop = reason => ({sku, view, ready: false, reason, images: []})
  const role = detailRole(view)
  const textureView = role ? viewName(input.sourceView || 'WBG-Angle-Main') : view
  const auxStart = role ? 2 : 3
  if (role) {
    if (input.missing?.length) return stop(input.missing)
    if (!chairViews.has(textureView)) return stop('特写 sourceView 应为最接近的已核实整件视图')
    if (reference) return stop('独立特写不传整件机位模板。用 camera 说明局部取景，证据列入 details')
    if (typeof input.feature !== 'string' || !input.feature.trim())
      return stop('请为本张特写指定一个已核实的 feature。没有不同的第二卖点时省略 D2')
    const compact = v => String(v ?? '').toLowerCase().replace(/[\s.,!，。！]+/g,'')
    if (role === 'D2' && (input.distinct === false || compact(input.feature) === compact(input.firstFeature)))
      return stop('D2 与第一张重复，只交付 D1')
    if (/^(?:(?:wbg[-_ ]?)?material|swatch|色样|材质图|纯纹理)$/i.test(input.feature.trim()))
      return stop('材质色样只交付为 WBG-Material。特写请选实际部件交接或工艺')
  }
  if (!role && !allowed.has(view)) return stop('此图型走专用流程，请勿注入常规机位指令')
  try { input=withSwatchEvidence(input,resolveFile) } catch (e) { return stop('原色样读取失败 '+e.message) }
  const sharedGrain=s0281.applies(input)
  const fabricMatch=fabric.applies(input)
  const pinkTarget=!sharedGrain && !fabricMatch && pink.applies(input)
  const velvetMatch=velvet.applies(input) || pinkTarget
  if (fabricMatch && sharedGrain) return stop('麻布与 S0281 皮纹信息冲突，请核对款号与色样')
  if (fabricMatch && velvetMatch) return stop('麻布与绒布信息冲突，请核对本款目标面料和色号')
  let familyRule
  try { familyRule = fabricMatch ? fabric.forInput(role ? {...input, view:textureView} : input) : velvetMatch ? velvet : null } catch (e) { return stop(e.message) }
  if (input.missing?.length) return stop(input.missing)
  if (input.confirmed !== true) return stop('尚未核对款式、实物侧、姿态与可见结构，请先查看本款资料')
  let destination
  try { destination = deliveryPath(sku, view) } catch (e) { return stop(e.message) }
  // The original single-sofa template is specific to fixed armchairs.
  const profile = input.profile === 'single-sofa' ? 'fixed-sofa' : input.profile
  if (profile != null && !['fixed-sofa', 'recliner'].includes(profile))
    return stop('请先核实款式。固定式单人沙发用 fixed-sofa，可调躺椅用 recliner，通用图型省略 profile')
  if (profile && !role && (!chairViews.has(view) || layout === 'set'))
    return stop('座椅款式专用指令仅适用于单件常规四视图，其他图型使用各自流程')
  let sofaDirection, supports
  if (!role && profile === 'fixed-sofa') {
    const example = path.resolve(__dirname, '../assets/templates/42074195', view + '.png')
    if (reference && (typeof reference !== 'string' || path.relative(example, resolveFile(reference)) !== ''))
      return stop('固定式单人沙发默认使用 42074195 同名图，请省略 reference。用户指定其他机位时按指定案例走通用流程')
    reference = example
    sofaDirection = require('../references/prompts/single-sofa/cameras.json')[view]
    supports = fs.readFileSync(path.join(prompts, 'single-sofa/supports.txt'), 'utf8').trim()
  }
  const fields = [sku, product, main, camera ?? sofaDirection, preserve]
  if (!role) fields.push(reference)
  if (!fields.every(x => typeof x === 'string' && x.trim()))
    return stop(role ? '请核对 SKU、product、main、局部 camera 和 preserve' : '缺少产品、主源、机位参考、机位目标或实物约束')
  if (!Array.isArray(details) || details.some(d => !d || typeof d.file !== 'string' ||
      typeof d.use !== 'string' || !d.file.trim() || !d.use.trim()))
    return stop('每张辅图须注明可核对的细节')
  if (view === 'WBG-Angle-Main' && !['single', 'set'].includes(layout))
    return stop('先核对主图是单件还是套组')
  const supportDetail = role === 'D2' && profile === 'fixed-sofa'
  const singleChair = (chairViews.has(view) || supportDetail) && profile !== 'recliner' && layout !== 'set'
  const model = String(input.model ?? '').trim().toUpperCase()
  const s0285 = singleChair && (model ? model === 'S0285' : sku === '42083701')
  const knownFeet = s0285 && sku === '42083701' ? 'P280350891' : ''
  const detailCode = details.find(d => d.role === 'leg-finish' && d.legCode)?.legCode
  const legCode = String(input.legCode ?? '').trim().toUpperCase() || knownFeet || String(detailCode ?? '').trim().toUpperCase()
  if (knownFeet && knownFeet !== legCode) return stop('42083701 的已核对脚号为 P280350891，请复核目标脚号和细节实拍')
  const turned = s0285 && legCode === 'P280350891'
  const legDetails = details.flatMap((d,i) => d.role === 'leg-finish' ? [i+auxStart] : [])
  const legViews = details.flatMap((d,i) => d.role === 'mounted-leg' ? [i+auxStart] : [])
  const keepFinish = input.changeLegFinish === false
  if (keepFinish && legDetails.length) return stop('已指定保留漆面，请移除 leg-finish 辅图或核实换色要求')
  if (!keepFinish && !legDetails.length && (input.changeLegFinish === true || turned ||
      ((!role || supportDetail) && ((sharedGrain && legCode === 'P280350888') || (model === 'S0287' && legCode === 'P280350892')))))
    return stop('缺少目标脚号的细节实拍。请在 details 里用 role 为 leg-finish 的图片确认颜色、木纹及光泽')
  const legFinish = legDetails.length ? {legCode, referenceImages:legDetails,
    mountedImages:legViews.length ? legViews : [1]} : null
  const baseImages = role ? [main] : [main, reference]
  const images = [...baseImages, ...details.map(d => d.file)].map(resolveFile)
  let density
  if (familyRule) {
    const file = familyRule.reference()
    if (!images.includes(file)) images.push(file)
    density = {material: familyRule.spec.material, baseScale: familyRule.spec.baseScale, canvasPx: familyRule.spec.canvasPx,
      normalizedPixels: familyRule.normalizedPixels, referenceSku: familyRule.spec.referenceSku,
      referenceImage: images.indexOf(file) + 1, file}
    if (familyRule.spec.textureName) {
      const {textureName, referenceSwatch, view:referenceView, referenceMedians, regions, swatchSha256, pitchPx,
        referenceSet, swatchMedianRgb, scaleSource, swatchVerification, weave, sheetPx} = familyRule.spec
      const weaveMetrics = Object.fromEntries(Object.entries(regions).map(([k, {fineContrast,gradient}]) => [k,{fineContrast,gradient}]))
      Object.assign(density, {textureName,referenceSet,referenceSwatch,referenceView,referenceMedians,weaveMetrics,swatchSha256,
        swatchMedianRgb,scaleSource,swatchVerification,weave,referenceKind:sheetPx?'native-crops':'same-color-view',
        ...(swatchVerification==='review'?{review:'核对色样版本，所给文件与登记原样的校验值不同。'}:{}),
        lighting:familyRule.spec.lighting, libraryRgb:familyRule.spec.libraryRgb, pitchPx:pitchPx?.byView?.[referenceView] ?? {}})
    }
  } else if (sharedGrain) {
    const file = s0281.reference(textureView)
    if (!images.includes(file)) images.push(file)
    density = {model: s0281.spec.model, baseScale: s0281.spec.baseScale, canvasPx: s0281.spec.canvasPx,
      referenceSku: s0281.spec.referenceSku, referenceImage: images.indexOf(file) + 1, file}
  }
  const absent = images.filter(f => !fs.statSync(f, {throwIfNoEntry: false})?.isFile())
  if (absent.length) return stop('缺少参考文件 ' + absent.join(', '))
  if (pinkTarget && !fs.statSync(pink.reference(), {throwIfNoEntry:false})?.isFile())
    return stop('缺少 42083748 已核准的粉色正面参考')
  const exposure = pinkTarget ? pink.attach(input, images) : null
  const canonical = images.map(f => fs.realpathSync(f))
  if (new Set(canonical).size !== images.length) return stop('主源、机位图、辅助图不能重复占位')
  if (role) {
    // Packaged material samples stay in their evidence role. No camera or collage is an input.
    if (canonical.some(f => /[\\/]assets[\\/](?:templates|cameras)[\\/]/i.test(f)) ||
        details.some(d => d.role === 'camera'))
      return stop('特写不能引用整椅模板或旧拼版，按本款原片确定取景')
    if (/^(?:(?:AI-)?WBG-Material|fabric|swatch)\./i.test(path.basename(canonical[0])) ||
        /[\\/]supports[\\/]/i.test(canonical[0]))
      return stop('特写主源须交代当前产品部位与相邻结构，不能使用色样或离体脚')
    if (canonical.some(f => /[\\/]assets[\\/]examples[\\/]/i.test(f) && detailRole(path.basename(f))))
      return stop('旧拼版不可作为本张特写的出图依据')
    // Examine only supplied product photos. Automatically appended textile charts are calibration, never framing.
    const {gridSource} = require('./detail-offline.cjs')
    for (const [i,f] of canonical.slice(0,details.length+1).entries()) {
      if (!/\.png$/i.test(f) || (i && details[i-1].role === 'swatch')) continue
      try {
        if (gridSource(fs.readFileSync(f))) return stop('第 '+(i+1)+' 张疑似四宫格，请用本款单一原片核对结构')
      } catch (e) { return stop('请核实第 '+(i+1)+' 张原片 '+e.message) }
    }
  }
  if (!role && profile === 'recliner' && path.basename(path.dirname(canonical[1])) === '42074195')
    return stop('42074195 是固定款机位模板，请按躺椅的实际姿态、可见侧和比例选择机位参考')
  if (legFinish) {
    // Packaged photos have verified identities. External photos still need human inspection.
    const codes = new Set(legCode ? [legCode] : [])
    const examples = path.resolve(__dirname, '../assets/examples')
    const isOutput = photo => /^(?:AI-)?WBG-/i.test(path.basename(photo)) || Boolean(detailRole(path.basename(photo)))
    const samplePath = n => path.relative(examples,canonical[n-1]).split(path.sep).join('/').toLowerCase()
    for (const n of legFinish.mountedImages) {
      if (isOutput(canonical[n-1]) || samplePath(n).includes('/supports/'))
        return stop('请提供同机位整椅实拍核对腿型和遮挡。主图为待修成品时，另传 role 为 mounted-leg 的实拍')
    }
    for (const n of legDetails) {
      const photo = canonical[n-1]
      const rel = samplePath(n)
      const declared = String(details[n-auxStart].legCode ?? '').trim().toUpperCase()
      if (declared) codes.add(declared)
      if (rel === 's0285/supports/4585.png') codes.add('P280350891')
      else if (rel === 's0287/supports/4583.png') codes.add('P280350892')
      else if (/^s0281\/supports\/459[46]\.png$/.test(rel)) codes.add('P280350888')
      else if (/^s028[157]\/(?:source|supports)\//.test(rel) || isOutput(photo) || /^(?:fabric|swatch)\./i.test(path.basename(photo)))
        return stop('第 '+n+' 张图不能作为脚部细节实拍。请排除整椅图、标签、成品和色样')
    }
    if (codes.size > 1) return stop('腿部细节实拍与目标脚号冲突，请核对后重试')
    legFinish.legCode = [...codes][0] || ''
  }
  const folder = !role ? '' : profile === 'fixed-sofa' ? 'single-sofa' : profile || ''
  const template = path.join(prompts, folder, view + '.txt')
  const templateText = fs.readFileSync(template, 'utf8').trim()
  let intro = '', perspective, lighting, framing, directions = []
  if (!role) {
    const blocks = templateText.split(/\r?\n\s*\r?\n/)
    intro = blocks.shift()
    ;[perspective, lighting, framing] = blocks.splice(-3)
    if (!intro.startsWith('Edit the product') || !perspective?.includes('weak perspective') ||
        !lighting?.startsWith('Use broad soft light') || !framing?.includes('Maximize'))
      throw Error('提示词段落结构已变，请核对模板顺序')
    directions = blocks
    if (view === 'WBG-Angle-Main') {
      const tag = layout === 'set' ? 'For a set,' : 'For one item,'
      directions = blocks.filter(b => b.startsWith(tag))
      if (directions.length !== 1) throw Error('主图分支缺失或重复')
    }
  }
  const hasSwatch = details.some(d => d.role === 'swatch')
  const sourceGuide = (hasSwatch || density?.textureName) ? intro.replace('design, proportions, color, materials and functional details',
    'design, proportions and functional details') : intro
  const evidence = details.map((d,i) => {
    const use = d.use.trim().replace(/\.$/, '')
    const n = i + auxStart
    if (d.role === 'leg-finish')
      return 'Image ' + n + ' is the matching leg detail photograph for finish only. Match ' + use +
        '. Take only the color, wood grain, pores and sheen from this detail. Never transfer its shape, length, hardware or camera angle.'
    if (d.role === 'mounted-leg')
      return 'Image ' + n + ' is the assembled chair photograph for the mounted leg profile and occlusion. Preserve ' + use +
        '. Do not take the target paint color or wood grain from this image.'
    if (d.role !== 'swatch') return 'Image ' + n + ' confirms ' + use + '.'
    return 'Image ' + n + ' is the approved material swatch for this SKU. Match ' + use + '.'
  }).join(' ')
  const texture = density ? (familyRule ?? s0281).instruction(density.referenceImage, hasSwatch) : hasSwatch
    ? 'Match the assigned swatch on its specified surfaces only. Preserve its color, grain or weave structure, pattern connectivity, relative density, direction and sheen. Judge scale from product photos. Foreshorten texture with surface angle and wrap it around curves. Keep seams, trims, hardware and other materials intact. Avoid generic grain, repeated tiles, stretched patterns or transferring texture from the camera reference.'
    : ''
  const legSurface = (!role || supportDetail || legFinish) && !keepFinish && sharedGrain && legCode === 'P280350888'
    ? 'For the verified P280350888 black painted wood legs, follow the leg finish photos. Preserve the satin black coating with visible fine longitudinal wood grain and sparse short pores, stronger in side light. Keep the exposed length, rounded ends, mounting points and vertical axes unchanged. Never apply the PU grain scale to wood.'
    : ''
  const mountedFeet = turned && !keepFinish ? fs.readFileSync(path.join(prompts, 'S0285/turned-feet.txt'), 'utf8').trim() : ''
  const nailFinish = sku === '42083671' && (!model || model === 'S0216') && (role || chairViews.has(view))
    ? 'Preserve the visible nailhead rows of this black shiny PU chair. All visible nailheads are silver-white polished metal with neutral reflections. No gold or brass tint. Preserve occlusion and do not add studs to concealed or plain surfaces.' : ''
  const surfaceRule = legFinish
    ? 'For leg shape, rail occlusion, visible height, perspective and floor contact use only the assembled chair in ' +
      legFinish.mountedImages.map(n=>'image '+n).join(' and ') + '. For leg color, wood grain and sheen use only ' +
      legDetails.map(n=>'image '+n).join(' and ') + '. Refinish the visible surfaces without carrying over raw wood knots or changing the mounted profile.'
    : keepFinish && singleChair ? 'Leave the existing leg finish, grain and gloss unchanged.' : ''
  const rearModel = s0285 ? 'S0285' : sharedGrain ? 'S0281' : ''
  const rearJunction = singleChair && view === 'WBG-Back' && rearModel
    ? fs.readFileSync(path.join(prompts, rearModel, 'WBG-Back-junction.txt'), 'utf8').trim()
    : ''
  const isS0293=singleChair && (model ? model==='S0293' : sku==='42083771')
  const seamGuide=isS0293 ? require('../references/prompts/S0293-seams.json')[view] : ''
  const [direction, ...finishing] = directions
  if (role) {
    const grainScale = density || hasSwatch
      ? 'Use the full product as the scale reference. Magnify local material detail only with the actual change of framing. Never apply the base texture scale twice.' : ''
    const plainSeam = (model ? model === 'S0293' : sku === '42083771') && role === 'D1'
      ? 'Preserve the continuous fabric over the front arm end and the shallow seat front join. No added horizontal stitch row or black trench.' : ''
    const prompt = [templateText, 'Image 1 identifies the exact product and visible construction. ' + product,
      'Single focal feature: ' + input.feature.trim(), camera, evidence, texture, grainScale, preserve,
      supportDetail && fs.readFileSync(path.join(prompts,'single-sofa/supports.txt'),'utf8').trim(),
      mountedFeet, legSurface, nailFinish, surfaceRule, plainSeam, exposure && pink.instruction(exposure)].filter(Boolean).join('\n\n')
    return {sku,view,role,feature:input.feature.trim(),...destination,ready:true,images,prompt,
      ...(legFinish ? {legFinish} : {}), ...(density ? {density} : {}), ...(exposure ? {exposure} : {})}
  }
  const pose = profile === 'recliner'
    ? fs.readFileSync(path.join(prompts, 'recliner/upright.txt'), 'utf8').trim()
    : ''
  // The fixed back has its own upholstery instructions, without recliner flaps or wiring.
  const finish = view === 'WBG-Back' && (profile === 'fixed-sofa' || rearJunction) ? [] : finishing
  const prompt = [sourceGuide, product, evidence, texture, pose, sofaDirection ?? direction, camera, perspective, supports, mountedFeet, legSurface, nailFinish, preserve, surfaceRule, rearJunction, seamGuide,
    ...finish, lighting, exposure && pink.instruction(exposure), framing].filter(Boolean).join('\n\n')
  return {sku, view, ...destination, ready: true, images, prompt, ...(legFinish ? {legFinish} : {}), ...(density ? {density} : {}), ...(exposure ? {exposure} : {})}
}

if (require.main === module) {
  try {
    const file = path.resolve(process.argv[2])
    const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    const result = build(input, path.dirname(file))
    console.log(JSON.stringify(result, null, 2))
    if (!result.ready) process.exitCode = 2
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = { build }
