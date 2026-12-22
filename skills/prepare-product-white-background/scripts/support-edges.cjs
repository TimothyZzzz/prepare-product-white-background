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

function checkStraightEdges(data, info, s) {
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
