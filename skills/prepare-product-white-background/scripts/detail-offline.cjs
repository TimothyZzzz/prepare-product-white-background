'use strict'
// Offline layout for pre-oriented sRGB PNG / JPEG inputs. All pixel work is in memory.
const fs = require('node:fs')
const {decodeImage, encodePNG} = require('./color-match/png-io.js')
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi))
function weights(source, length, scale) {
  const width=Math.max(1,scale), center=(source-1)/2
  // Use normalized separable Lanczos-3, widening the kernel on reduction.
  function sinc(x) { return Math.abs(x)<1e-10?1:Math.sin(Math.PI*x)/(Math.PI*x) }
  return Array.from({length},(_,i)=>{
    const x=center+(i-(length-1)/2)*scale, taps=[]
    let sum=0
    for(let k=Math.ceil(x-3*width); k<=x+3*width; ++k){
      const t=(k-x)/width,w=sinc(t)*sinc(t/3)
      if(Math.abs(w)<1e-10)continue
      taps.push([clamp(k,0,source-1),w])
      sum+=w
    }
    for(const a of taps)a[1]/=sum
    return taps
  })
}
function draw(buf,img,offset,geometry){
  const {size,width:w,height:h,radius}=geometry
  const {data,width:iw,height:ih}=img
  const scale=Math.min(iw/w,ih/h)
  const xs=weights(iw,w,scale),ys=weights(ih,h,scale)
  // Limit memory to the few horizontally resampled rows needed for one output row.
  const cache=new Map()
  function row(y){
    if(cache.has(y))return cache.get(y)
    const out=new Float32Array(w*3)
    for(let x=0;x<w;x++){
      const i=x*3
      for(const [u,k] of xs[x]){
        const j=(iw*y+u)*4,alpha=data[j+3]/255
        for(let c=0;c<3;c++)out[i+c]+=k*(243+(data[j+c]-243)*alpha)
      }
    }
    cache.set(y,out)
    return out
  }
  for(let y=0;y<h;y++){
    const line=new Float32Array(w*3)
    for(const [u,k] of ys[y]){
      const r=row(u)
      for(let j=0;j<line.length;j++)line[j]+=r[j]*k
    }
    for(const v of cache.keys())if(v<ys[y][0][0])cache.delete(v)
    const dy=Math.max(0,radius-Math.min(y+.5,h-y-.5))
    for(let x=0;x<w;x++){
      const dx=Math.max(0,radius-Math.min(x+.5,w-x-.5))
      const mix=clamp(radius+.5-Math.hypot(dx,dy),0,1)
      const j=((y+offset[1])*size+x+offset[0])*3
      for(let c=0;c<3;c++)buf[j+c]=Math.round(255+(clamp(line[x*3+c],0,255)-255)*mix)
    }
  }
}
function chunk(type,payload) {
  const data=Buffer.concat([Buffer.from(type,'ascii'),payload])
  let crc=-1
  for(const x of data){crc^=x;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  const out=Buffer.alloc(12+payload.length)
  out.writeUInt32BE(payload.length,0);data.copy(out,4);out.writeUInt32BE((~crc)>>>0,data.length+4)
  return out
}
function layout(tiles,geometry){
  const {positions,size}=geometry
  if(tiles.length!==4)throw Error('请选择四张独立近景')
  const rgb=Buffer.alloc(size*size*3,255)
  for(const [i,tile] of tiles.entries())draw(rgb,decodeImage(fs.readFileSync(tile)),positions[i],geometry)
  const png=encodePNG(size,size,rgb,3),ppm=Math.round(300/0.0254)
  const d=Buffer.alloc(9);d.writeUInt32BE(ppm,0);d.writeUInt32BE(ppm,4);d[8]=1
  return Buffer.concat([png.subarray(0,33),chunk('sRGB',Buffer.from([0])),chunk('pHYs',d),png.subarray(33)])
}
module.exports={layout}
