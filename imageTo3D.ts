import * as THREE from 'three';
import {
  AiModelDesign,
  FilamentMaterial,
  ImageCropRect,
  ImageReliefSettings,
} from '../types/studio';

export const DEFAULT_IMAGE_RELIEF_SETTINGS: ImageReliefSettings = {
  baseShape: 'keychain_rect',
  reliefMode: 'logo',
  ringSide: 'left',
  maxSizeMm: 60,
  baseHeightMm: 2.4,
  reliefHeightMm: 1.8,
  threshold: 145,
  invert: false,
  smoothEdges: true,
};

export interface BuiltImageRelief {
  geometries: {
    geometry: THREE.BufferGeometry;
    role: 'primary' | 'secondary' | 'accent';
  }[];
  activePixelRatio: number;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('No se pudo cargar la imagen seleccionada.'));
    img.src = src;
  });
}

export function fileToCompactDataUrl(
  file: File,
  maxDim = 900
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = async () => {
      const rawUrl = String(reader.result ?? '');
      if (!rawUrl) {
        reject(new Error('Archivo de imagen vacío.'));
        return;
      }
      try {
        const img = await loadImageElement(rawUrl);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error('La imagen no tiene dimensiones válidas.'));
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const outW = Math.max(1, Math.round(w * scale));
        const outH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
        resolve(
          isPng
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.9)
        );
      } catch (err) {
        reject(err);
      }
    };
    reader.readAsDataURL(file);
  });
}

function createRoundedRectShape(w: number, d: number, radius: number): THREE.Shape {
  const hw = w / 2;
  const hd = d / 2;
  const r = Math.max(0.5, Math.min(radius, hw * 0.45, hd * 0.45));
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  shape.closePath();
  return shape;
}

function createKeychainTabGeometry(
  plateW: number,
  plateD: number,
  baseHeight: number,
  ringSide: 'left' | 'top'
): THREE.BufferGeometry {
  const tabOuterR = 6.2;
  const holeR = 2.6;
  const tabNeck = 5.0;

  const shape = new THREE.Shape();
  shape.absarc(0, 0, tabOuterR, Math.PI * 0.5, Math.PI * 1.5, false);
  shape.lineTo(tabNeck, -tabOuterR);
  shape.lineTo(tabNeck, tabOuterR);
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: baseHeight,
    bevelEnabled: false,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);

  if (ringSide === 'left') {
    geo.translate(-plateW / 2 - 4.0, 0, 0);
  } else {
    geo.rotateY(-Math.PI / 2);
    geo.translate(0, 0, -plateD / 2 - 4.0);
  }

  geo.computeVertexNormals();
  return geo;
}

function pushQuad(
  positions: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number
) {
  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  positions.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
}

function buildCulledReliefGeometry(
  heights: Float32Array,
  cols: number,
  rows: number,
  logoW: number,
  logoD: number,
  baseHeight: number
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const cellW = logoW / cols;
  const cellD = logoD / rows;
  const startX = -logoW / 2;
  const startZ = -logoD / 2;
  const yBottom = Math.max(0.2, baseHeight - 0.25);

  const getH = (c: number, r: number): number => {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return 0;
    return heights[r * cols + c];
  };

  for (let r = 0; r < rows; r++) {
    const z0 = startZ + r * cellD;
    const z1 = z0 + cellD;

    for (let c = 0; c < cols; c++) {
      const h = getH(c, r);
      if (h <= 0.05) continue;

      const x0 = startX + c * cellW;
      const x1 = x0 + cellW;
      const yTop = baseHeight + h;

      // Top face (+Y)
      pushQuad(
        positions,
        x0,
        yTop,
        z0,
        x0,
        yTop,
        z1,
        x1,
        yTop,
        z1,
        x1,
        yTop,
        z0
      );

      // Bottom face (-Y)
      pushQuad(
        positions,
        x0,
        yBottom,
        z0,
        x1,
        yBottom,
        z0,
        x1,
        yBottom,
        z1,
        x0,
        yBottom,
        z1
      );

      // North wall (-Z)
      const hN = getH(c, r - 1);
      if (h > hN + 0.01) {
        const yS = hN > 0.05 ? baseHeight + hN : yBottom;
        pushQuad(
          positions,
          x0,
          yS,
          z0,
          x0,
          yTop,
          z0,
          x1,
          yTop,
          z0,
          x1,
          yS,
          z0
        );
      }

      // South wall (+Z)
      const hS = getH(c, r + 1);
      if (h > hS + 0.01) {
        const yS = hS > 0.05 ? baseHeight + hS : yBottom;
        pushQuad(
          positions,
          x0,
          yS,
          z1,
          x1,
          yS,
          z1,
          x1,
          yTop,
          z1,
          x0,
          yTop,
          z1
        );
      }

      // West wall (-X)
      const hW = getH(c - 1, r);
      if (h > hW + 0.01) {
        const yS = hW > 0.05 ? baseHeight + hW : yBottom;
        pushQuad(
          positions,
          x0,
          yS,
          z0,
          x0,
          yS,
          z1,
          x0,
          yTop,
          z1,
          x0,
          yTop,
          z0
        );
      }

      // East wall (+X)
      const hE = getH(c + 1, r);
      if (h > hE + 0.01) {
        const yS = hE > 0.05 ? baseHeight + hE : yBottom;
        pushQuad(
          positions,
          x1,
          yS,
          z0,
          x1,
          yTop,
          z0,
          x1,
          yTop,
          z1,
          x1,
          yS,
          z1
        );
      }
    }
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.computeVertexNormals();
  return geo;
}

export function buildImageReliefGeometries(
  img: HTMLImageElement,
  crop: ImageCropRect,
  settings: ImageReliefSettings
): BuiltImageRelief {
  const natW = img.naturalWidth || img.width || 100;
  const natH = img.naturalHeight || img.height || 100;

  const sx = Math.max(0, Math.min(natW - 2, Math.round(crop.x * natW)));
  const sy = Math.max(0, Math.min(natH - 2, Math.round(crop.y * natH)));
  const sw = Math.max(2, Math.min(natW - sx, Math.round(crop.w * natW)));
  const sh = Math.max(2, Math.min(natH - sy, Math.round(crop.h * natH)));

  const maxCells = 116;
  const aspect = sw / sh;
  let cols: number;
  let rows: number;
  if (aspect >= 1) {
    cols = maxCells;
    rows = Math.max(18, Math.round(maxCells / aspect));
  } else {
    rows = maxCells;
    cols = Math.max(18, Math.round(maxCells * aspect));
  }

  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { geometries: [], activePixelRatio: 0 };
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cols, rows);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);

  const rgba = ctx.getImageData(0, 0, cols, rows).data;
  const lum = new Float32Array(cols * rows);
  const alphaMask = new Uint8Array(cols * rows);

  for (let i = 0; i < cols * rows; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    alphaMask[i] = a < 40 ? 0 : 1;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  let processed = lum;
  if (settings.smoothEdges) {
    const blurred = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) {
              sum += lum[rr * cols + cc];
              count++;
            }
          }
        }
        blurred[r * cols + c] = sum / count;
      }
    }
    processed = blurred;
  }

  const maxSize = Math.max(30, Math.min(180, settings.maxSizeMm));
  const baseH = Math.max(1.2, Math.min(8, settings.baseHeightMm));
  const reliefH = Math.max(0.6, Math.min(6, settings.reliefHeightMm));
  const marginMm = settings.baseShape === 'keychain_round' ? 4.5 : 4.0;

  let plateW: number;
  let plateD: number;
  let logoW: number;
  let logoD: number;

  if (settings.baseShape === 'keychain_round') {
    plateW = maxSize;
    plateD = maxSize;
    const innerDia = Math.max(16, maxSize - marginMm * 2);
    if (aspect >= 1) {
      logoW = innerDia;
      logoD = innerDia / aspect;
    } else {
      logoD = innerDia;
      logoW = innerDia * aspect;
    }
  } else {
    if (aspect >= 1) {
      plateW = maxSize;
      plateD = Math.max(22, Math.round((maxSize / aspect) * 10) / 10);
    } else {
      plateD = maxSize;
      plateW = Math.max(22, Math.round(maxSize * aspect * 10) / 10);
    }
    logoW = Math.max(12, plateW - marginMm * 2);
    logoD = Math.max(12, plateD - marginMm * 2);
  }

  const heights = new Float32Array(cols * rows);
  let activeCount = 0;
  const maxCircleR = settings.baseShape === 'keychain_round' ? maxSize / 2 - 2.6 : Infinity;

  for (let r = 0; r < rows; r++) {
    const cz = -logoD / 2 + ((r + 0.5) / rows) * logoD;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!alphaMask[idx]) continue;

      const cx = -logoW / 2 + ((c + 0.5) / cols) * logoW;
      if (Math.hypot(cx, cz) > maxCircleR) continue;

      const v = processed[idx];
      let hVal = 0;

      if (settings.reliefMode === 'logo') {
        const isDark = v <= settings.threshold;
        const active = settings.invert ? !isDark : isDark;
        if (active) {
          hVal = reliefH;
          activeCount++;
        }
      } else {
        const norm = settings.invert ? v / 255 : (255 - v) / 255;
        if (norm > 0.08) {
          hVal = Math.max(0.25, Math.round(norm * reliefH * 10) / 10);
          activeCount++;
        }
      }

      heights[idx] = hVal;
    }
  }

  const geometries: BuiltImageRelief['geometries'] = [];

  // 1. Base Plate
  if (settings.baseShape === 'keychain_round') {
    const circleShape = new THREE.Shape();
    circleShape.absarc(0, 0, maxSize / 2, 0, Math.PI * 2, false);
    const baseGeo = new THREE.ExtrudeGeometry(circleShape, {
      depth: baseH,
      bevelEnabled: false,
      curveSegments: 48,
    });
    baseGeo.rotateX(-Math.PI / 2);
    baseGeo.computeVertexNormals();
    geometries.push({ geometry: baseGeo, role: 'primary' });
  } else {
    const rectShape = createRoundedRectShape(
      plateW,
      plateD,
      Math.min(5, Math.min(plateW, plateD) * 0.14)
    );
    const baseGeo = new THREE.ExtrudeGeometry(rectShape, {
      depth: baseH,
      bevelEnabled: false,
      curveSegments: 16,
    });
    baseGeo.rotateX(-Math.PI / 2);
    baseGeo.computeVertexNormals();
    geometries.push({ geometry: baseGeo, role: 'primary' });
  }

  // 2. Keychain Ring Tab
  if (settings.baseShape !== 'plaque') {
    const ringGeo = createKeychainTabGeometry(
      plateW,
      plateD,
      baseH,
      settings.ringSide
    );
    geometries.push({ geometry: ringGeo, role: 'primary' });
  }

  // 3. Raised Logo / Image Relief
  const reliefGeo = buildCulledReliefGeometry(
    heights,
    cols,
    rows,
    logoW,
    logoD,
    baseH
  );
  if (reliefGeo) {
    geometries.push({ geometry: reliefGeo, role: 'accent' });
  }

  return {
    geometries,
    activePixelRatio: activeCount / (cols * rows),
  };
}

export function buildImageReliefDesign(
  imageName: string,
  material: FilamentMaterial,
  settings: ImageReliefSettings
): AiModelDesign {
  const cleanName = imageName.replace(/\.[a-z0-9]+$/i, '') || 'Logo';
  const isPLA = material === 'PLA' || material === 'PLA+';
  const nozzleTempC = material === 'PETG' ? 235 : material === 'PLA+' ? 210 : 200;
  const bedTempC = material === 'PETG' ? 75 : 60;

  const isKeychain = settings.baseShape !== 'plaque';
  const layerH = settings.reliefMode === 'logo' ? 0.2 : 0.16;
  const changeLayer = Math.max(2, Math.round(settings.baseHeightMm / layerH) + 1);
  const estGrams = Math.max(
    4,
    Math.round((settings.maxSizeMm * settings.maxSizeMm * (settings.baseHeightMm + 0.6)) / 950)
  );

  return {
    title: isKeychain ? `Llavero ${cleanName}` : `Placa Relieve ${cleanName}`,
    summary:
      settings.reliefMode === 'logo'
        ? `Base sólida de ${settings.baseHeightMm} mm + logo en relieve de ${settings.reliefHeightMm} mm. Ideal para cambio de color en capa ${changeLayer}.`
        : `Relieve gradual 3D de ${settings.baseHeightMm} mm de base + hasta ${settings.reliefHeightMm} mm de altura.`,
    parts: [],
    slicerRecipe: {
      layerHeightMm: layerH,
      nozzleTempC,
      bedTempC,
      infillPercent: isKeychain ? 25 : 20,
      wallsCount: 3,
      needsSupports: false,
      needsBrim: false,
      estimatedGrams: estGrams,
      estimatedMinutes: Math.max(12, Math.round(estGrams * 2.2)),
      printTip: isPLA
        ? `En OrcaSlicer, en la vista Previa, haz clic derecho en la capa ${changeLayer} (${settings.baseHeightMm} mm) y elige "Agregar pausa" o "Cambio de filamento" para imprimir el logo en otro color.`
        : `Imprime en ${material} sin ventilador de capa en las primeras 2 capas. Puedes pausar en la capa ${changeLayer} para cambiar de color el relieve.`,
    },
    externalAiPrompt: `Flat 3D printable keychain relief badge of ${cleanName}, solid base plate, clean vertical embossed logo, no overhangs, FDM 3D printing`,
    searchKeywords: [
      `${cleanName} keychain stl`,
      'custom logo keychain 3d print',
      'embossed badge stl',
    ],
  };
}
