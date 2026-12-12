import {
  DragEvent,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  AlignCenterHorizontal,
  Crosshair,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  MinusCircle,
  Move,
  Pentagon,
  Plus,
  RotateCw,
  Ruler,
  Scaling,
  Scissors,
  Share2,
  Undo2,
  X,
} from 'lucide-react';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import {
  BoundingDimensions,
  ContourNode,
  FilamentMaterial,
  PartShape,
  PrintablePart,
  SlicerRecipe,
} from '../types/studio';
import {
  convertPartToPolygonNodes,
  recomputePolygonBounds,
} from '../utils/customPartBuilder';
import { buildPoolReturnFountainGeometry } from '../utils/poolReturnGeometry';
import {
  GcodeSliceResult,
  sliceGroupToEnder3Gcode,
} from '../utils/gcodeSlicer';

export interface ExternalTransform {
  scalePct: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

export interface BedViewportHandle {
  exportBinaryStl: (filename: string) => void;
  exportEnder3Gcode: (
    filename: string,
    options: {
      recipe: SlicerRecipe;
      material: FilamentMaterial;
      includeBrim?: boolean;
    }
  ) => GcodeSliceResult;
  setCameraPreset: (preset: 'iso' | 'front' | 'top' | 'side') => void;
  loadModelFile: (file: File) => Promise<void>;
  clearUploadedModel: () => void;
}

export interface CustomMeshEntry {
  geometry: THREE.BufferGeometry;
  role: 'primary' | 'secondary' | 'accent';
}

export interface FreehandDims {
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

interface BedViewport3DProps {
  parts: PrintablePart[];
  customMeshes?: CustomMeshEntry[] | null;
  modelTitle: string;
  filamentColor: string;
  externalTransform?: ExternalTransform;
  selectedPartIndices?: number[];
  onSelectPartIndices?: (indices: number[]) => void;
  onFreehandResize?: (dims: FreehandDims) => void;
  onBatchPartsTransform?: (
    updates: Array<{ index: number; patch: Partial<PrintablePart> }>
  ) => void;
  onSplitParts?: (indices: number[]) => void;
  onSeparateParts?: (indices: number[]) => void;
  onCenterParts?: (indices: number[], mode: 'concentric' | 'bed') => void;
  onAddShape?: (shape: PartShape) => void;
  canUndo?: boolean;
  onUndo?: () => void;
  onBoundsChange: (bounds: BoundingDimensions) => void;
  onUploadedStatus?: (name: string | null, error?: string | null) => void;
}

type ViewportEditMode = 'resize' | 'subpart' | 'view';
type SubGizmoMode = 'translate' | 'scale' | 'rotate' | 'nodes';
type HandleAxis = 'x+' | 'x-' | 'z+' | 'z-' | 'y+' | 'xz';

interface ActivePartReadout {
  count: number;
  name: string;
  width: number;
  depth: number;
  height: number;
  x: number;
  y: number;
  z: number;
}

const BED_SIZE = 220;
const MAX_Z_HEIGHT = 250;

const _projVec = new THREE.Vector3();

function roundStep(val: number, step: number): number {
  return Math.round(val / step) * step;
}

function clampMm(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function createBedPlateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, size, size);

    const step10 = size / 22;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 22; i++) {
      const p = i * step10;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
    ctx.lineWidth = 1.8;
    for (let i = 0; i <= 22; i += 5) {
      const p = i * step10;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);

    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText('ENDER 3 PRO  ·  220 x 220 MM', 34, size - 32);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createHollowPrismGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  wallThickness: number,
  sides: number
): THREE.BufferGeometry {
  const segs = Math.max(5, Math.min(48, Math.round(sides || 24)));
  const rTop = Math.max(4, radiusTop || 20);
  const rBot = Math.max(4, radiusBottom || rTop);
  const wall = Math.min(
    Math.max(1.6, wallThickness || 3),
    Math.min(rTop, rBot) * 0.45
  );
  const h = Math.max(2, height || 20);

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0, -h / 2),
    new THREE.Vector2(rBot, -h / 2),
    new THREE.Vector2(rTop, h / 2),
    new THREE.Vector2(Math.max(1, rTop - wall), h / 2),
    new THREE.Vector2(Math.max(1, rBot - wall), -h / 2 + wall),
    new THREE.Vector2(0, -h / 2 + wall),
  ];

  const geo = new THREE.LatheGeometry(profile, segs);
  geo.computeVertexNormals();
  return geo;
}

function createCClipGeometry(
  outerR: number,
  innerR: number,
  height: number,
  arcDeg: number,
  sides: number
): THREE.BufferGeometry {
  const safeOuter = Math.max(8, outerR || 20);
  const safeInner = Math.max(
    4,
    Math.min(safeOuter - 2, innerR || safeOuter - 5)
  );
  const safeH = Math.max(4, height || 30);
  const clampedArc = Math.max(180, Math.min(340, arcDeg || 275));
  const gapHalf = ((360 - clampedArc) / 2) * (Math.PI / 180);

  const shape = new THREE.Shape();
  shape.moveTo(
    safeOuter * Math.cos(gapHalf),
    safeOuter * Math.sin(gapHalf)
  );
  shape.absarc(0, 0, safeOuter, gapHalf, Math.PI * 2 - gapHalf, false);
  shape.lineTo(
    safeInner * Math.cos(-gapHalf),
    safeInner * Math.sin(-gapHalf)
  );
  shape.absarc(0, 0, safeInner, Math.PI * 2 - gapHalf, gapHalf, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: safeH,
    bevelEnabled: false,
    curveSegments: Math.max(24, sides || 36),
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -safeH / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function createTubeGeometry(
  outerR: number,
  innerR: number,
  height: number,
  sides: number
): THREE.BufferGeometry {
  const safeOuter = Math.max(3, Math.min(105, outerR || 20));
  const safeInner = Math.max(
    1,
    Math.min(safeOuter - 1.2, innerR || safeOuter - 4)
  );
  const safeH = Math.max(1, Math.min(230, height || 20));

  const shape = new THREE.Shape();
  shape.absarc(0, 0, safeOuter, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, safeInner, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: safeH,
    bevelEnabled: false,
    curveSegments: Math.max(24, sides || 36),
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -safeH / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function createDeckPlateGeometry(
  plateW: number,
  plateLen: number,
  plateH: number,
  cutoutR: number
): THREE.BufferGeometry {
  const w = Math.max(40, Math.min(200, plateW || 80));
  const len = Math.max(40, Math.min(180, plateLen || 95));
  const h = Math.max(3, Math.min(15, plateH || 5.5));
  const r = Math.max(8, Math.min(w * 0.42, cutoutR || 18));
  const cornerR = Math.min(8, w * 0.12);

  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(-r, 0);
  shape.absarc(0, 0, r, Math.PI, 0, true);
  shape.lineTo(w / 2, 0);
  shape.lineTo(w / 2, len - cornerR);
  shape.quadraticCurveTo(w / 2, len, w / 2 - cornerR, len);
  shape.lineTo(-w / 2 + cornerR, len);
  shape.quadraticCurveTo(-w / 2, len, -w / 2, len - cornerR);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: false,
    curveSegments: 32,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -h / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function buildPartGeometry(part: PrintablePart): THREE.BufferGeometry {
  const safeW = Math.max(1, Math.min(210, Number(part.width) || 20));
  const safeH = Math.max(0.4, Math.min(230, Number(part.height) || 20));
  const safeD = Math.max(1, Math.min(210, Number(part.depth) || 20));
  const safeSides = Math.max(3, Math.min(48, Math.round(part.sides || 24)));

  switch (part.shape) {
    case 'deck_plate':
      return createDeckPlateGeometry(
        safeW,
        safeD,
        safeH,
        Number(part.radiusBottom) || 18
      );
    case 'c_clip':
      return createCClipGeometry(
        Number(part.radiusTop) || safeW / 2,
        Number(part.radiusBottom) || safeW / 2 - 5,
        safeH,
        Number(part.arcDeg) || 275,
        safeSides
      );
    case 'cylinder': {
      const rTop = Math.max(
        1,
        Math.min(105, Number(part.radiusTop) || safeW / 2)
      );
      const rBot = Math.max(
        1,
        Math.min(105, Number(part.radiusBottom) || rTop)
      );
      return new THREE.CylinderGeometry(
        rTop,
        rBot,
        safeH,
        Math.max(12, safeSides)
      );
    }
    case 'cone': {
      const rBot = Math.max(
        1,
        Math.min(105, Number(part.radiusBottom) || safeW / 2)
      );
      return new THREE.ConeGeometry(rBot, safeH, Math.max(12, safeSides));
    }
    case 'torus': {
      const rMajor = Math.max(
        2,
        Math.min(95, Number(part.radiusTop) || safeW / 2)
      );
      const rTube = Math.max(0.8, Math.min(25, Number(part.tubeRadius) || 3));
      return new THREE.TorusGeometry(
        rMajor,
        rTube,
        16,
        Math.max(18, safeSides)
      );
    }
    case 'tube':
      return createTubeGeometry(
        Number(part.radiusTop) || safeW / 2,
        Number(part.radiusBottom) ||
          Math.max(1, safeW / 2 - (part.wallThickness || 3)),
        safeH,
        safeSides
      );
    case 'hollow_cylinder':
      return createHollowPrismGeometry(
        part.radiusTop || safeW / 2,
        part.radiusBottom || safeW / 2,
        safeH,
        part.wallThickness || 3,
        safeSides
      );
    case 'prism': {
      const rTop = Math.max(
        1,
        Math.min(105, Number(part.radiusTop) || safeW / 2)
      );
      const rBot = Math.max(
        1,
        Math.min(105, Number(part.radiusBottom) || rTop)
      );
      return new THREE.CylinderGeometry(
        rTop,
        rBot,
        safeH,
        Math.min(12, safeSides)
      );
    }
    case 'polygon': {
      const rawNodes =
        part.nodes && part.nodes.length >= 3
          ? part.nodes
          : [
              { x: -safeW / 2, z: -safeD / 2 },
              { x: safeW / 2, z: -safeD / 2 },
              { x: safeW / 2, z: safeD / 2 },
              { x: -safeW / 2, z: safeD / 2 },
            ];
      const shape = new THREE.Shape();
      shape.moveTo(rawNodes[0].x, -rawNodes[0].z);
      for (let i = 0; i < rawNodes.length; i++) {
        const cur = rawNodes[i];
        const next = rawNodes[(i + 1) % rawNodes.length];
        if (cur.cx !== undefined && cur.cz !== undefined) {
          shape.quadraticCurveTo(cur.cx, -cur.cz, next.x, -next.z);
        } else {
          shape.lineTo(next.x, -next.z);
        }
      }
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: safeH,
        bevelEnabled: false,
        curveSegments: 28,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -safeH / 2, 0);
      geo.computeVertexNormals();
      return geo;
    }
    case 'pool_return_fountain':
      return buildPoolReturnFountainGeometry(part);
    case 'box':
    default:
      return new THREE.BoxGeometry(safeW, safeH, safeD);
  }
}

export const BedViewport3D = forwardRef<BedViewportHandle, BedViewport3DProps>(
  function BedViewport3D(
    {
      parts,
      customMeshes,
      modelTitle,
      filamentColor,
      externalTransform,
      selectedPartIndices,
      onSelectPartIndices,
      onFreehandResize,
      onBatchPartsTransform,
      onSplitParts,
      onSeparateParts,
      onCenterParts,
      onAddShape,
      canUndo = false,
      onUndo,
      onBoundsChange,
      onUploadedStatus,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const labelXRef = useRef<HTMLDivElement | null>(null);
    const labelZRef = useRef<HTMLDivElement | null>(null);
    const labelYRef = useRef<HTMLDivElement | null>(null);
    const hudDimsRef = useRef<HTMLSpanElement | null>(null);

    const [contextLost, setContextLost] = useState(false);
    const [isDraggingFile, setIsDraggingFile] = useState(false);
    const [showDimensions, setShowDimensions] = useState(true);
    const [editMode, setEditMode] = useState<ViewportEditMode>(() =>
      onFreehandResize ? 'resize' : 'view'
    );
    const [subGizmoMode, setSubGizmoMode] = useState<SubGizmoMode>('translate');
    const [internalSelectedIndices, setInternalSelectedIndices] = useState<
      number[]
    >([]);
    const [dragReadout, setDragReadout] = useState<string | null>(null);
    const [activePartReadout, setActivePartReadout] =
      useState<ActivePartReadout | null>(null);
    const [isMaximized, setIsMaximized] = useState(false);

    useEffect(() => {
      if (!isMaximized) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsMaximized(false);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [isMaximized]);

    const effectiveSelectedIndices =
      selectedPartIndices !== undefined
        ? selectedPartIndices
        : internalSelectedIndices;

    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const transformControlsRef = useRef<TransformControls | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const modelGroupRef = useRef<THREE.Group | null>(null);
    const guidesGroupRef = useRef<THREE.Group | null>(null);
    const rulerLineRef = useRef<THREE.LineSegments | null>(null);
    const stemLineRef = useRef<THREE.LineSegments | null>(null);
    const handlesGroupRef = useRef<THREE.Group | null>(null);
    const handleMeshesRef = useRef<THREE.Mesh[]>([]);
    const selectionBoxesGroupRef = useRef<THREE.Group | null>(null);
    const nodeHandlesGroupRef = useRef<THREE.Group | null>(null);
    const multiPivotRef = useRef<THREE.Object3D | null>(null);

    const uploadedGeometriesRef = useRef<THREE.BufferGeometry[] | null>(null);
    const requestRenderRef = useRef<() => void>(() => {});

    // Mutable refs accessed inside Three.js event listeners without rebuilding WebGL
    const partsRef = useRef(parts);
    partsRef.current = parts;
    const customMeshesRef = useRef(customMeshes);
    customMeshesRef.current = customMeshes;
    const filamentColorRef = useRef(filamentColor);
    filamentColorRef.current = filamentColor;

    const editModeRef = useRef<ViewportEditMode>(editMode);
    editModeRef.current = editMode;
    const subGizmoModeRef = useRef<SubGizmoMode>(subGizmoMode);
    subGizmoModeRef.current = subGizmoMode;
    const showDimensionsRef = useRef(showDimensions);
    showDimensionsRef.current = showDimensions;
    const selectedIndicesRef = useRef<number[]>(effectiveSelectedIndices);
    selectedIndicesRef.current = effectiveSelectedIndices;

    const onBoundsChangeRef = useRef(onBoundsChange);
    onBoundsChangeRef.current = onBoundsChange;
    const onFreehandResizeRef = useRef(onFreehandResize);
    onFreehandResizeRef.current = onFreehandResize;
    const onBatchPartsTransformRef = useRef(onBatchPartsTransform);
    onBatchPartsTransformRef.current = onBatchPartsTransform;
    const onSelectPartIndicesRef = useRef(onSelectPartIndices);
    onSelectPartIndicesRef.current = onSelectPartIndices;

    const externalTransformRef = useRef<ExternalTransform>(
      externalTransform ?? { scalePct: 100, rotX: 0, rotY: 0, rotZ: 0 }
    );
    externalTransformRef.current = externalTransform ?? {
      scalePct: 100,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
    };

    // Cached unscaled bounds of modelGroup for zero-jitter 60fps handle dragging
    const baseModelMetricsRef = useRef({
      sizeX: 60,
      sizeY: 20,
      sizeZ: 60,
      origCenterX: 0,
      origMinY: 0,
      origCenterZ: 0,
    });
    const currentDisplayBoxRef = useRef(
      new THREE.Box3(
        new THREE.Vector3(-30, 0, -30),
        new THREE.Vector3(30, 20, 30)
      )
    );
    const activeDragAxisRef = useRef<HandleAxis | null>(null);
    const lastEmittedBoundsRef = useRef<BoundingDimensions | null>(null);

    const emitBoundsIfChanged = (next: BoundingDimensions) => {
      const prev = lastEmittedBoundsRef.current;
      if (
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.z === next.z &&
        prev.fitsEnder3 === next.fitsEnder3
      ) {
        return;
      }
      lastEmittedBoundsRef.current = next;
      onBoundsChangeRef.current(next);
    };

    const updateGuidesForBox = (box: THREE.Box3) => {
      currentDisplayBoxRef.current.copy(box);

      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      if (hudDimsRef.current) {
        hudDimsRef.current.textContent = `${size.x.toFixed(1)} × ${size.z.toFixed(1)} × ${size.y.toFixed(1)} mm`;
      }

      const rulerLine = rulerLineRef.current;
      const stemLine = stemLineRef.current;
      const handlesGroup = handlesGroupRef.current;

      const offset = 10;
      const tick = 2.6;
      const xStart = box.min.x;
      const xEnd = box.max.x;
      const zStart = box.min.z;
      const zEnd = box.max.z;
      const yTop = Math.max(1, box.max.y);

      const xLineZ = zEnd + offset;
      const zLineX = xEnd + offset;

      if (rulerLine) {
        rulerLine.visible = showDimensionsRef.current && !box.isEmpty();
        if (rulerLine.visible) {
          const positions = new Float32Array([
            // X width ruler
            xStart, 0.5, xLineZ, xEnd, 0.5, xLineZ,
            xStart, 0.5, xLineZ - tick, xStart, 0.5, xLineZ + tick,
            xEnd, 0.5, xLineZ - tick, xEnd, 0.5, xLineZ + tick,
            // Z depth ruler
            zLineX, 0.5, zStart, zLineX, 0.5, zEnd,
            zLineX - tick, 0.5, zStart, zLineX + tick, 0.5, zStart,
            zLineX - tick, 0.5, zEnd, zLineX + tick, 0.5, zEnd,
            // Y height ruler
            zLineX, 0, xLineZ, zLineX, yTop, xLineZ,
            zLineX - tick, 0, xLineZ, zLineX + tick, 0, xLineZ,
            zLineX - tick, yTop, xLineZ, zLineX + tick, yTop, xLineZ,
          ]);
          rulerLine.geometry.dispose();
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
          rulerLine.geometry = geo;
        }
      }

      const canResize =
        Boolean(onFreehandResizeRef.current) &&
        editModeRef.current === 'resize' &&
        !box.isEmpty();

      if (handlesGroup) {
        handlesGroup.visible = canResize;
      }
      if (stemLine) {
        stemLine.visible = canResize;
      }

      if (canResize && handlesGroup && stemLine) {
        const handleY = Math.max(4, Math.min(16, yTop * 0.48));
        const gap = 7.5;
        const posMap: Record<HandleAxis, [number, number, number]> = {
          'x+': [xEnd + gap, handleY, center.z],
          'x-': [xStart - gap, handleY, center.z],
          'z+': [center.x, handleY, zEnd + gap],
          'z-': [center.x, handleY, zStart - gap],
          'y+': [center.x, yTop + 8.5, center.z],
          xz: [xEnd + 6.5, 3.5, zEnd + 6.5],
        };

        for (const hMesh of handleMeshesRef.current) {
          const axis = hMesh.userData.axis as HandleAxis;
          const p = posMap[axis];
          if (p) hMesh.position.set(p[0], p[1], p[2]);
        }

        const stemPositions = new Float32Array([
          xEnd, handleY, center.z, posMap['x+'][0], posMap['x+'][1], posMap['x+'][2],
          xStart, handleY, center.z, posMap['x-'][0], posMap['x-'][1], posMap['x-'][2],
          center.x, handleY, zEnd, posMap['z+'][0], posMap['z+'][1], posMap['z+'][2],
          center.x, handleY, zStart, posMap['z-'][0], posMap['z-'][1], posMap['z-'][2],
          center.x, yTop, center.z, posMap['y+'][0], posMap['y+'][1], posMap['y+'][2],
          xEnd, 3.5, zEnd, posMap.xz[0], posMap.xz[1], posMap.xz[2],
        ]);
        stemLine.geometry.dispose();
        const stemGeo = new THREE.BufferGeometry();
        stemGeo.setAttribute(
          'position',
          new THREE.BufferAttribute(stemPositions, 3)
        );
        stemLine.geometry = stemGeo;
      }
    };

    const projectLabelPositions = () => {
      const camera = cameraRef.current;
      const container = mountRef.current;
      if (!camera || !container) return;

      const show =
        showDimensionsRef.current && !currentDisplayBoxRef.current.isEmpty();
      const labels = [
        { el: labelXRef.current, axis: 'x' as const },
        { el: labelZRef.current, axis: 'z' as const },
        { el: labelYRef.current, axis: 'y' as const },
      ];

      if (!show) {
        labels.forEach(({ el }) => {
          if (el) el.style.opacity = '0';
        });
        return;
      }

      const box = currentDisplayBoxRef.current;
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const w = container.clientWidth;
      const h = container.clientHeight;
      const offset = 10;

      const worldPts: Record<'x' | 'z' | 'y', { pt: THREE.Vector3; text: string }> = {
        x: {
          pt: new THREE.Vector3(center.x, 1.5, box.max.z + offset + 3),
          text: `↔ ${size.x.toFixed(1)} mm`,
        },
        z: {
          pt: new THREE.Vector3(box.max.x + offset + 3, 1.5, center.z),
          text: `↕ ${size.z.toFixed(1)} mm`,
        },
        y: {
          pt: new THREE.Vector3(
            box.max.x + offset + 3,
            box.max.y * 0.55,
            box.max.z + offset + 3
          ),
          text: `Alto ${size.y.toFixed(1)} mm`,
        },
      };

      for (const { el, axis } of labels) {
        if (!el) continue;
        const info = worldPts[axis];
        _projVec.copy(info.pt).project(camera);
        if (_projVec.z > 1 || _projVec.z < -1) {
          el.style.opacity = '0';
          continue;
        }
        const sx = ((_projVec.x + 1) / 2) * w;
        const sy = ((-_projVec.y + 1) / 2) * h;
        const clampedX = Math.max(44, Math.min(w - 44, sx));
        const clampedY = Math.max(46, Math.min(h - 20, sy));
        const dragAx = activeDragAxisRef.current;
        const isHot =
          (axis === 'x' && (dragAx === 'x+' || dragAx === 'x-' || dragAx === 'xz')) ||
          (axis === 'z' && (dragAx === 'z+' || dragAx === 'z-' || dragAx === 'xz')) ||
          (axis === 'y' && dragAx === 'y+');
        el.textContent = info.text;
        el.style.backgroundColor = isHot ? '#ea580c' : 'rgba(15, 23, 42, 0.9)';
        el.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0) translate(-50%, -50%)`;
        el.style.opacity = '1';
      }
    };

    const clearSelectionHelpers = () => {
      const boxesGroup = selectionBoxesGroupRef.current;
      if (!boxesGroup) return;
      while (boxesGroup.children.length > 0) {
        const helper = boxesGroup.children[0];
        boxesGroup.remove(helper);
        if (helper instanceof THREE.BoxHelper) {
          helper.dispose();
        }
      }
    };

    const clearNodeHandles = () => {
      const nodeGroup = nodeHandlesGroupRef.current;
      if (!nodeGroup) return;
      while (nodeGroup.children.length > 0) {
        const child = nodeGroup.children[0];
        nodeGroup.remove(child);
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      }
    };

    const computeSolidGroupBox = (group: THREE.Group): THREE.Box3 => {
      const box = new THREE.Box3();
      let hasSolid = false;
      group.children.forEach((child) => {
        if (child instanceof THREE.Mesh && !child.userData.isCutterPreview) {
          box.expandByObject(child);
          hasSolid = true;
        }
      });
      if (!hasSolid) {
        box.setFromObject(group);
      }
      return box;
    };

    const computePartPatch = (
      srcPart: PrintablePart,
      mesh: THREE.Mesh
    ): Partial<PrintablePart> => {
      const sx = mesh.scale.x;
      const sy = mesh.scale.y;
      const sz = mesh.scale.z;
      const isRadial =
        srcPart.shape === 'cylinder' ||
        srcPart.shape === 'tube' ||
        srcPart.shape === 'c_clip' ||
        srcPart.shape === 'cone' ||
        srcPart.shape === 'prism' ||
        srcPart.shape === 'hollow_cylinder';

      const patch: Partial<PrintablePart> = {
        x: Math.round(mesh.position.x * 2) / 2,
        y: Math.max(0.5, Math.round(mesh.position.y * 2) / 2),
        z: Math.round(mesh.position.z * 2) / 2,
        rotX: Math.round(THREE.MathUtils.radToDeg(mesh.rotation.x)),
        rotY: Math.round(THREE.MathUtils.radToDeg(mesh.rotation.y)),
        rotZ: Math.round(THREE.MathUtils.radToDeg(mesh.rotation.z)),
      };

      if (
        Math.abs(sx - 1) > 0.005 ||
        Math.abs(sy - 1) > 0.005 ||
        Math.abs(sz - 1) > 0.005
      ) {
        const nextHeight = clampMm(roundStep(srcPart.height * sy, 0.5), 1, 220);
        patch.height = nextHeight;
        if (
          Math.abs(sy - 1) > 0.005 &&
          Math.abs(mesh.position.y - srcPart.y) < 0.05
        ) {
          const origBottom = srcPart.y - srcPart.height / 2;
          patch.y = Math.max(
            nextHeight / 2,
            Math.round((origBottom + nextHeight / 2) * 10) / 10
          );
        }
        if (
          srcPart.shape === 'polygon' &&
          srcPart.nodes &&
          srcPart.nodes.length >= 3
        ) {
          const scaledNodes = srcPart.nodes.map((n) => ({
            x: Math.round(n.x * sx * 10) / 10,
            z: Math.round(n.z * sz * 10) / 10,
            ...(n.cx !== undefined && n.cz !== undefined
              ? {
                  cx: Math.round(n.cx * sx * 10) / 10,
                  cz: Math.round(n.cz * sz * 10) / 10,
                }
              : {}),
          }));
          const polyBounds = recomputePolygonBounds(scaledNodes);
          patch.nodes = scaledNodes;
          patch.width = polyBounds.width;
          patch.depth = polyBounds.depth;
        } else if (isRadial) {
          const avgR = (sx + sz) / 2;
          const nextRTop = clampMm(
            roundStep((srcPart.radiusTop || srcPart.width / 2) * avgR, 0.5),
            2,
            105
          );
          const nextRBot = clampMm(
            roundStep((srcPart.radiusBottom || nextRTop) * avgR, 0.5),
            1,
            100
          );
          patch.radiusTop = nextRTop;
          patch.radiusBottom = nextRBot;
          patch.width = Math.round(nextRTop * 2 * 10) / 10;
          patch.depth = Math.round(nextRTop * 2 * 10) / 10;
        } else {
          patch.width = clampMm(roundStep(srcPart.width * sx, 0.5), 1, 210);
          patch.depth = clampMm(roundStep(srcPart.depth * sz, 0.5), 1, 210);
        }
      }
      return patch;
    };

    const syncTransformAttachment = () => {
      const tc = transformControlsRef.current;
      const group = modelGroupRef.current;
      const boxesGroup = selectionBoxesGroupRef.current;
      const nodeGroup = nodeHandlesGroupRef.current;
      const multiPivot = multiPivotRef.current;
      if (!tc || !group) return;

      clearSelectionHelpers();
      clearNodeHandles();

      // Update cutter preview visibility + reset emissive tint across all part meshes
      group.children.forEach((child, idx) => {
        if (child instanceof THREE.Mesh) {
          const isCutter = Boolean(child.userData.isCutterPreview);
          if (isCutter) {
            child.visible =
              editModeRef.current === 'subpart' ||
              selectedIndicesRef.current.includes(idx);
          }
          if (child.material instanceof THREE.MeshStandardMaterial) {
            child.material.emissive.set(isCutter ? '#dc2626' : '#000000');
            child.material.emissiveIntensity = isCutter ? 0.15 : 0;
          }
        }
      });

      const canSubpart =
        editModeRef.current === 'subpart' &&
        Boolean(onBatchPartsTransformRef.current) &&
        !uploadedGeometriesRef.current &&
        !(customMeshesRef.current && customMeshesRef.current.length > 0);

      const validIndices = Array.from(
        new Set(
          selectedIndicesRef.current.filter(
            (i) => i >= 0 && i < group.children.length
          )
        )
      );

      if (!canSubpart || validIndices.length === 0) {
        tc.detach();
        setActivePartReadout(null);
        requestRenderRef.current();
        return;
      }

      const selectedMeshes: THREE.Mesh[] = [];
      for (const idx of validIndices) {
        const m = group.children[idx];
        if (m instanceof THREE.Mesh) {
          const isCutter = Boolean(m.userData.isCutterPreview);
          selectedMeshes.push(m);
          if (m.material instanceof THREE.MeshStandardMaterial) {
            m.material.emissive.set(isCutter ? '#ef4444' : '#ea580c');
            m.material.emissiveIntensity = isCutter ? 0.35 : 0.22;
          }
          if (boxesGroup) {
            const boxHelper = new THREE.BoxHelper(
              m,
              isCutter ? '#ef4444' : '#ea580c'
            );
            boxesGroup.add(boxHelper);
          }
        }
      }

      if (selectedMeshes.length === 0) {
        tc.detach();
        setActivePartReadout(null);
        requestRenderRef.current();
        return;
      }

      if (selectedMeshes.length === 1) {
        const targetMesh = selectedMeshes[0];
        const idx = validIndices[0];
        const part = partsRef.current[idx];

        if (
          subGizmoModeRef.current === 'nodes' &&
          part?.shape === 'polygon' &&
          part.nodes &&
          part.nodes.length >= 3 &&
          nodeGroup
        ) {
          tc.detach();
          group.updateMatrixWorld(true);
          targetMesh.updateMatrixWorld(true);
          const topLocalY = Math.max(2, Number(part.height) || 10) / 2 + 1.5;

          part.nodes.forEach((node, nIdx) => {
            const worldPos = targetMesh.localToWorld(
              new THREE.Vector3(node.x, topLocalY, node.z)
            );
            const vMesh = new THREE.Mesh(
              new THREE.SphereGeometry(2.4, 16, 16),
              new THREE.MeshStandardMaterial({
                color: '#ea580c',
                emissive: '#ea580c',
                emissiveIntensity: 0.25,
                roughness: 0.3,
              })
            );
            vMesh.position.copy(worldPos);
            vMesh.userData = {
              nodeType: 'vertex',
              nodeIndex: nIdx,
              partIndex: idx,
              targetMesh,
              topLocalY,
            };
            nodeGroup.add(vMesh);

            const nextNode = part.nodes![(nIdx + 1) % part.nodes!.length];
            const hasCurve = node.cx !== undefined && node.cz !== undefined;
            const mx = hasCurve
              ? 0.25 * node.x + 0.5 * node.cx! + 0.25 * nextNode.x
              : (node.x + nextNode.x) / 2;
            const mz = hasCurve
              ? 0.25 * node.z + 0.5 * node.cz! + 0.25 * nextNode.z
              : (node.z + nextNode.z) / 2;
            const midWorld = targetMesh.localToWorld(
              new THREE.Vector3(mx, topLocalY, mz)
            );
            const mMesh = new THREE.Mesh(
              new THREE.SphereGeometry(1.55, 14, 14),
              new THREE.MeshStandardMaterial({
                color: '#2563eb',
                emissive: '#2563eb',
                emissiveIntensity: 0.25,
                roughness: 0.3,
              })
            );
            mMesh.position.copy(midWorld);
            mMesh.userData = {
              nodeType: 'midpoint',
              insertAfterIndex: nIdx,
              partIndex: idx,
            };
            nodeGroup.add(mMesh);

            if (hasCurve) {
              const ctrlWorld = targetMesh.localToWorld(
                new THREE.Vector3(node.cx!, topLocalY, node.cz!)
              );
              const cMesh = new THREE.Mesh(
                new THREE.SphereGeometry(2.1, 14, 14),
                new THREE.MeshStandardMaterial({
                  color: '#7c3aed',
                  emissive: '#7c3aed',
                  emissiveIntensity: 0.3,
                  roughness: 0.3,
                })
              );
              cMesh.position.copy(ctrlWorld);
              cMesh.userData = {
                nodeType: 'curve',
                nodeIndex: nIdx,
                partIndex: idx,
                targetMesh,
                topLocalY,
              };
              nodeGroup.add(cMesh);
            }
          });
        } else {
          tc.attach(targetMesh);
        }

        if (part) {
          const localBox = new THREE.Box3().setFromObject(targetMesh);
          const s = new THREE.Vector3();
          localBox.getSize(s);
          setActivePartReadout({
            count: 1,
            name: part.operation === 'subtract' ? `${part.name} (Resta)` : part.name,
            width: Math.round(s.x * 10) / 10,
            depth: Math.round(s.z * 10) / 10,
            height: Math.round(s.y * 10) / 10,
            x: Math.round(targetMesh.position.x * 10) / 10,
            y: Math.round(targetMesh.position.y * 10) / 10,
            z: Math.round(targetMesh.position.z * 10) / 10,
          });
        }
        requestRenderRef.current();
        return;
      }

      // Multi-part selection: attach TransformControls to multiPivot at combined world centroid
      if (multiPivot) {
        group.updateMatrixWorld(true);
        const avgWorld = new THREE.Vector3();
        const combinedBox = new THREE.Box3();
        const tmpWorld = new THREE.Vector3();

        selectedMeshes.forEach((m) => {
          m.getWorldPosition(tmpWorld);
          avgWorld.add(tmpWorld);
          combinedBox.expandByObject(m);
        });
        avgWorld.divideScalar(selectedMeshes.length);

        multiPivot.position.copy(avgWorld);
        multiPivot.rotation.set(0, 0, 0);
        multiPivot.scale.set(1, 1, 1);
        multiPivot.updateMatrixWorld(true);
        tc.attach(multiPivot);

        const s = new THREE.Vector3();
        const c = new THREE.Vector3();
        combinedBox.getSize(s);
        combinedBox.getCenter(c);
        setActivePartReadout({
          count: selectedMeshes.length,
          name: `${selectedMeshes.length} partes seleccionadas`,
          width: Math.round(s.x * 10) / 10,
          depth: Math.round(s.z * 10) / 10,
          height: Math.round(s.y * 10) / 10,
          x: Math.round((c.x - group.position.x) * 10) / 10,
          y: Math.round((c.y - group.position.y) * 10) / 10,
          z: Math.round((c.z - group.position.z) * 10) / 10,
        });
      }
      requestRenderRef.current();
    };

    const rebuildActiveModel = (
      nextParts: PrintablePart[],
      nextCustomMeshes: CustomMeshEntry[] | null | undefined,
      colorHex: string,
      uploadedGeos: THREE.BufferGeometry[] | null
    ) => {
      const group = modelGroupRef.current;
      if (!group) return;

      transformControlsRef.current?.detach();
      clearSelectionHelpers();

      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      }

      group.scale.set(1, 1, 1);

      const baseColor = new THREE.Color(colorHex);
      const secondaryColor = baseColor.clone().offsetHSL(0, -0.08, -0.1);
      const accentColor = new THREE.Color('#0f172a');

      if (uploadedGeos && uploadedGeos.length > 0) {
        const tf = externalTransformRef.current;
        const scale = Math.max(0.1, (tf.scalePct || 100) / 100);
        const rx = THREE.MathUtils.degToRad(tf.rotX || 0);
        const ry = THREE.MathUtils.degToRad(tf.rotY || 0);
        const rz = THREE.MathUtils.degToRad(tf.rotZ || 0);

        for (const sourceGeo of uploadedGeos) {
          const geo = sourceGeo.clone();
          geo.computeVertexNormals();
          geo.rotateX(rx);
          geo.rotateY(ry);
          geo.rotateZ(rz);
          geo.scale(scale, scale, scale);
          const mat = new THREE.MeshStandardMaterial({
            color: baseColor,
            roughness: 0.38,
            metalness: 0.08,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      } else if (nextCustomMeshes && nextCustomMeshes.length > 0) {
        for (const item of nextCustomMeshes) {
          const geo = item.geometry.clone();
          const color =
            item.role === 'accent'
              ? accentColor
              : item.role === 'secondary'
                ? secondaryColor
                : baseColor;
          const mat = new THREE.MeshStandardMaterial({
            color,
            roughness: item.role === 'accent' ? 0.55 : 0.34,
            metalness: item.role === 'accent' ? 0.14 : 0.06,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      } else {
        const cutterParts = nextParts.filter((p) => p.operation === 'subtract');
        const evaluator = new Evaluator();
        evaluator.attributes = ['position', 'normal'];
        evaluator.useGroups = false;

        const cutterEntries = cutterParts.map((cp) => {
          const cGeo = buildPartGeometry(cp);
          // Slight Y overshoot prevents coplanar artifacts on flush through-cuts
          cGeo.scale(1, 1.002, 1);
          const brush = new Brush(cGeo);
          brush.position.set(
            Number(cp.x) || 0,
            Number(cp.y) || 0,
            Number(cp.z) || 0
          );
          brush.rotation.set(
            THREE.MathUtils.degToRad(Number(cp.rotX) || 0),
            THREE.MathUtils.degToRad(Number(cp.rotY) || 0),
            THREE.MathUtils.degToRad(Number(cp.rotZ) || 0)
          );
          brush.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(brush);
          return { brush, box, geo: cGeo };
        });

        nextParts.forEach((p, idx) => {
          const isCutter = p.operation === 'subtract';
          if (isCutter) {
            const geo = buildPartGeometry(p);
            const mat = new THREE.MeshStandardMaterial({
              color: '#ef4444',
              emissive: '#dc2626',
              emissiveIntensity: 0.15,
              roughness: 0.45,
              metalness: 0.05,
              transparent: true,
              opacity: 0.28,
              depthWrite: false,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(
              Number(p.x) || 0,
              Number(p.y) || 0,
              Number(p.z) || 0
            );
            mesh.rotation.set(
              THREE.MathUtils.degToRad(Number(p.rotX) || 0),
              THREE.MathUtils.degToRad(Number(p.rotY) || 0),
              THREE.MathUtils.degToRad(Number(p.rotZ) || 0)
            );
            mesh.userData.partIndex = idx;
            mesh.userData.sourcePart = p;
            mesh.userData.isCutterPreview = true;
            mesh.visible =
              editModeRef.current === 'subpart' ||
              selectedIndicesRef.current.includes(idx);
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            group.add(mesh);
            return;
          }

          let geo = buildPartGeometry(p);
          if (cutterEntries.length > 0) {
            const solidBrush = new Brush(geo);
            solidBrush.position.set(
              Number(p.x) || 0,
              Number(p.y) || 0,
              Number(p.z) || 0
            );
            solidBrush.rotation.set(
              THREE.MathUtils.degToRad(Number(p.rotX) || 0),
              THREE.MathUtils.degToRad(Number(p.rotY) || 0),
              THREE.MathUtils.degToRad(Number(p.rotZ) || 0)
            );
            solidBrush.updateMatrixWorld(true);
            const solidBox = new THREE.Box3().setFromObject(solidBrush);
            const solidInvMatrix = solidBrush.matrixWorld.clone().invert();

            let currentBrush: Brush = solidBrush;
            let didSubtract = false;
            for (const cutter of cutterEntries) {
              if (!solidBox.intersectsBox(cutter.box)) continue;
              try {
                const nextBrush = evaluator.evaluate(
                  currentBrush,
                  cutter.brush,
                  SUBTRACTION
                );
                if (currentBrush !== solidBrush) {
                  currentBrush.geometry.dispose();
                }
                currentBrush = nextBrush;
                currentBrush.updateMatrixWorld(true);
                didSubtract = true;
              } catch {
                // Keep previous geometry if CSG fails on degenerate input
              }
            }

            if (didSubtract) {
              const posAttr = currentBrush.geometry.getAttribute('position');
              if (posAttr && posAttr.count > 0) {
                const cutGeo = currentBrush.geometry.clone();
                cutGeo.applyMatrix4(solidInvMatrix);
                geo.dispose();
                geo = cutGeo;
              }
              if (currentBrush !== solidBrush) {
                currentBrush.geometry.dispose();
              }
            }
          }

          const color =
            p.role === 'accent'
              ? accentColor
              : p.role === 'secondary'
                ? secondaryColor
                : baseColor;
          const roughness =
            p.role === 'accent' ? 0.65 : p.role === 'secondary' ? 0.48 : 0.32;
          const mat = new THREE.MeshStandardMaterial({
            color,
            roughness,
            metalness: p.role === 'accent' ? 0.18 : 0.06,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(
            Number(p.x) || 0,
            Number(p.y) || 0,
            Number(p.z) || 0
          );
          mesh.rotation.set(
            THREE.MathUtils.degToRad(Number(p.rotX) || 0),
            THREE.MathUtils.degToRad(Number(p.rotY) || 0),
            THREE.MathUtils.degToRad(Number(p.rotZ) || 0)
          );
          mesh.userData.partIndex = idx;
          mesh.userData.sourcePart = p;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        });

        cutterEntries.forEach((c) => c.geo.dispose());
      }

      // Auto-ground and center on bed (using solid parts for bounds)
      group.position.set(0, 0, 0);
      group.updateMatrixWorld(true);
      const box = computeSolidGroupBox(group);
      if (!box.isEmpty()) {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);

        baseModelMetricsRef.current = {
          sizeX: Math.max(1, size.x),
          sizeY: Math.max(0.5, size.y),
          sizeZ: Math.max(1, size.z),
          origCenterX: center.x,
          origMinY: box.min.y,
          origCenterZ: center.z,
        };

        group.position.set(-center.x, -box.min.y, -center.z);
        group.updateMatrixWorld(true);

        const groundedBox = computeSolidGroupBox(group);
        updateGuidesForBox(groundedBox);

        const fitsEnder3 =
          size.x <= BED_SIZE && size.z <= BED_SIZE && size.y <= MAX_Z_HEIGHT;
        emitBoundsIfChanged({
          x: Math.round(size.x * 10) / 10,
          y: Math.round(size.z * 10) / 10,
          z: Math.round(size.y * 10) / 10,
          fitsEnder3,
        });
      } else {
        updateGuidesForBox(box);
        emitBoundsIfChanged({ x: 0, y: 0, z: 0, fitsEnder3: true });
      }

      syncTransformAttachment();
      requestRenderRef.current();
    };

    const disposeUploadedGeos = () => {
      if (uploadedGeometriesRef.current) {
        uploadedGeometriesRef.current.forEach((g) => g.dispose());
        uploadedGeometriesRef.current = null;
      }
    };

    const parseAndLoadFile = async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        onUploadedStatus?.(
          null,
          'Este archivo es un .ZIP comprimido. Descomprímelo primero en tu carpeta de Descargas y carga el .STL o .OBJ que está adentro.'
        );
        return;
      }
      if (lower.endsWith('.3mf')) {
        onUploadedStatus?.(
          null,
          'Los archivos .3MF ya incluyen configuración de impresión: ábrelo directamente haciendo doble clic o arrastrándolo dentro de OrcaSlicer.'
        );
        return;
      }
      if (lower.endsWith('.gcode')) {
        onUploadedStatus?.(
          null,
          'Este archivo .GCODE ya está listo para imprimir: cópialo directo a la tarjeta microSD de tu Ender 3 Pro.'
        );
        return;
      }
      if (!lower.endsWith('.stl') && !lower.endsWith('.obj')) {
        onUploadedStatus?.(
          null,
          'Formato no compatible en el visor. Carga un archivo .STL o .OBJ.'
        );
        return;
      }

      try {
        const geos: THREE.BufferGeometry[] = [];
        if (lower.endsWith('.stl')) {
          const buffer = await file.arrayBuffer();
          const loader = new STLLoader();
          const geo = loader.parse(buffer);
          geo.rotateX(-Math.PI / 2);
          geos.push(geo);
        } else {
          const text = await file.text();
          const loader = new OBJLoader();
          const objGroup = loader.parse(text);
          objGroup.traverse((child) => {
            if (child instanceof THREE.Mesh && child.geometry) {
              const g = child.geometry.clone();
              g.applyMatrix4(child.matrixWorld);
              geos.push(g);
            }
          });
        }

        if (geos.length === 0) {
          throw new Error('No se encontraron mallas 3D dentro del archivo.');
        }

        disposeUploadedGeos();
        uploadedGeometriesRef.current = geos;
        onUploadedStatus?.(file.name, null);
        rebuildActiveModel(
          partsRef.current,
          customMeshesRef.current,
          filamentColorRef.current,
          geos
        );
      } catch (err) {
        onUploadedStatus?.(
          null,
          err instanceof Error
            ? err.message
            : 'No se pudo leer el archivo 3D seleccionado.'
        );
      }
    };

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
      );
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth, container.clientHeight);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef2f6');
      scene.fog = new THREE.Fog('#eef2f6', 450, 950);
      sceneRef.current = scene;

      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        42,
        Math.max(1, container.clientWidth) /
          Math.max(1, container.clientHeight),
        1,
        2000
      );
      camera.position.set(190, 165, 220);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.target.set(0, 28, 0);
      controls.minDistance = 60;
      controls.maxDistance = 560;
      controls.maxPolarAngle = Math.PI * 0.49;
      controlsRef.current = controls;

      const hemi = new THREE.HemisphereLight('#e2e8f0', '#94a3b8', 0.85);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#fff7ed', 2.0);
      keyLight.position.set(160, 260, 140);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -140;
      keyLight.shadow.camera.right = 140;
      keyLight.shadow.camera.top = 140;
      keyLight.shadow.camera.bottom = -140;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#dbeafe', 0.85);
      rimLight.position.set(-180, 140, -160);
      scene.add(rimLight);

      const bedTexture = createBedPlateTexture(
        renderer.capabilities.getMaxAnisotropy()
      );
      const bedGeo = new THREE.BoxGeometry(BED_SIZE, 4, BED_SIZE);
      const bedMat = new THREE.MeshStandardMaterial({
        map: bedTexture,
        roughness: 0.72,
        metalness: 0.15,
      });
      const bedMesh = new THREE.Mesh(bedGeo, bedMat);
      bedMesh.position.set(0, -2.02, 0);
      bedMesh.receiveShadow = true;
      scene.add(bedMesh);

      const cageGeo = new THREE.EdgesGeometry(
        new THREE.BoxGeometry(BED_SIZE, MAX_Z_HEIGHT, BED_SIZE)
      );
      const cageMat = new THREE.LineBasicMaterial({
        color: '#94a3b8',
        transparent: true,
        opacity: 0.35,
      });
      const cageLines = new THREE.LineSegments(cageGeo, cageMat);
      cageLines.position.set(0, MAX_Z_HEIGHT / 2, 0);
      scene.add(cageLines);

      const modelGroup = new THREE.Group();
      scene.add(modelGroup);
      modelGroupRef.current = modelGroup;

      // Guides & freehand handles (isolated from modelGroup so STL export stays pure)
      const guidesGroup = new THREE.Group();
      scene.add(guidesGroup);
      guidesGroupRef.current = guidesGroup;

      const rulerMat = new THREE.LineBasicMaterial({
        color: '#334155',
        transparent: true,
        opacity: 0.85,
      });
      const rulerLine = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        rulerMat
      );
      guidesGroup.add(rulerLine);
      rulerLineRef.current = rulerLine;

      const stemMat = new THREE.LineBasicMaterial({
        color: '#ea580c',
        transparent: true,
        opacity: 0.5,
      });
      const stemLine = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        stemMat
      );
      guidesGroup.add(stemLine);
      stemLineRef.current = stemLine;

      const handlesGroup = new THREE.Group();
      guidesGroup.add(handlesGroup);
      handlesGroupRef.current = handlesGroup;

      const handleDefs: Array<{
        axis: HandleAxis;
        color: string;
        shape: 'box' | 'cone' | 'sphere';
      }> = [
        { axis: 'x+', color: '#ea580c', shape: 'box' },
        { axis: 'x-', color: '#ea580c', shape: 'box' },
        { axis: 'z+', color: '#2563eb', shape: 'box' },
        { axis: 'z-', color: '#2563eb', shape: 'box' },
        { axis: 'y+', color: '#16a34a', shape: 'cone' },
        { axis: 'xz', color: '#0f172a', shape: 'sphere' },
      ];

      const handleMeshes: THREE.Mesh[] = handleDefs.map((def) => {
        const geo =
          def.shape === 'cone'
            ? new THREE.ConeGeometry(4.2, 8, 16)
            : def.shape === 'sphere'
              ? new THREE.SphereGeometry(4, 18, 18)
              : new THREE.BoxGeometry(5.6, 5.6, 5.6);
        const mat = new THREE.MeshStandardMaterial({
          color: def.color,
          emissive: def.color,
          emissiveIntensity: 0.18,
          roughness: 0.3,
          metalness: 0.1,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.axis = def.axis;
        mesh.userData.baseColor = def.color;
        handlesGroup.add(mesh);
        return mesh;
      });
      handleMeshesRef.current = handleMeshes;

      // Selection wireframe helpers, 3D node handles & multiPivot + TransformControls
      const selectionBoxesGroup = new THREE.Group();
      scene.add(selectionBoxesGroup);
      selectionBoxesGroupRef.current = selectionBoxesGroup;

      const nodeHandlesGroup = new THREE.Group();
      scene.add(nodeHandlesGroup);
      nodeHandlesGroupRef.current = nodeHandlesGroup;

      const multiPivot = new THREE.Object3D();
      scene.add(multiPivot);
      multiPivotRef.current = multiPivot;

      const tc = new TransformControls(camera, renderer.domElement);
      tc.setSize(0.85);
      tc.setTranslationSnap(0.5);
      tc.setRotationSnap(THREE.MathUtils.degToRad(5));
      tc.setScaleSnap(0.05);
      scene.add(tc.getHelper());
      transformControlsRef.current = tc;

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          controls.update();
          camera.updateMatrixWorld();
          renderer.render(scene, camera);
          projectLabelPositions();
          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      requestRenderRef.current = requestRender;
      controls.addEventListener('change', requestRender);

      let multiDragStart: {
        pivotPos: THREE.Vector3;
        items: Array<{
          idx: number;
          mesh: THREE.Mesh;
          srcPart: PrintablePart;
          startPos: THREE.Vector3;
          startQuat: THREE.Quaternion;
        }>;
      } | null = null;

      // TransformControls event wiring (single or multi-selected parts)
      tc.addEventListener('dragging-changed', (event) => {
        const isDragging = Boolean(event.value);
        controls.enabled = !isDragging;

        if (isDragging) {
          if (tc.object === multiPivot) {
            const valid = selectedIndicesRef.current.filter(
              (i) => i >= 0 && i < modelGroup.children.length
            );
            const items: Array<{
              idx: number;
              mesh: THREE.Mesh;
              srcPart: PrintablePart;
              startPos: THREE.Vector3;
              startQuat: THREE.Quaternion;
            }> = [];
            for (const idx of valid) {
              const m = modelGroup.children[idx];
              const srcPart = partsRef.current[idx];
              if (m instanceof THREE.Mesh && srcPart) {
                items.push({
                  idx,
                  mesh: m,
                  srcPart,
                  startPos: m.position.clone(),
                  startQuat: m.quaternion.clone(),
                });
              }
            }
            multiDragStart = {
              pivotPos: multiPivot.position.clone(),
              items,
            };
          } else {
            multiDragStart = null;
          }
          return;
        }

        // Drag ended -> commit batch transform atomically (1 Undo step)
        if (tc.object === multiPivot && multiDragStart) {
          const updates = multiDragStart.items.map((item) => ({
            index: item.idx,
            patch: computePartPatch(item.srcPart, item.mesh),
          }));
          multiDragStart = null;
          if (updates.length > 0) {
            onBatchPartsTransformRef.current?.(updates);
          }
        } else if (tc.object instanceof THREE.Mesh) {
          const mesh = tc.object;
          const partIdx = mesh.userData.partIndex as number | undefined;
          const srcPart = mesh.userData.sourcePart as PrintablePart | undefined;
          if (
            typeof partIdx === 'number' &&
            srcPart &&
            onBatchPartsTransformRef.current
          ) {
            const patch = computePartPatch(srcPart, mesh);
            onBatchPartsTransformRef.current([{ index: partIdx, patch }]);
          }
        }
      });

      tc.addEventListener('objectChange', () => {
        if (tc.object === multiPivot && multiDragStart) {
          const deltaPos = multiPivot.position
            .clone()
            .sub(multiDragStart.pivotPos);
          const deltaQuat = multiPivot.quaternion.clone();
          const sc = multiPivot.scale;

          const combinedBox = new THREE.Box3();
          for (const item of multiDragStart.items) {
            item.mesh.position.copy(item.startPos).add(deltaPos);
            item.mesh.scale.copy(sc);
            item.mesh.quaternion.copy(deltaQuat).multiply(item.startQuat);

            // Visual bottom-anchoring when scaling Y on multiple parts
            if (Math.abs(sc.y - 1) > 0.005 && Math.abs(deltaPos.y) < 0.01) {
              const nextH = item.srcPart.height * sc.y;
              const origBottom = item.srcPart.y - item.srcPart.height / 2;
              item.mesh.position.y = Math.max(
                nextH / 2,
                origBottom + nextH / 2
              );
            }
            item.mesh.updateMatrixWorld(true);
            combinedBox.expandByObject(item.mesh);
          }

          selectionBoxesGroup.children.forEach((h) => {
            if (h instanceof THREE.BoxHelper) h.update();
          });

          const pSize = new THREE.Vector3();
          const pCenter = new THREE.Vector3();
          combinedBox.getSize(pSize);
          combinedBox.getCenter(pCenter);
          setActivePartReadout({
            count: multiDragStart.items.length,
            name: `${multiDragStart.items.length} partes seleccionadas`,
            width: Math.round(pSize.x * 10) / 10,
            depth: Math.round(pSize.z * 10) / 10,
            height: Math.round(pSize.y * 10) / 10,
            x: Math.round((pCenter.x - modelGroup.position.x) * 10) / 10,
            y: Math.round((pCenter.y - modelGroup.position.y) * 10) / 10,
            z: Math.round((pCenter.z - modelGroup.position.z) * 10) / 10,
          });

          modelGroup.updateMatrixWorld(true);
          const wholeBox = computeSolidGroupBox(modelGroup);
          updateGuidesForBox(wholeBox);
        } else if (tc.object instanceof THREE.Mesh) {
          selectionBoxesGroup.children.forEach((h) => {
            if (h instanceof THREE.BoxHelper) h.update();
          });
          const idx = tc.object.userData.partIndex as number | undefined;
          const part =
            typeof idx === 'number' ? partsRef.current[idx] : undefined;
          const localBox = new THREE.Box3().setFromObject(tc.object);
          const pSize = new THREE.Vector3();
          localBox.getSize(pSize);
          if (part) {
            setActivePartReadout({
              count: 1,
              name: part.operation === 'subtract' ? `${part.name} (Resta)` : part.name,
              width: Math.round(pSize.x * 10) / 10,
              depth: Math.round(pSize.z * 10) / 10,
              height: Math.round(pSize.y * 10) / 10,
              x: Math.round(tc.object.position.x * 10) / 10,
              y: Math.round(tc.object.position.y * 10) / 10,
              z: Math.round(tc.object.position.z * 10) / 10,
            });
          }
          modelGroup.updateMatrixWorld(true);
          const wholeBox = computeSolidGroupBox(modelGroup);
          updateGuidesForBox(wholeBox);
        }
        requestRender();
      });

      // Freehand Handle Dragging + Sub-Part Click Selection
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const dragPlane = new THREE.Plane();
      const hitPoint = new THREE.Vector3();

      let dragState: {
        axis: HandleAxis;
        startPoint: THREE.Vector3;
        baseX: number;
        baseY: number;
        baseZ: number;
        nextW: number;
        nextD: number;
        nextH: number;
      } | null = null;
      let nodeDragState: {
        kind: 'vertex' | 'curve';
        partIdx: number;
        nodeIndex: number;
        targetMesh: THREE.Mesh;
        topLocalY: number;
        handleMesh: THREE.Mesh;
        draftNodes: ContourNode[];
      } | null = null;
      let hoveredHandle: THREE.Mesh | null = null;
      let pointerDownPos: { x: number; y: number } | null = null;
      let lastHoverCheck = 0;

      const updateNdc = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        pointerDownPos = { x: e.clientX, y: e.clientY };

        if (
          editModeRef.current === 'subpart' &&
          subGizmoModeRef.current === 'nodes' &&
          nodeHandlesGroup.children.length > 0 &&
          onBatchPartsTransformRef.current
        ) {
          updateNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          const nodeHits = raycaster.intersectObjects(
            nodeHandlesGroup.children,
            false
          );
          if (nodeHits.length > 0) {
            const hitHandle = nodeHits[0].object as THREE.Mesh;
            const nodeType = hitHandle.userData.nodeType as
              | 'vertex'
              | 'midpoint'
              | 'curve'
              | undefined;
            const partIdx = hitHandle.userData.partIndex as number | undefined;
            const srcPart =
              typeof partIdx === 'number' ? partsRef.current[partIdx] : undefined;

            if (
              nodeType === 'midpoint' &&
              typeof partIdx === 'number' &&
              srcPart?.nodes &&
              srcPart.nodes.length >= 3
            ) {
              const afterIdx = hitHandle.userData.insertAfterIndex as number;
              const a = srcPart.nodes[afterIdx];
              const b = srcPart.nodes[(afterIdx + 1) % srcPart.nodes.length];
              if (a && b) {
                let nextNodes: ContourNode[];
                if (a.cx !== undefined && a.cz !== undefined) {
                  const m0x = Math.round(((a.x + a.cx) / 2) * 10) / 10;
                  const m0z = Math.round(((a.z + a.cz) / 2) * 10) / 10;
                  const m1x = Math.round(((a.cx + b.x) / 2) * 10) / 10;
                  const m1z = Math.round(((a.cz + b.z) / 2) * 10) / 10;
                  const midX = Math.round(((m0x + m1x) / 2) * 10) / 10;
                  const midZ = Math.round(((m0z + m1z) / 2) * 10) / 10;
                  nextNodes = [
                    ...srcPart.nodes.slice(0, afterIdx),
                    { ...a, cx: m0x, cz: m0z },
                    { x: midX, z: midZ, cx: m1x, cz: m1z },
                    ...srcPart.nodes.slice(afterIdx + 1),
                  ];
                } else {
                  const mid: ContourNode = {
                    x: Math.round(((a.x + b.x) / 2) * 10) / 10,
                    z: Math.round(((a.z + b.z) / 2) * 10) / 10,
                  };
                  nextNodes = [
                    ...srcPart.nodes.slice(0, afterIdx + 1),
                    mid,
                    ...srcPart.nodes.slice(afterIdx + 1),
                  ];
                }
                const bnds = recomputePolygonBounds(nextNodes);
                onBatchPartsTransformRef.current([
                  {
                    index: partIdx,
                    patch: {
                      nodes: nextNodes,
                      width: bnds.width,
                      depth: bnds.depth,
                    },
                  },
                ]);
              }
              e.stopImmediatePropagation();
              return;
            }

            if (
              (nodeType === 'vertex' || nodeType === 'curve') &&
              typeof partIdx === 'number' &&
              srcPart?.nodes
            ) {
              const nodeIndex = hitHandle.userData.nodeIndex as number;
              const targetMesh = hitHandle.userData.targetMesh as THREE.Mesh;
              const topLocalY = hitHandle.userData.topLocalY as number;
              dragPlane.set(
                new THREE.Vector3(0, 1, 0),
                -hitHandle.position.y
              );
              nodeDragState = {
                kind: nodeType,
                partIdx,
                nodeIndex,
                targetMesh,
                topLocalY,
                handleMesh: hitHandle,
                draftNodes: srcPart.nodes.map((n) => ({ ...n })),
              };
              controls.enabled = false;
              renderer.domElement.style.cursor = 'grabbing';
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              e.stopImmediatePropagation();
              return;
            }
          }
        }

        if (
          editModeRef.current === 'resize' &&
          onFreehandResizeRef.current &&
          handlesGroup.visible
        ) {
          updateNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          const hits = raycaster.intersectObjects(handleMeshes, false);
          if (hits.length > 0) {
            const handle = hits[0].object as THREE.Mesh;
            const axis = handle.userData.axis as HandleAxis;
            activeDragAxisRef.current = axis;

            if (axis === 'y+') {
              const camDir = new THREE.Vector3()
                .subVectors(camera.position, controls.target)
                .setY(0);
              if (camDir.lengthSq() < 0.001) camDir.set(0, 0, 1);
              camDir.normalize();
              dragPlane.setFromNormalAndCoplanarPoint(camDir, handle.position);
            } else {
              dragPlane.set(
                new THREE.Vector3(0, 1, 0),
                -handle.position.y
              );
            }

            const startPt = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(dragPlane, startPt)) {
              const m = baseModelMetricsRef.current;
              dragState = {
                axis,
                startPoint: startPt,
                baseX: m.sizeX,
                baseY: m.sizeY,
                baseZ: m.sizeZ,
                nextW: m.sizeX,
                nextD: m.sizeZ,
                nextH: m.sizeY,
              };
              controls.enabled = false;
              renderer.domElement.style.cursor = 'grabbing';
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // ignore if synthetic
              }
              e.stopImmediatePropagation();
            }
          }
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (nodeDragState) {
          updateNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
            const step = e.shiftKey ? 0.1 : 0.5;
            nodeDragState.targetMesh.updateMatrixWorld(true);
            const localPt = nodeDragState.targetMesh.worldToLocal(
              hitPoint.clone()
            );
            const nx = clampMm(roundStep(localPt.x, step), -105, 105);
            const nz = clampMm(roundStep(localPt.z, step), -105, 105);
            const existing = nodeDragState.draftNodes[nodeDragState.nodeIndex];
            nodeDragState.draftNodes[nodeDragState.nodeIndex] =
              nodeDragState.kind === 'curve'
                ? { ...existing, cx: nx, cz: nz }
                : { ...existing, x: nx, z: nz };
            const snappedWorld = nodeDragState.targetMesh.localToWorld(
              new THREE.Vector3(nx, nodeDragState.topLocalY, nz)
            );
            nodeDragState.handleMesh.position.copy(snappedWorld);
            setDragReadout(
              nodeDragState.kind === 'curve'
                ? `Curva #${nodeDragState.nodeIndex + 1}: (${nx.toFixed(1)}, ${nz.toFixed(1)}) mm`
                : `Nodo #${nodeDragState.nodeIndex + 1}: (${nx.toFixed(1)}, ${nz.toFixed(1)}) mm`
            );
            requestRender();
          }
          return;
        }

        if (dragState) {
          updateNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
            const step = e.shiftKey ? 0.1 : 0.5;
            const { axis, startPoint, baseX, baseY, baseZ } = dragState;
            let nextW = baseX;
            let nextD = baseZ;
            let nextH = baseY;
            let label = '';

            if (axis === 'x+' || axis === 'x-') {
              const delta =
                axis === 'x+'
                  ? hitPoint.x - startPoint.x
                  : startPoint.x - hitPoint.x;
              nextW = clampMm(roundStep(baseX + delta * 2, step), 8, 215);
              const diff = nextW - baseX;
              label = `Ancho: ${nextW.toFixed(1)} mm (${diff >= 0 ? '+' : ''}${diff.toFixed(1)})`;
            } else if (axis === 'z+' || axis === 'z-') {
              const delta =
                axis === 'z+'
                  ? hitPoint.z - startPoint.z
                  : startPoint.z - hitPoint.z;
              nextD = clampMm(roundStep(baseZ + delta * 2, step), 8, 215);
              const diff = nextD - baseZ;
              label = `Prof.: ${nextD.toFixed(1)} mm (${diff >= 0 ? '+' : ''}${diff.toFixed(1)})`;
            } else if (axis === 'y+') {
              const delta = hitPoint.y - startPoint.y;
              nextH = clampMm(roundStep(baseY + delta, step), 2, 235);
              const diff = nextH - baseY;
              label = `Alto: ${nextH.toFixed(1)} mm (${diff >= 0 ? '+' : ''}${diff.toFixed(1)})`;
            } else if (axis === 'xz') {
              const startR = Math.max(
                4,
                Math.hypot(startPoint.x, startPoint.z)
              );
              const curR = Math.max(4, Math.hypot(hitPoint.x, hitPoint.z));
              const ratio = curR / startR;
              nextW = clampMm(roundStep(baseX * ratio, step), 8, 215);
              nextD = clampMm(roundStep(baseZ * ratio, step), 8, 215);
              label = `Base: ${nextW.toFixed(1)} × ${nextD.toFixed(1)} mm`;
            }

            dragState.nextW = nextW;
            dragState.nextD = nextD;
            dragState.nextH = nextH;

            const m = baseModelMetricsRef.current;
            const sx = nextW / m.sizeX;
            const sy = nextH / m.sizeY;
            const sz = nextD / m.sizeZ;
            modelGroup.scale.set(sx, sy, sz);
            modelGroup.position.set(
              -m.origCenterX * sx,
              -m.origMinY * sy,
              -m.origCenterZ * sz
            );
            modelGroup.updateMatrixWorld(true);

            const liveBox = computeSolidGroupBox(modelGroup);
            updateGuidesForBox(liveBox);
            setDragReadout(label);
            requestRender();
          }
          return;
        }

        // Hover feedback over handles (throttled)
        const now = performance.now();
        if (now - lastHoverCheck < 40) return;
        lastHoverCheck = now;

        if (editModeRef.current === 'resize' && handlesGroup.visible) {
          updateNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          const hits = raycaster.intersectObjects(handleMeshes, false);
          const hitMesh = hits.length > 0 ? (hits[0].object as THREE.Mesh) : null;

          if (hoveredHandle && hoveredHandle !== hitMesh) {
            hoveredHandle.scale.set(1, 1, 1);
            hoveredHandle = null;
          }
          if (hitMesh) {
            hitMesh.scale.set(1.25, 1.25, 1.25);
            hoveredHandle = hitMesh;
            renderer.domElement.style.cursor = 'grab';
            requestRender();
          } else if (renderer.domElement.style.cursor === 'grab') {
            renderer.domElement.style.cursor = 'default';
            requestRender();
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (nodeDragState) {
          const { partIdx, draftNodes } = nodeDragState;
          nodeDragState = null;
          controls.enabled = true;
          renderer.domElement.style.cursor = 'default';
          setDragReadout(null);
          try {
            renderer.domElement.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          const bnds = recomputePolygonBounds(draftNodes);
          onBatchPartsTransformRef.current?.([
            {
              index: partIdx,
              patch: {
                nodes: draftNodes,
                width: bnds.width,
                depth: bnds.depth,
              },
            },
          ]);
          return;
        }

        if (dragState) {
          const { nextW, nextD, nextH } = dragState;
          dragState = null;
          activeDragAxisRef.current = null;
          controls.enabled = true;
          renderer.domElement.style.cursor = 'default';
          setDragReadout(null);
          try {
            renderer.domElement.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }

          const committedW = Math.round(nextW * 10) / 10;
          const committedD = Math.round(nextD * 10) / 10;
          const committedH = Math.round(nextH * 10) / 10;

          if (onFreehandResizeRef.current) {
            onFreehandResizeRef.current({
              widthMm: committedW,
              depthMm: committedD,
              heightMm: committedH,
            });
          }
          // Reset preview scale if React props didn't change
          requestAnimationFrame(() => {
            if (
              Math.abs(modelGroup.scale.x - 1) > 0.001 ||
              Math.abs(modelGroup.scale.y - 1) > 0.001 ||
              Math.abs(modelGroup.scale.z - 1) > 0.001
            ) {
              rebuildActiveModel(
                partsRef.current,
                customMeshesRef.current,
                filamentColorRef.current,
                uploadedGeometriesRef.current
              );
            }
          });
          return;
        }

        // Click directly on any part in the 3D preview to select (Ctrl+Click toggles multi-selection)
        if (
          pointerDownPos &&
          (editModeRef.current === 'subpart' ||
            editModeRef.current === 'resize') &&
          Boolean(onBatchPartsTransformRef.current) &&
          !tc.dragging &&
          tc.axis === null &&
          !uploadedGeometriesRef.current &&
          !(customMeshesRef.current && customMeshesRef.current.length > 0)
        ) {
          const movedDist = Math.hypot(
            e.clientX - pointerDownPos.x,
            e.clientY - pointerDownPos.y
          );
          if (movedDist < 5) {
            updateNdc(e);
            raycaster.setFromCamera(pointerNdc, camera);
            const hits = raycaster
              .intersectObjects(modelGroup.children, false)
              .filter((h) => h.object.visible);
            if (hits.length > 0) {
              const partIdx = hits[0].object.userData.partIndex;
              if (typeof partIdx === 'number') {
                const isMultiKey = e.ctrlKey || e.metaKey;
                const cur = selectedIndicesRef.current;
                const next = isMultiKey
                  ? cur.includes(partIdx)
                    ? cur.filter((i) => i !== partIdx)
                    : [...cur, partIdx]
                  : [partIdx];

                setInternalSelectedIndices(next);
                selectedIndicesRef.current = next;
                onSelectPartIndicesRef.current?.(next);
                if (next.length > 0 && editModeRef.current !== 'subpart') {
                  editModeRef.current = 'subpart';
                  setEditMode('subpart');
                }
                syncTransformAttachment();
              }
            } else if (
              editModeRef.current === 'subpart' &&
              !e.ctrlKey &&
              !e.metaKey &&
              selectedIndicesRef.current.length > 0
            ) {
              setInternalSelectedIndices([]);
              selectedIndicesRef.current = [];
              onSelectPartIndicesRef.current?.([]);
              syncTransformAttachment();
            }
          }
        }
        pointerDownPos = null;
      };

      const domEl = renderer.domElement;
      domEl.addEventListener('pointerdown', onPointerDown, true);
      domEl.addEventListener('pointermove', onPointerMove);
      domEl.addEventListener('pointerup', onPointerUp);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const handleContextRestored = () => {
        setContextLost(false);
        requestRender();
      };
      domEl.addEventListener('webglcontextlost', handleContextLost);
      domEl.addEventListener('webglcontextrestored', handleContextRestored);

      const resizeObserver = new ResizeObserver(() => {
        if (!container) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(container);

      rebuildActiveModel(
        parts,
        customMeshes,
        filamentColor,
        uploadedGeometriesRef.current
      );

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.removeEventListener('change', requestRender);
        domEl.removeEventListener('pointerdown', onPointerDown, true);
        domEl.removeEventListener('pointermove', onPointerMove);
        domEl.removeEventListener('pointerup', onPointerUp);
        domEl.removeEventListener('webglcontextlost', handleContextLost);
        domEl.removeEventListener('webglcontextrestored', handleContextRestored);
        disposeUploadedGeos();
        tc.dispose();
        controls.dispose();
        handleMeshes.forEach((m) => {
          m.geometry.dispose();
          if (m.material instanceof THREE.Material) m.material.dispose();
        });
        rulerLine.geometry.dispose();
        rulerMat.dispose();
        stemLine.geometry.dispose();
        stemMat.dispose();
        clearSelectionHelpers();
        clearNodeHandles();
        bedTexture.dispose();
        bedGeo.dispose();
        bedMat.dispose();
        cageGeo.dispose();
        cageMat.dispose();
        if (scene.environment) scene.environment.dispose();
        renderer.dispose();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      rebuildActiveModel(
        parts,
        customMeshes,
        filamentColor,
        uploadedGeometriesRef.current
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [parts, customMeshes, filamentColor, externalTransform]);

    useEffect(() => {
      const valid = effectiveSelectedIndices.filter(
        (i) => i >= 0 && i < parts.length
      );
      if (
        subGizmoMode === 'nodes' &&
        (valid.length !== 1 || parts[valid[0]]?.shape !== 'polygon')
      ) {
        setSubGizmoMode('translate');
        return;
      }
      if (modelGroupRef.current) {
        const box = computeSolidGroupBox(modelGroupRef.current);
        updateGuidesForBox(box);
      }
      syncTransformAttachment();
      requestRenderRef.current();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editMode, showDimensions, effectiveSelectedIndices, subGizmoMode]);

    useEffect(() => {
      const tc = transformControlsRef.current;
      if (tc) {
        if (subGizmoMode !== 'nodes') {
          tc.setMode(subGizmoMode);
        }
        syncTransformAttachment();
        requestRenderRef.current();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subGizmoMode]);

    useImperativeHandle(ref, () => ({
      exportBinaryStl: (filename: string) => {
        const group = modelGroupRef.current;
        if (!group || group.children.length === 0) return;

        const exportGroup = new THREE.Group();
        group.updateMatrixWorld(true);
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh && !obj.userData.isCutterPreview) {
            const clonedGeo = obj.geometry.clone();
            clonedGeo.applyMatrix4(obj.matrixWorld);
            clonedGeo.rotateX(Math.PI / 2);
            exportGroup.add(new THREE.Mesh(clonedGeo));
          }
        });

        const box = new THREE.Box3().setFromObject(exportGroup);
        if (!box.isEmpty()) {
          const center = new THREE.Vector3();
          box.getCenter(center);
          exportGroup.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.translate(-center.x, -center.y, -box.min.z);
            }
          });
        }

        const exporter = new STLExporter();
        const stlBuffer = exporter.parse(exportGroup, { binary: true });
        const blob = new Blob([stlBuffer], {
          type: 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const safeName = (filename || modelTitle || 'modelo_ender3')
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/gi, '_');
        link.download = `${safeName}.stl`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);

        exportGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      },

      exportEnder3Gcode: (
        filename: string,
        options: {
          recipe: SlicerRecipe;
          material: FilamentMaterial;
          includeBrim?: boolean;
        }
      ) => {
        const group = modelGroupRef.current;
        if (!group || group.children.length === 0) {
          throw new Error('No hay modelo en la cama para exportar en .GCODE.');
        }

        const result = sliceGroupToEnder3Gcode(group, {
          recipe: options.recipe,
          material: options.material,
          modelName: filename || modelTitle || 'modelo_ender3',
          includeBrim: options.includeBrim ?? true,
        });

        const blob = new Blob([result.gcode], {
          type: 'text/plain;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const safeName = (filename || modelTitle || 'modelo_ender3')
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/gi, '_');
        link.download = `${safeName}_ender3.gcode`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);

        return result;
      },

      setCameraPreset: (preset) => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) return;
        if (preset === 'iso') {
          camera.position.set(190, 165, 220);
          controls.target.set(0, 28, 0);
        } else if (preset === 'front') {
          camera.position.set(0, 75, 270);
          controls.target.set(0, 35, 0);
        } else if (preset === 'top') {
          camera.position.set(0, 320, 10);
          controls.target.set(0, 0, 0);
        } else if (preset === 'side') {
          camera.position.set(270, 75, 0);
          controls.target.set(0, 35, 0);
        }
        controls.update();
        requestRenderRef.current();
      },

      loadModelFile: async (file: File) => {
        await parseAndLoadFile(file);
      },

      clearUploadedModel: () => {
        disposeUploadedGeos();
        onUploadedStatus?.(null, null);
        rebuildActiveModel(
          partsRef.current,
          customMeshesRef.current,
          filamentColorRef.current,
          null
        );
      },
    }));

    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!isDraggingFile) setIsDraggingFile(true);
    };

    const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingFile(false);
    };

    const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingFile(false);
      const file = e.dataTransfer.files?.[0];
      if (file) {
        await parseAndLoadFile(file);
      }
    };

    const canEditSubparts =
      Boolean(onBatchPartsTransform) &&
      !uploadedGeometriesRef.current &&
      !(customMeshes && customMeshes.length > 0);

    const validSelectedIndices = effectiveSelectedIndices.filter(
      (i) => i >= 0 && i < parts.length
    );

    const applyCameraPreset = (preset: 'iso' | 'front' | 'top' | 'side') => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      if (preset === 'iso') {
        camera.position.set(190, 165, 220);
        controls.target.set(0, 28, 0);
      } else if (preset === 'front') {
        camera.position.set(0, 75, 270);
        controls.target.set(0, 35, 0);
      } else if (preset === 'top') {
        camera.position.set(0, 320, 10);
        controls.target.set(0, 0, 0);
      } else if (preset === 'side') {
        camera.position.set(270, 75, 0);
        controls.target.set(0, 35, 0);
      }
      controls.update();
      requestRenderRef.current();
    };

    return (
      <>
        {isMaximized && (
          <div
            onClick={() => setIsMaximized(false)}
            className="fixed inset-0 z-40 bg-slate-900/55"
          />
        )}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={
            isMaximized
              ? 'fixed inset-2 sm:inset-4 z-50 rounded-xl overflow-hidden border border-slate-300 bg-[#eef2f6] shadow-2xl select-none'
              : 'relative w-full h-full min-h-[420px] rounded-xl overflow-hidden border border-slate-200 bg-[#eef2f6] select-none'
          }
        >
        <div ref={mountRef} className="w-full h-full" />

        {/* Projected 3D Millimeter Ruler Callouts (updated directly at 60fps) */}
        <div
          ref={labelXRef}
          className="pointer-events-none absolute top-0 left-0 z-10 rounded bg-slate-900/90 px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-white whitespace-nowrap shadow-sm transition-opacity duration-75"
          style={{ opacity: 0 }}
        />
        <div
          ref={labelZRef}
          className="pointer-events-none absolute top-0 left-0 z-10 rounded bg-slate-900/90 px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-white whitespace-nowrap shadow-sm transition-opacity duration-75"
          style={{ opacity: 0 }}
        />
        <div
          ref={labelYRef}
          className="pointer-events-none absolute top-0 left-0 z-10 rounded bg-slate-900/90 px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-white whitespace-nowrap shadow-sm transition-opacity duration-75"
          style={{ opacity: 0 }}
        />

        {/* Top Bar Inside 3D Preview: Freehand Mode Controls + Undo + Live Bounding Spec + Maximize */}
        <div className="absolute top-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
            {onFreehandResize && (
              <button
                type="button"
                onClick={() => setEditMode('resize')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  editMode === 'resize'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Scaling className="w-3 h-3" />
                Estirar a mano
              </button>
            )}
            {canEditSubparts && (
              <button
                type="button"
                onClick={() => {
                  setEditMode('subpart');
                  if (validSelectedIndices.length === 0 && parts.length > 0) {
                    setInternalSelectedIndices([0]);
                    onSelectPartIndices?.([0]);
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  editMode === 'subpart'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Move className="w-3 h-3" />
                Sub-piezas 3D
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditMode('view')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                editMode === 'view'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Eye className="w-3 h-3" />
              Solo ver
            </button>
            <button
              type="button"
              onClick={() => setShowDimensions((v) => !v)}
              title="Mostrar u ocultar cotas en mm"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap border-l border-slate-200 ml-0.5 pl-2 ${
                showDimensions
                  ? 'text-orange-700 bg-orange-50'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Ruler className="w-3 h-3" />
              Medidas
            </button>
            {onUndo && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Deshacer último movimiento o cambio (Ctrl+Z)"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap border-l border-slate-200 ml-0.5 pl-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
              >
                <Undo2 className="w-3 h-3" />
                Deshacer
              </button>
            )}
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            {isMaximized && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
                {(
                  [
                    ['iso', 'Iso'],
                    ['front', 'Frente'],
                    ['top', 'Sup.'],
                    ['side', 'Lat.'],
                  ] as const
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyCameraPreset(preset)}
                    className="rounded px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {isMaximized && onAddShape && canEditSubparts && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
                {(
                  [
                    ['box', 'Cuadrado'],
                    ['cylinder', 'Círculo'],
                    ['tube', 'Tubo'],
                    ['polygon', 'Nodos'],
                  ] as [PartShape, string][]
                ).map(([shape, label]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => {
                      onAddShape(shape);
                      setEditMode('subpart');
                    }}
                    className="inline-flex items-center gap-0.5 rounded px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-orange-50 hover:text-orange-800 whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 text-orange-600" />
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] font-mono-tabular font-semibold text-slate-900 shadow-sm">
              <span ref={hudDimsRef}>0.0 × 0.0 × 0.0 mm</span>
            </div>
            <button
              type="button"
              onClick={() => setIsMaximized((v) => !v)}
              title={
                isMaximized
                  ? 'Restaurar tamaño normal (Esc)'
                  : 'Maximizar editor 3D a pantalla completa'
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 shadow-sm whitespace-nowrap"
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-orange-600" />
                  Minimizar
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-orange-600" />
                  Maximizar
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Drag Callout or Sub-Part Transform Mini-Toolbar */}
        {(dragReadout || (editMode === 'subpart' && canEditSubparts)) && (
          <div className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            {dragReadout ? (
              <div className="pointer-events-none mx-auto rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-mono-tabular font-semibold text-white shadow-sm">
                {dragReadout} · Suelta para aplicar (Shift = 0.1 mm)
              </div>
            ) : (
              editMode === 'subpart' &&
              canEditSubparts && (
                <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 w-full rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-sm">
                  <div className="min-w-0">
                    {activePartReadout ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 truncate max-w-[180px]">
                          {activePartReadout.name}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-slate-600">
                          {activePartReadout.width} × {activePartReadout.depth}{' '}
                          × {activePartReadout.height} mm · Pos (
                          {activePartReadout.x}, {activePartReadout.y},{' '}
                          {activePartReadout.z})
                        </span>
                        {activePartReadout.count > 1 && (
                          <span className="text-[11px] text-orange-700 font-medium">
                            Ctrl+clic suma/quita
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-600">
                        Clic en una parte para editarla · Mantén Ctrl+clic para
                        elegir varias a la vez
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSubGizmoMode('translate')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                        subGizmoMode === 'translate'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Move className="w-3 h-3" />
                      Mover
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubGizmoMode('scale')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                        subGizmoMode === 'scale'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Scaling className="w-3 h-3" />
                      Escalar
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubGizmoMode('rotate')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                        subGizmoMode === 'rotate'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <RotateCw className="w-3 h-3" />
                      Rotar
                    </button>
                    {validSelectedIndices.length === 1 &&
                      (() => {
                        const selPart = parts[validSelectedIndices[0]];
                        if (!selPart) return null;
                        if (selPart.shape === 'polygon') {
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                setSubGizmoMode((m) =>
                                  m === 'nodes' ? 'translate' : 'nodes'
                                )
                              }
                              title="Arrastra vértices naranjas o toca los puntos azules para agregar nodos en 3D"
                              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                                subGizmoMode === 'nodes'
                                  ? 'bg-orange-600 text-white'
                                  : 'bg-orange-50 text-orange-800 border border-orange-300 hover:bg-orange-100'
                              }`}
                            >
                              <Share2 className="w-3 h-3" />
                              Nodos
                            </button>
                          );
                        }
                        if (
                          selPart.shape === 'box' ||
                          selPart.shape === 'cylinder' ||
                          selPart.shape === 'prism' ||
                          selPart.shape === 'cone' ||
                          selPart.shape === 'deck_plate'
                        ) {
                          return (
                            <button
                              type="button"
                              title="Convierte esta figura en nodos arrastrables para deformar su contorno"
                              onClick={() => {
                                const converted =
                                  convertPartToPolygonNodes(selPart);
                                onBatchPartsTransform?.([
                                  {
                                    index: validSelectedIndices[0],
                                    patch: {
                                      shape: 'polygon',
                                      nodes: converted.nodes,
                                      width: converted.width,
                                      depth: converted.depth,
                                    },
                                  },
                                ]);
                                setSubGizmoMode('nodes');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                            >
                              <Pentagon className="w-3 h-3" />
                              Editar nodos
                            </button>
                          );
                        }
                        return null;
                      })()}
                    {validSelectedIndices.length >= 2 &&
                      onBatchPartsTransform && (
                        <button
                          type="button"
                          title="Usa el último elemento seleccionado para restar / cortar su volumen de los anteriores"
                          onClick={() => {
                            const cutterIdx =
                              validSelectedIndices[
                                validSelectedIndices.length - 1
                              ];
                            const updates = validSelectedIndices.map((i) => ({
                              index: i,
                              patch: {
                                operation: (i === cutterIdx
                                  ? 'subtract'
                                  : 'add') as 'add' | 'subtract',
                              },
                            }));
                            onBatchPartsTransform(updates);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                        >
                          <MinusCircle className="w-3 h-3" />
                          Cortar con último
                        </button>
                      )}
                    {validSelectedIndices.length === 1 &&
                      onBatchPartsTransform &&
                      parts[validSelectedIndices[0]] && (
                        <button
                          type="button"
                          title="Alterna este elemento entre pieza sólida o cortador que resta material"
                          onClick={() => {
                            const idx = validSelectedIndices[0];
                            const curOp = parts[idx].operation;
                            onBatchPartsTransform([
                              {
                                index: idx,
                                patch: {
                                  operation:
                                    curOp === 'subtract' ? 'add' : 'subtract',
                                },
                              },
                            ]);
                          }}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold ${
                            parts[validSelectedIndices[0]].operation ===
                            'subtract'
                              ? 'border-red-600 bg-red-600 text-white'
                              : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                          }`}
                        >
                          <MinusCircle className="w-3 h-3" />
                          {parts[validSelectedIndices[0]].operation ===
                          'subtract'
                            ? 'Cortador activo'
                            : 'Usar para cortar'}
                        </button>
                      )}
                    {onCenterParts && validSelectedIndices.length >= 2 && (
                      <button
                        type="button"
                        title="Alinea los elementos seleccionados al mismo centro X/Z entre sí"
                        onClick={() =>
                          onCenterParts(validSelectedIndices, 'concentric')
                        }
                        className="inline-flex items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                      >
                        <AlignCenterHorizontal className="w-3 h-3" />
                        Centrar entre sí
                      </button>
                    )}
                    {onCenterParts && validSelectedIndices.length >= 1 && (
                      <button
                        type="button"
                        title="Centra la selección en el centro (0, 0) de la cama"
                        onClick={() => onCenterParts(validSelectedIndices, 'bed')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Crosshair className="w-3 h-3" />
                        Centrar en cama
                      </button>
                    )}
                    {onSplitParts && validSelectedIndices.length >= 1 && (
                      <button
                        type="button"
                        title="Divide la altura en 2 mitades para cambiar su tamaño"
                        onClick={() => onSplitParts(validSelectedIndices)}
                        className="inline-flex items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                      >
                        <Scissors className="w-3 h-3" />
                        Dividir altura
                      </button>
                    )}
                    {onSeparateParts &&
                      validSelectedIndices.length >= 1 &&
                      parts.length > 1 && (
                        <button
                          type="button"
                          title="Mueve las partes seleccionadas al costado sobre la cama como piezas separadas"
                          onClick={() => onSeparateParts(validSelectedIndices)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Layers className="w-3 h-3" />
                          Separar
                        </button>
                      )}
                    {validSelectedIndices.length >= 1 && (
                      <button
                        type="button"
                        title="Deseleccionar"
                        onClick={() => {
                          setInternalSelectedIndices([]);
                          onSelectPartIndices?.([]);
                        }}
                        className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Quick bottom hint when in resize mode and not actively dragging */}
        {editMode === 'resize' && onFreehandResize && !dragReadout && (
          <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 rounded-md bg-white/90 border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 whitespace-nowrap">
            Arrastra los puntos para estirar · Clic en una parte para editarla
            (Ctrl+clic elige varias)
          </div>
        )}

        {isDraggingFile && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/75 text-white p-6 text-center pointer-events-none">
            <div className="rounded-xl border-2 border-dashed border-orange-400 px-6 py-4">
              <p className="text-sm font-semibold">
                Suelta aquí tu archivo .STL o .OBJ
              </p>
              <p className="text-xs text-slate-300 mt-1">
                Se colocará sobre la cama de tu Ender 3 Pro (220 × 220 mm)
              </p>
            </div>
          </div>
        )}
        {contextLost && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-100/95 text-slate-800 p-6 text-center">
            <p className="text-sm font-semibold">
              El visor 3D se pausó por falta de memoria gráfica.
            </p>
            <p className="text-xs text-slate-600 mt-1">
              Puedes seguir descargando el archivo STL sin problemas.
            </p>
          </div>
        )}
        </div>
      </>
    );
  }
);
