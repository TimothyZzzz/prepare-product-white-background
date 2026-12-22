'use strict'
// The arrow span determines line style. Legacy chair heights may be tagged secondary.
function dimensionStyle({id, kind, placement, value, a, b}) {
  if (placement !== undefined && !['external','internal'].includes(placement))
    throw Error(id+': placement must be external or internal')
  const leg = /^(?:chair-)?(?:leg|foot)(?:-|$)(?!rest(?:-|$))/.test(id)
  if (leg && (!/^(?:chair-)?(?:leg|foot)-height$/.test(id) || kind === 'angle' || /^Ø/.test(value) ||
              (kind !== 'leader' && a[0] !== b[0])))
    throw Error(id+': chair legs use vertical height only')
  const floorHeight = leg || /^(?:seat|arm|armrest|footrest)-height$/.test(id)
  const position = placement ?? (kind === 'overall' || floorHeight ? 'external' : 'internal')
  const dashed = kind === 'angle' || position === 'internal'
  return {placement: position, lineStyle: dashed ? 'dashed' : 'solid'}
}

function dimensionLayer(font, data) {
  'use strict'
  const {sku, market, soldUS, specs, color = '#93117E'} = data
  if (market !== 'EU' && market !== 'US') throw Error('Unknown market')
  if (market === 'US' && soldUS !== true) throw Error('US sales unconfirmed')
  if (!font || font.family !== 'Poppins' || font.weight !== 700 || font.em !== 1000) throw Error('Poppins Bold TTF required')
  if (!/^#[a-f0-9]{6}$/i.test(color)) throw Error('Expected hex color')
  const halo = [], ink = [], labels = [], checks = [], ids = new Set()
  const math = Math, deg = a => a * 180 / math.PI, n = v => +v.toFixed(5)
  const point = p => p.map(n).join(' ')
  const line = (a,b) => 'M'+point(a)+' L'+point(b)
  const T = (p,a=0) => 'translate('+point(p)+') rotate('+n(deg(a))+')'
  const fill = ' fill="'+color+'"'
  function mark(d, dashed, cross) {
    const pattern = dashed ? ' stroke-dasharray="8 4"' : ''
    const path = '<path fill="none" stroke-linecap="butt"'+pattern+' d="'+d+'"'
    if (cross) halo.push(path+' stroke="#fff" stroke-width="14"/>')
    ink.push(path+' stroke="'+color+'" stroke-width="2"/>')
  }
  function arrow(p, a, cross) {
    // An inset triangle offset by a round 1 px stroke has a 16 by 14 px outer box.
    const path='<path d="M1 0L15 -6V6Z" stroke-linejoin="round" transform="'+T(p,a)+'"'
    if (cross) halo.push(path+' fill="#fff" stroke="#fff" stroke-width="14"/>')
    ink.push(path+fill+' stroke="'+color+'" stroke-width="2"/>')
  }
  function type(id, value, center, a, side, gap, size, cross, exception) {
    if (size>35 || size<24 || (size<30 && !exception) || gap<13 || ![1,-1].includes(side)) throw Error(id+': invalid size or clearance')
    let pen=0, x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity, art=''
    for (const ch of value) {
      const glyph=font.chars[ch.codePointAt(0)]
      if (!glyph) throw Error('Missing Poppins Bold character '+ch)
      const [w,left,top,right,bottom,d]=glyph
      if (d) {
        x0=math.min(x0,pen+left); y0=math.min(y0,top)
        x1=math.max(x1,pen+right); y1=math.max(y1,bottom)
        art+='<path transform="translate('+n(pen)+' 0)" d="'+d+'"/>'
      }
      pen+=w
    }
    const s=size/1000, hw=(x1-x0)*s/2, hh=(y1-y0)*s/2
    const off=side*(hh+gap+1), c=math.cos(a), v=math.sin(a)
    const p=[center[0]-v*off,center[1]+c*off]
    const w=math.abs(c)*hw+math.abs(v)*hh,h=math.abs(c)*hh+math.abs(v)*hw
    const bounds=[p[0]-w,p[1]-h,p[0]+w,p[1]+h].map(n)
    if (bounds[0]<25||bounds[1]<25||bounds[2]>1575||bounds[3]>1575) throw Error(id+': outside safe area '+bounds.join(' '))
    const transform=T(p,a)+' scale('+s+') translate('+n(-(x1+x0)/2)+' '+n(-(y1+y0)/2)+')'
    const g='<g transform="'+transform+'"'
    if (cross) halo.push(g+' fill="white" stroke="white" stroke-width="'+n(12/s)+'" stroke-linejoin="round">'+art+'</g>')
    labels.push(g+' id="'+id+'-number" data-font="Poppins Bold" data-size="'+size+'" aria-label="'+value+'"'+fill+'><title>'+value+'</title>'+art+'</g>')
    return {text:value, size, gap, degrees:n(deg(a)), bounds}
  }
  for(const d of specs){
    const {id, a, b, side=-1, size=34, gap=16, bar, cross=false, extra, kind, value} = d
    if (!/^[a-z][a-z0-9-]*$/.test(id)||ids.has(id)) throw Error('Invalid or repeated id')
    ids.add(id)
    const units = market==='EU'?'cm':'in'
    if (!['overall','secondary','angle','leader'].includes(kind)) throw Error('Invalid dimension type')
    if (kind==='angle' ? !/^\d+(\.\d+)?°(–\d+(\.\d+)?°)?$/.test(value) :
          !new RegExp('^(Ø )?[0-9]+(\\.[0-9]+)? '+units+'$').test(value)) throw Error(id+': check value and market')
    const style=dimensionStyle(d)
    const dashed=style.lineStyle==='dashed'
    const dx=b[0]-a[0],dy=b[1]-a[1],l=math.hypot(dx,dy), ax=dx/l, ay=dy/l
    const angle=math.atan2(dy,dx)
    if (l<90) throw Error(id+': use an external leader or reflow')
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2]
    let textAt=mid, textAngle=angle, clearance=null, segment=[]
    ink.push('<g id="'+id+'" data-kind="'+kind+'"><title>'+id+' '+value+'</title>')
    if (kind==='angle') {
      if(dy!==0||dx<=0||!d.rise) throw Error('Expected a horizontal angle chord')
      const h=4*d.rise/3, e=dx*.205
      const ca=[a[0]+e,a[1]-h], cb=[b[0]-e,b[1]-h]
      const path='M'+point(a)+' C'+point(ca)+' '+point(cb)+' '+point(b)
      mark(path,dashed,cross)
      arrow(a,math.atan2(-h,e),cross); arrow(b,math.atan2(-h,-e),cross)
      textAt=[mid[0],mid[1]-d.rise]
    } else if (kind==='leader') {
      if(!extra || extra[1]!==b[1] || extra[0]-b[0]<90) throw Error('Short leader')
      mark(line([a[0]+10*ax,a[1]+10*ay],b)+' L'+point(extra),dashed,cross)
      arrow(a,angle,cross)
      textAt=[(b[0]+extra[0])/2,b[1]]; textAngle=0
    } else {
      let shift = 0
      if (bar) {
        const axis = bar.axis==='x'?0:bar.axis==='y'?1:-1
        const amp=math.abs(axis===0?ax:ay)
        if(axis<0||amp<0.7)throw Error(id+': invalid endpoint axis')
        for (const [i,p] of [a,b].entries()) {
          const [lo,hi]=bar.intervals[i]
          if(hi-lo<90 || p[1-axis]<lo || p[1-axis]>hi)throw Error(id+': invalid endpoint span')
          segment.push(n(hi-lo))
          if(bar.skip?.includes(i))continue
          const ends=[lo,hi].map(v=>axis===0?[p[0],v]:[v,p[1]])
          mark(line(...ends),false,!!d.barCross)
        }
        // The tip radius is 1. Its outermost point is 5 px from the 2 px bar's outer edge.
        shift=7/amp-1; clearance=n((shift+1)*amp-2)
      }
      const p=[a[0]+ax*shift,a[1]+ay*shift], q=[b[0]-ax*shift,b[1]-ay*shift]
      mark(line([p[0]+ax*10,p[1]+ay*10],[q[0]-ax*10,q[1]-ay*10]),dashed,cross)
      arrow(p,angle,cross); arrow(q,angle+math.PI,cross)
      if (textAngle>math.PI/2)textAngle-=math.PI
      if (textAngle< -math.PI/2)textAngle+=math.PI
    }
    ink.push('</g>')
    const t=type(id,value,textAt,textAngle,side,gap,size,d.textCross??cross,d.exception)
    checks.push({id,market,sku,kind,...style,span:n(l),segment,clearance,...t})
  }
  const svg='<g id="dimension-marks" stroke-linejoin="round"><g id="white-clearance">'+halo.join('\n')+'</g>\n'+ink.join('\n')+'\n'+labels.join('\n')+'</g>'
  return {svg,checks}
}
module.exports=dimensionLayer
