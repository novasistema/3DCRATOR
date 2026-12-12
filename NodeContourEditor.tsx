import { useRef, useState } from 'react';
import { FlipHorizontal2, Plus, RotateCw, Spline, Trash2 } from 'lucide-react';
import { ContourNode } from '../types/studio';
import {
  createCurvedSideNodes,
  recomputePolygonBounds,
} from '../utils/customPartBuilder';

interface NodeContourEditorProps {
  partName: string;
  nodes: ContourNode[];
  isCutter?: boolean;
  onChangeNodes: (
    nextNodes: ContourNode[],
    bounds: { width: number; depth: number }
  ) => void;
}

type DragTarget =
  | { kind: 'vertex'; index: number }
  | { kind: 'curve'; index: number };

function edgeMidpoint(a: ContourNode, b: ContourNode): { x: number; z: number } {
  if (a.cx !== undefined && a.cz !== undefined) {
    return {
      x: 0.25 * a.x + 0.5 * a.cx + 0.25 * b.x,
      z: 0.25 * a.z + 0.5 * a.cz + 0.25 * b.z,
    };
  }
  return {
    x: (a.x + b.x) / 2,
    z: (a.z + b.z) / 2,
  };
}

export function NodeContourEditor({
  partName,
  nodes,
  isCutter = false,
  onChangeNodes,
}: NodeContourEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeNodeIdx, setActiveNodeIdx] = useState<number>(0);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);

  const safeIdx = Math.min(activeNodeIdx, Math.max(0, nodes.length - 1));
  const activeNode = nodes[safeIdx];
  const activeHasCurve =
    activeNode?.cx !== undefined && activeNode?.cz !== undefined;

  const maxAbs = nodes.reduce((acc, n) => {
    let m = Math.max(acc, Math.abs(n.x), Math.abs(n.z));
    if (n.cx !== undefined && n.cz !== undefined) {
      m = Math.max(m, Math.abs(n.cx), Math.abs(n.cz));
    }
    return m;
  }, 25);
  const halfSpan = Math.max(
    35,
    Math.min(115, Math.ceil((maxAbs + 15) / 10) * 10)
  );
  const viewBoxSize = halfSpan * 2;

  const clientToMm = (clientX: number, clientY: number, fine: boolean) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, z: 0 };
    const rect = svg.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const nz = (clientY - rect.top) / Math.max(1, rect.height);
    const rawX = (nx - 0.5) * viewBoxSize;
    const rawZ = (nz - 0.5) * viewBoxSize;
    const step = fine ? 0.1 : 0.5;
    const snap = (v: number) =>
      Math.max(-105, Math.min(105, Math.round(v / step) * step));
    return { x: snap(rawX), z: snap(rawZ) };
  };

  const commitNodes = (next: ContourNode[]) => {
    const bounds = recomputePolygonBounds(next);
    onChangeNodes(next, bounds);
  };

  const handleInsertAfter = (idx: number) => {
    const a = nodes[idx];
    const b = nodes[(idx + 1) % nodes.length];
    if (!a || !b) return;

    if (a.cx !== undefined && a.cz !== undefined) {
      // De Casteljau split at t = 0.5 preserves exact curved contour
      const m0x = Math.round(((a.x + a.cx) / 2) * 10) / 10;
      const m0z = Math.round(((a.z + a.cz) / 2) * 10) / 10;
      const m1x = Math.round(((a.cx + b.x) / 2) * 10) / 10;
      const m1z = Math.round(((a.cz + b.z) / 2) * 10) / 10;
      const midX = Math.round(((m0x + m1x) / 2) * 10) / 10;
      const midZ = Math.round(((m0z + m1z) / 2) * 10) / 10;

      const updatedA: ContourNode = { ...a, cx: m0x, cz: m0z };
      const inserted: ContourNode = { x: midX, z: midZ, cx: m1x, cz: m1z };
      const next = [
        ...nodes.slice(0, idx),
        updatedA,
        inserted,
        ...nodes.slice(idx + 1),
      ];
      setActiveNodeIdx(idx + 1);
      commitNodes(next);
      return;
    }

    const mid: ContourNode = {
      x: Math.round(((a.x + b.x) / 2) * 10) / 10,
      z: Math.round(((a.z + b.z) / 2) * 10) / 10,
    };
    const next = [...nodes.slice(0, idx + 1), mid, ...nodes.slice(idx + 1)];
    setActiveNodeIdx(idx + 1);
    commitNodes(next);
  };

  const handleToggleCurveEdge = (idx: number) => {
    const a = nodes[idx];
    const b = nodes[(idx + 1) % nodes.length];
    if (!a || !b) return;

    if (a.cx !== undefined && a.cz !== undefined) {
      const next = nodes.map((n, i) =>
        i === idx ? { x: n.x, z: n.z } : n
      );
      commitNodes(next);
      return;
    }

    // Compute centroid so initial control point bulges slightly outward
    const centX = nodes.reduce((s, n) => s + n.x, 0) / nodes.length;
    const centZ = nodes.reduce((s, n) => s + n.z, 0) / nodes.length;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.max(1, Math.hypot(dx, dz));
    let nx = -dz / len;
    let nz = dx / len;
    if ((mx + nx - centX) ** 2 + (mz + nz - centZ) ** 2 < (mx - nx - centX) ** 2 + (mz - nz - centZ) ** 2) {
      nx = -nx;
      nz = -nz;
    }
    const push = Math.max(5, Math.min(18, len * 0.35));
    const cx = Math.round((mx + nx * push) * 10) / 10;
    const cz = Math.round((mz + nz * push) * 10) / 10;
    const next = nodes.map((n, i) => (i === idx ? { ...n, cx, cz } : n));
    commitNodes(next);
  };

  const handleRemoveNode = (idx: number) => {
    if (nodes.length <= 3) return;
    const next = nodes.filter((_, i) => i !== idx);
    setActiveNodeIdx(Math.max(0, idx - 1));
    commitNodes(next);
  };

  const handleApplyCurvedSidePreset = () => {
    const curBounds = recomputePolygonBounds(nodes);
    const preset = createCurvedSideNodes(curBounds.width, curBounds.depth);
    setActiveNodeIdx(1);
    commitNodes(preset);
  };

  const handleFlipX = () => {
    const next = [...nodes]
      .reverse()
      .map((n) => ({
        x: Math.round(-n.x * 10) / 10,
        z: n.z,
      }));
    // Re-attach mirrored curve control points matching reversed edges
    const curLen = nodes.length;
    const flipped = nodes.map((_, i) => {
      const srcIdx = (curLen - 1 - i + curLen) % curLen;
      const srcCur = nodes[srcIdx];
      const prevIdx = (srcIdx - 1 + curLen) % curLen;
      const srcEdgeOwner = nodes[prevIdx];
      return {
        x: Math.round(-srcCur.x * 10) / 10,
        z: srcCur.z,
        ...(srcEdgeOwner.cx !== undefined && srcEdgeOwner.cz !== undefined
          ? {
              cx: Math.round(-srcEdgeOwner.cx * 10) / 10,
              cz: srcEdgeOwner.cz,
            }
          : {}),
      };
    });
    setActiveNodeIdx(0);
    commitNodes(flipped.length >= 3 ? flipped : next);
  };

  const handleRotate90 = () => {
    const next = nodes.map((n) => ({
      x: Math.round(-n.z * 10) / 10,
      z: Math.round(n.x * 10) / 10,
      ...(n.cx !== undefined && n.cz !== undefined
        ? {
            cx: Math.round(-n.cz * 10) / 10,
            cz: Math.round(n.cx * 10) / 10,
          }
        : {}),
    }));
    commitNodes(next);
  };

  const pathData = (() => {
    if (nodes.length === 0) return '';
    let d = `M ${nodes[0].x} ${nodes[0].z}`;
    for (let i = 0; i < nodes.length; i++) {
      const cur = nodes[i];
      const next = nodes[(i + 1) % nodes.length];
      if (cur.cx !== undefined && cur.cz !== undefined) {
        d += ` Q ${cur.cx} ${cur.cz} ${next.x} ${next.z}`;
      } else {
        d += ` L ${next.x} ${next.z}`;
      }
    }
    return `${d} Z`;
  })();

  const gridTicks: number[] = [];
  for (let g = -halfSpan + 10; g < halfSpan; g += 10) {
    gridTicks.push(g);
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900">
            Editor de Nodos y Curvas 2D · {partName} ({nodes.length} nodos)
          </div>
          <p className="text-[11px] text-slate-500">
            Arrastra nodos naranjas, puntos violetas para curvar un costado, o puntos azules (+) para sumar nodos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleApplyCurvedSidePreset}
            title="Aplica perfil con un costado recto y el otro curvo"
            className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-800 hover:bg-violet-100"
          >
            <Spline className="w-3 h-3" />
            Lado curvo
          </button>
          <button
            type="button"
            onClick={handleFlipX}
            title="Invertir horizontalmente (lado curvo a la izquierda o derecha)"
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <FlipHorizontal2 className="w-3 h-3" />
            Invertir
          </button>
          <button
            type="button"
            onClick={handleRotate90}
            title="Rotar contorno 90°"
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <RotateCw className="w-3 h-3" />
            90°
          </button>
          <button
            type="button"
            onClick={() => handleInsertAfter(safeIdx)}
            className="inline-flex items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
          >
            <Plus className="w-3 h-3" />
            Crear nodo
          </button>
          <button
            type="button"
            disabled={nodes.length <= 3}
            onClick={() => handleRemoveNode(safeIdx)}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" />
            Quitar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        <div className="sm:col-span-7">
          <svg
            ref={svgRef}
            viewBox={`${-halfSpan} ${-halfSpan} ${viewBoxSize} ${viewBoxSize}`}
            onPointerMove={(e) => {
              if (!dragTarget) return;
              const pt = clientToMm(e.clientX, e.clientY, e.shiftKey);
              if (dragTarget.kind === 'vertex') {
                const next = nodes.map((n, i) =>
                  i === dragTarget.index ? { ...n, x: pt.x, z: pt.z } : n
                );
                commitNodes(next);
              } else {
                const next = nodes.map((n, i) =>
                  i === dragTarget.index ? { ...n, cx: pt.x, cz: pt.z } : n
                );
                commitNodes(next);
              }
            }}
            onPointerUp={() => setDragTarget(null)}
            onPointerLeave={() => setDragTarget(null)}
            className="w-full h-56 rounded-lg border border-slate-200 bg-slate-50 touch-none select-none cursor-crosshair"
          >
            {/* 10mm grid */}
            {gridTicks.map((t) => (
              <g key={t}>
                <line
                  x1={t}
                  y1={-halfSpan}
                  x2={t}
                  y2={halfSpan}
                  stroke={t === 0 ? '#94a3b8' : '#e2e8f0'}
                  strokeWidth={t === 0 ? 0.6 : 0.35}
                />
                <line
                  x1={-halfSpan}
                  y1={t}
                  x2={halfSpan}
                  y2={t}
                  stroke={t === 0 ? '#94a3b8' : '#e2e8f0'}
                  strokeWidth={t === 0 ? 0.6 : 0.35}
                />
              </g>
            ))}

            {/* Contour path with straight + quadratic curve edges */}
            <path
              d={pathData}
              fill={
                isCutter
                  ? 'rgba(239, 68, 68, 0.18)'
                  : 'rgba(234, 88, 12, 0.18)'
              }
              stroke={isCutter ? '#dc2626' : '#ea580c'}
              strokeWidth={1.15}
              strokeLinejoin="round"
            />

            {/* Quadratic curve tangent lines + violet control handles */}
            {nodes.map((node, idx) => {
              if (node.cx === undefined || node.cz === undefined) return null;
              const next = nodes[(idx + 1) % nodes.length];
              const r = Math.max(2.1, viewBoxSize * 0.024);
              return (
                <g key={`curve_${idx}`}>
                  <line
                    x1={node.x}
                    y1={node.z}
                    x2={node.cx}
                    y2={node.cz}
                    stroke="#7c3aed"
                    strokeWidth={0.55}
                    strokeDasharray="1.6 1.2"
                  />
                  <line
                    x1={node.cx}
                    y1={node.cz}
                    x2={next.x}
                    y2={next.z}
                    stroke="#7c3aed"
                    strokeWidth={0.55}
                    strokeDasharray="1.6 1.2"
                  />
                  <circle
                    cx={node.cx}
                    cy={node.cz}
                    r={r}
                    fill="#7c3aed"
                    stroke="#ffffff"
                    strokeWidth={0.6}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setActiveNodeIdx(idx);
                      setDragTarget({ kind: 'curve', index: idx });
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  />
                </g>
              );
            })}

            {/* Edge midpoint "+" insert handles */}
            {nodes.map((node, idx) => {
              const next = nodes[(idx + 1) % nodes.length];
              const mid = edgeMidpoint(node, next);
              return (
                <g
                  key={`mid_${idx}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleInsertAfter(idx);
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    cx={mid.x}
                    cy={mid.z}
                    r={Math.max(1.75, viewBoxSize * 0.019)}
                    fill="#2563eb"
                    stroke="#ffffff"
                    strokeWidth={0.5}
                  />
                </g>
              );
            })}

            {/* Vertex nodes */}
            {nodes.map((node, idx) => {
              const isSelected = idx === safeIdx;
              const r = Math.max(2.3, viewBoxSize * 0.028);
              return (
                <g
                  key={`node_${idx}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setActiveNodeIdx(idx);
                    setDragTarget({ kind: 'vertex', index: idx });
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <circle
                    cx={node.x}
                    cy={node.z}
                    r={r}
                    fill={isSelected ? '#0f172a' : '#ea580c'}
                    stroke="#ffffff"
                    strokeWidth={0.7}
                  />
                  <text
                    x={node.x + r + 1}
                    y={node.z - 1}
                    fontSize={Math.max(3.2, viewBoxSize * 0.04)}
                    fill="#334155"
                    fontFamily="monospace"
                    pointerEvents="none"
                  >
                    {idx + 1}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="sm:col-span-5 space-y-2 text-xs">
          {activeNode && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  Nodo #{safeIdx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleCurveEdge(safeIdx)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                    activeHasCurve
                      ? 'border-violet-600 bg-violet-600 text-white'
                      : 'border-violet-300 bg-white text-violet-800 hover:bg-violet-50'
                  }`}
                >
                  <Spline className="w-3 h-3" />
                  {activeHasCurve ? 'Enderezar tramo' : 'Curvar tramo'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label>
                  <span className="text-slate-600">Pos X (mm)</span>
                  <input
                    type="number"
                    min={-105}
                    max={105}
                    step={0.5}
                    value={activeNode.x}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 0;
                      commitNodes(
                        nodes.map((n, i) =>
                          i === safeIdx ? { ...n, x: v } : n
                        )
                      );
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                  />
                </label>
                <label>
                  <span className="text-slate-600">Pos Z (mm)</span>
                  <input
                    type="number"
                    min={-105}
                    max={105}
                    step={0.5}
                    value={activeNode.z}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 0;
                      commitNodes(
                        nodes.map((n, i) =>
                          i === safeIdx ? { ...n, z: v } : n
                        )
                      );
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                  />
                </label>
              </div>

              {activeHasCurve && (
                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-slate-200">
                  <label>
                    <span className="text-violet-700 font-medium">
                      Curva X (mm)
                    </span>
                    <input
                      type="number"
                      min={-105}
                      max={105}
                      step={0.5}
                      value={activeNode.cx ?? 0}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 0;
                        commitNodes(
                          nodes.map((n, i) =>
                            i === safeIdx ? { ...n, cx: v } : n
                          )
                        );
                      }}
                      className="mt-0.5 w-full rounded border border-violet-300 bg-white px-1.5 py-1 font-mono-tabular"
                    />
                  </label>
                  <label>
                    <span className="text-violet-700 font-medium">
                      Curva Z (mm)
                    </span>
                    <input
                      type="number"
                      min={-105}
                      max={105}
                      step={0.5}
                      value={activeNode.cz ?? 0}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 0;
                        commitNodes(
                          nodes.map((n, i) =>
                            i === safeIdx ? { ...n, cz: v } : n
                          )
                        );
                      }}
                      className="mt-0.5 w-full rounded border border-violet-300 bg-white px-1.5 py-1 font-mono-tabular"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
            {nodes.map((n, idx) => (
              <button
                key={`chip_${idx}`}
                type="button"
                onClick={() => setActiveNodeIdx(idx)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono-tabular border ${
                  idx === safeIdx
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : n.cx !== undefined
                      ? 'border-violet-300 bg-violet-50 text-violet-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                N{idx + 1} ({n.x}, {n.z}){n.cx !== undefined ? ' ~' : ''}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
