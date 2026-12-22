/*!
 * png-io.js — Node 端零依赖 PNG 解码 / 编码
 * ------------------------------------------------------------------
 * 只使用 Node 内置 zlib，无需 npm 安装任何依赖。
 *  - decodePNG(buffer)  → { width, height, data(RGBA Uint8ClampedArray) }
 *  - encodePNG(width,height,rgba|rgb) → Buffer
 * 解码器针对 1600×1600 类大图做过优化（逐行反滤波 + 仅保留上一行），
 * 单张耗时约 60~80ms（原型实现约 1.2s）。
 */
'use strict';

const zlib = require('zlib');

function decodePNG(buf) {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是有效的 PNG 文件');
  let off = 8, width = 0, height = 0, depth = 8, colorType = 0, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'PLTE') palette = Buffer.from(data);
    else if (type === 'tRNS') trns = Buffer.from(data);
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height) throw new Error('PNG 头信息缺失');
  if (interlace) throw new Error('暂不支持隔行扫描（Adam7）PNG');
  if (depth !== 8 && !(depth === 16 && colorType !== 3)) throw new Error('暂不支持位深 ' + depth);

  const raw = zlib.inflateSync(idat.length === 1 ? idat[0] : Buffer.concat(idat));
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error('不支持的 PNG 颜色类型 ' + colorType);
  const bytesPerSample = depth / 8;
  const bpp = Math.max(1, channels * bytesPerSample);
  const stride = width * channels * bytesPerSample;

  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  const out = new Uint8ClampedArray(width * height * 4);
  let p = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const base = p; p += stride;
    switch (filter) {
      case 0:
        cur.set(raw.subarray(base, base + stride));
        break;
      case 1:
        for (let i = 0; i < bpp; i++) cur[i] = raw[base + i];
        for (let i = bpp; i < stride; i++) cur[i] = (raw[base + i] + cur[i - bpp]) & 255;
        break;
      case 2:
        for (let i = 0; i < stride; i++) cur[i] = (raw[base + i] + prev[i]) & 255;
        break;
      case 3:
        for (let i = 0; i < bpp; i++) cur[i] = (raw[base + i] + (prev[i] >> 1)) & 255;
        for (let i = bpp; i < stride; i++) cur[i] = (raw[base + i] + ((cur[i - bpp] + prev[i]) >> 1)) & 255;
        break;
      case 4:
        for (let i = 0; i < bpp; i++) cur[i] = (raw[base + i] + prev[i]) & 255;
        for (let i = bpp; i < stride; i++) {
          const a = cur[i - bpp], b = prev[i], c = prev[i - bpp];
          const pa = a + b - c, da = pa - a, db = pa - b, dc = pa - c;
          const aa = da < 0 ? -da : da, bb = db < 0 ? -db : db, cc = dc < 0 ? -dc : dc;
          cur[i] = (raw[base + i] + ((aa <= bb && aa <= cc) ? a : (bb <= cc ? b : c))) & 255;
        }
        break;
      default:
        throw new Error('未知的 PNG 滤波类型 ' + filter);
    }

    // 仅输出需要的行：转 RGBA8
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const s = x * channels * bytesPerSample;
      const step = bytesPerSample;          // 8 位 = 1 字节/采样，16 位 = 2 字节/采样
      const d = rowOff + x * 4;
      let r, g, b, a = 255;
      /* 16 位取高字节（等价于 value >> 8），与浏览器把 16 位图片降到 8 位的做法一致。
         以前这里按 8 位取值，16 位 PNG 会读成 "R高 / R低 / G高"，颜色全错。 */
      switch (colorType) {
        case 0: r = g = b = cur[s]; break;
        case 2: r = cur[s]; g = cur[s + step]; b = cur[s + step * 2]; break;
        case 4: r = g = b = cur[s]; a = cur[s + step]; break;
        case 6: r = cur[s]; g = cur[s + step]; b = cur[s + step * 2]; a = cur[s + step * 3]; break;
        case 3: {
          const idx = cur[s];
          r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
          a = trns && idx < trns.length ? trns[idx] : 255;
          break;
        }
      }
      out[d] = r; out[d + 1] = g; out[d + 2] = b; out[d + 3] = a;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

/* ------------------------------ 编码 ------------------------------ */
let crcTable = null;
function makeCrcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
}
function crc32(buf) {
  if (!crcTable) crcTable = makeCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

/**
 * @param {number} width
 * @param {number} height
 * @param {Uint8ClampedArray|Uint8Array|Buffer} pixels RGBA(4通道) 或 RGB(3通道)
 * @param {number} channels 3 或 4
 */
function encodePNG(width, height, pixels, channels) {
  channels = channels || 4;
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = pixels[y * stride + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/** 从 RGBA 缓冲生成缩略图（邻近采样，保留原样） */
function thumbnailRGBA(rgba, width, height, size) {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(height - 1, Math.floor(y * height / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(width - 1, Math.floor(x * width / size));
      const s = (sy * width + sx) * 4, d = (y * size + x) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

/**
 * 盒式平均 + 轻微量化，生成体积很小的 RGB 缩略图（用于报告内嵌）。
 * 量化步长 quantStep 仅影响报告展示，不影响任何评分数据。
 */
function thumbnailRGB(rgba, width, height, size, quantStep) {
  quantStep = quantStep || 8;
  const out = new Uint8ClampedArray(size * size * 3);
  const sx = width / size, sy = height / size;
  for (let y = 0; y < size; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(width, Math.floor((x + 1) * sx)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const o = (yy * width + xx) * 4;
          r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; n++;
        }
      }
      const d = (y * size + x) * 3;
      out[d] = quant(Math.round(r / n), quantStep);
      out[d + 1] = quant(Math.round(g / n), quantStep);
      out[d + 2] = quant(Math.round(b / n), quantStep);
    }
  }
  return out;
}
function quant(v, step) {
  if (step <= 1) return v;
  const q = Math.round(v / step) * step;
  return q > 255 ? 255 : (q < 0 ? 0 : q);
}

/**
 * decodeJPEG(buffer) → { width, height, data(RGBA Uint8ClampedArray) }
 * 用的是内置的 jpeg-decoder.js（jpeg-js 的解码器，纯 JS，支持基线 + 渐进式 JPEG）。
 * 渲染图经常是"渐进式 JPEG"，浏览器能直接显示，但命令行必须自己解，所以内置一份。
 * 许可：见同目录 jpeg-decoder.LICENSE.txt（BSD-3-Clause / 解码器源自 Apache-2.0 的 jpg.js）。
 */
function decodeJPEG(buf) {
  const decode = require('./jpeg-decoder.js');
  const img = decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.buffer ? img.data.buffer : img.data) };
}

/** 按文件头自动选择解码器（PNG / JPEG），返回统一格式 */
function decodeImage(buf) {
  if (buf && buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return decodeJPEG(buf);
  return decodePNG(buf);
}

module.exports = { decodePNG, decodeJPEG, decodeImage, encodePNG, thumbnailRGBA, thumbnailRGB };
