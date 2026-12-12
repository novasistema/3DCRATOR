import * as THREE from 'three';
import * as ClipperLibNS from 'clipper-lib';
import { FilamentMaterial, SlicerRecipe } from '../types/studio';

const ClipperLib =
  (ClipperLibNS as unknown as { default?: typeof ClipperLibNS }).default ??
  ClipperLibNS;

const CLIPPER_SCALE = 1000; // 1 micron precision
const BED_SIZE_MM = 220;
const MAX_Z_MM = 250;
const NOZZLE_DIAMETER_MM = 0.4;
const FILAMENT_DIAMETER_MM = 1.75;
const FILAMENT_AREA_MM2 =
  Math.PI * (FILAMENT_DIAMETER_MM / 2) * (FILAMENT_DIAMETER_MM / 2);

export interface GcodeSliceResult {
  gcode: string;
  layerCount: number;
  estimatedMinutes: number;
  estimatedGrams: number;
  filamentMeters: number;
  dimensionsMm: { x: number; y: number; z: number };
  brimApplied: boolean;
  warnings: string[];
}

export interface GcodeSliceOptions {
  recipe: SlicerRecipe;
  material: FilamentMaterial;
  modelName: string;
  includeBrim?: boolean;
}

interface Pt2 {
  x: number;
  y: number;
}

interface Seg2 {
  a: Pt2;
  b: Pt2;
}

interface MeshTriangles {
  // Flat [ax, ay, az, bx, by, bz, cx, cy, cz, ...] in bed coordinates (mm)
  verts: Float32Array;
  triCount: number;
  zMin: number;
  zMax: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function fmt(n: number, decimals = 3): string {
  return n.toFixed(decimals);
}

function dist2(a: Pt2, b: Pt2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function polygonAreaSigned(pts: Pt2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    area += p1.x * p2.y - p2.x * p1.y;
  }
  return area * 0.5;
}

function toClipperPath(pts: Pt2[]): ClipperLibNS.Path {
  return pts.map((p) => ({
    X: Math.round(p.x * CLIPPER_SCALE),
    Y: Math.round(p.y * CLIPPER_SCALE),
  }));
}

function fromClipperPaths(paths: ClipperLibNS.Paths): Pt2[][] {
  return paths
    .filter((p) => p.length >= 3)
    .map((path) =>
      path.map((pt) => ({
        x: pt.X / CLIPPER_SCALE,
        y: pt.Y / CLIPPER_SCALE,
      }))
    );
}

function extractNormalizedMeshes(group: THREE.Group): {
  meshes: MeshTriangles[];
  dimensionsMm: { x: number; y: number; z: number };
} {
  const clonedGeos: THREE.BufferGeometry[] = [];
  group.updateMatrixWorld(true);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.isCutterPreview) {
      const geo = obj.geometry.clone();
      geo.applyMatrix4(obj.matrixWorld);
      // Three.js Y-up -> Ender 3 Z-up (same rotation used by exportBinaryStl)
      geo.rotateX(Math.PI / 2);
      geo.computeBoundingBox();
      clonedGeos.push(geo);
    }
  });

  if (clonedGeos.length === 0) {
    return {
      meshes: [],
      dimensionsMm: { x: 0, y: 0, z: 0 },
    };
  }

  const totalBox = new THREE.Box3();
  for (const g of clonedGeos) {
    if (g.boundingBox) totalBox.union(g.boundingBox);
  }

  if (totalBox.isEmpty()) {
    clonedGeos.forEach((g) => g.dispose());
    return { meshes: [], dimensionsMm: { x: 0, y: 0, z: 0 } };
  }

  const center = new THREE.Vector3();
  totalBox.getCenter(center);
  const size = new THREE.Vector3();
  totalBox.getSize(size);

  // Center on 220 x 220 Ender 3 Pro bed at (110, 110) and rest on Z = 0
  const shiftX = BED_SIZE_MM / 2 - center.x;
  const shiftY = BED_SIZE_MM / 2 - center.y;
  const shiftZ = -totalBox.min.z;

  const meshes: MeshTriangles[] = [];

  for (const geo of clonedGeos) {
    geo.translate(shiftX, shiftY, shiftZ);
    const pos = geo.getAttribute('position');
    if (!pos) {
      geo.dispose();
      continue;
    }

    const idx = geo.getIndex();
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const verts = new Float32Array(triCount * 9);
    let meshZMin = Infinity;
    let meshZMax = -Infinity;
    let writeTri = 0;

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      const ax = pos.getX(i0);
      const ay = pos.getY(i0);
      const az = pos.getZ(i0);
      const bx = pos.getX(i1);
      const by = pos.getY(i1);
      const bz = pos.getZ(i1);
      const cx = pos.getX(i2);
      const cy = pos.getY(i2);
      const cz = pos.getZ(i2);

      if (
        !Number.isFinite(ax + ay + az + bx + by + bz + cx + cy + cz)
      ) {
        continue;
      }

      const zLo = Math.min(az, bz, cz);
      const zHi = Math.max(az, bz, cz);
      if (zHi < meshZMax) {
        // keep scanning
      }
      if (zLo < meshZMin) meshZMin = zLo;
      if (zHi > meshZMax) meshZMax = zHi;

      const base = writeTri * 9;
      verts[base] = ax;
      verts[base + 1] = ay;
      verts[base + 2] = az;
      verts[base + 3] = bx;
      verts[base + 4] = by;
      verts[base + 5] = bz;
      verts[base + 6] = cx;
      verts[base + 7] = cy;
      verts[base + 8] = cz;
      writeTri++;
    }

    if (writeTri > 0) {
      meshes.push({
        verts: writeTri === triCount ? verts : verts.subarray(0, writeTri * 9),
        triCount: writeTri,
        zMin: meshZMin,
        zMax: meshZMax,
      });
    }

    geo.dispose();
  }

  return {
    meshes,
    dimensionsMm: {
      x: Math.round(size.x * 10) / 10,
      y: Math.round(size.y * 10) / 10,
      z: Math.round(size.z * 10) / 10,
    },
  };
}

function intersectEdgeZ(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  zPlane: number
): Pt2 {
  const dz = z2 - z1;
  if (Math.abs(dz) < 1e-9) {
    return { x: x1, y: y1 };
  }
  const t = (zPlane - z1) / dz;
  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1),
  };
}

function sliceMeshAtZ(mesh: MeshTriangles, zPlane: number): Seg2[] {
  if (zPlane <= mesh.zMin || zPlane >= mesh.zMax) return [];

  const segs: Seg2[] = [];
  const v = mesh.verts;

  for (let t = 0; t < mesh.triCount; t++) {
    const b = t * 9;
    const z0 = v[b + 2];
    const z1 = v[b + 5];
    const z2 = v[b + 8];

    const s0 = z0 >= zPlane;
    const s1 = z1 >= zPlane;
    const s2 = z2 >= zPlane;
    if (s0 === s1 && s1 === s2) continue;

    const x0 = v[b];
    const y0 = v[b + 1];
    const x1 = v[b + 3];
    const y1 = v[b + 4];
    const x2 = v[b + 6];
    const y2 = v[b + 7];

    const pts: Pt2[] = [];
    if (s0 !== s1) pts.push(intersectEdgeZ(x0, y0, z0, x1, y1, z1, zPlane));
    if (s1 !== s2) pts.push(intersectEdgeZ(x1, y1, z1, x2, y2, z2, zPlane));
    if (s2 !== s0) pts.push(intersectEdgeZ(x2, y2, z2, x0, y0, z0, zPlane));

    if (pts.length >= 2 && dist2(pts[0], pts[1]) > 1e-4) {
      segs.push({ a: pts[0], b: pts[1] });
    }
  }

  return segs;
}

function chainSegmentsToLoops(segs: Seg2[]): Pt2[][] {
  if (segs.length === 0) return [];

  const cellSize = 0.04;
  const keyFor = (p: Pt2) =>
    `${Math.round(p.x / cellSize)}:${Math.round(p.y / cellSize)}`;

  const used = new Uint8Array(segs.length);
  const endpointBuckets = new Map<string, number[]>();

  const addBucket = (key: string, segIdx: number) => {
    const arr = endpointBuckets.get(key);
    if (arr) arr.push(segIdx);
    else endpointBuckets.set(key, [segIdx]);
  };

  for (let i = 0; i < segs.length; i++) {
    addBucket(keyFor(segs[i].a), i);
    addBucket(keyFor(segs[i].b), i);
  }

  const findNextSeg = (pt: Pt2): { idx: number; flip: boolean } | null => {
    const cx = Math.round(pt.x / cellSize);
    const cy = Math.round(pt.y / cellSize);
    let bestIdx = -1;
    let bestFlip = false;
    let bestDist = 0.08 * 0.08;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = endpointBuckets.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const idx of bucket) {
          if (used[idx]) continue;
          const s = segs[idx];
          const dA =
            (s.a.x - pt.x) * (s.a.x - pt.x) + (s.a.y - pt.y) * (s.a.y - pt.y);
          if (dA < bestDist) {
            bestDist = dA;
            bestIdx = idx;
            bestFlip = false;
          }
          const dB =
            (s.b.x - pt.x) * (s.b.x - pt.x) + (s.b.y - pt.y) * (s.b.y - pt.y);
          if (dB < bestDist) {
            bestDist = dB;
            bestIdx = idx;
            bestFlip = true;
          }
        }
      }
    }

    return bestIdx >= 0 ? { idx: bestIdx, flip: bestFlip } : null;
  };

  const loops: Pt2[][] = [];

  for (let startIdx = 0; startIdx < segs.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;

    const loop: Pt2[] = [segs[startIdx].a, segs[startIdx].b];
    let guard = 0;

    while (guard++ < segs.length + 2) {
      const tail = loop[loop.length - 1];
      if (loop.length >= 3 && dist2(tail, loop[0]) < 0.06) {
        loop.pop();
        break;
      }
      const next = findNextSeg(tail);
      if (!next) break;
      used[next.idx] = 1;
      const seg = segs[next.idx];
      loop.push(next.flip ? seg.a : seg.b);
    }

    if (loop.length >= 3 && Math.abs(polygonAreaSigned(loop)) > 0.02) {
      loops.push(loop);
    }
  }

  return loops;
}

function sliceAllMeshesAtZ(
  meshes: MeshTriangles[],
  zPlane: number
): ClipperLibNS.Paths {
  const unionClipper = new ClipperLib.Clipper();
  let added = false;

  for (const mesh of meshes) {
    const segs = sliceMeshAtZ(mesh, zPlane);
    if (segs.length === 0) continue;
    const rawLoops = chainSegmentsToLoops(segs);
    if (rawLoops.length === 0) continue;

    const rawPaths = rawLoops.map(toClipperPath);
    const cleaned = ClipperLib.Clipper.CleanPolygons(
      rawPaths,
      0.015 * CLIPPER_SCALE
    );
    const simplified = ClipperLib.Clipper.SimplifyPolygons(
      cleaned,
      ClipperLib.PolyFillType.pftEvenOdd
    );

    if (simplified.length > 0) {
      // Determine outer vs hole via PolyTree on EvenOdd so overlapping meshes union cleanly
      const tree = new ClipperLib.PolyTree();
      const meshClip = new ClipperLib.Clipper();
      meshClip.AddPaths(simplified, ClipperLib.PolyType.ptSubject, true);
      meshClip.Execute(
        ClipperLib.ClipType.ctUnion,
        tree,
        ClipperLib.PolyFillType.pftEvenOdd,
        ClipperLib.PolyFillType.pftEvenOdd
      );

      const orientedPaths: ClipperLibNS.Paths = [];
      const visitNode = (node: ClipperLibNS.PolyNode) => {
        const contour = node.Contour();
        if (contour.length >= 3) {
          const isHole = node.IsHole();
          const isCCW = ClipperLib.Clipper.Orientation(contour);
          if ((isHole && isCCW) || (!isHole && !isCCW)) {
            ClipperLib.Clipper.ReversePath(contour);
          }
          orientedPaths.push(contour);
        }
        for (const child of node.Childs()) {
          visitNode(child);
        }
      };
      for (const child of tree.Childs()) {
        visitNode(child);
      }

      if (orientedPaths.length > 0) {
        unionClipper.AddPaths(
          orientedPaths,
          ClipperLib.PolyType.ptSubject,
          true
        );
        added = true;
      }
    }
  }

  if (!added) return [];

  const result: ClipperLibNS.Paths = [];
  unionClipper.Execute(
    ClipperLib.ClipType.ctUnion,
    result,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return ClipperLib.Clipper.CleanPolygons(result, 0.015 * CLIPPER_SCALE);
}

function offsetPaths(
  paths: ClipperLibNS.Paths,
  deltaMm: number,
  joinType: ClipperLibNS.JoinType = ClipperLib.JoinType.jtMiter
): ClipperLibNS.Paths {
  if (paths.length === 0) return [];
  const co = new ClipperLib.ClipperOffset(2.0, 0.05 * CLIPPER_SCALE);
  co.AddPaths(paths, joinType, ClipperLib.EndType.etClosedPolygon);
  const out: ClipperLibNS.Paths = [];
  co.Execute(out, deltaMm * CLIPPER_SCALE);
  return ClipperLib.Clipper.CleanPolygons(out, 0.015 * CLIPPER_SCALE);
}

function booleanPaths(
  subject: ClipperLibNS.Paths,
  clip: ClipperLibNS.Paths,
  clipType: ClipperLibNS.ClipType
): ClipperLibNS.Paths {
  if (subject.length === 0) return [];
  if (clip.length === 0) {
    return clipType === ClipperLib.ClipType.ctIntersection ? [] : subject;
  }
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const res: ClipperLibNS.Paths = [];
  c.Execute(
    clipType,
    res,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return ClipperLib.Clipper.CleanPolygons(res, 0.015 * CLIPPER_SCALE);
}

function generateHatchSegments(
  regionPaths: ClipperLibNS.Paths,
  spacingMm: number,
  angleDeg: number
): Seg2[] {
  const polys = fromClipperPaths(regionPaths);
  if (polys.length === 0 || spacingMm <= 0.05) return [];

  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  let yMin = Infinity;
  let yMax = -Infinity;

  const rotatedPolys = polys.map((poly) =>
    poly.map((p) => {
      const rx = p.x * cos + p.y * sin;
      const ry = -p.x * sin + p.y * cos;
      if (ry < yMin) yMin = ry;
      if (ry > yMax) yMax = ry;
      return { x: rx, y: ry };
    })
  );

  if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax - yMin < 0.1) {
    return [];
  }

  const segs: Seg2[] = [];
  const startY = Math.ceil(yMin / spacingMm) * spacingMm + spacingMm * 0.5;
  let rowIdx = 0;

  for (let y = startY; y < yMax; y += spacingMm) {
    const xs: number[] = [];

    for (const poly of rotatedPolys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
          const t = (y - a.y) / (b.y - a.y);
          xs.push(a.x + t * (b.x - a.x));
        }
      }
    }

    if (xs.length < 2) {
      rowIdx++;
      continue;
    }

    xs.sort((a, b) => a - b);

    const rowSegs: Seg2[] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xStart = xs[i];
      const xEnd = xs[i + 1];
      if (xEnd - xStart < 0.35) continue;

      const p1 = {
        x: xStart * cos - y * sin,
        y: xStart * sin + y * cos,
      };
      const p2 = {
        x: xEnd * cos - y * sin,
        y: xEnd * sin + y * cos,
      };
      rowSegs.push(rowIdx % 2 === 0 ? { a: p1, b: p2 } : { a: p2, b: p1 });
    }

    if (rowIdx % 2 === 1) rowSegs.reverse();
    for (const s of rowSegs) segs.push(s);
    rowIdx++;
  }

  return segs;
}

export function sliceGroupToEnder3Gcode(
  group: THREE.Group,
  options: GcodeSliceOptions
): GcodeSliceResult {
  const { recipe, material, modelName } = options;
  const includeBrim = options.includeBrim ?? true;

  const { meshes, dimensionsMm } = extractNormalizedMeshes(group);
  if (meshes.length === 0 || dimensionsMm.z <= 0.05) {
    throw new Error('No hay geometría sólida en la cama para generar el archivo .GCODE.');
  }

  const warnings: string[] = [];
  if (
    dimensionsMm.x > BED_SIZE_MM ||
    dimensionsMm.y > BED_SIZE_MM ||
    dimensionsMm.z > MAX_Z_MM
  ) {
    warnings.push(
      `La pieza (${dimensionsMm.x}×${dimensionsMm.y}×${dimensionsMm.z} mm) excede la cama de la Ender 3 Pro (${BED_SIZE_MM}×${BED_SIZE_MM}×${MAX_Z_MM} mm).`
    );
  }
  if (recipe.needsSupports) {
    warnings.push(
      'Esta pieza tiene voladizos marcados: este exportador directo no genera soportes árbol. Si ves partes flotando, usa OrcaSlicer con Soportes Árbol.'
    );
  }

  const normalLayerH = clamp(recipe.layerHeightMm || 0.2, 0.12, 0.28);
  const firstLayerH = 0.2;
  const lineWidth = 0.44;
  const firstLineWidth = 0.48; // Extra squish for Ender 3 bed adhesion
  const wallsCount = Math.max(1, Math.min(8, Math.round(recipe.wallsCount || 3)));
  const infillPct = clamp(recipe.infillPercent ?? 20, 0, 100);

  const nozzleTemp = clamp(
    Math.round(recipe.nozzleTempC || (material === 'PETG' ? 235 : 205)),
    180,
    260
  );
  const bedTemp = clamp(
    Math.round(
      recipe.bedTempC ||
        (material === 'PETG' ? 75 : material === 'TPU 95A' ? 50 : 60)
    ),
    0,
    100
  );

  // Build layer Z schedule
  const totalHeight = Math.min(dimensionsMm.z, MAX_Z_MM);
  const layerHeights: number[] = [];
  const layerZs: number[] = [];
  let accumZ = firstLayerH;
  layerHeights.push(firstLayerH);
  layerZs.push(firstLayerH);
  while (accumZ + normalLayerH * 0.5 < totalHeight) {
    accumZ = Math.min(totalHeight, accumZ + normalLayerH);
    const h = accumZ - layerZs[layerZs.length - 1];
    if (h < 0.06) break;
    layerHeights.push(h);
    layerZs.push(accumZ);
  }

  // Slice all layers into Clipper polygons
  const layerContours: ClipperLibNS.Paths[] = layerZs.map((zTop, idx) => {
    const h = layerHeights[idx];
    const zSample = Math.max(0.02, zTop - h * 0.5);
    return sliceAllMeshesAtZ(meshes, zSample);
  });

  // Retraction & speeds for Ender 3 Pro (Bowden)
  const retractLen = material === 'TPU 95A' ? 1.5 : 5.5;
  const retractFeed = material === 'TPU 95A' ? 1500 : 2700;
  const travelFeed = 6000; // 100 mm/s
  const firstLayerPrintFeed = 1200; // 20 mm/s — key for adhesion!
  const wallOuterFeed = material === 'TPU 95A' ? 1350 : 2100; // 35 mm/s
  const wallInnerFeed = material === 'TPU 95A' ? 1500 : 2700; // 45 mm/s
  const infillFeed = material === 'TPU 95A' ? 1500 : 3000; // 50 mm/s

  const fanSpeed =
    material === 'PETG' ? 95 : material === 'TPU 95A' ? 128 : 255;

  const lines: string[] = [];
  const safeName = (modelName || 'pieza_ender3').replace(/[^\w\s-]/g, '').trim();
  const brimApplied = includeBrim && layerContours[0].length > 0;

  // Header & Start G-code
  lines.push('; Generado por Taller 3D - Estudio Ender 3 Pro');
  lines.push(`; Pieza: ${safeName}`);
  lines.push(`; Material: ${material} | Boquilla: ${NOZZLE_DIAMETER_MM} mm`);
  lines.push(
    `; Capas: ${layerZs.length} | Altura capa: ${normalLayerH} mm (capa 1: ${firstLayerH} mm)`
  );
  lines.push(
    `; Paredes: ${wallsCount} | Relleno: ${infillPct}% | Brim 5mm: ${brimApplied ? 'SI' : 'NO'}`
  );
  lines.push(`M140 S${bedTemp} ; Calentar cama`);
  lines.push(
    `M104 S${Math.min(nozzleTemp, 160)} ; Precalentar boquilla sin chorrear`
  );
  lines.push(`M190 S${bedTemp} ; Esperar cama`);
  lines.push(`M104 S${nozzleTemp} ; Subir boquilla a temperatura de impresion`);
  lines.push('G90 ; Coordenadas absolutas');
  lines.push('M82 ; Extrusion absoluta');
  lines.push('G28 ; Home de todos los ejes');
  lines.push(`M109 S${nozzleTemp} ; Esperar boquilla`);
  lines.push('G92 E0 ; Reset extrusor');
  lines.push('G1 Z2.0 F3000 ; Levantar Z');
  lines.push('; Linea de purga en borde izquierdo Ender 3');
  lines.push('G1 X0.4 Y20 Z0.28 F5000.0');
  lines.push('G1 X0.4 Y200.0 Z0.28 F1500.0 E15');
  lines.push('G1 X0.8 Y200.0 Z0.28 F5000.0');
  lines.push('G1 X0.8 Y20.0 Z0.28 F1500.0 E30');
  lines.push('G92 E0');
  lines.push('G1 Z2.0 F3000');

  let curX = 0.8;
  let curY = 20.0;
  let curZ = 2.0;
  let totalExtrudedMm = 30;
  let layerE = 0;
  let isRetracted = false;
  let totalTimeSec = 95; // heating + homing + purge baseline

  const doRetract = () => {
    if (isRetracted) return;
    layerE -= retractLen;
    lines.push(`G1 E${fmt(layerE, 4)} F${retractFeed}`);
    isRetracted = true;
    totalTimeSec += retractLen / (retractFeed / 60);
  };

  const doUnretract = () => {
    if (!isRetracted) return;
    layerE += retractLen;
    lines.push(`G1 E${fmt(layerE, 4)} F${retractFeed}`);
    isRetracted = false;
    totalTimeSec += retractLen / (retractFeed / 60);
  };

  const travelTo = (tx: number, ty: number) => {
    const x = clamp(tx, 1, BED_SIZE_MM - 1);
    const y = clamp(ty, 1, BED_SIZE_MM - 1);
    const d = Math.hypot(x - curX, y - curY);
    if (d < 0.02) return;
    if (d > 2.4) doRetract();
    lines.push(`G0 F${travelFeed} X${fmt(x, 3)} Y${fmt(y, 3)}`);
    curX = x;
    curY = y;
    totalTimeSec += d / (travelFeed / 60);
  };

  const extrudeTo = (
    tx: number,
    ty: number,
    feed: number,
    ePerMm: number
  ) => {
    const x = clamp(tx, 1, BED_SIZE_MM - 1);
    const y = clamp(ty, 1, BED_SIZE_MM - 1);
    const d = Math.hypot(x - curX, y - curY);
    if (d < 0.02) return;
    doUnretract();
    const dE = d * ePerMm;
    layerE += dE;
    totalExtrudedMm += dE;
    lines.push(
      `G1 F${Math.round(feed)} X${fmt(x, 3)} Y${fmt(y, 3)} E${fmt(layerE, 5)}`
    );
    curX = x;
    curY = y;
    totalTimeSec += d / (feed / 60);
  };

  const emitClosedLoop = (pts: Pt2[], feed: number, ePerMm: number) => {
    if (pts.length < 3) return;
    travelTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      extrudeTo(pts[i].x, pts[i].y, feed, ePerMm);
    }
    extrudeTo(pts[0].x, pts[0].y, feed, ePerMm);
  };

  const emitSegments = (segs: Seg2[], feed: number, ePerMm: number) => {
    for (const s of segs) {
      const dStart = Math.hypot(s.a.x - curX, s.a.y - curY);
      const dEnd = Math.hypot(s.b.x - curX, s.b.y - curY);
      const p0 = dEnd < dStart ? s.b : s.a;
      const p1 = dEnd < dStart ? s.a : s.b;
      if (Math.hypot(p0.x - curX, p0.y - curY) > 0.35) {
        travelTo(p0.x, p0.y);
      } else {
        // short bridge without retract
        extrudeTo(p0.x, p0.y, feed, ePerMm * 0.7);
      }
      extrudeTo(p1.x, p1.y, feed, ePerMm);
    }
  };

  const SOLID_SKIN_LAYERS = 3;

  for (let layerIdx = 0; layerIdx < layerZs.length; layerIdx++) {
    const z = layerZs[layerIdx];
    const h = layerHeights[layerIdx];
    const isFirst = layerIdx === 0;
    const lw = isFirst ? firstLineWidth : lineWidth;
    const flowBoost = isFirst ? 1.05 : 1.0;
    const ePerMm = (lw * h * flowBoost) / FILAMENT_AREA_MM2;

    const contours = layerContours[layerIdx];
    if (contours.length === 0) continue;

    lines.push(`;LAYER:${layerIdx}`);
    lines.push('G92 E0');
    layerE = 0;

    if (isFirst) {
      lines.push('M106 S0 ; Ventilador apagado en capa 1 para mejor agarre');
    } else if (layerIdx === 2) {
      lines.push(`M106 S${fanSpeed} ; Activar ventilador de capa`);
    }

    if (Math.abs(z - curZ) > 0.001) {
      lines.push(`G0 F600 Z${fmt(z, 3)}`);
      curZ = z;
    }

    // 1. Brim or Skirt on Layer 0
    if (isFirst) {
      if (brimApplied) {
        // Outer-only contours for brim so holes don't fill shut
        const outerOnly = contours.filter((p) =>
          ClipperLib.Clipper.Orientation(p)
        );
        const brimRings = 10; // ~4.8 mm brim
        for (let r = brimRings; r >= 1; r--) {
          const offsetMm = r * lw - lw * 0.25;
          const ringPaths = fromClipperPaths(
            offsetPaths(outerOnly, offsetMm, ClipperLib.JoinType.jtRound)
          );
          for (const loop of ringPaths) {
            emitClosedLoop(loop, firstLayerPrintFeed, ePerMm);
          }
        }
      } else {
        const skirtPaths = fromClipperPaths(
          offsetPaths(contours, 3.2, ClipperLib.JoinType.jtRound)
        );
        for (const loop of skirtPaths.slice(0, 2)) {
          emitClosedLoop(loop, firstLayerPrintFeed, ePerMm);
        }
      }
    }

    // 2. Perimeters (inner walls first, outer wall last)
    const wallPathsPerRing: ClipperLibNS.Paths[] = [];
    for (let w = 0; w < wallsCount; w++) {
      const insetMm = -(lw * 0.5 + w * lw);
      const ring = offsetPaths(contours, insetMm, ClipperLib.JoinType.jtMiter);
      if (ring.length === 0) break;
      wallPathsPerRing.push(ring);
    }

    for (let w = wallPathsPerRing.length - 1; w >= 0; w--) {
      const isOuterWall = w === 0;
      const feed = isFirst
        ? firstLayerPrintFeed
        : isOuterWall
          ? wallOuterFeed
          : wallInnerFeed;
      const loops = fromClipperPaths(wallPathsPerRing[w]);
      for (const loop of loops) {
        emitClosedLoop(loop, feed, ePerMm);
      }
    }

    // 3. Interior region (top/bottom solid skin + sparse infill)
    const totalWallInset = -(wallPathsPerRing.length * lw - lw * 0.15);
    const interior = offsetPaths(
      contours,
      totalWallInset,
      ClipperLib.JoinType.jtMiter
    );

    if (interior.length > 0) {
      let solidRegion: ClipperLibNS.Paths = [];
      let sparseRegion: ClipperLibNS.Paths = [];

      if (
        layerIdx < SOLID_SKIN_LAYERS ||
        layerIdx >= layerZs.length - SOLID_SKIN_LAYERS ||
        infillPct >= 99
      ) {
        solidRegion = interior;
      } else {
        const belowRef = layerContours[layerIdx - SOLID_SKIN_LAYERS] ?? [];
        const aboveRef = layerContours[layerIdx + SOLID_SKIN_LAYERS] ?? [];

        // Areas that sit directly above air/lower step or directly below air/upper step get 100% solid skins
        const bottomExposed = booleanPaths(
          interior,
          belowRef,
          ClipperLib.ClipType.ctDifference
        );
        const topExposed = booleanPaths(
          interior,
          aboveRef,
          ClipperLib.ClipType.ctDifference
        );
        solidRegion = booleanPaths(
          bottomExposed,
          topExposed,
          ClipperLib.ClipType.ctUnion
        );
        sparseRegion = booleanPaths(
          interior,
          solidRegion,
          ClipperLib.ClipType.ctDifference
        );
      }

      if (solidRegion.length > 0) {
        const solidAngle = layerIdx % 2 === 0 ? 45 : -45;
        const solidSegs = generateHatchSegments(solidRegion, lw, solidAngle);
        emitSegments(
          solidSegs,
          isFirst ? firstLayerPrintFeed : infillFeed,
          ePerMm
        );
      }

      if (sparseRegion.length > 0 && infillPct > 0) {
        const sparseSpacing = clamp(lw / (infillPct / 100), lw, 12);
        const angleA = layerIdx % 2 === 0 ? 45 : -45;
        const segsA = generateHatchSegments(
          sparseRegion,
          sparseSpacing,
          angleA
        );
        emitSegments(segsA, infillFeed, ePerMm);
      }
    }
  }

  // End G-code (safe Ender 3 Pro park)
  lines.push('; Fin de impresion - Retirar pieza cuando enfrie la cama');
  lines.push('G91 ; Coordenadas relativas');
  lines.push('G1 E-4 F2700 ; Retraer filamento');
  lines.push('G1 Z10 F600 ; Subir boquilla');
  lines.push('G90 ; Coordenadas absolutas');
  lines.push('G1 X0 Y200 F3000 ; Presentar cama adelante');
  lines.push('M106 S0 ; Apagar ventilador');
  lines.push('M104 S0 ; Apagar boquilla');
  lines.push('M140 S0 ; Apagar cama');
  lines.push('M84 X Y E ; Liberar motores X Y E');

  const density =
    material === 'PETG' ? 1.27 : material === 'TPU 95A' ? 1.21 : 1.24;
  const volumeCm3 = (totalExtrudedMm * FILAMENT_AREA_MM2) / 1000;
  const estimatedGrams = Math.max(1, Math.round(volumeCm3 * density * 10) / 10);
  const filamentMeters = Math.round((totalExtrudedMm / 1000) * 100) / 100;
  const estimatedMinutes = Math.max(1, Math.round(totalTimeSec / 60));

  return {
    gcode: lines.join('\n') + '\n',
    layerCount: layerZs.length,
    estimatedMinutes,
    estimatedGrams,
    filamentMeters,
    dimensionsMm,
    brimApplied,
    warnings,
  };
}
