'use strict'

// Recompile only the height annotation of an already fitted 1600 px line drawing.
const fs = require('node:fs')
const path = require('node:path')
const {decodePNG, encodePNG} = require('./color-match/png-io.js')
const {outputName, skuDirectory, outputArgs} = require('./output-name.cjs')
const labelFile = path.resolve(__dirname, '../references/templates/height-180-185.png')
const frame = {left:29, top:29, right:1569, bottom:1569}
const label = {left:32, top:1527, width:232, height:41, text:'180-185 cm'}

function measure(image) {
  const {width:w, height:h, data} = image
  if (w !== 1600 || h !== 1600) throw Error('需要 1600 × 1600 px 的已排版线稿')
  let left=w, top=h, right=-1, bottom=-1, outside=0, occupied=0
  for (let y=0, i=0; y<h; y++) for (let x=0; x<w; x++, i+=4) {
    if (data[i+3] !== 255) throw Error('请先确认线稿为不透明白底')
    if (data[i]===255 && data[i+1]===255 && data[i+2]===255) continue
    left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y)
    if (x<frame.left || y<frame.top || x>frame.right || y>frame.bottom) outside++
    if (x<=label.left+label.width+1 && y>=label.top-2) occupied++
  }
  if (right < 0) throw Error('线稿为空')
  return {bounds:[left,top,right,bottom], outside, occupied}
}

function layout(source) {
  const image = decodePNG(fs.readFileSync(source))
  const subject = measure(image)
  if (subject.outside) throw Error('人椅主体超出蓝框')
  if (subject.occupied) throw Error('左下角已有图形或标注。请使用未标注底稿，必要时单独排版')
  const [l,t,r,b] = subject.bounds
  const w = frame.right-frame.left+1, h = frame.bottom-frame.top+1
  const x = [l-frame.left,frame.right-r], y = [t-frame.top,frame.bottom-b]
  const fitX = Math.max(...x)<=0.01*w && (b-t+1)>=0.20*h && Math.abs(y[0]-y[1])<=2
  const fitY = Math.max(...y)<=0.01*h && (r-l+1)>=0.20*w && Math.abs(x[0]-x[1])<=2
  if (!fitX && !fitY) throw Error('请先将人物和座椅作为整体等比放大并在蓝框内居中')
  const stamp=decodePNG(fs.readFileSync(labelFile))
  if (stamp.width!==label.width || stamp.height!==label.height) throw Error('身高标注模板尺寸不符')
  for (let y=0; y<stamp.height; y++) for (let x=0; x<stamp.width; x++) {
    const s=(y*stamp.width+x)*4, d=((y+label.top)*image.width+label.left+x)*4
    image.data.set(stamp.data.subarray(s,s+4), d)
  }
  const final=measure(image)
  if (final.outside || !final.occupied) throw Error('标注未通过范围检查')
  const rgb=Buffer.alloc(image.width*image.height*3)
  for (let i=0,j=0; i<image.data.length; i+=4,j+=3) {
    rgb[j]=image.data[i]; rgb[j+1]=image.data[i+1]; rgb[j+2]=image.data[i+2]
  }
  const base=encodePNG(image.width,image.height,rgb,3)
  // PNG pHYs chunk: 11811 pixels per metre on both axes (300 ppi), including its CRC.
  const density=Buffer.from('000000097048597300002e2300002e230178a53f76','hex')
  const png=Buffer.concat([base.subarray(0,33),density,base.subarray(33)])
  const qa={frame,subject:subject.bounds,label,complete:final.bounds,outsidePixels:final.outside,
    labelPixels:final.occupied,fill:[(r-l+1)/w,(b-t+1)/h]}
  return {png,qa}
}

if (require.main===module) {
  try {
    const {args,sku}=outputArgs(process.argv.slice(2))
    if (args.length!==2) throw Error('node scripts/layout-silhouette.cjs --sku 42083717 outline.png "成品父目录"')
    const {png,qa}=layout(args[0])
    const dir=skuDirectory(args[1],sku)
    const file=path.join(dir,outputName('WBG-Size-Silhouette'))
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(file,png,{flag:'wx'})
    console.log(JSON.stringify({file,...qa},null,2))
  } catch(e) {
    console.error(e.code==='EEXIST'?'成品已存在。请先输出到新的校样目录。':e.message)
    process.exitCode=1
  }
}
module.exports={layout,measure,label,frame}
