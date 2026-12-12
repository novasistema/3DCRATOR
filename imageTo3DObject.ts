import * as THREE from 'three';
import {
  AiModelDesign,
  CanvasStudioSettings,
  FilamentMaterial,
} from '../types/studio';

export const DEFAULT_CANVAS_SETTINGS: CanvasStudioSettings = {
  engine: 'silhouette_3d',
  targetSizeMm: 78,
  depthThicknessMm: 8,
  sculptHeightMm: 10,
  wallThicknessMm: 3.2,
  doubleSided: false,
  hollowMode: true,
  bgTolerance: 36,
  invertMask: false,
  smoothSurface: true,
  detailStrength: 35,
};

export interface ExtractedForeground {
  cols: number;
  rows: number;
  mask: Uint8Array;
  lum: Float32Array;
  foregroundRatio: number;
  aspect: number;
  previewDataUrl: string;
}

export interface BuiltCanvasMeshResult {
  geometries: {
    geometry: THREE.BufferGeometry;
    role: 'primary' | 'secondary' | 'accent';
  }[];
  volumeCm3: number;
}

export function computeSignedVolume(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  if (!pos) return 0;
  const idx = geometry.getIndex();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let sum = 0;

  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      cross.crossVectors(b, c);
      sum += a.dot(cross);
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      cross.crossVectors(b, c);
      sum += a.dot(cross);
    }
  }
  return sum / 6;
}

function ensureOutwardWinding(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (computeSignedVolume(geometry) >= 0) {
    return geometry;
  }
  const idx = geometry.getIndex();
  if (idx) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    idx.needsUpdate = true;
  } else {
    const pos = geometry.getAttribute('position');
    if (pos) {
      for (let i = 0; i < pos.count; i += 3) {
        const bx = pos.getX(i + 1);
        const by = pos.getY(i + 1);
        const bz = pos.getZ(i + 1);
        pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
        pos.setXYZ(i + 2, bx, by, bz);
      }
      pos.needsUpdate = true;
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

function medianChannel(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Pure RGBA foreground extraction: strips background via PNG alpha or
 * border-connected flood fill, cleans specks/diagonal pinches, and crops tightly.
 */
export function extractForegroundFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    bgTolerance: number;
    invertMask: boolean;
    targetRes?: number;
  }
): {
  cols: number;
  rows: number;
  mask: Uint8Array;
  lum: Float32Array;
  foregroundRatio: number;
} {
  const total = width * height;
  const rawMask = new Uint8Array(total);
  const rawLum = new Float32Array(total);

  let borderTransparentCount = 0;
  let borderTotal = 0;
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const r = rgba[i * 4];
      const g = rgba[i * 4 + 1];
      const b = rgba[i * 4 + 2];
      const a = rgba[i * 4 + 3];
      rawLum[i] = 0.299 * r + 0.587 * g + 0.114 * b;

      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
        borderTotal++;
        if (a < 120) {
          borderTransparentCount++;
        } else {
          borderR.push(r);
          borderG.push(g);
          borderB.push(b);
        }
      }
    }
  }

  const useAlpha = borderTotal > 0 && borderTransparentCount / borderTotal > 0.15;

  if (useAlpha) {
    for (let i = 0; i < total; i++) {
      rawMask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0;
    }
  } else {
    const bgR = medianChannel(borderR);
    const bgG = medianChannel(borderG);
    const bgB = medianChannel(borderB);
    const tolSq = Math.pow(Math.max(8, Math.min(130, options.bgTolerance)), 2) * 3;

    const visitedBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const trySeed = (x: number, y: number) => {
      const idx = y * width + x;
      if (visitedBg[idx]) return;
      const dr = rgba[idx * 4] - bgR;
      const dg = rgba[idx * 4 + 1] - bgG;
      const db = rgba[idx * 4 + 2] - bgB;
      if (dr * dr + dg * dg + db * db <= tolSq) {
        visitedBg[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < width; x++) {
      trySeed(x, 0);
      trySeed(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      trySeed(0, y);
      trySeed(width - 1, y);
    }

    while (head < tail) {
      const idx = queue[head++];
      const cx = idx % width;
      const cy = Math.floor(idx / width);
      const neighbors = [
        cx > 0 ? idx - 1 : -1,
        cx < width - 1 ? idx + 1 : -1,
        cy > 0 ? idx - width : -1,
        cy < height - 1 ? idx + width : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || visitedBg[n]) continue;
        const dr = rgba[n * 4] - bgR;
        const dg = rgba[n * 4 + 1] - bgG;
        const db = rgba[n * 4 + 2] - bgB;
        if (dr * dr + dg * dg + db * db <= tolSq) {
          visitedBg[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    let fgCount = 0;
    for (let i = 0; i < total; i++) {
      rawMask[i] = visitedBg[i] ? 0 : 1;
      if (rawMask[i]) fgCount++;
    }

    // Fallback if border flood fill stripped too little or almost everything
    const ratio = fgCount / total;
    if (ratio < 0.015 || ratio > 0.96) {
      const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const lumThresh = Math.max(18, options.bgTolerance * 1.15);
      for (let i = 0; i < total; i++) {
        rawMask[i] = Math.abs(rawLum[i] - bgLum) > lumThresh ? 1 : 0;
      }
    }
  }

  if (options.invertMask) {
    for (let i = 0; i < total; i++) {
      rawMask[i] = rawMask[i] ? 0 : 1;
    }
  }

  // Morphological cleanup: remove isolated 1px specks and fill 1px pinholes
  const cleaned = new Uint8Array(rawMask);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const n4 =
        rawMask[idx - 1] +
        rawMask[idx + 1] +
        rawMask[idx - width] +
        rawMask[idx + width];
      if (rawMask[idx] === 1 && n4 === 0) cleaned[idx] = 0;
      if (rawMask[idx] === 0 && n4 === 4) cleaned[idx] = 1;
    }
  }

  // Eliminate diagonal pinches so boundary loops stay 2-manifold
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i00 = y * width + x;
      const i10 = i00 + 1;
      const i01 = i00 + width;
      const i11 = i01 + 1;
      if (cleaned[i00] === 1 && cleaned[i11] === 1 && cleaned[i10] === 0 && cleaned[i01] === 0) {
        cleaned[i10] = 1;
      } else if (
        cleaned[i10] === 1 &&
        cleaned[i01] === 1 &&
        cleaned[i00] === 0 &&
        cleaned[i11] === 0
      ) {
        cleaned[i00] = 1;
      }
    }
  }

  // Tight bounding crop around active foreground
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let activeCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cleaned[y * width + x]) {
        activeCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (activeCount < 8 || maxX <= minX || maxY <= minY) {
    // Fallback centered rectangle so caller always receives a printable shape
    const fallbackCols = 32;
    const fallbackRows = 32;
    const fallbackMask = new Uint8Array(fallbackCols * fallbackRows);
    const fallbackLum = new Float32Array(fallbackCols * fallbackRows).fill(128);
    for (let r = 4; r < fallbackRows - 4; r++) {
      for (let c = 4; c < fallbackCols - 4; c++) {
        fallbackMask[r * fallbackCols + c] = 1;
      }
    }
    return {
      cols: fallbackCols,
      rows: fallbackRows,
      mask: fallbackMask,
      lum: fallbackLum,
      foregroundRatio: 0.56,
    };
  }

  const pad = 2;
  const cx0 = Math.max(0, minX - pad);
  const cy0 = Math.max(0, minY - pad);
  const cx1 = Math.min(width - 1, maxX + pad);
  const cy1 = Math.min(height - 1, maxY + pad);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;

  const targetRes = options.targetRes ?? 96;
  const aspect = cw / ch;
  const cols = aspect >= 1 ? targetRes : Math.max(16, Math.round(targetRes * aspect));
  const rows = aspect >= 1 ? Math.max(16, Math.round(targetRes / aspect)) : targetRes;

  const mask = new Uint8Array(cols * rows);
  const lum = new Float32Array(cols * rows);

  let outActive = 0;
  for (let r = 0; r < rows; r++) {
    const sy = Math.min(height - 1, cy0 + Math.floor(((r + 0.5) / rows) * ch));
    for (let c = 0; c < cols; c++) {
      const sx = Math.min(width - 1, cx0 + Math.floor(((c + 0.5) / cols) * cw));
      const srcIdx = sy * width + sx;
      const dstIdx = r * cols + c;
      mask[dstIdx] = cleaned[srcIdx];
      lum[dstIdx] = rawLum[srcIdx];
      if (mask[dstIdx]) outActive++;
    }
  }

  // Re-clean diagonal pinches after resampling
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      if (mask[i00] === 1 && mask[i11] === 1 && mask[i10] === 0 && mask[i01] === 0) {
        mask[i10] = 1;
        outActive++;
      } else if (
        mask[i10] === 1 &&
        mask[i01] === 1 &&
        mask[i00] === 0 &&
        mask[i11] === 0
      ) {
        mask[i00] = 1;
        outActive++;
      }
    }
  }

  return {
    cols,
    rows,
    mask,
    lum,
    foregroundRatio: outActive / (cols * rows),
  };
}

export function extractForegroundMask(
  img: HTMLImageElement,
  options: {
    bgTolerance: number;
    invertMask: boolean;
    targetRes?: number;
  }
): ExtractedForeground {
  const natW = img.naturalWidth || img.width || 160;
  const natH = img.naturalHeight || img.height || 160;
  const workMax = 180;
  const scale = Math.min(1, workMax / Math.max(natW, natH));
  const w = Math.max(24, Math.round(natW * scale));
  const h = Math.max(24, Math.round(natH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext('2d');
  if (!ctx) {
    return {
      cols: 32,
      rows: 32,
      mask: new Uint8Array(32 * 32).fill(1),
      lum: new Float32Array(32 * 32).fill(128),
      foregroundRatio: 1,
      aspect: 1,
      previewDataUrl: '',
    };
  }
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  const extracted = extractForegroundFromRgba(rgba, w, h, options);

  // Build crisp preview image showing extracted 3D cutout silhouette
  const prevCanvas = document.createElement('canvas');
  prevCanvas.width = extracted.cols;
  prevCanvas.height = extracted.rows;
  const pCtx = prevCanvas.getContext('2d');
  let previewDataUrl = '';
  if (pCtx) {
    const outImg = pCtx.createImageData(extracted.cols, extracted.rows);
    for (let r = 0; r < extracted.rows; r++) {
      for (let c = 0; c < extracted.cols; c++) {
        const idx = r * extracted.cols + c;
        const p = idx * 4;
        if (extracted.mask[idx]) {
          const isEdge =
            c === 0 ||
            r === 0 ||
            c === extracted.cols - 1 ||
            r === extracted.rows - 1 ||
            !extracted.mask[idx - 1] ||
            !extracted.mask[idx + 1] ||
            !extracted.mask[idx - extracted.cols] ||
            !extracted.mask[idx + extracted.cols];
          if (isEdge) {
            outImg.data[p] = 234;
            outImg.data[p + 1] = 88;
            outImg.data[p + 2] = 12;
            outImg.data[p + 3] = 255;
          } else {
            const shade = Math.round(50 + (extracted.lum[idx] / 255) * 175);
            outImg.data[p] = shade;
            outImg.data[p + 1] = Math.min(255, shade + 8);
            outImg.data[p + 2] = Math.min(255, shade + 18);
            outImg.data[p + 3] = 255;
          }
        } else {
          outImg.data[p] = 241;
          outImg.data[p + 1] = 245;
          outImg.data[p + 2] = 249;
          outImg.data[p + 3] = 255;
        }
      }
    }
    pCtx.putImageData(outImg, 0, 0);
    previewDataUrl = prevCanvas.toDataURL('image/png');
  }

  return {
    ...extracted,
    aspect: extracted.cols / extracted.rows,
    previewDataUrl,
  };
}

/**
 * Pure-math Silhouette 3D Sculptor:
 * Uses Chamfer 2D distance transform + luminance detail + smoothed perimeter contour
 * to create a watertight, bed-ready solid BufferGeometry (Y >= 0, signedVolume > 0).
 */
export function buildSilhouette3DFromData(
  mask: Uint8Array,
  lum: Float32Array,
  cols: number,
  rows: number,
  settings: CanvasStudioSettings
): THREE.BufferGeometry {
  const totalCells = cols * rows;
  const dist = new Float32Array(totalCells);
  const INF = 1e6;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!mask[idx]) {
        dist[idx] = 0;
      } else if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) {
        dist[idx] = 1;
      } else {
        dist[idx] = INF;
      }
    }
  }

  // Forward Chamfer 3-4 distance pass
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const idx = r * cols + c;
      if (dist[idx] === 0) continue;
      let d = dist[idx];
      d = Math.min(d, dist[idx - 1] + 1);
      d = Math.min(d, dist[idx - cols] + 1);
      d = Math.min(d, dist[idx - cols - 1] + 1.414);
      d = Math.min(d, dist[idx - cols + 1] + 1.414);
      dist[idx] = d;
    }
  }

  // Backward Chamfer pass
  for (let r = rows - 2; r >= 1; r--) {
    for (let c = cols - 2; c >= 1; c--) {
      const idx = r * cols + c;
      if (dist[idx] === 0) continue;
      let d = dist[idx];
      d = Math.min(d, dist[idx + 1] + 1);
      d = Math.min(d, dist[idx + cols] + 1);
      d = Math.min(d, dist[idx + cols - 1] + 1.414);
      d = Math.min(d, dist[idx + cols + 1] + 1.414);
      dist[idx] = d;
    }
  }

  let maxDist = 1;
  for (let i = 0; i < totalCells; i++) {
    if (dist[i] > maxDist) maxDist = dist[i];
  }

  // Optional 2-pass smoothing on interior height field
  let smoothField = new Float32Array(totalCells);
  const detailAmp = Math.max(0, Math.min(1, settings.detailStrength / 100));

  for (let i = 0; i < totalCells; i++) {
    if (!mask[i]) {
      smoothField[i] = 0;
      continue;
    }
    const dNorm = Math.min(1, dist[i] / maxDist);
    // Elliptical pillow dome curve: rises smoothly from edge, flatter apex
    const dome = Math.sqrt(Math.max(0, 1 - Math.pow(1 - dNorm, 2)));
    const detail = ((255 - lum[i]) / 255) * detailAmp * 0.35;
    smoothField[i] = Math.min(1.25, dome + detail * Math.min(1, dNorm * 2.5));
  }

  if (settings.smoothSurface) {
    for (let pass = 0; pass < 2; pass++) {
      const next = new Float32Array(totalCells);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          if (!mask[idx]) continue;
          let sum = smoothField[idx] * 2;
          let w = 2;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const rr = r + dr;
              const cc = c + dc;
              if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) {
                const nIdx = rr * cols + cc;
                if (mask[nIdx]) {
                  sum += smoothField[nIdx];
                  w += 1;
                }
              }
            }
          }
          next[idx] = sum / w;
        }
      }
      smoothField = next;
    }
  }

  const maxDimMm = Math.max(25, Math.min(200, settings.targetSizeMm));
  const aspect = cols / rows;
  const plateW = aspect >= 1 ? maxDimMm : maxDimMm * aspect;
  const plateD = aspect >= 1 ? maxDimMm / aspect : maxDimMm;
  const cellW = plateW / cols;
  const cellD = plateD / rows;

  const vCols = cols + 1;
  const vRows = rows + 1;
  const vCount = vCols * vRows;
  const vx = new Float32Array(vCount);
  const vz = new Float32Array(vCount);
  const isBoundaryV = new Uint8Array(vCount);

  for (let vr = 0; vr < vRows; vr++) {
    for (let vc = 0; vc < vCols; vc++) {
      const vIdx = vr * vCols + vc;
      vx[vIdx] = -plateW / 2 + vc * cellW;
      vz[vIdx] = -plateD / 2 + vr * cellD;

      let activeNeighbors = 0;
      for (let dr = -1; dr <= 0; dr++) {
        for (let dc = -1; dc <= 0; dc++) {
          const cr = vr + dr;
          const cc = vc + dc;
          if (cr >= 0 && cr < rows && cc >= 0 && cc < cols && mask[cr * cols + cc]) {
            activeNeighbors++;
          }
        }
      }
      if (activeNeighbors > 0 && activeNeighbors < 4) {
        isBoundaryV[vIdx] = 1;
      }
    }
  }

  // Build adjacency for boundary loop Laplacian smoothing (clamped to prevent quad inversion)
  if (settings.smoothSurface) {
    const adjA = new Int32Array(vCount).fill(-1);
    const adjB = new Int32Array(vCount).fill(-1);
    const linkBoundary = (u: number, v: number) => {
      if (adjA[u] === -1) adjA[u] = v;
      else if (adjA[u] !== v && adjB[u] === -1) adjB[u] = v;
      if (adjA[v] === -1) adjA[v] = u;
      else if (adjA[v] !== u && adjB[v] === -1) adjB[v] = u;
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!mask[r * cols + c]) continue;
        const v00 = r * vCols + c;
        const v10 = v00 + 1;
        const v01 = v00 + vCols;
        const v11 = v01 + 1;
        if (r === 0 || !mask[(r - 1) * cols + c]) linkBoundary(v00, v10);
        if (r === rows - 1 || !mask[(r + 1) * cols + c]) linkBoundary(v01, v11);
        if (c === 0 || !mask[r * cols + (c - 1)]) linkBoundary(v00, v01);
        if (c === cols - 1 || !mask[r * cols + (c + 1)]) linkBoundary(v10, v11);
      }
    }

    const origX = new Float32Array(vx);
    const origZ = new Float32Array(vz);
    const maxOffsetX = cellW * 0.36;
    const maxOffsetZ = cellD * 0.36;

    for (let pass = 0; pass < 4; pass++) {
      const nextX = new Float32Array(vx);
      const nextZ = new Float32Array(vz);
      for (let i = 0; i < vCount; i++) {
        if (!isBoundaryV[i] || adjA[i] === -1 || adjB[i] === -1) continue;
        const a = adjA[i];
        const b = adjB[i];
        const targetX = (vx[a] + vx[b]) * 0.5;
        const targetZ = (vz[a] + vz[b]) * 0.5;
        const candX = vx[i] + 0.45 * (targetX - vx[i]);
        const candZ = vz[i] + 0.45 * (targetZ - vz[i]);
        nextX[i] = Math.max(origX[i] - maxOffsetX, Math.min(origX[i] + maxOffsetX, candX));
        nextZ[i] = Math.max(origZ[i] - maxOffsetZ, Math.min(origZ[i] + maxOffsetZ, candZ));
      }
      vx.set(nextX);
      vz.set(nextZ);
    }
  }

  const baseThickness = Math.max(2.0, Math.min(60, settings.depthThicknessMm));
  const sculptAmp = Math.max(0, Math.min(50, settings.sculptHeightMm));
  const yTopV = new Float32Array(vCount);
  const yBotV = new Float32Array(vCount);

  if (settings.doubleSided) {
    const edgeHalf = Math.max(1.0, baseThickness * 0.25);
    let minBot = Infinity;
    for (let vr = 0; vr < vRows; vr++) {
      for (let vc = 0; vc < vCols; vc++) {
        const vIdx = vr * vCols + vc;
        let sum = 0;
        let cnt = 0;
        for (let dr = -1; dr <= 0; dr++) {
          for (let dc = -1; dc <= 0; dc++) {
            const cr = vr + dr;
            const cc = vc + dc;
            if (cr >= 0 && cr < rows && cc >= 0 && cc < cols && mask[cr * cols + cc]) {
              sum += smoothField[cr * cols + cc];
              cnt++;
            }
          }
        }
        const f = isBoundaryV[vIdx] || cnt === 0 ? 0 : sum / cnt;
        const halfH = edgeHalf + f * (baseThickness * 0.25 + sculptAmp * 0.5);
        yTopV[vIdx] = halfH;
        yBotV[vIdx] = -halfH;
        if (-halfH < minBot) minBot = -halfH;
      }
    }
    const lift = Number.isFinite(minBot) ? -minBot : 0;
    for (let i = 0; i < vCount; i++) {
      yTopV[i] += lift;
      yBotV[i] += lift;
    }
  } else {
    const edgeH = Math.max(1.6, baseThickness * 0.45);
    for (let vr = 0; vr < vRows; vr++) {
      for (let vc = 0; vc < vCols; vc++) {
        const vIdx = vr * vCols + vc;
        let sum = 0;
        let cnt = 0;
        for (let dr = -1; dr <= 0; dr++) {
          for (let dc = -1; dc <= 0; dc++) {
            const cr = vr + dr;
            const cc = vc + dc;
            if (cr >= 0 && cr < rows && cc >= 0 && cc < cols && mask[cr * cols + cc]) {
              sum += smoothField[cr * cols + cc];
              cnt++;
            }
          }
        }
        const f = isBoundaryV[vIdx] || cnt === 0 ? 0 : sum / cnt;
        yBotV[vIdx] = 0;
        yTopV[vIdx] = edgeH + f * (baseThickness * 0.55 + sculptAmp);
      }
    }
  }

  // Smooth vertex normals for top and bottom caps using indexed helper geometries,
  // then assemble crisp side walls into one watertight non-indexed BufferGeometry.
  const topPositions = new Float32Array(vCount * 3);
  const botPositions = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    topPositions[i * 3] = vx[i];
    topPositions[i * 3 + 1] = yTopV[i];
    topPositions[i * 3 + 2] = vz[i];

    botPositions[i * 3] = vx[i];
    botPositions[i * 3 + 1] = yBotV[i];
    botPositions[i * 3 + 2] = vz[i];
  }

  const topIndices: number[] = [];
  const botIndices: number[] = [];
  const wallPositions: number[] = [];
  const wallNormals: number[] = [];

  const pushWallTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
  ) => {
    wallPositions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx2 = cx - ax;
    const vy2 = cy - ay;
    const vz2 = cz - az;
    let nx = uy * vz2 - uz * vy2;
    let ny = uz * vx2 - ux * vz2;
    let nz = ux * vy2 - uy * vx2;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    wallNormals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!mask[r * cols + c]) continue;
      const v00 = r * vCols + c;
      const v10 = v00 + 1;
      const v01 = v00 + vCols;
      const v11 = v01 + 1;

      // Top face (+Y)
      topIndices.push(v00, v01, v11, v00, v11, v10);
      // Bottom face (-Y)
      botIndices.push(v00, v11, v01, v00, v10, v11);

      // North wall (-Z)
      if (r === 0 || !mask[(r - 1) * cols + c]) {
        pushWallTri(
          vx[v00], yBotV[v00], vz[v00],
          vx[v00], yTopV[v00], vz[v00],
          vx[v10], yTopV[v10], vz[v10]
        );
        pushWallTri(
          vx[v00], yBotV[v00], vz[v00],
          vx[v10], yTopV[v10], vz[v10],
          vx[v10], yBotV[v10], vz[v10]
        );
      }

      // South wall (+Z)
      if (r === rows - 1 || !mask[(r + 1) * cols + c]) {
        pushWallTri(
          vx[v01], yBotV[v01], vz[v01],
          vx[v11], yBotV[v11], vz[v11],
          vx[v11], yTopV[v11], vz[v11]
        );
        pushWallTri(
          vx[v01], yBotV[v01], vz[v01],
          vx[v11], yTopV[v11], vz[v11],
          vx[v01], yTopV[v01], vz[v01]
        );
      }

      // West wall (-X)
      if (c === 0 || !mask[r * cols + (c - 1)]) {
        pushWallTri(
          vx[v00], yBotV[v00], vz[v00],
          vx[v01], yBotV[v01], vz[v01],
          vx[v01], yTopV[v01], vz[v01]
        );
        pushWallTri(
          vx[v00], yBotV[v00], vz[v00],
          vx[v01], yTopV[v01], vz[v01],
          vx[v00], yTopV[v00], vz[v00]
        );
      }

      // East wall (+X)
      if (c === cols - 1 || !mask[r * cols + (c + 1)]) {
        pushWallTri(
          vx[v10], yBotV[v10], vz[v10],
          vx[v10], yTopV[v10], vz[v10],
          vx[v11], yTopV[v11], vz[v11]
        );
        pushWallTri(
          vx[v10], yBotV[v10], vz[v10],
          vx[v11], yTopV[v11], vz[v11],
          vx[v11], yBotV[v11], vz[v11]
        );
      }
    }
  }

  const topIndexed = new THREE.BufferGeometry();
  topIndexed.setAttribute('position', new THREE.BufferAttribute(topPositions, 3));
  topIndexed.setIndex(topIndices);
  topIndexed.computeVertexNormals();
  const topFlat = topIndexed.toNonIndexed();
  topIndexed.dispose();

  const botIndexed = new THREE.BufferGeometry();
  botIndexed.setAttribute('position', new THREE.BufferAttribute(botPositions, 3));
  botIndexed.setIndex(botIndices);
  botIndexed.computeVertexNormals();
  const botFlat = botIndexed.toNonIndexed();
  botIndexed.dispose();

  const topPosArr = topFlat.getAttribute('position').array as Float32Array;
  const topNormArr = topFlat.getAttribute('normal').array as Float32Array;
  const botPosArr = botFlat.getAttribute('position').array as Float32Array;
  const botNormArr = botFlat.getAttribute('normal').array as Float32Array;

  const totalFloatLen =
    topPosArr.length + botPosArr.length + wallPositions.length;
  const finalPositions = new Float32Array(totalFloatLen);
  const finalNormals = new Float32Array(totalFloatLen);

  let offset = 0;
  finalPositions.set(topPosArr, offset);
  finalNormals.set(topNormArr, offset);
  offset += topPosArr.length;

  finalPositions.set(botPosArr, offset);
  finalNormals.set(botNormArr, offset);
  offset += botPosArr.length;

  finalPositions.set(wallPositions, offset);
  finalNormals.set(wallNormals, offset);

  topFlat.dispose();
  botFlat.dispose();

  const finalGeo = new THREE.BufferGeometry();
  finalGeo.setAttribute('position', new THREE.BufferAttribute(finalPositions, 3));
  finalGeo.setAttribute('normal', new THREE.BufferAttribute(finalNormals, 3));
  finalGeo.computeBoundingBox();

  return ensureOutwardWinding(finalGeo);
}

/**
 * Pure-math 360° Lathe Reconstruction:
 * Extracts the vertical silhouette radius profile from the foreground mask
 * and builds a watertight 360° solid or hollow vessel/object seated at Y = 0.
 */
export function buildLathe360FromMask(
  mask: Uint8Array,
  cols: number,
  rows: number,
  settings: CanvasStudioSettings
): THREE.BufferGeometry {
  const rawRadii: { rNorm: number; yNorm: number }[] = [];

  // Scan bottom-to-top (row = rows - 1 is Y = 0)
  for (let r = rows - 1; r >= 0; r--) {
    let minC = cols;
    let maxC = -1;
    for (let c = 0; c < cols; c++) {
      if (mask[r * cols + c]) {
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
    if (maxC >= minC) {
      const span = maxC - minC + 1;
      const yNorm = 1 - r / Math.max(1, rows - 1);
      rawRadii.push({
        rNorm: span / cols,
        yNorm,
      });
    }
  }

  if (rawRadii.length < 4) {
    const fallback = new THREE.CylinderGeometry(20, 20, settings.targetSizeMm, 36);
    fallback.translate(0, settings.targetSizeMm / 2, 0);
    return ensureOutwardWinding(fallback);
  }

  // Re-sample uniformly along vertical axis (32 slices) and smooth
  const slices = 32;
  const radii = new Float32Array(slices);
  for (let i = 0; i < slices; i++) {
    const t = i / (slices - 1);
    const srcIdx = Math.min(rawRadii.length - 1, Math.round(t * (rawRadii.length - 1)));
    radii[i] = rawRadii[srcIdx].rNorm;
  }

  if (settings.smoothSurface) {
    for (let pass = 0; pass < 3; pass++) {
      const next = new Float32Array(radii);
      for (let i = 1; i < slices - 1; i++) {
        next[i] = 0.25 * radii[i - 1] + 0.5 * radii[i] + 0.25 * radii[i + 1];
      }
      radii.set(next);
    }
  }

  const heightMm = Math.max(25, Math.min(220, settings.targetSizeMm));
  const aspect = cols / rows;
  const maxOuterRadiusMm = Math.max(10, Math.min(92, (heightMm * aspect) / 2));
  const wallMm = Math.max(1.8, Math.min(12, settings.wallThicknessMm));

  const profile: THREE.Vector2[] = [];
  profile.push(new THREE.Vector2(0, 0));

  for (let i = 0; i < slices; i++) {
    const y = (i / (slices - 1)) * heightMm;
    const minPrintableR = settings.hollowMode ? wallMm + 4 : 2.5;
    const r = Math.max(minPrintableR, radii[i] * maxOuterRadiusMm);
    profile.push(new THREE.Vector2(r, y));
  }

  if (settings.hollowMode) {
    const baseThick = Math.max(2.4, Math.min(10, wallMm * 1.1));
    for (let i = slices - 1; i >= 0; i--) {
      const y = (i / (slices - 1)) * heightMm;
      if (y <= baseThick) continue;
      const outerR = Math.max(wallMm + 4, radii[i] * maxOuterRadiusMm);
      const innerR = Math.max(2.0, outerR - wallMm);
      profile.push(new THREE.Vector2(innerR, y));
    }
    const bottomInnerR = Math.max(
      2.0,
      Math.max(wallMm + 4, radii[0] * maxOuterRadiusMm) - wallMm
    );
    profile.push(new THREE.Vector2(bottomInnerR, baseThick));
    profile.push(new THREE.Vector2(0, baseThick));
  } else {
    profile.push(new THREE.Vector2(0, heightMm));
  }

  const latheGeo = new THREE.LatheGeometry(profile, 48);
  latheGeo.computeVertexNormals();
  return ensureOutwardWinding(latheGeo);
}

export function buildCanvasObjectGeometries(
  extracted: ExtractedForeground,
  settings: CanvasStudioSettings
): BuiltCanvasMeshResult {
  const geo =
    settings.engine === 'lathe_360'
      ? buildLathe360FromMask(extracted.mask, extracted.cols, extracted.rows, settings)
      : buildSilhouette3DFromData(
          extracted.mask,
          extracted.lum,
          extracted.cols,
          extracted.rows,
          settings
        );

  const volMm3 = Math.max(100, Math.abs(computeSignedVolume(geo)));
  return {
    geometries: [{ geometry: geo, role: 'primary' }],
    volumeCm3: Math.round((volMm3 / 1000) * 10) / 10,
  };
}

export function buildCanvasObjectDesign(
  imageName: string,
  material: FilamentMaterial,
  settings: CanvasStudioSettings,
  volumeCm3?: number
): AiModelDesign {
  const cleanName = imageName.replace(/\.[a-z0-9]+$/i, '') || 'Objeto 3D';
  const isPLA = material === 'PLA' || material === 'PLA+';
  const nozzleTempC =
    material === 'PETG' ? 235 : material === 'TPU 95A' ? 225 : material === 'PLA+' ? 210 : 200;
  const bedTempC = material === 'PETG' ? 75 : 60;

  const infill = settings.engine === 'lathe_360' && settings.hollowMode ? 25 : 20;
  const estGrams = volumeCm3
    ? Math.max(4, Math.round(volumeCm3 * 1.24 * (0.35 + (infill / 100) * 0.65)))
    : Math.max(8, Math.round(settings.targetSizeMm * 0.45));

  const engineLabel =
    settings.engine === 'lathe_360'
      ? settings.hollowMode
        ? 'Torno 360° Hueco (Vaso/Maceta)'
        : 'Torno 360° Sólido'
      : settings.engine === 'ai_multiview'
        ? 'IA Multi-Pieza desde Fotos'
        : settings.doubleSided
          ? 'Objeto 3D Corpóreo Doble Cara'
          : 'Objeto 3D Corpóreo (Base Plana)';

  return {
    title: `${cleanName} — ${engineLabel}`,
    summary:
      settings.engine === 'lathe_360'
        ? `Revolución 360° desde imagen (${settings.targetSizeMm} mm de alto${settings.hollowMode ? `, pared ${settings.wallThicknessMm} mm` : ', cuerpo macizo'}).`
        : settings.doubleSided
          ? `Volumen 3D esculpido por ambas caras (${settings.targetSizeMm} mm) para impresión vertical u horizontal.`
          : `Objeto 3D con volumen orgánico (${settings.targetSizeMm} mm) y base completamente plana lista para imprimir sin soportes.`,
    parts: [],
    slicerRecipe: {
      layerHeightMm: 0.2,
      nozzleTempC,
      bedTempC,
      infillPercent: infill,
      wallsCount: settings.engine === 'lathe_360' ? 3 : 2,
      needsSupports: settings.engine === 'silhouette_3d' && settings.doubleSided,
      needsBrim: settings.engine === 'lathe_360' && settings.targetSizeMm >= 70,
      estimatedGrams: estGrams,
      estimatedMinutes: Math.max(15, Math.round(estGrams * 2.4)),
      printTip:
        settings.engine === 'lathe_360' && settings.hollowMode
          ? `Para piezas huecas en ${material}, usa 3 perímetros y ${infill}% de relleno para evitar filtraciones de agua.`
          : isPLA
            ? 'La base apoya al 100% sobre la cama de la Ender 3 Pro. Puedes exportar .STL o .GCODE directo sin soportes.'
            : `Para ${material}, imprime primera capa lenta (20 mm/s) y sin ventilador de capa en las primeras 2 capas.`,
    },
    externalAiPrompt: `3D printable solid ${cleanName}, flat bottom bed adhesion, watertight mesh, FDM Ender 3 Pro`,
    searchKeywords: [
      `${cleanName} 3d model stl`,
      'custom 3d print object',
      'ender 3 printable model',
    ],
  };
}

/**
 * Generates crisp procedural sample images locally (zero external URLs)
 * so users can test every Lupa-style Canvas 3D engine in one click.
 */
export function generateSampleImageDataUrl(
  kind: 'vase' | 'bird_emblem' | 'bracket'
): string {
  const size = 480;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  if (kind === 'vase') {
    const grad = ctx.createLinearGradient(120, 60, 360, 420);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.45, '#94a3b8');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(185, 65);
    ctx.lineTo(295, 65);
    ctx.bezierCurveTo(285, 115, 275, 130, 315, 175);
    ctx.bezierCurveTo(375, 240, 365, 345, 305, 420);
    ctx.lineTo(175, 420);
    ctx.bezierCurveTo(115, 345, 105, 240, 165, 175);
    ctx.bezierCurveTo(205, 130, 195, 115, 185, 65);
    ctx.closePath();
    ctx.fill();

    // Ribbed bands for surface detail
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 4;
    for (let y = 195; y <= 375; y += 36) {
      ctx.beginPath();
      ctx.moveTo(150, y);
      ctx.lineTo(330, y);
      ctx.stroke();
    }
  } else if (kind === 'bird_emblem') {
    const grad = ctx.createRadialGradient(220, 210, 25, 240, 240, 190);
    grad.addColorStop(0, '#cbd5e1');
    grad.addColorStop(0.55, '#334155');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;

    // Stylized falcon/owl shield silhouette
    ctx.beginPath();
    ctx.moveTo(240, 56);
    ctx.bezierCurveTo(320, 68, 395, 130, 405, 215);
    ctx.bezierCurveTo(402, 290, 345, 355, 292, 412);
    ctx.lineTo(240, 434);
    ctx.lineTo(188, 412);
    ctx.bezierCurveTo(135, 355, 78, 290, 75, 215);
    ctx.bezierCurveTo(85, 130, 160, 68, 240, 56);
    ctx.closePath();
    ctx.fill();

    // Sculpted wing & crest highlights
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(240, 118);
    ctx.lineTo(318, 170);
    ctx.lineTo(278, 295);
    ctx.lineTo(240, 350);
    ctx.lineTo(202, 295);
    ctx.lineTo(162, 170);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(214, 176, 14, 0, Math.PI * 2);
    ctx.arc(266, 176, 14, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Mechanical L-bracket profile
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(95, 75);
    ctx.lineTo(165, 75);
    ctx.lineTo(165, 290);
    ctx.lineTo(385, 290);
    ctx.lineTo(385, 375);
    ctx.lineTo(95, 375);
    ctx.closePath();
    ctx.fill();

    // Gusset rib
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(165, 175);
    ctx.lineTo(280, 290);
    ctx.lineTo(165, 290);
    ctx.closePath();
    ctx.fill();

    // Mounting hole markers (white background holes)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(130, 125, 16, 0, Math.PI * 2);
    ctx.arc(330, 332, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas.toDataURL('image/png');
}
