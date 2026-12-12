import { ChangeEvent, PointerEvent, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ImagePlus,
  Maximize2,
  RotateCcw,
} from 'lucide-react';
import {
  FilamentMaterial,
  ImageBaseShape,
  ImageCropRect,
  ImageReliefMode,
  ImageReliefSettings,
} from '../types/studio';
import { fileToCompactDataUrl } from '../utils/imageTo3D';

interface ImageTo3DPanelProps {
  imageName: string | null;
  imageDataUrl: string | null;
  crop: ImageCropRect;
  settings: ImageReliefSettings;
  material: FilamentMaterial;
  onImageLoaded: (name: string, dataUrl: string) => void;
  onCropChange: (crop: ImageCropRect) => void;
  onSettingsChange: (next: ImageReliefSettings) => void;
  onMaterialChange: (mat: FilamentMaterial) => void;
  onSaveProject: () => void;
}

type DragMode =
  | { type: 'draw'; startX: number; startY: number }
  | { type: 'move'; startX: number; startY: number; orig: ImageCropRect }
  | {
      type: 'resize';
      corner: 'nw' | 'ne' | 'sw' | 'se';
      startX: number;
      startY: number;
      orig: ImageCropRect;
    };

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

export function ImageTo3DPanel({
  imageName,
  imageDataUrl,
  crop,
  settings,
  material,
  onImageLoaded,
  onCropChange,
  onSettingsChange,
  onMaterialChange,
  onSaveProject,
}: ImageTo3DPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragMode | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const processFile = async (file: File) => {
    setUploadError(null);
    const lower = file.name.toLowerCase();
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|svg)$/i.test(lower);
    if (!isImage) {
      setUploadError(
        'Selecciona una imagen válida (.JPG, .JPEG, .PNG o .WEBP).'
      );
      return;
    }

    try {
      const compactUrl = await fileToCompactDataUrl(file, 900);
      onImageLoaded(file.name, compactUrl);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar la imagen seleccionada.'
      );
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await processFile(file);
    e.target.value = '';
  };

  const getNormPoint = (e: PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    };
  };

  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormPoint(e);

    const insideCrop =
      pt.x >= crop.x &&
      pt.x <= crop.x + crop.w &&
      pt.y >= crop.y &&
      pt.y <= crop.y + crop.h;

    if (insideCrop && !(crop.w > 0.96 && crop.h > 0.96)) {
      dragRef.current = {
        type: 'move',
        startX: pt.x,
        startY: pt.y,
        orig: { ...crop },
      };
    } else {
      dragRef.current = { type: 'draw', startX: pt.x, startY: pt.y };
    }
  };

  const handleCornerPointerDown = (
    corner: 'nw' | 'ne' | 'sw' | 'se',
    e: PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    stageRef.current?.setPointerCapture(e.pointerId);
    const pt = getNormPoint(e as unknown as PointerEvent<HTMLDivElement>);
    dragRef.current = {
      type: 'resize',
      corner,
      startX: pt.x,
      startY: pt.y,
      orig: { ...crop },
    };
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = getNormPoint(e);
    const minSize = 0.06;

    if (drag.type === 'draw') {
      const x1 = Math.min(drag.startX, pt.x);
      const y1 = Math.min(drag.startY, pt.y);
      const x2 = Math.max(drag.startX, pt.x);
      const y2 = Math.max(drag.startY, pt.y);
      const w = Math.max(minSize, x2 - x1);
      const h = Math.max(minSize, y2 - y1);
      onCropChange({
        x: clamp(x1, 0, 1 - minSize),
        y: clamp(y1, 0, 1 - minSize),
        w: Math.min(w, 1 - clamp(x1, 0, 1 - minSize)),
        h: Math.min(h, 1 - clamp(y1, 0, 1 - minSize)),
      });
    } else if (drag.type === 'move') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      onCropChange({
        x: clamp(drag.orig.x + dx, 0, 1 - drag.orig.w),
        y: clamp(drag.orig.y + dy, 0, 1 - drag.orig.h),
        w: drag.orig.w,
        h: drag.orig.h,
      });
    } else if (drag.type === 'resize') {
      const o = drag.orig;
      let left = o.x;
      let top = o.y;
      let right = o.x + o.w;
      let bottom = o.y + o.h;

      if (drag.corner === 'nw' || drag.corner === 'sw') {
        left = clamp(pt.x, 0, right - minSize);
      }
      if (drag.corner === 'ne' || drag.corner === 'se') {
        right = clamp(pt.x, left + minSize, 1);
      }
      if (drag.corner === 'nw' || drag.corner === 'ne') {
        top = clamp(pt.y, 0, bottom - minSize);
      }
      if (drag.corner === 'sw' || drag.corner === 'se') {
        bottom = clamp(pt.y, top + minSize, 1);
      }

      onCropChange({
        x: left,
        y: top,
        w: right - left,
        h: bottom - top,
      });
    }
  };

  const handleStagePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/svg+xml,.jpg,.jpeg,.png"
        onChange={handleFileChange}
        className="hidden"
      />

      {!imageDataUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file) await processFile(file);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            isDraggingFile
              ? 'border-orange-500 bg-orange-50/70'
              : 'border-slate-300 bg-slate-50 hover:border-orange-400 hover:bg-orange-50/30'
          }`}
        >
          <ImagePlus className="w-8 h-8 text-orange-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900">
            Subir imagen .JPG o .PNG
          </p>
          <p className="text-xs text-slate-600 mt-1">
            Haz clic o arrastra el logo de tu empresa o una foto para convertir todo o una parte en llavero o placa 3D imprimible.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Interactive Crop Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 truncate max-w-[200px]">
              {imageName || 'Imagen cargada'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCropChange({ x: 0, y: 0, w: 1, h: 1 })}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Maximize2 className="w-3 h-3" />
                Seleccionar todo
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-3 h-3" />
                Cambiar JPG
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-900/5 p-2 flex flex-col items-center">
            <div
              ref={stageRef}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
              className="relative inline-block select-none touch-none cursor-crosshair overflow-hidden rounded"
            >
              <img
                src={imageDataUrl}
                alt="Vista previa para recorte 3D"
                draggable={false}
                className="block max-h-[220px] w-auto max-w-full object-contain pointer-events-none"
              />
              {/* Darkened outside overlay */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(to right, rgba(15,23,42,0.55) ${crop.x * 100}%, transparent ${crop.x * 100}% ${(crop.x + crop.w) * 100}%, rgba(15,23,42,0.55) ${(crop.x + crop.w) * 100}%)`,
                }}
              />
              {/* Active selection box */}
              <div
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.w * 100}%`,
                  height: `${crop.h * 100}%`,
                }}
                className="absolute border-2 border-orange-500 shadow-[0_0_0_9999px_rgba(15,23,42,0.38)] pointer-events-none"
              >
                <button
                  type="button"
                  aria-label="Ajustar esquina superior izquierda"
                  onPointerDown={(e) => handleCornerPointerDown('nw', e)}
                  className="pointer-events-auto absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-sm bg-orange-600 border border-white cursor-nwse-resize"
                />
                <button
                  type="button"
                  aria-label="Ajustar esquina superior derecha"
                  onPointerDown={(e) => handleCornerPointerDown('ne', e)}
                  className="pointer-events-auto absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-orange-600 border border-white cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="Ajustar esquina inferior izquierda"
                  onPointerDown={(e) => handleCornerPointerDown('sw', e)}
                  className="pointer-events-auto absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 rounded-sm bg-orange-600 border border-white cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="Ajustar esquina inferior derecha"
                  onPointerDown={(e) => handleCornerPointerDown('se', e)}
                  className="pointer-events-auto absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-orange-600 border border-white cursor-nwse-resize"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-600 mt-1.5 text-center">
              Arrastra sobre la imagen para recortar solo una parte del logo o usa las esquinas ({Math.round(crop.w * 100)}% × {Math.round(crop.h * 100)}%).
            </p>
          </div>

          {/* Shape & Relief Mode */}
          <div className="space-y-3 pt-1">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Formato de pieza
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['keychain_rect', 'Llavero Rect.'],
                    ['keychain_round', 'Llavero Redondo'],
                    ['plaque', 'Placa / Sello'],
                  ] as [ImageBaseShape, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      onSettingsChange({ ...settings, baseShape: id })
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      settings.baseShape === id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tipo de relieve
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      ['logo', 'Logo / Texto'],
                      ['grayscale', 'Foto 3D'],
                    ] as [ImageReliefMode, string][]
                  ).map(([modeId, label]) => (
                    <button
                      key={modeId}
                      type="button"
                      onClick={() =>
                        onSettingsChange({ ...settings, reliefMode: modeId })
                      }
                      className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                        settings.reliefMode === modeId
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {settings.baseShape !== 'plaque' && (
                <div>
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">
                    Posición del ojal
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['left', 'Izquierda'],
                        ['top', 'Arriba'],
                      ] as const
                    ).map(([side, label]) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() =>
                          onSettingsChange({ ...settings, ringSide: side })
                        }
                        className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                          settings.ringSide === side
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">Tamaño máximo</span>
                  <span className="font-mono-tabular font-medium text-slate-900">
                    {settings.maxSizeMm} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={35}
                  max={160}
                  value={settings.maxSizeMm}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      maxSizeMm: Number(e.target.value),
                    })
                  }
                  className="w-full accent-orange-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">Grosor base</span>
                    <span className="font-mono-tabular font-medium text-slate-900">
                      {settings.baseHeightMm} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.4}
                    max={5}
                    step={0.2}
                    value={settings.baseHeightMm}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        baseHeightMm: Number(e.target.value),
                      })
                    }
                    className="w-full accent-orange-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">Relieve</span>
                    <span className="font-mono-tabular font-medium text-slate-900">
                      {settings.reliefHeightMm} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={4}
                    step={0.2}
                    value={settings.reliefHeightMm}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        reliefHeightMm: Number(e.target.value),
                      })
                    }
                    className="w-full accent-orange-600"
                  />
                </div>
              </div>

              {settings.reliefMode === 'logo' && (
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">
                      Sensibilidad de detección (umbral)
                    </span>
                    <span className="font-mono-tabular font-medium text-slate-900">
                      {settings.threshold}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={235}
                    value={settings.threshold}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        threshold: Number(e.target.value),
                      })
                    }
                    className="w-full accent-orange-600"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.invert}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        invert: e.target.checked,
                      })
                    }
                    className="accent-orange-600 rounded"
                  />
                  <span>Invertir fondo / logo</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.smoothEdges}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        smoothEdges: e.target.checked,
                      })
                    }
                    className="accent-orange-600 rounded"
                  />
                  <span>Suavizar bordes JPG</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-medium text-slate-700">
                  Filamento:
                </span>
                {(['PLA', 'PLA+', 'PETG'] as FilamentMaterial[]).map((mat) => (
                  <button
                    key={mat}
                    type="button"
                    onClick={() => onMaterialChange(mat)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                      material === mat
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {mat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onSaveProject}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-800 hover:bg-orange-100 transition-colors"
            >
              <BookmarkPlus className="w-4 h-4 text-orange-600" />
              Guardar en Proyectos
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {uploadError}
        </div>
      )}
    </div>
  );
}
