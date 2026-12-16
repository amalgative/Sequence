/**
 * Minimal, pure TypeScript ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–10).
 * Produces a boolean module matrix (dark = true) for crisp vector rendering onto PDF/SVG/canvas.
 */

// Byte-mode data codewords capacity and ECC codewords per block for Level M (Versions 1..10).
// [version, dataCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2, alignments]
const SPEC: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  readonly number[],
][] = [
  [1, 16, 10, 1, 16, 0, 0, []],
  [2, 28, 16, 1, 28, 0, 0, [6, 18]],
  [3, 44, 26, 1, 44, 0, 0, [6, 22]],
  [4, 64, 18, 2, 32, 0, 0, [6, 26]],
  [5, 86, 24, 2, 43, 0, 0, [6, 30]],
  [6, 108, 16, 4, 27, 0, 0, [6, 34]],
  [7, 124, 18, 4, 31, 0, 0, [6, 22, 38]],
  [8, 154, 22, 2, 38, 2, 39, [6, 24, 42]],
  [9, 182, 22, 3, 36, 2, 37, [6, 26, 46]],
  [10, 216, 26, 4, 43, 1, 44, [6, 28, 50]],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ res[0]!;
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      res[j] = res[j]! ^ gfMul(gen[j + 1]!, factor);
    }
  }
  return res;
}

function encodeBits(bytes: Uint8Array, version: number, dataCodewords: number): Uint8Array {
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  // Mode indicator 0100 (Byte), character count (8 bits for V1-9, 16 bits for V10).
  push(0b0100, 4);
  push(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  const totalBits = dataCodewords * 8;
  const term = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const out = new Uint8Array(dataCodewords);
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b]!;
    out[i / 8] = byte;
  }
  let idx = bits.length / 8;
  let padToggle = 0;
  while (idx < dataCodewords) {
    out[idx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }
  return out;
}

function interleaveCodewords(data: Uint8Array, spec: (typeof SPEC)[number]): Uint8Array {
  const [, , ecPerBlock, b1, d1, b2, d2] = spec;
  const blocks: Uint8Array[] = [];
  const eccs: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = data.subarray(offset, offset + d1);
    blocks.push(blk);
    eccs.push(rsRemainder(blk, ecPerBlock));
    offset += d1;
  }
  for (let i = 0; i < b2; i++) {
    const blk = data.subarray(offset, offset + d2);
    blocks.push(blk);
    eccs.push(rsRemainder(blk, ecPerBlock));
    offset += d2;
  }
  const maxData = Math.max(d1, d2);
  const out: number[] = [];
  for (let c = 0; c < maxData; c++) {
    for (const blk of blocks) if (c < blk.length) out.push(blk[c]!);
  }
  for (let c = 0; c < ecPerBlock; c++) {
    for (const ec of eccs) out.push(ec[c]!);
  }
  return new Uint8Array(out);
}

function placeFunctionPatterns(size: number, version: number, alignments: readonly number[]): {
  grid: boolean[][];
  isFunc: boolean[][];
} {
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r]![c] = dark;
    isFunc[r]![c] = true;
  };
  const finder = (row: number, col: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const rr = row + dr;
        const cc = col + dc;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(rr, cc, dark);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const r of alignments) {
    for (const c of alignments) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFunc(size - 8, 8, true);

  // Reserve format info cells (set true/false placeholders; filled after mask choice)
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8]![i] = true;
      isFunc[i]![8] = true;
    }
  }
  for (let i = size - 8; i < size; i++) isFunc[8]![i] = true;
  for (let i = size - 7; i < size; i++) isFunc[i]![8] = true;

  // Version info for versions >= 7 (6x3 blocks)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { grid, isFunc };
}

function drawFormatBits(grid: boolean[][], size: number, mask: number): void {
  // Error correction level M -> indicator 00 (0).
  const data = (0 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) grid[8]![i] = ((bits >>> i) & 1) !== 0;
  grid[8]![7] = ((bits >>> 6) & 1) !== 0;
  grid[8]![8] = ((bits >>> 7) & 1) !== 0;
  grid[7]![8] = ((bits >>> 8) & 1) !== 0;
  for (let i = 9; i < 15; i++) grid[14 - i]![8] = ((bits >>> i) & 1) !== 0;

  for (let i = 0; i < 8; i++) grid[size - 1 - i]![8] = ((bits >>> i) & 1) !== 0;
  for (let i = 8; i < 15; i++) grid[8]![size - 15 + i] = ((bits >>> i) & 1) !== 0;
}

function maskCond(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: boolean[][], size: number): number {
  let score = 0;
  // Run length rules (rows + cols)
  for (let i = 0; i < size; i++) {
    let runR = 1;
    let runC = 1;
    for (let j = 1; j < size; j++) {
      if (grid[i]![j] === grid[i]![j - 1]) runR++;
      else {
        if (runR >= 5) score += 3 + (runR - 5);
        runR = 1;
      }
      if (grid[j]![i] === grid[j - 1]![i]) runC++;
      else {
        if (runC >= 5) score += 3 + (runC - 5);
        runC = 1;
      }
    }
    if (runR >= 5) score += 3 + (runR - 5);
    if (runC >= 5) score += 3 + (runC - 5);
  }
  // 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = grid[r]![c]!;
      if (color === grid[r]![c + 1] && color === grid[r + 1]![c] && color === grid[r + 1]![c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

export function encodeQr(text: string): { version: number; size: number; modules: boolean[][] } {
  const bytes = new TextEncoder().encode(text);
  const spec = SPEC.find(([v, dc]) => bytes.length + (v >= 10 ? 3 : 2) <= dc);
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes; max supported ~213 bytes).`);
  }
  const [version, dataCodewords, , , , , , alignments] = spec;
  const size = version * 4 + 17;
  const data = encodeBits(bytes, version, dataCodewords);
  const allCodewords = interleaveCodewords(data, spec);
  const { grid: baseGrid, isFunc } = placeFunctionPatterns(size, version, alignments);

  // Place data bits in zig-zag order
  let bitIdx = 0;
  const totalDataBits = allCodewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!isFunc[row]![col] && bitIdx < totalDataBits) {
          const byte = allCodewords[bitIdx >>> 3]!;
          const dark = ((byte >>> (7 - (bitIdx & 7))) & 1) !== 0;
          baseGrid[row]![col] = dark;
          bitIdx++;
        }
      }
    }
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = baseGrid;
  for (let mask = 0; mask < 8; mask++) {
    const masked = baseGrid.map((row, r) =>
      row.map((val, c) => (isFunc[r]![c] ? val : maskCond(mask, r, c) ? !val : val)),
    );
    drawFormatBits(masked, size, mask);
    const sc = penaltyScore(masked, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestGrid = masked;
    }
  }
  void bestMask;
  return { version, size, modules: bestGrid };
}
