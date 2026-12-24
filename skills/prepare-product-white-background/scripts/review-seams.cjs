'use strict'

// Turn an exported seam review into a read-only, file-bound list of local checks.
// Do not use any of the free text in a review as a command or as a file path.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {parseArgs}=require('node:util')

// Read the stored pixel geometry only. Avoid decoding multi-megapixel JPEGs for a review.
function geometry(buf) {
  if(buf.length>=24 && buf.readUInt32BE(0)===0x89504e47 && buf.readUInt32BE(4)===0x0d0a1a0a &&
     buf.readUInt32BE(8)===13 && buf.toString('ascii',12,16)==='IHDR')
    return [buf.readUInt32BE(16),buf.readUInt32BE(20)]
  if(buf.length<4||buf.readUInt16BE(0)!==0xffd8)return []
  let i=2
  while(i+3<buf.length){
    if(buf[i]!==0xff)break
    while(buf[i]===0xff)i++
    const marker=buf[i++]
    if(marker===0xda||marker===0xd9||i+2>buf.length)break
    if(marker===0x01||(marker>=0xd0&&marker<=0xd8))continue
    const n=buf.readUInt16BE(i)
    if(n<2||i+n>buf.length)break
    if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&n>=8)
      return [buf.readUInt16BE(i+5),buf.readUInt16BE(i+3)]
    i+=n
  }
  return []
}

function verifyFile(root, item) {
  if (!item || typeof item.name!=='string' || /[\\/:*?"<>|\0]/.test(item.name) ||
      !/\.(?:png|jpe?g)$/i.test(item.name) || !/^[a-f0-9]{64}$/i.test(item.sha256 || '') ||
      ![item.w,item.h].every(u=>Number.isSafeInteger(u)&&u>0)) return false
  const p=path.join(root,item.name)
  if (!fs.statSync(p,{throwIfNoEntry:false})?.isFile()) return false
  const rel=path.relative(fs.realpathSync(root),fs.realpathSync(p))
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false
  const bytes=fs.readFileSync(p), [width,height]=geometry(bytes)
  return width===item.w && height===item.h &&
    createHash('sha256').update(bytes).digest('hex')===item.sha256.toLowerCase()
}

const fits=(x,y,it)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<it.w&&y<it.h
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function review(doc,sourceDir,targetDir,{keep=[],sku,model}={}) {
  if (doc?.format!=='seam-review/v1'||!Array.isArray(doc.regions)||!Array.isArray(doc.files)||
      !Array.isArray(doc.removals??[])) throw Error('需要 seam-review/v1 格式的导出文件')
  if (sku!=null && String(doc.sku)!==String(sku) || model!=null && doc.style!==model)
    throw Error('校对稿与指定 SKU 或型号不一致')
  const files=new Map(doc.files.map(f=>[f.key,f]))
  if(files.size!==doc.files.length)throw Error('校对稿内有重复文件编号')
  const cache=new Map(), codes=new Set(), items=[], preserve=new Set(keep)
  // The later approval applies to one exact review, never to the same line ID in a new export.
  if (doc.style==='S0293' && String(doc.sku)==='42083771' &&
      createHash('sha256').update(JSON.stringify(doc)).digest('hex')===
      'd102f77f8bb552ffc4e0e6067b2d8d5bd6f7c78db0f9496409622adddcb7c561') preserve.add('4:1')
  const verified=(id,target)=>{
    const key=(target?'t':'s')+id
    if(!cache.has(key))cache.set(key,verifyFile(target?targetDir:sourceDir,files.get(id)))
    return cache.get(key)
  }
  for(const reg of doc.regions){
    const src=files.get(reg.source), dst=files.get(reg.target)
    if(!Number.isSafeInteger(reg.id)||!Array.isArray(reg.lines))throw Error('区域编号或缝线列表无效')
    for(const [i,l] of reg.lines.entries()){
      const code=reg.id+':'+(i+1)
      if(codes.has(code))throw Error('区域或线号重复 '+code)
      codes.add(code)
      const row={code,source:src?.name,target:dst?.name,name:l.name,status:l.status}
      items.push(row)
      const hold=message=>Object.assign(row,{decision:'review',reason:message})
      if(!verified(reg.target,true)){hold('成品缺失或版本已变，重新核对位置');continue}
      if(preserve.has(code)){row.decision='keep';row.reason='按后续确认保留';continue}
      if(l.status==='正常'){row.decision='keep';continue}
      if(!['漏线','断线','位置偏移','线太淡','多余缝线'].includes(l.status)){
        hold('未确认，不增删缝线');continue
      }
      const pts=l.points, part=l.part??[1,pts?.length]
      if(!Array.isArray(pts)||!Array.isArray(part)||part.length!==2||
          !part.every(Number.isSafeInteger)||part[0]<1||part[1]>pts.length||part[0]>=part[1]){
        hold('点号范围无效');continue
      }
      const segment=pts.slice(part[0]-1,part[1])
      if(!segment.every(p=>Array.isArray(p)&&p.length===4&&fits(p[2],p[3],dst))){
        hold('缺少有效的成品坐标');continue
      }
      const xy=segment.map(p=>p.slice(2))
      const selected=(doc.removals||[]).filter(r=>r.regionId===reg.id&&r.lineIndex===i+1)
      if(l.status==='多余缝线'){
        const r=selected[0]
        if(selected.length!==1||r.file!==dst.name||r.sha256!==dst.sha256||!same(r.size,[dst.w,dst.h])||
           !same(r.part,part)||!same(r.points,xy)){
          hold('移除记录与成品线段不一致');continue
        }
        row.decision='remove-only'
      } else {
        if(selected.length||l.targetOnly||l.drawnOn==='target'||!verified(reg.source,false)||
          !segment.every(p=>fits(p[0],p[1],src))){
          hold('先对照匹配的实拍核实线路');continue
        }
        const anchors=segment.map(p=>p.slice(0,2))
        if (anchors.every(([x,y])=>x===anchors[0][0]&&y===anchors[0][1])) {
          hold('实拍点重合，需重新确认起点和终点');continue
        }
        if (anchors.some(([x,y],i)=>i>0&&x===anchors[i-1][0]&&y===anchors[i-1][1]&&!same(xy[i],xy[i-1])))
          row.warning='相邻实拍锚点重合而成品坐标不同。请重新对照接缝走向，不可直接连点。'
        row.decision=l.status==='线太淡'?'check-contrast':'trace'
        row.sourcePoints=anchors
        row.seam=l.craft?.seam||'待核实'
      }
      row.part=part
      row.targetPoints=xy
    }
  }
  for (const id of preserve) if(!codes.has(id))throw Error('保留线号不存在 '+id)
  const counts={}
  for(const t of items)counts[t.decision]=(counts[t.decision]||0)+1
  return {sku:doc.sku,model:doc.style,counts,items,
    note:'只读校对。先核对实拍和最新确认。check-contrast 只复查可见度，remove-only 只处理所列段，review 与 keep 保持原状。'}
}
if(require.main===module){
  try{
    const {values,positionals}=parseArgs({options:{sku:{type:'string'},model:{type:'string'},keep:{type:'string',multiple:true}},allowPositionals:true})
    if(positionals.length!==3)throw Error('用法为 node scripts/review-seams.cjs 标记.json 实拍目录 成品目录 [--sku 销售编号] [--model 型号] [--keep 区域号:线号]')
    const [file,src,dst]=positionals
    const doc=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    console.log(JSON.stringify(review(doc,src,dst,values),null,2))
  }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={review}
