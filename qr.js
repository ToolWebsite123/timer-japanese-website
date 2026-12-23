/* Minimal QR Code encoder (byte mode, error-correction level L,
   versions 1-9). No external calls: the matrix is generated locally.
   Loaded in the browser as window.TimerQR and in Node tests via require().
   Capacity: up to 230 UTF-8 bytes (version 9-L). Returns null when the
   text is too long so callers can shorten the shared URL. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TimerQR = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* GF(256) tables, primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D). */
  const EXP = new Array(512), LOG = new Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x; LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gfMul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    return poly; /* coefficients, highest degree last-ish (constant first) */
  }
  function rsRemainder(data, gen) {
    const result = new Array(gen.length - 1).fill(0);
    for (const byte of data) {
      const factor = byte ^ result.shift();
      result.push(0);
      for (let i = 0; i < result.length; i++) {
        result[i] ^= gfMul(gen[gen.length - 2 - i], factor);
      }
    }
    return result;
  }

  /* Level L, versions 1..9: [totalCodewords, eccPerBlock, numBlocks] */
  const TABLE = [
    null,
    [26, 7, 1], [44, 10, 1], [70, 15, 1], [100, 20, 1], [134, 26, 1],
    [172, 18, 2], [196, 20, 2], [242, 24, 2], [292, 30, 2],
  ];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46]];
  const REMAINDER_BITS = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0];
  const VERSION_INFO = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99 };

  function dataCapacityBytes(version) {
    const [total, ecc, blocks] = TABLE[version];
    const dataCw = total - ecc * blocks;
    return Math.floor((dataCw * 8 - 12) / 8); /* mode(4) + length(8) */
  }

  function encodeDataCodewords(bytes, version) {
    const [total, ecc, blocks] = TABLE[version];
    const dataCw = total - ecc * blocks;
    const bits = [];
    const push = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    push(0b0100, 4);            /* byte mode */
    push(bytes.length, 8);      /* length (versions 1-9) */
    bytes.forEach((b) => push(b, 8));
    const capBits = dataCw * 8;
    push(0, Math.min(4, capBits - bits.length)); /* terminator */
    while (bits.length % 8) bits.push(0);
    const pads = [0xec, 0x11];
    for (let i = 0; bits.length < capBits; i++) push(pads[i % 2], 8);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      out.push(v);
    }
    return out;
  }

  function interleave(dataCw, version) {
    const [, eccLen, blocks] = TABLE[version];
    const perBlock = dataCw.length / blocks;
    const gen = rsGenerator(eccLen);
    const dataBlocks = [], eccBlocks = [];
    for (let b = 0; b < blocks; b++) {
      const block = dataCw.slice(b * perBlock, (b + 1) * perBlock);
      dataBlocks.push(block);
      eccBlocks.push(rsRemainder(block, gen));
    }
    const out = [];
    for (let i = 0; i < perBlock; i++) {
      for (let b = 0; b < blocks; b++) out.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < eccLen; i++) {
      for (let b = 0; b < blocks; b++) out.push(eccBlocks[b][i]);
    }
    return out;
  }

  function makeMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));
    let version = 0;
    for (let v = 1; v <= 9; v++) {
      if (bytes.length <= dataCapacityBytes(v)) { version = v; break; }
    }
    if (!version) return null;
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (r, c, dark) => {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      modules[r][c] = !!dark; isFunc[r][c] = true;
    };

    /* timing patterns */
    for (let i = 0; i < size; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    /* finder patterns + separators */
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inCore = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inCore &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
             (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(r0 + dr, c0 + dc, dark);
        }
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    /* alignment patterns */
    const centers = ALIGN[version];
    for (const r of centers) {
      for (const c of centers) {
        if ((r === centers[0] && c === centers[0]) ||
            (r === centers[0] && c === centers[centers.length - 1]) ||
            (r === centers[centers.length - 1] && c === centers[0])) {
          if (centers.length > 2 || true) {
            /* skip the three corners overlapping finders */
            const nearFinder =
              (r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) ||
              (r >= size - 9 && c <= 8);
            if (nearFinder) continue;
          }
        }
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            set(r + dr, c + dc,
              Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }
    /* reserve format info areas + dark module */
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) set(8, i, false);
      if (!isFunc[i][8]) set(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      set(8, size - 1 - i, false);
      set(size - 1 - i, 8, false);
    }
    set(size - 8, 8, true); /* dark module: (4V+9, 8) */
    /* version info areas (v>=7) */
    if (version >= 7) {
      for (let i = 0; i < 18; i++) {
        const bit = ((VERSION_INFO[version] >>> i) & 1) === 1;
        set(Math.floor(i / 3), size - 11 + (i % 3), bit);
        set(size - 11 + (i % 3), Math.floor(i / 3), bit);
      }
    }

    /* data bits */
    const codewords = interleave(encodeDataCodewords(bytes, version), version);
    const bits = [];
    codewords.forEach((cw) => {
      for (let i = 7; i >= 0; i--) bits.push((cw >>> i) & 1);
    });
    for (let i = 0; i < REMAINDER_BITS[version]; i++) bits.push(0);

    /* mask 0: flip where (row + col) is even. Any single mask is valid
       as long as the format info names it; decoders read it from there. */
    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          const upward = ((right + 1) & 2) === 0;
          const r = upward ? size - 1 - vert : vert;
          if (isFunc[r][c]) continue;
          let dark = bitIdx < bits.length && bits[bitIdx] === 1;
          bitIdx += 1;
          if ((r + c) % 2 === 0) dark = !dark;
          modules[r][c] = dark;
        }
      }
    }

    /* format info: EC level L = 01, mask 0 */
    const data = (0b01 << 3) | 0;
    let rem = data;
    for (let i = 0; i < 10; i++) {
      rem = (rem << 1) ^ (((rem >>> 9) & 1) ? 0x537 : 0);
    }
    const formatBits = ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
    const fbit = (i) => ((formatBits >>> i) & 1) === 1;
    /* first copy around top-left finder */
    for (let i = 0; i <= 5; i++) set(8, i, fbit(i));
    set(8, 7, fbit(6)); set(8, 8, fbit(7)); set(7, 8, fbit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, fbit(i));
    /* second copy split along top-right / bottom-left */
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, fbit(i));
    for (let i = 8; i < 15; i++) set(size - 15 + i, 8, fbit(i));
    set(size - 8, 8, true);

    return { version, size, modules };
  }

  return { makeMatrix, dataCapacityBytes };
});
