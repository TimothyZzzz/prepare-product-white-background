'use strict'

// Names belong to exports. Keep view IDs unchanged for template and camera lookup.
function viewName(value) {
  if (typeof value !== 'string') return ''
  const stem = value.trim().replace(/\.(?:png|jpe?g)$/i, '').replace(/^(?:AI-)+/i, '')
  return stem === '场景图用' ? 'AI场景图用' : stem
}

function outputName(value) {
  const view = viewName(value)
  if (!view || /[\\/:*?"<>|\x00-\x1f]/.test(view) || /^\.+$/.test(view))
    throw Error('请传入图型名或图片文件名，路径单独指定')
  const ext = value.trim().match(/\.(?:png|jpe?g)$/i)?.[0] || '.png'
  if (/^WBG-Material$/i.test(view)) return 'WBG-Material' + ext
  const stem = view === 'AI场景图用' ? '场景图用' : view
  return 'AI-' + stem + ext
}

if (require.main === module) {
  try {
    if (process.argv.length < 3) throw Error('node output-name.cjs WBG-Front Detail "WBG-Function (1)"')
    console.log(process.argv.slice(2).map(outputName).join('\n'))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
module.exports = {outputName, viewName}
