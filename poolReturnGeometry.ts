import * as THREE from 'three';
import { ADDITION, Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { PrintablePart } from '../types/studio';

const GEOMETRY_CACHE = new Map<string, THREE.BufferGeometry>();
const MAX_CACHE_ENTRIES = 10;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildThreadedStemOuter(
  threadOuterR: number,
  threadHeight: number,
  pitch: number,
  neckOuterR: number,
  totalStemTopY: number,
  radialSegs: number
): THREE.BufferGeometry {
  const threadDepth = clamp(threadOuterR * 0.066, 1.05, 1.65);
  const threadMinorR = threadOuterR - threadDepth;
  const collarTopY = Math.min(totalStemTopY - 2, threadHeight + 2.5);
  const stepY = 0.44;
  const rows = Math.max(24, Math.ceil(totalStemTopY / stepY));

  const positions: number[] = [];
  const indices: number[] = [];

  const getRadiusAt = (y: number, theta: number): number => {
    if (y <= 1.2) {
      const t = y / 1.2;
      return threadMinorR - 0.6 + t * 0.6;
    }
    if (y <= threadHeight) {
      const fadeBottom = Math.min(1, (y - 1.2) / (pitch * 0.55));
      const fadeTop = Math.min(1, (threadHeight - y) / (pitch * 0.55));
      const env = Math.min(fadeBottom, fadeTop);
      const phase = y / pitch - theta / (Math.PI * 2);
      const frac = phase - Math.floor(phase);
      let prof = 0;
      if (frac < 0.18) prof = 0;
      else if (frac < 0.42) prof = (frac - 0.18) / 0.24;
      else if (frac < 0.58) prof = 1;
      else if (frac < 0.82) prof = 1 - (frac - 0.58) / 0.24;
      else prof = 0;
      return threadMinorR + prof * threadDepth * env;
    }
    if (y <= collarTopY) {
      const t = (y - threadHeight) / Math.max(0.5, collarTopY - threadHeight);
      const smooth = t * t * (3 - 2 * t);
      return threadMinorR + (neckOuterR - threadMinorR) * smooth;
    }
    return neckOuterR;
  };

  for (let r = 0; r <= rows; r++) {
    const y = (r / rows) * totalStemTopY;
    for (let s = 0; s < radialSegs; s++) {
      const theta = (s / radialSegs) * Math.PI * 2;
      const rad = getRadiusAt(y, theta);
      positions.push(rad * Math.cos(theta), y, rad * Math.sin(theta));
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const nextS = (s + 1) % radialSegs;
      const a = r * radialSegs + s;
      const b = r * radialSegs + nextS;
      const c = (r + 1) * radialSegs + nextS;
      const d = (r + 1) * radialSegs + s;
      indices.push(a, c, b);
      indices.push(a, d, c);
    }
  }

  const botCenterIdx = positions.length / 3;
  positions.push(0, 0, 0);
  for (let s = 0; s < radialSegs; s++) {
    const nextS = (s + 1) % radialSegs;
    indices.push(botCenterIdx, s, nextS);
  }

  const topCenterIdx = positions.length / 3;
  positions.push(0, totalStemTopY, 0);
  const topStart = rows * radialSegs;
  for (let s = 0; s < radialSegs; s++) {
    const nextS = (s + 1) % radialSegs;
    indices.push(topCenterIdx, topStart + nextS, topStart + s);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildHalfArchTubeSolid(
  archRadius: number,
  tubeRadius: number,
  centerY: number,
  startDeg: number,
  endDeg: number,
  arcSegs: number,
  tubeSegs: number
): THREE.BufferGeometry {
  const startRad = THREE.MathUtils.degToRad(startDeg);
  const endRad = THREE.MathUtils.degToRad(endDeg);
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSegs; i++) {
    const t = i / arcSegs;
    const u = startRad + t * (endRad - startRad);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);

    for (let j = 0; j < tubeSegs; j++) {
      const v = (j / tubeSegs) * Math.PI * 2;
      const radialOffset = tubeRadius * Math.cos(v);
      const z = tubeRadius * Math.sin(v);
      const px = (archRadius + radialOffset) * cosU;
      const py = centerY + (archRadius + radialOffset) * sinU;
      positions.push(px, py, z);
    }
  }

  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < tubeSegs; j++) {
      const nextJ = (j + 1) % tubeSegs;
      const a = i * tubeSegs + j;
      const b = i * tubeSegs + nextJ;
      const c = (i + 1) * tubeSegs + nextJ;
      const d = (i + 1) * tubeSegs + j;
      indices.push(a, c, b);
      indices.push(a, d, c);
    }
  }

  const cap0Idx = positions.length / 3;
  positions.push(
    archRadius * Math.cos(startRad),
    centerY + archRadius * Math.sin(startRad),
    0
  );
  for (let j = 0; j < tubeSegs; j++) {
    const nextJ = (j + 1) % tubeSegs;
    indices.push(cap0Idx, j, nextJ);
  }

  const cap1Idx = positions.length / 3;
  positions.push(
    archRadius * Math.cos(endRad),
    centerY + archRadius * Math.sin(endRad),
    0
  );
  const lastStart = arcSegs * tubeSegs;
  for (let j = 0; j < tubeSegs; j++) {
    const nextJ = (j + 1) % tubeSegs;
    indices.push(cap1Idx, lastStart + nextJ, lastStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildContinuousAngledSlotCutter(
  archRadius: number,
  centerY: number,
  dInner: number,
  dOuter: number,
  slotWidth: number,
  tiltDeg: number,
  startDeg: number,
  endDeg: number,
  arcSegs = 40
): THREE.BufferGeometry {
  const startRad = THREE.MathUtils.degToRad(startDeg);
  const endRad = THREE.MathUtils.degToRad(endDeg);
  const phi = THREE.MathUtils.degToRad(tiltDeg);
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const halfW = slotWidth / 2;

  const positions: number[] = [];
  const indices: number[] = [];

  // 4 corners per arc station (counter-clockwise around swept cross section)
  const rectCoords: [number, number][] = [
    [dInner, -halfW],
    [dOuter, -halfW],
    [dOuter, halfW],
    [dInner, halfW],
  ];

  for (let i = 0; i <= arcSegs; i++) {
    const t = i / arcSegs;
    const u = startRad + t * (endRad - startRad);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);

    const cx = archRadius * cosU;
    const cy = centerY + archRadius * sinU;

    // dir = cosPhi * rHat + sinPhi * zHat; perp = -sinPhi * rHat + cosPhi * zHat
    for (const [d, p] of rectCoords) {
      const radialPart = d * cosPhi - p * sinPhi;
      const zPart = d * sinPhi + p * cosPhi;
      positions.push(
        cx + radialPart * cosU,
        cy + radialPart * sinU,
        zPart
      );
    }
  }

  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < 4; j++) {
      const nextJ = (j + 1) % 4;
      const a = i * 4 + j;
      const b = i * 4 + nextJ;
      const c = (i + 1) * 4 + nextJ;
      const d = (i + 1) * 4 + j;
      indices.push(a, c, b);
      indices.push(a, d, c);
    }
  }

  // Cap start (i = 0)
  indices.push(0, 1, 2, 0, 2, 3);
  // Cap end (i = arcSegs)
  const e = arcSegs * 4;
  indices.push(e, e + 2, e + 1, e, e + 3, e + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  const crispGeo = geo.toNonIndexed();
  geo.dispose();
  crispGeo.computeVertexNormals();
  return crispGeo;
}

/**
 * Builds a watertight CSG manifold BufferGeometry of the curved pool return
 * fountain diffuser (1½" BSP/MIP male thread at bottom + smooth neck +
 * capped 180° hollow arch + 1 continuous curved spray slot angled forward/upward).
 * Returned geometry is centered vertically around Y = 0 (height = totalHeight).
 */
export function buildPoolReturnFountainGeometry(
  part: PrintablePart
): THREE.BufferGeometry {
  const archSpan = clamp(Number(part.width) || 114, 75, 180);
  const totalHeight = clamp(Number(part.height) || 86, 58, 150);
  const threadOuterDia = clamp(Number(part.depth) || 47.4, 28, 70);
  const wall = clamp(Number(part.wallThickness) || 3.2, 2.0, 5.5);
  const slotWidth = clamp(Number(part.tubeRadius) || 3.4, 1.8, 7.0);
  const slotSpanDeg = clamp(Number(part.slotSpanDeg) || 100, 30, 155);
  const archSweepDeg = clamp(Number(part.archSweepDeg) || 180, 80, 180);
  const threadHeight = clamp(Number(part.arcDeg) || 19, 12, 32);
  const radialSegs = clamp(Math.round(Number(part.sides) || 36), 24, 48);

  const threadOuterR = threadOuterDia / 2;
  const threadMinorR = threadOuterR - clamp(threadOuterR * 0.066, 1.05, 1.65);
  const pitch = 2.309; // 11 TPI — standard 1½" BSP / pool return thread pitch

  // Proportionally size the smooth neck and curved arch tube
  const tubeOuterR = clamp(
    Number(part.radiusBottom) || archSpan * 0.145,
    11,
    Math.min(24, archSpan * 0.22)
  );
  const neckOuterR = clamp(
    Math.min(tubeOuterR + 1.2, threadMinorR * 0.8),
    11,
    22
  );
  const archRadius = Math.max(tubeOuterR + 6, archSpan / 2 - tubeOuterR);

  // Leave clear neck above thread before arch end caps; ensure arch top hits totalHeight
  const archCenterY = Math.max(
    threadHeight + 4,
    totalHeight - archRadius - tubeOuterR
  );

  const cacheKey = [
    'single-slot-v5',
    archSpan.toFixed(1),
    totalHeight.toFixed(1),
    threadOuterDia.toFixed(2),
    wall.toFixed(2),
    slotWidth.toFixed(2),
    slotSpanDeg.toFixed(1),
    archSweepDeg.toFixed(1),
    threadHeight.toFixed(1),
    tubeOuterR.toFixed(2),
    radialSegs,
  ].join('|');

  const cached = GEOMETRY_CACHE.get(cacheKey);
  if (cached) {
    return cached.clone();
  }

  const stemTopY = Math.min(
    totalHeight - wall * 1.6,
    archCenterY + archRadius + tubeOuterR * 0.12
  );
  const innerArchR = Math.max(4, tubeOuterR - wall);
  const innerStemR = Math.max(4, neckOuterR - wall);

  const archStartDeg = 90 - archSweepDeg / 2;
  const archEndDeg = 90 + archSweepDeg / 2;
  const archArcSegs = Math.max(22, Math.round((archSweepDeg / 180) * 38));

  const outerArch = buildHalfArchTubeSolid(
    archRadius,
    tubeOuterR,
    archCenterY,
    archStartDeg,
    archEndDeg,
    archArcSegs,
    22
  );
  const outerStem = buildThreadedStemOuter(
    threadOuterR,
    threadHeight,
    pitch,
    neckOuterR,
    stemTopY,
    radialSegs
  );
  const innerArch = buildHalfArchTubeSolid(
    archRadius,
    innerArchR,
    archCenterY,
    archStartDeg + 4.5,
    archEndDeg - 4.5,
    Math.max(18, archArcSegs - 4),
    18
  );
  const innerStemH = stemTopY + 1.2;
  const innerStem = new THREE.CylinderGeometry(
    innerStemR,
    innerStemR,
    innerStemH,
    28
  );
  innerStem.translate(0, innerStemH / 2 - 1, 0);

  // Single continuous slot on the front-upper face (+Z tilted ~42 deg from outer crest)
  const effectiveSlotSpan = Math.min(slotSpanDeg, Math.max(25, archSweepDeg - 26));
  const slotHalfSpan = effectiveSlotSpan / 2;
  const slotArcSegs = Math.max(20, Math.round((effectiveSlotSpan / 140) * 40));
  const continuousSlot = buildContinuousAngledSlotCutter(
    archRadius,
    archCenterY,
    Math.max(2, tubeOuterR - wall - 3.5),
    tubeOuterR + 4.0,
    slotWidth,
    42,
    90 - slotHalfSpan,
    90 + slotHalfSpan,
    slotArcSegs
  );

  const evaluator = new Evaluator();
  evaluator.attributes = ['position', 'normal'];
  evaluator.useGroups = false;

  const brushesToDispose: THREE.BufferGeometry[] = [
    outerArch,
    outerStem,
    innerArch,
    innerStem,
    continuousSlot,
  ];

  let resBrush = evaluator.evaluate(
    new Brush(outerArch),
    new Brush(outerStem),
    ADDITION
  );
  const steps: THREE.BufferGeometry[] = [innerArch, innerStem, continuousSlot];
  for (const cutter of steps) {
    const prev = resBrush;
    resBrush = evaluator.evaluate(prev, new Brush(cutter), SUBTRACTION);
    prev.geometry.dispose();
  }

  for (const g of brushesToDispose) {
    g.dispose();
  }

  const finalGeo = resBrush.geometry;
  finalGeo.computeBoundingBox();
  if (finalGeo.boundingBox) {
    const minY = finalGeo.boundingBox.min.y;
    const maxY = finalGeo.boundingBox.max.y;
    finalGeo.translate(0, -(minY + maxY) / 2, 0);
  }
  if (!finalGeo.getAttribute('normal')) {
    finalGeo.computeVertexNormals();
  }

  if (GEOMETRY_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = GEOMETRY_CACHE.keys().next().value;
    if (firstKey) {
      GEOMETRY_CACHE.get(firstKey)?.dispose();
      GEOMETRY_CACHE.delete(firstKey);
    }
  }
  GEOMETRY_CACHE.set(cacheKey, finalGeo.clone());

  return finalGeo;
}
