'use strict'

// Geometry only. A straight taper may have two sloping sides even when its axis is vertical.
// All distances use the original raster, before any normalization for display.
const review = reason => ({status: 'review', reason})
function fitLine(points) {
  const count = points.length
  if (count < 5) return review('直段采样不足')
  const mx = points.reduce((a,p)=>a+p[0],0)/count
  const my = points.reduce((a,p)=>a+p[1],0)/count
  const yy = points.reduce((a,p)=>a+(p[1]-my)**2,0)
  if (!(yy > 0)) return review('直段高度不足')
  const slope = points.reduce((a,p)=>a+(p[0]-mx)*(p[1]-my),0)/yy
  const x = y => mx+slope*(y-my)
  const errors = points.map(p=>Math.abs(p[0]-x(p[1])))
  const maxPx = Math.max(...errors)
  const rmsPx = Math.sqrt(errors.reduce((a,e)=>a+e*e,0)/count)
  const segment = [points[0][1], points[count-1][1]].map(y=>[x(y),y])
  return {status:maxPx<=1?'straight':'review', count, slope, segment, maxPx, rmsPx,
    worst:points[errors.indexOf(maxPx)]}
}

// An inclined rail hides different lengths of a round taper on the two sides.
// The measured axis only moves the search window. Never project an edge onto it.
function checkRoundTaper(data,info,s) {
  const w=s.right-s.left,h=s.bottom-s.top,cx=(s.left+s.right)/2
  const axisY=s.axisY??s.top, tilt=s.axisSlope??0
  if (![w,h,cx,axisY,tilt].every(Number.isFinite) || !(w>=12 && h>=22 &&
      s.top>=0 && s.bottom<=info.height && axisY>=s.top && axisY<s.bottom && info.channels>=3))
    return review('核对圆锥脚取点、倾角及图像尺寸')
  if (s.outline || s.ridgePoints || s.ridgeVisible || s.edgeRows)
    return review('圆锥脚实物需左右分开取点。线稿、棱线或共用区间请另核对')
  const first=Math.max(0,Math.floor(s.top-.32*h)), last=Math.floor(s.bottom-.10*h)
  const scan=(y,d)=>{
    const x0=Math.floor(cx+tilt*(y+.5-axisY))
    const rgb=(x,c)=>data[(y*info.width+x)*info.channels+c]
    const tone=x=>rgb(x,1)
    const light=x=>tone(x)>218 && Math.max(rgb(x,0),tone(x),rgb(x,2))-Math.min(rgb(x,0),tone(x),rgb(x,2))<13
    for(let n=Math.ceil(.16*w);n<=.76*w;n++) {
      const x=x0+n*d
      if (x<5 || x>=info.width-5 || !light(x) || Math.min(tone(x+d),tone(x+2*d))<182) continue
      const bg=Math.max(tone(x),tone(x+d),tone(x+2*d))
      const inner=(tone(x-3*d)+tone(x-4*d)+tone(x-5*d))/3
      if (bg-inner<84 || inner>149) continue
      const mid=(bg+inner)/2
      let k=x
      while ((x-k)*d<4 && tone(k-d)>mid) k-=d
      if (tone(k-d)>mid || tone(k)<=mid || tone(k)-tone(k-d)<18) continue
      // A sloped upholstered rail can be mistaken for an edge for a few rows.
      if (Math.max(Math.abs(rgb(k,0)-rgb(k,2)),Math.abs(rgb(k-d,0)-rgb(k-d,2)))>14 && y<s.top+.28*h) continue
      return k+.5-d*(tone(k)-mid)/(tone(k)-tone(k-d))
    }
    return null
  }
  const side=(d,range)=>{
    if (range!==undefined && (!Array.isArray(range) || range.length!==2 ||
        !range.every(Number.isInteger) || range[0]<first || range[0]>s.top+.28*h ||
        range[1]>=s.bottom || range[1]-range[0]<.55*h))
      return review('复核该侧实际遮挡终点与倒角起点')
    const pts=[],end=range?.[1]??last
    for(let y=first;y<=end;y++) {
      const x=scan(y,d)
      if (x===null) {
        if (!pts.length && y<(range?.[0]??s.top+.28*h)) continue
        return review('第 '+y+' 行边缘受遮挡或反差不足')
      }
      if (!pts.length && range && y<range[0]) return review('所选首行遗漏上口的可见直段')
      pts.push([x,y+.5])
    }
    if (pts.length<Math.max(14,.55*h)) return review('可辨认的圆锥直段不足')
    return fitLine(pts)
  }
  const left=side(-1,s.leftRows), right=side(1,s.rightRows)
  const result={left,right}
  if (left.segment && right.segment) {
    result.widthLossPx=(left.slope-right.slope)*h
    if (result.widthLossPx<=1 || (s.checkVertical && (left.slope<=0 || right.slope>=0)))
      result.reason='圆锥脚的收窄方向或幅度异常'
  }
  result.status=!result.reason && left.status==='straight' && right.status==='straight'?'straight':'review'
  return result
}

function checkStraightEdges(data, info, s) {
  if (s.profile==='round-taper') return checkRoundTaper(data, info, s)
  const w = s.right-s.left, h = s.bottom-s.top, cx = (s.left+s.right)/2
  if (!(w>=12 && h>=22 && cx-.73*w>=0 && cx+.73*w<info.width &&
        s.top>=0 && s.bottom<=info.height)) return review('脚身太小或留白不足')
  const tone = (x,y) => {
    const i = (y*info.width+x)*info.channels
    return Math.min(data[i],data[i+1],data[i+2])
  }
  // Scan toward the outside from the interior of a solid foot or its outline. Use a short local light run so a sloping
  // rail beyond the foot does not get mistaken for a second edge.
  const scan = (y, direction) => {
    const t = d=>tone(Math.floor(cx)+d*direction,y)
    // A hollow drawing may have an interior corner line. Locate the
    // outer stroke from the light background in this case.
    const lo=Math.ceil((s.outline ? .24 : .18)*w), hi=Math.floor((s.outline ? .61 : .66)*w)
    for (let d=s.outline?hi:lo;d>=lo && d<=hi;d+=s.outline?-1:1) {
      const bg = Math.min(t(d),t(d+1),t(d+2))
      if (bg<225 || t(d-1)>bg-15) continue
      const inner = Math.min(t(d-1),t(d-2),t(d-3),t(d-4))
      if (bg-inner<54) continue
      const half = (Math.max(t(d),t(d+1),t(d+2))+inner)/2
      let i=d
      while (i>d-4 && t(i-1)>half) i--
      if (t(i-1)>half || t(i)<=half) return null
      return Math.floor(cx)+.5+direction*(i-(t(i)-half)/(t(i)-t(i-1)))
    }
    return null
  }
  const span=s.edgeRows || [Math.ceil(s.top+.06*h),Math.floor(s.bottom-.10*h)]
  if (!Array.isArray(span) || span.length!==2 || !span.every(Number.isInteger) ||
      span[0]<s.top || span[1]>=s.bottom || span[1]-span[0]<h*.55)
    return review('直段范围应覆盖脚高的 55% 以上，且在支脚区域内')
  const side = dir => {
    const pts=[]
    for(let y=span[0];y<=span[1];y++) {
      const pos=scan(y,dir)
      if (pos===null) {
        if (!pts.length && !s.edgeRows && y<s.top+.28*h) continue
        return review('第 '+y+' 行边缘受遮挡或反差不足')
      }
      pts.push([pos,y+.5])
    }
    if (pts.length<Math.max(14,.55*h)) return review('可辨认的直段不足')
    return fitLine(pts)
  }
  const left=side(-1),right=side(1)
  const checks=[left,right]
  const result={left,right}
  if (s.profile==='square-taper' && left.segment && right.segment) {
    // Test the difference, not the sign of either slope on a genuine angled leg.
    const delta=left.slope-right.slope
    result.widthLossPx=delta*h
    if (result.widthLossPx<=1 || (s.checkVertical && (left.slope<=0 || right.slope>=0)))
      result.reason='方锥脚的收窄方向或幅度异常'
  }
  // An oblique square leg can have a third visible ridge. Trace actual points
  // on the ridge, not on its highlight or grain. Never invent a ridge in front view.
  if (s.ridgePoints!==undefined) {
    const p=s.ridgePoints
    const valid=Array.isArray(p) && p.length>=5 &&
      p.every((v,i)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&
        v[0]>s.left&&v[0]<s.right&&v[1]>=s.top&&v[1]<s.bottom&&(!i||v[1]>p[i-1][1])) &&
      p.at(-1)[1]-p[0][1]>=.55*h &&
      p.slice(1).every((v,i)=>v[1]-p[i][1]<=.32*h)
    result.ridge=valid?fitLine(p):review('转角棱线需沿实图从上到下分散取至少五点')
    checks.push(result.ridge)
  } else if (s.ridgeVisible===true) result.reason='可见转角棱线缺少实测点'
  result.status=!result.reason && checks.every(q=>q.status==='straight')?'straight':'review'
  return result
}
module.exports={fitLine,checkStraightEdges}
