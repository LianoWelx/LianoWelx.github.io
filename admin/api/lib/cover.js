const { createHash } = require('crypto');
const presets = require('../../public/covers.js');

const MAX_BYTES = 1024 * 1024;
const PREFIX = 'data:image/jpeg;base64,';

function invalid(message = '无法识别这张封面，请重新选择图片。', statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

// Accept the single-scan baseline JPEGs produced by the editor's canvas.
// Inspect segment boundaries and table references before accepting the scan.
function checkJpeg(data) {
  const end = data.length - 2;
  if (end < 4 || data.readUInt16BE(0) !== 0xffd8 || data.readUInt16BE(end) !== 0xffd9) invalid();
  const components = new Map(), quant = new Set(), huffman = new Set();
  let restart = false, minScanBytes = 0;
  for (let i = 2; i + 4 <= end;) {
    if (data[i++] !== 0xff) invalid();
    const marker = data[i++];
    const next = i + data.readUInt16BE(i);
    i += 2;
    if (next <= i || next > end) invalid();
    if (marker === 0xc0) {
      const n = data[i + 5];
      if (components.size || data[i] !== 8 || ![1, 3].includes(n) || next - i !== 6 + 3 * n) invalid();
      const h = data.readUInt16BE(i + 1), w = data.readUInt16BE(i + 3);
      if (!w || !h) invalid();
      if (w > 2048 || h > 2048) invalid('封面宽高均不能超过 2048 像素。');
      // Even the largest component requires a DC and an AC code per 8×8 block.
      minScanBytes = Math.ceil(Math.ceil(w / 8) * Math.ceil(h / 8) / 4);
      for (let j = i + 6; j < next; j += 3) {
        if (components.has(data[j]) || ![0x11, 0x12, 0x21, 0x22].includes(data[j + 1])) invalid();
        components.set(data[j], data[j + 2]);
      }
    } else if (marker === 0xdb) {
      if ((next - i) % 65) invalid();
      for (let j = i; j < next; j += 65) {
        if (data[j] > 3 || data.subarray(j + 1, j + 65).includes(0)) invalid();
        quant.add(data[j]);
      }
    } else if (marker === 0xc4) {
      for (let j = i; j < next;) {
        if (j + 17 > next || (data[j] & ~0x13)) invalid();
        huffman.add(data[j++]);
        const count = data.subarray(j, j + 16).reduce((a, b) => a + b, 0);
        j += 16 + count;
        if (!count || count > 256 || j > next) invalid();
      }
    } else if (marker === 0xdd) {
      if (next - i !== 2 || !data.readUInt16BE(i)) invalid();
      restart = true;
    } else if (marker === 0xda) {
      const n = data[i];
      if (!n || n !== components.size || next - i !== 4 + n * 2 || end - next < minScanBytes ||
          data[next - 3] !== 0 || data[next - 2] !== 63 || data[next - 1] !== 0) invalid();
      for (let j = i + 1; j < next - 3; j += 2) {
        const id = data[j], tables = data[j + 1];
        if (!quant.has(components.get(id)) || !huffman.has(tables >> 4) ||
            !huffman.has(0x10 | (tables & 15))) invalid();
        components.delete(id);
      }
      for (let j = next; j < end; j++) {
        if (data[j] !== 0xff) continue;
        const escaped = data[++j];
        if (escaped !== 0 && !(restart && escaped >= 0xd0 && escaped <= 0xd7)) invalid();
      }
      return;
    } else if (marker < 0xe0 || marker > 0xe2) invalid();
    i = next;
  }
  invalid();
}

function parseCover(cover) {
  if (cover === undefined) return null;
  if (!cover || typeof cover !== 'object' || Array.isArray(cover) || Object.keys(cover).length !== 1) invalid();
  if (typeof cover.preset === 'string' && Object.hasOwn(presets, cover.preset)) {
    return { src: presets[cover.preset].src };
  }
  if (typeof cover.jpeg !== 'string' || !cover.jpeg.startsWith(PREFIX)) invalid();
  const base64 = cover.jpeg.slice(PREFIX.length);
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_BYTES) invalid('封面不能超过 1 MiB。', 413);
  if (data.toString('base64') !== base64) invalid();
  checkJpeg(data);
  const digest = createHash('sha256').update(data).digest('hex');
  return { src: '/images/uploads/' + digest + '.jpg', base64 };
}

module.exports = { parseCover };
