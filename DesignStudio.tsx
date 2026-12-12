import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  BookmarkPlus,
  Box,
  Check,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  FolderOpen,
  Layers,
  MinusCircle,
  Pentagon,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  AiModelDesign,
  BoundingDimensions,
  FilamentMaterial,
  ImageCropRect,
  ImageReliefProjectData,
  ImageReliefSettings,
  ParametricParams,
  ParametricPresetId,
  PartShape,
  PrintablePart,
  SavedProject,
} from '../types/studio';
import {
  PARAMETRIC_PRESETS,
  buildParametricDesign,
} from '../utils/parametricModels';
import {
  centerPartsConcentric,
  centerPartsOnBed,
  convertPartToPolygonNodes,
  createNewSubPart,
  scaleDesignParts,
  separatePartsToBed,
  splitPartsVertically,
} from '../utils/customPartBuilder';
import {
  DEFAULT_IMAGE_RELIEF_SETTINGS,
  buildImageReliefDesign,
  buildImageReliefGeometries,
  loadImageElement,
} from '../utils/imageTo3D';
import { postJson } from '../utils/apiClient';
import {
  BedViewport3D,
  BedViewportHandle,
  CustomMeshEntry,
  ExternalTransform,
  FreehandDims,
} from './BedViewport3D';
import { ImageTo3DPanel } from './ImageTo3DPanel';
import { NodeContourEditor } from './NodeContourEditor';
import { SlicerRecipeGuide } from './SlicerRecipeGuide';
import { GcodeSliceResult } from '../utils/gcodeSlicer';

interface DesignStudioProps {
  loadedProject: SavedProject | null;
  savedCount: number;
  onSaveProject: (payload: {
    existingId?: string;
    name: string;
    notes: string;
    mode: 'ai' | 'parametric' | 'image';
    presetId: ParametricPresetId;
    params: ParametricParams;
    aiPrompt: string;
    material: FilamentMaterial;
    filamentColor: string;
    design: AiModelDesign;
    bounds: BoundingDimensions;
    imageRelief?: ImageReliefProjectData;
  }) => SavedProject;
  onOpenProjectsTab: () => void;
  onOpenGuide?: () => void;
}

const FILAMENT_SWATCHES = [
  { name: 'Naranja Taller', hex: '#ea580c' },
  { name: 'Gris Grafito', hex: '#334155' },
  { name: 'Azul Cobalto', hex: '#2563eb' },
  { name: 'Verde Bosque', hex: '#15803d' },
  { name: 'Blanco Marfil', hex: '#e2e8f0' },
];

const QUICK_AI_PROMPTS = [
  'Tope para barral extensible del barrefondo de piscina de 30mm con alas para apoyar en el borde',
  'Soporte vertical para 2 controles de consola con base ancha',
  'Organizador de escritorio para 4 lápices y tarjetas',
  'Lámpara cilíndrica acanalada para vela LED de 40 mm',
];

export function DesignStudio({
  loadedProject,
  savedCount,
  onSaveProject,
  onOpenProjectsTab,
  onOpenGuide,
}: DesignStudioProps) {
  const viewportRef = useRef<BedViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(
    undefined
  );
  const [mode, setMode] = useState<'ai' | 'parametric' | 'image'>('parametric');
  const [aiPrompt, setAiPrompt] = useState(
    'Tope para barral extensible del barrefondo de la piscina, para que haga tope en el borde de la pileta y no caiga hasta conectar la manguera al skimmer'
  );
  const [material, setMaterial] = useState<FilamentMaterial>('PETG');
  const [filamentColor, setFilamentColor] = useState('#ea580c');
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [presetId, setPresetId] = useState<ParametricPresetId>(
    'pool_return_fountain'
  );
  const [params, setParams] = useState<ParametricParams>(
    PARAMETRIC_PRESETS[0].defaults
  );

  // Image-to-3D state
  const [imageName, setImageName] = useState<string | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [imageCrop, setImageCrop] = useState<ImageCropRect>({
    x: 0,
    y: 0,
    w: 1,
    h: 1,
  });
  const [imageSettings, setImageSettings] = useState<ImageReliefSettings>(
    DEFAULT_IMAGE_RELIEF_SETTINGS
  );
  const [customMeshes, setCustomMeshes] = useState<CustomMeshEntry[] | null>(
    null
  );

  const [aiDesign, setAiDesign] = useState<AiModelDesign>(() =>
    buildParametricDesign('pool_return_fountain', PARAMETRIC_PRESETS[0].defaults)
  );
  const [uploadedStlName, setUploadedStlName] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [externalTransform, setExternalTransform] = useState<ExternalTransform>({
    scalePct: 100,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
  });
  const [bounds, setBounds] = useState<BoundingDimensions>({
    x: 0,
    y: 0,
    z: 0,
    fitsEnder3: true,
  });
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [selectedPartIndices, setSelectedPartIndices] = useState<number[]>([]);
  const [includeBrim, setIncludeBrim] = useState(true);
  const [gcodeStatus, setGcodeStatus] = useState<{
    result?: GcodeSliceResult;
    error?: string;
  } | null>(null);

  interface DesignHistorySnapshot {
    mode: 'ai' | 'parametric' | 'image';
    presetId: ParametricPresetId;
    params: ParametricParams;
    aiDesign: AiModelDesign;
    externalTransform: ExternalTransform;
    imageCrop: ImageCropRect;
    imageSettings: ImageReliefSettings;
    selectedPartIndices: number[];
  }

  const [undoStack, setUndoStack] = useState<DesignHistorySnapshot[]>([]);
  const lastHistoryMetaRef = useRef<{ tag?: string; time: number }>({
    time: 0,
  });

  // Save project drawer state
  const [showSaveDrawer, setShowSaveDrawer] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNotes, setSaveNotes] = useState('');
  const [justSavedMsg, setJustSavedMsg] = useState<string | null>(null);

  const pushUndo = (tag?: string) => {
    const now = Date.now();
    const isBurstTag = tag === 'slider' || tag === 'subpart_input';
    if (
      isBurstTag &&
      lastHistoryMetaRef.current.tag === tag &&
      now - lastHistoryMetaRef.current.time < 650
    ) {
      lastHistoryMetaRef.current.time = now;
      return;
    }
    lastHistoryMetaRef.current = { tag, time: now };

    const snapshot: DesignHistorySnapshot = {
      mode,
      presetId,
      params: { ...params },
      aiDesign: {
        ...aiDesign,
        parts: aiDesign.parts.map((p) => ({ ...p })),
      },
      externalTransform: { ...externalTransform },
      imageCrop: { ...imageCrop },
      imageSettings: { ...imageSettings },
      selectedPartIndices: [...selectedPartIndices],
    };
    setUndoStack((prev) => [...prev.slice(-34), snapshot]);
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setMode(last.mode);
      setPresetId(last.presetId);
      setParams(last.params);
      setAiDesign(last.aiDesign);
      setExternalTransform(last.externalTransform);
      setImageCrop(last.imageCrop);
      setImageSettings(last.imageSettings);
      setSelectedPartIndices(last.selectedPartIndices);
      return prev.slice(0, -1);
    });
  };

  const undoCountRef = useRef(0);
  undoCountRef.current = undoStack.length;
  const handleUndoRef = useRef(handleUndo);
  handleUndoRef.current = handleUndo;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'z'
      ) {
        const active = document.activeElement;
        const isText =
          active instanceof HTMLTextAreaElement ||
          (active instanceof HTMLInputElement &&
            (active.type === 'text' || active.type === 'search'));
        if (isText) return;
        if (undoCountRef.current > 0) {
          e.preventDefault();
          handleUndoRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (
      !loadedProject ||
      loadedProject.mode === 'custom' ||
      loadedProject.mode === 'canvas'
    )
      return;
    viewportRef.current?.clearUploadedModel();
    setActiveProjectId(loadedProject.id);
    setMode(loadedProject.mode);
    setPresetId(loadedProject.presetId);
    setParams(loadedProject.params);
    setAiPrompt(loadedProject.aiPrompt);
    setMaterial(loadedProject.material);
    setFilamentColor(loadedProject.filamentColor);
    setAiDesign(loadedProject.design);
    setUndoStack([]);
    setSelectedPartIndices([]);
    if (loadedProject.mode === 'image' && loadedProject.imageRelief) {
      setImageName(loadedProject.imageRelief.imageName);
      setImageDataUrl(loadedProject.imageRelief.imageDataUrl);
      setImageCrop(loadedProject.imageRelief.crop);
      setImageSettings(loadedProject.imageRelief.settings);
    }
    setSaveName(loadedProject.name);
    setSaveNotes(loadedProject.notes);
    setShowSaveDrawer(false);
    setAiError(null);
  }, [loadedProject]);

  useEffect(() => {
    if (!imageDataUrl) {
      setImageEl(null);
      return;
    }
    let cancelled = false;
    loadImageElement(imageDataUrl)
      .then((img) => {
        if (!cancelled) setImageEl(img);
      })
      .catch(() => {
        if (!cancelled) setImageEl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [imageDataUrl]);

  useEffect(() => {
    if (mode !== 'image' || !imageEl) {
      setCustomMeshes(null);
      return;
    }
    const built = buildImageReliefGeometries(imageEl, imageCrop, imageSettings);
    setCustomMeshes(built.geometries);
    return () => {
      built.geometries.forEach((m) => m.geometry.dispose());
    };
  }, [mode, imageEl, imageCrop, imageSettings]);

  const activeDesign = useMemo<AiModelDesign>(() => {
    if (mode === 'parametric') {
      return buildParametricDesign(presetId, params);
    }
    if (mode === 'image' && imageName) {
      return buildImageReliefDesign(imageName, material, imageSettings);
    }
    return aiDesign;
  }, [mode, presetId, params, imageName, material, imageSettings, aiDesign]);

  const activePresetMeta = useMemo(
    () =>
      PARAMETRIC_PRESETS.find((p) => p.id === presetId) ?? PARAMETRIC_PRESETS[0],
    [presetId]
  );

  const handleGenerateWithAi = async (customPrompt?: string) => {
    const promptToSend = (customPrompt ?? aiPrompt).trim();
    if (!promptToSend) return;
    if (customPrompt) setAiPrompt(customPrompt);

    setLoadingAi(true);
    setAiError(null);
    viewportRef.current?.clearUploadedModel();

    try {
      const data = await postJson<AiModelDesign>('/api/ai/design', {
        prompt: promptToSend,
        material,
      });
      pushUndo('ai');
      setActiveProjectId(undefined);
      setSaveName('');
      setSaveNotes('');
      setMode('ai');
      setSelectedPartIndices([]);
      setAiDesign(data);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'No se pudo conectar con el servidor'
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const handleSelectPreset = (nextId: ParametricPresetId) => {
    const found = PARAMETRIC_PRESETS.find((p) => p.id === nextId);
    if (!found) return;
    pushUndo('preset');
    viewportRef.current?.clearUploadedModel();
    setActiveProjectId(undefined);
    setSaveName('');
    setSaveNotes('');
    setMode('parametric');
    setPresetId(nextId);
    setParams(found.defaults);
    setSelectedPartIndices([]);
  };

  const handleUploadStl = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExternalTransform({ scalePct: 100, rotX: 0, rotY: 0, rotZ: 0 });
    await viewportRef.current?.loadModelFile(file);
    setShowSaveDrawer(false);
    e.target.value = '';
  };

  const handleUploadedStatus = (name: string | null, err?: string | null) => {
    setUploadedStlName(name);
    setUploadNotice(err ?? null);
  };

  const handleFreehandResize = (nextDims: FreehandDims) => {
    pushUndo('freehand');
    if (uploadedStlName) {
      const baseX = Math.max(1, bounds.x || 1);
      const baseY = Math.max(1, bounds.y || 1);
      const baseZ = Math.max(1, bounds.z || 1);
      const rx = nextDims.widthMm / baseX;
      const ry = nextDims.depthMm / baseY;
      const rz = nextDims.heightMm / baseZ;
      const pickedRatio =
        Math.abs(rx - 1) >= Math.abs(ry - 1) &&
        Math.abs(rx - 1) >= Math.abs(rz - 1)
          ? rx
          : Math.abs(ry - 1) >= Math.abs(rz - 1)
            ? ry
            : rz;
      setExternalTransform((prev) => ({
        ...prev,
        scalePct: Math.max(
          25,
          Math.min(200, Math.round(prev.scalePct * pickedRatio))
        ),
      }));
      return;
    }

    if (mode === 'image') {
      setImageSettings((prev) => ({
        ...prev,
        maxSizeMm: Math.max(35, Math.min(180, nextDims.widthMm)),
        reliefHeightMm: Math.max(
          0.6,
          Math.min(
            6,
            Math.round((nextDims.heightMm - prev.baseHeightMm) * 10) / 10
          )
        ),
      }));
      return;
    }

    if (mode === 'parametric') {
      if (presetId === 'pool_return_fountain') {
        setParams((prev) => ({
          ...prev,
          depth: Math.max(80, Math.min(170, Math.round(nextDims.widthMm))),
          height: Math.max(65, Math.min(135, Math.round(nextDims.heightMm))),
        }));
        return;
      }
      if (presetId === 'pool_pole_stop') {
        setParams((prev) => ({
          ...prev,
          depth: Math.max(65, Math.min(130, Math.round(nextDims.depthMm))),
          height: Math.max(18, Math.min(55, Math.round(nextDims.heightMm))),
        }));
        return;
      }
      setParams((prev) => ({
        ...prev,
        width: Math.max(20, Math.min(200, Math.round(nextDims.widthMm))),
        depth: Math.max(20, Math.min(200, Math.round(nextDims.depthMm))),
        height: Math.max(2, Math.min(200, Math.round(nextDims.heightMm))),
      }));
      return;
    }

    setAiDesign((prev) => ({
      ...prev,
      parts: scaleDesignParts(prev.parts, bounds, nextDims),
    }));
  };

  const getEditableDesign = (): AiModelDesign =>
    mode === 'parametric'
      ? buildParametricDesign(presetId, params)
      : aiDesign;

  const handleBatchPartTransform = (
    updates: Array<{ index: number; patch: Partial<PrintablePart> }>,
    pushTag = 'gizmo'
  ) => {
    if (updates.length === 0) return;
    pushUndo(pushTag);
    const map = new Map(updates.map((u) => [u.index, u.patch]));
    const source = getEditableDesign();
    if (mode === 'parametric') setMode('ai');
    setAiDesign({
      ...source,
      parts: source.parts.map((p, i) => {
        const patch = map.get(i);
        return patch ? { ...p, ...patch } : p;
      }),
    });
  };

  const handleBatchSetSelectedProperty = (
    buildPatch: (part: PrintablePart) => Partial<PrintablePart>
  ) => {
    const source = getEditableDesign();
    const valid = selectedPartIndices.filter(
      (i) => i >= 0 && i < source.parts.length
    );
    if (valid.length === 0) return;
    const updates = valid.map((idx) => ({
      index: idx,
      patch: buildPatch(source.parts[idx]),
    }));
    handleBatchPartTransform(updates, 'subpart_input');
  };

  const handleAddSubPart = (shape: PartShape) => {
    pushUndo('add_part');
    const source = getEditableDesign();
    const nextIdx = source.parts.length;
    if (mode === 'parametric') setMode('ai');
    setAiDesign({
      ...source,
      parts: [...source.parts, createNewSubPart(shape, source.parts.length)],
    });
    setSelectedPartIndices([nextIdx]);
  };

  const handleDeleteSelectedParts = (indices: number[]) => {
    const source = getEditableDesign();
    const validSet = new Set(
      indices.filter((i) => i >= 0 && i < source.parts.length)
    );
    if (validSet.size === 0 || source.parts.length - validSet.size < 1) return;
    pushUndo('delete_parts');
    if (mode === 'parametric') setMode('ai');
    setAiDesign({
      ...source,
      parts: source.parts.filter((_, i) => !validSet.has(i)),
    });
    setSelectedPartIndices([]);
  };

  const handleSplitParts = (indices: number[]) => {
    const source = getEditableDesign();
    const valid = indices.filter((i) => i >= 0 && i < source.parts.length);
    if (valid.length === 0) return;
    pushUndo('split_parts');
    const { nextParts, nextSelectedIndices } = splitPartsVertically(
      source.parts,
      valid,
      0.5
    );
    if (mode === 'parametric') setMode('ai');
    setAiDesign({ ...source, parts: nextParts });
    setSelectedPartIndices(nextSelectedIndices);
  };

  const handleSeparateParts = (indices: number[]) => {
    const source = getEditableDesign();
    const valid = indices.filter((i) => i >= 0 && i < source.parts.length);
    if (valid.length === 0) return;
    pushUndo('separate_parts');
    if (mode === 'parametric') setMode('ai');
    setAiDesign({
      ...source,
      parts: separatePartsToBed(source.parts, valid),
    });
  };

  const handleCenterParts = (
    indices: number[],
    centerMode: 'concentric' | 'bed'
  ) => {
    const source = getEditableDesign();
    const valid = indices.filter((i) => i >= 0 && i < source.parts.length);
    if (valid.length === 0) return;
    pushUndo('center_parts');
    if (mode === 'parametric') setMode('ai');
    setAiDesign({
      ...source,
      parts:
        centerMode === 'concentric'
          ? centerPartsConcentric(source.parts, valid)
          : centerPartsOnBed(source.parts, valid),
    });
  };

  const handleCopyExternalPrompt = async () => {
    try {
      await navigator.clipboard.writeText(activeDesign.externalAiPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard blocked in restricted frames
    }
  };

  const currentImageReliefPayload = (): ImageReliefProjectData | undefined => {
    if (mode !== 'image' || !imageDataUrl || !imageName) return undefined;
    return {
      imageName,
      imageDataUrl,
      crop: imageCrop,
      settings: imageSettings,
    };
  };

  const handleQuickSave = () => {
    const cleanName = saveName.trim() || activeDesign.title;
    const saved = onSaveProject({
      existingId: activeProjectId,
      name: cleanName,
      notes: saveNotes.trim(),
      mode,
      presetId,
      params,
      aiPrompt,
      material,
      filamentColor,
      design: activeDesign,
      bounds,
      imageRelief: currentImageReliefPayload(),
    });
    setActiveProjectId(saved.id);
    setSaveName(saved.name);
    setShowSaveDrawer(false);
    setJustSavedMsg(`Guardado en Mis Proyectos: "${saved.name}"`);
    setTimeout(() => setJustSavedMsg(null), 5000);
  };

  const handleConfirmSave = (asNew: boolean) => {
    const cleanName = saveName.trim() || activeDesign.title;
    const saved = onSaveProject({
      existingId: asNew ? undefined : activeProjectId,
      name: cleanName,
      notes: saveNotes.trim(),
      mode,
      presetId,
      params,
      aiPrompt,
      material,
      filamentColor,
      design: activeDesign,
      bounds,
      imageRelief: currentImageReliefPayload(),
    });
    setActiveProjectId(saved.id);
    setSaveName(saved.name);
    setShowSaveDrawer(false);
    setJustSavedMsg(`Guardado en Mis Proyectos: "${saved.name}"`);
    setTimeout(() => setJustSavedMsg(null), 5000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Workbench Column */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="space-y-3 mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Constructor STL para Ender 3 Pro
            </h2>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('parametric')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'parametric'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Plantillas Base
              </button>
              <button
                type="button"
                onClick={() => {
                  viewportRef.current?.clearUploadedModel();
                  setMode('image');
                }}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'image'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Imagen JPG a 3D
              </button>
              <button
                type="button"
                onClick={() => setMode('ai')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'ai'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Generar con IA
              </button>
            </div>
          </div>

          {mode === 'image' ? (
            <ImageTo3DPanel
              imageName={imageName}
              imageDataUrl={imageDataUrl}
              crop={imageCrop}
              settings={imageSettings}
              material={material}
              onImageLoaded={(name, dataUrl) => {
                viewportRef.current?.clearUploadedModel();
                setActiveProjectId(undefined);
                setSaveName('');
                setSaveNotes('');
                setImageName(name);
                setImageDataUrl(dataUrl);
                setImageCrop({ x: 0, y: 0, w: 1, h: 1 });
              }}
              onCropChange={setImageCrop}
              onSettingsChange={setImageSettings}
              onMaterialChange={setMaterial}
              onSaveProject={handleQuickSave}
            />
          ) : mode === 'ai' ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="ai-prompt-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Describe la pieza que quieres crear (en español)
                </label>
                <textarea
                  id="ai-prompt-input"
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Ej.: Soporte para celular con espacio para cable y base ancha..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-medium text-slate-700">
                  Filamento:
                </label>
                {(['PLA', 'PLA+', 'PETG'] as FilamentMaterial[]).map((mat) => (
                  <button
                    key={mat}
                    type="button"
                    onClick={() => setMaterial(mat)}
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

              <button
                type="button"
                disabled={loadingAi}
                onClick={() => handleGenerateWithAi()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {loadingAi
                  ? 'Construyendo geometría 3D...'
                  : 'Crear Modelo 3D Imprimible'}
              </button>

              {aiError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 space-y-1.5">
                  <p>{aiError}</p>
                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        viewportRef.current?.clearUploadedModel();
                        setMode('image');
                      }}
                      className="font-semibold underline text-red-800 hover:text-red-900"
                    >
                      Crear llavero o placa desde tu logo .JPG / .PNG ahora
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectPreset('pool_pole_stop')}
                      className="font-semibold underline text-red-800 hover:text-red-900"
                    >
                      Abrir plantilla lista de Tope Barral Piscina (.STL inmediato)
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-600 mb-2">
                  Ideas listas para probar:
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {QUICK_AI_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      disabled={loadingAi}
                      onClick={() => handleGenerateWithAi(sample)}
                      className="text-left text-xs text-slate-700 hover:text-orange-700 hover:bg-orange-50/60 px-2.5 py-1.5 rounded-md border border-slate-200 transition-colors"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {PARAMETRIC_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`text-left p-2.5 rounded-lg border transition-colors ${
                      presetId === preset.id
                        ? 'border-orange-600 bg-orange-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                      {preset.subtitle}
                    </div>
                  </button>
                ))}
              </div>

              {presetId !== 'level_test' && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {presetId === 'pool_return_fountain' && (
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-600">
                        Medida de rosca de retorno de piscina:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '1" (32.8 mm)', dia: 32.8 },
                          { label: '1½" Estándar (47.4 mm)', dia: 47.4 },
                          { label: '2" (59.0 mm)', dia: 59.0 },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              pushUndo('slider');
                              setParams((prev) => ({
                                ...prev,
                                width: opt.dia,
                              }));
                            }}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                              Math.abs(params.width - opt.dia) < 0.25
                                ? 'border-orange-600 bg-orange-50 text-orange-800 font-semibold'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">
                        {activePresetMeta.widthLabel ?? 'Ancho (X)'}
                      </span>
                      <span className="font-mono-tabular font-medium text-slate-900">
                        {params.width} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={activePresetMeta.widthMin ?? 25}
                      max={activePresetMeta.widthMax ?? 190}
                      step={activePresetMeta.widthStep ?? 1}
                      value={params.width}
                      onChange={(e) => {
                        pushUndo('slider');
                        setParams((prev) => ({
                          ...prev,
                          width: Number(e.target.value),
                        }));
                      }}
                      className="w-full accent-orange-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">
                        {activePresetMeta.depthLabel ?? 'Profundidad (Y)'}
                      </span>
                      <span className="font-mono-tabular font-medium text-slate-900">
                        {params.depth} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={activePresetMeta.depthMin ?? 20}
                      max={activePresetMeta.depthMax ?? 190}
                      value={params.depth}
                      onChange={(e) => {
                        pushUndo('slider');
                        setParams((prev) => ({
                          ...prev,
                          depth: Number(e.target.value),
                        }));
                      }}
                      className="w-full accent-orange-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">
                        {activePresetMeta.heightLabel ??
                          (presetId === 'pool_pole_stop'
                            ? 'Largo del collar en el caño'
                            : 'Altura (Z)')}
                      </span>
                      <span className="font-mono-tabular font-medium text-slate-900">
                        {params.height} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={
                        activePresetMeta.heightMin ??
                        (presetId === 'pool_pole_stop' ? 18 : 3)
                      }
                      max={
                        activePresetMeta.heightMax ??
                        (presetId === 'pool_pole_stop' ? 55 : 180)
                      }
                      value={params.height}
                      onChange={(e) => {
                        pushUndo('slider');
                        setParams((prev) => ({
                          ...prev,
                          height: Number(e.target.value),
                        }));
                      }}
                      className="w-full accent-orange-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">
                        {activePresetMeta.thicknessLabel ?? 'Grosor de pared / base'}
                      </span>
                      <span className="font-mono-tabular font-medium text-slate-900">
                        {params.thickness} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={
                        activePresetMeta.thicknessMin ??
                        (presetId === 'pool_pole_stop' ? 3.5 : 2)
                      }
                      max={activePresetMeta.thicknessMax ?? 10}
                      step={0.2}
                      value={params.thickness}
                      onChange={(e) => {
                        pushUndo('slider');
                        setParams((prev) => ({
                          ...prev,
                          thickness: Number(e.target.value),
                        }));
                      }}
                      className="w-full accent-orange-600"
                    />
                  </div>

                  {activePresetMeta.supportsAngle && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-600">
                          {activePresetMeta.angleLabel ?? 'Ángulo de apoyo'}
                        </span>
                        <span className="font-mono-tabular font-medium text-slate-900">
                          {params.angleDeg}
                          {presetId === 'pool_return_fountain' ? ' mm' : '°'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={activePresetMeta.angleMin ?? 45}
                        max={activePresetMeta.angleMax ?? 80}
                        step={activePresetMeta.angleStep ?? 1}
                        value={params.angleDeg}
                        onChange={(e) => {
                          pushUndo('slider');
                          setParams((prev) => ({
                            ...prev,
                            angleDeg: Number(e.target.value),
                          }));
                        }}
                        className="w-full accent-orange-600"
                      />
                    </div>
                  )}

                  {activePresetMeta.supportsSlotSpan && (
                    <div className="rounded-lg border border-orange-200 bg-orange-50/40 p-2.5 space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">
                          {activePresetMeta.slotSpanLabel ?? 'Largo de la ranura'}
                        </span>
                        <span className="font-mono-tabular font-semibold text-orange-800">
                          {params.slotSpanDeg ?? 100}° (~
                          {Math.round(
                            Math.max(20, params.depth * 0.45) *
                              (((params.slotSpanDeg ?? 100) * Math.PI) / 180)
                          )}{' '}
                          mm)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={activePresetMeta.slotSpanMin ?? 40}
                        max={activePresetMeta.slotSpanMax ?? 150}
                        step={activePresetMeta.slotSpanStep ?? 5}
                        value={params.slotSpanDeg ?? 100}
                        onChange={(e) => {
                          pushUndo('slider');
                          setParams((prev) => ({
                            ...prev,
                            slotSpanDeg: Number(e.target.value),
                          }));
                        }}
                        className="w-full accent-orange-600"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: 'Corta (70°)', deg: 70 },
                          { label: 'Estándar (100°)', deg: 100 },
                          { label: 'Larga (135°)', deg: 135 },
                        ].map((opt) => (
                          <button
                            key={opt.deg}
                            type="button"
                            onClick={() => {
                              pushUndo('slider');
                              setParams((prev) => ({
                                ...prev,
                                slotSpanDeg: opt.deg,
                              }));
                            }}
                            className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                              (params.slotSpanDeg ?? 100) === opt.deg
                                ? 'border-orange-600 bg-white text-orange-800 font-semibold'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {activePresetMeta.supportsArchSweep && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">
                          {activePresetMeta.archSweepLabel ?? 'Largo de la curva'}
                        </span>
                        <span className="font-mono-tabular font-semibold text-slate-900">
                          {params.archSweepDeg ?? 180}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={activePresetMeta.archSweepMin ?? 80}
                        max={activePresetMeta.archSweepMax ?? 180}
                        step={activePresetMeta.archSweepStep ?? 5}
                        value={params.archSweepDeg ?? 180}
                        onChange={(e) => {
                          pushUndo('slider');
                          setParams((prev) => ({
                            ...prev,
                            archSweepDeg: Number(e.target.value),
                          }));
                        }}
                        className="w-full accent-orange-600"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: 'Curva corta (115°)', deg: 115 },
                          { label: 'Media (145°)', deg: 145 },
                          { label: 'Completa (180°)', deg: 180 },
                        ].map((opt) => (
                          <button
                            key={opt.deg}
                            type="button"
                            onClick={() => {
                              pushUndo('slider');
                              setParams((prev) => ({
                                ...prev,
                                archSweepDeg: opt.deg,
                              }));
                            }}
                            className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                              (params.archSweepDeg ?? 180) === opt.deg
                                ? 'border-orange-600 bg-orange-50 text-orange-800 font-semibold'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {activePresetMeta.supportsCompartments && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-600">
                          {presetId === 'geometric_pot'
                            ? 'Caras poligonales (extra)'
                            : presetId === 'keychain'
                              ? 'Relieves superiores'
                              : 'Compartimentos'}
                        </span>
                        <span className="font-mono-tabular font-medium text-slate-900">
                          {params.compartments}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        value={params.compartments}
                        onChange={(e) => {
                          pushUndo('slider');
                          setParams((prev) => ({
                            ...prev,
                            compartments: Number(e.target.value),
                          }));
                        }}
                        className="w-full accent-orange-600"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleQuickSave}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-800 hover:bg-orange-100 transition-colors"
                >
                  <BookmarkPlus className="w-4 h-4 text-orange-600" />
                  Guardar en Proyectos
                </button>
              </div>
            </div>
          )}
        </div>

        {/* External AI Sculpture Bridge */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              ¿Quieres figuras orgánicas o autos con IA?
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Para esculturas, personajes o autos complejos, copia este prompt optimizado y pégalo en un generador de malla 3D, luego abre el STL aquí para verificar si entra en tu cama.
            </p>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs font-mono text-slate-700">
            {activeDesign.externalAiPrompt}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyExternalPrompt}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar Prompt 3D
                </>
              )}
            </button>
            <a
              href="https://www.meshy.ai/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-orange-700 hover:border-orange-300 transition-colors"
            >
              Meshy AI
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://www.tripo3d.ai/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-orange-700 hover:border-orange-300 transition-colors"
            >
              Tripo3D
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://makerworld.com/es/makerlab"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-orange-700 hover:border-orange-300 transition-colors"
            >
              MakerLab
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Right 3D Viewport + Slicer Readout Column */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          {/* Viewport Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Cama Ender 3 Pro (220 × 220 × 250 mm)</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    bounds.fitsEnder3
                      ? 'text-emerald-700 font-medium'
                      : 'text-red-700 font-semibold'
                  }
                >
                  {bounds.fitsEnder3
                    ? 'Apto para imprimir'
                    : 'Excede el tamaño de cama'}
                </span>
              </div>
              <h3 className="text-base font-semibold text-slate-900 truncate">
                {uploadedStlName
                  ? `STL cargado: ${uploadedStlName}`
                  : activeDesign.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".stl,.obj,.zip,.3mf,.gcode"
                onChange={handleUploadStl}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Cargar STL / OBJ
              </button>
              {uploadedStlName ? (
                <button
                  type="button"
                  onClick={() => viewportRef.current?.clearUploadedModel()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Volver
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleQuickSave}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100 transition-colors whitespace-nowrap"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-orange-600" />
                  Guardar en Proyectos
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  viewportRef.current?.exportBinaryStl(
                    uploadedStlName
                      ? uploadedStlName.replace(/\.(stl|obj)$/i, '_ender3')
                      : activeDesign.title
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar .STL
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    const baseName = uploadedStlName
                      ? uploadedStlName.replace(/\.(stl|obj)$/i, '')
                      : activeDesign.title;
                    const result = viewportRef.current?.exportEnder3Gcode(
                      baseName,
                      {
                        recipe: activeDesign.slicerRecipe,
                        material,
                        includeBrim,
                      }
                    );
                    if (result) setGcodeStatus({ result });
                  } catch (err) {
                    setGcodeStatus({
                      error:
                        err instanceof Error
                          ? err.message
                          : 'No se pudo generar el archivo .GCODE.',
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar .GCODE (Ender 3)
              </button>
            </div>
          </div>

          {gcodeStatus?.error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {gcodeStatus.error}
            </div>
          )}

          {gcodeStatus?.result && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950 space-y-1">
              <div className="font-semibold">
                .GCODE listo para tu tarjeta microSD (Ender 3 Pro — {material})
              </div>
              <div className="font-mono-tabular text-emerald-900">
                {gcodeStatus.result.layerCount} capas · ~{gcodeStatus.result.estimatedMinutes} min · {gcodeStatus.result.estimatedGrams} g ({gcodeStatus.result.filamentMeters} m) · Primera capa 20 mm/s ·{' '}
                {gcodeStatus.result.brimApplied ? 'Brim 5 mm incluido' : 'Skirt'}
              </div>
              {gcodeStatus.result.warnings.length > 0 && (
                <div className="text-amber-800 pt-0.5">
                  Nota: {gcodeStatus.result.warnings.join(' ')}
                </div>
              )}
            </div>
          )}

          {uploadNotice && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {uploadNotice}
            </div>
          )}

          {uploadedStlName && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 min-w-[200px] flex-1">
                <span className="font-medium text-slate-700 whitespace-nowrap">
                  Escala:
                </span>
                <input
                  type="range"
                  min={25}
                  max={200}
                  value={externalTransform.scalePct}
                  onChange={(e) =>
                    setExternalTransform((prev) => ({
                      ...prev,
                      scalePct: Number(e.target.value),
                    }))
                  }
                  className="flex-1 accent-orange-600"
                />
                <span className="font-mono-tabular font-semibold text-slate-900 w-11 text-right">
                  {externalTransform.scalePct}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-600 mr-1">Rotar 90°:</span>
                <button
                  type="button"
                  onClick={() =>
                    setExternalTransform((prev) => ({
                      ...prev,
                      rotX: (prev.rotX + 90) % 360,
                    }))
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                >
                  Eje X
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExternalTransform((prev) => ({
                      ...prev,
                      rotY: (prev.rotY + 90) % 360,
                    }))
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                >
                  Eje Y
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExternalTransform((prev) => ({
                      ...prev,
                      rotZ: (prev.rotZ + 90) % 360,
                    }))
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                >
                  Eje Z
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExternalTransform({
                      scalePct: 100,
                      rotX: 0,
                      rotY: 0,
                      rotZ: 0,
                    })
                  }
                  className="px-2 py-1 text-slate-500 hover:text-slate-900"
                >
                  Reset
                </button>
              </div>
            </div>
          )}

          {/* Save Project Drawer */}
          {showSaveDrawer && !uploadedStlName && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="font-medium text-slate-700">
                    Nombre del proyecto
                  </span>
                  <input
                    type="text"
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="Ej.: Tope Barral Pileta 30mm"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-medium text-slate-700">
                    Notas (medida real, material o cliente)
                  </span>
                  <input
                    type="text"
                    value={saveNotes}
                    onChange={(e) => setSaveNotes(e.target.value)}
                    placeholder="Ej.: Barral 30mm, imprimir en PETG 235°C"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmSave(false)}
                    className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 transition-colors"
                  >
                    {activeProjectId ? 'Actualizar proyecto' : 'Guardar en Mis Proyectos'}
                  </button>
                  {activeProjectId && (
                    <button
                      type="button"
                      onClick={() => handleConfirmSave(true)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      Guardar como copia nueva
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowSaveDrawer(false)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {justSavedMsg && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <span>{justSavedMsg}</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSaveName((prev) => prev || activeDesign.title);
                    setShowSaveDrawer(true);
                  }}
                  className="font-medium underline hover:text-emerald-950"
                >
                  Editar nombre / notas
                </button>
                <button
                  type="button"
                  onClick={onOpenProjectsTab}
                  className="inline-flex items-center gap-1 font-semibold underline hover:text-emerald-950"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Ver Mis Proyectos ({savedCount})
                </button>
              </div>
            </div>
          )}

          {/* 3D Canvas */}
          <div className="h-[460px] w-full">
            <BedViewport3D
              ref={viewportRef}
              parts={activeDesign.parts}
              customMeshes={customMeshes}
              modelTitle={activeDesign.title}
              filamentColor={filamentColor}
              externalTransform={externalTransform}
              selectedPartIndices={selectedPartIndices}
              onSelectPartIndices={setSelectedPartIndices}
              onFreehandResize={handleFreehandResize}
              onBatchPartsTransform={(updates) =>
                handleBatchPartTransform(updates, 'gizmo')
              }
              onSplitParts={handleSplitParts}
              onSeparateParts={handleSeparateParts}
              onCenterParts={handleCenterParts}
              onAddShape={handleAddSubPart}
              canUndo={undoStack.length > 0}
              onUndo={handleUndo}
              onBoundsChange={setBounds}
              onUploadedStatus={handleUploadedStatus}
            />
          </div>

          {/* Camera & Filament Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500 mr-1">Vista:</span>
              {(
                [
                  ['iso', 'Isométrica'],
                  ['front', 'Frente'],
                  ['top', 'Superior'],
                  ['side', 'Lateral'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => viewportRef.current?.setCameraPreset(preset)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Color preview:</span>
              {FILAMENT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() => setFilamentColor(sw.hex)}
                  className={`w-5 h-5 rounded-full border transition-transform ${
                    filamentColor === sw.hex
                      ? 'border-slate-900 scale-110 ring-2 ring-orange-500/40'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>

          {/* Add shapes + Undo + Quick Part Chips Bar */}
          {!uploadedStlName && mode !== 'image' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Agregar elementos al proyecto ({activeDesign.parts.length})
                </span>
                <div className="flex items-center gap-2">
                  {activeDesign.parts.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPartIndices(
                          activeDesign.parts.map((_, idx) => idx)
                        )
                      }
                      className="text-[11px] font-medium text-orange-700 hover:text-orange-800"
                    >
                      Seleccionar todas
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={undoStack.length === 0}
                    onClick={handleUndo}
                    title="Deshacer último cambio (Ctrl+Z)"
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <Undo2 className="w-3 h-3" />
                    Deshacer
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['box', 'Cuadrado / Bloque'],
                    ['cylinder', 'Círculo / Cilindro'],
                    ['tube', 'Tubo con hueco'],
                    ['c_clip', 'Abrazadera C'],
                    ['torus', 'Aro / Anillo'],
                    ['cone', 'Cono'],
                    ['prism', 'Prisma'],
                    ['polygon', 'Forma con Nodos'],
                  ] as [PartShape, string][]
                ).map(([shape, label]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => handleAddSubPart(shape)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-orange-50 hover:border-orange-300 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 text-orange-600" />
                    {label}
                  </button>
                ))}
              </div>

              {activeDesign.parts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/80">
                  <span className="text-[11px] text-slate-500 mr-1">
                    Elementos (Ctrl+clic elige varios):
                  </span>
                  {activeDesign.parts.map((part, idx) => {
                    const isSelected = selectedPartIndices.includes(idx);
                    const isCutter = part.operation === 'subtract';
                    return (
                      <button
                        key={`${part.name}_${idx}`}
                        type="button"
                        onClick={(e) => {
                          if (e.ctrlKey || e.metaKey) {
                            setSelectedPartIndices((prev) =>
                              prev.includes(idx)
                                ? prev.filter((i) => i !== idx)
                                : [...prev, idx]
                            );
                          } else {
                            setSelectedPartIndices([idx]);
                          }
                        }}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                          isCutter
                            ? isSelected
                              ? 'border-red-600 bg-red-600 text-white'
                              : 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                            : isSelected
                              ? 'border-orange-600 bg-orange-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {part.name}
                        {isCutter ? ' (Resta)' : ''}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Selected sub-part(s) quick mm editor (supports 1 or Ctrl+Click multi-select equal modification + centering) */}
          {!uploadedStlName &&
            mode !== 'image' &&
            (() => {
              const validSelected = selectedPartIndices.filter(
                (i) => i >= 0 && i < activeDesign.parts.length
              );
              if (validSelected.length === 0) return null;

              const firstPart = activeDesign.parts[validSelected[0]];
              const isMulti = validSelected.length > 1;
              const allRadial = validSelected.every((i) => {
                const s = activeDesign.parts[i]?.shape;
                return (
                  s === 'cylinder' ||
                  s === 'tube' ||
                  s === 'c_clip' ||
                  s === 'cone' ||
                  s === 'prism' ||
                  s === 'torus' ||
                  s === 'hollow_cylinder'
                );
              });

              return (
                <div className="rounded-lg border border-orange-200 bg-orange-50/40 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-900">
                        {isMulti
                          ? `${validSelected.length} elementos seleccionados · Modificar por igual`
                          : `Parte seleccionada: ${firstPart.name}`}
                      </span>
                      {isMulti && (
                        <p className="text-[11px] text-slate-600 truncate max-w-[340px]">
                          {validSelected
                            .map((i) => activeDesign.parts[i]?.name)
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isMulti && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const cutterIdx =
                                validSelected[validSelected.length - 1];
                              handleBatchPartTransform(
                                validSelected.map((i) => ({
                                  index: i,
                                  patch: {
                                    operation: (i === cutterIdx
                                      ? 'subtract'
                                      : 'add') as 'add' | 'subtract',
                                  },
                                })),
                                'boolean_cut'
                              );
                            }}
                            title="Usa el último elemento seleccionado para restar / cortar su volumen de los anteriores"
                            className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <MinusCircle className="w-3 h-3" />
                            Cortar con último
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCenterParts(validSelected, 'concentric')
                            }
                            title="Alinea los elementos seleccionados al mismo centro X/Z entre sí"
                            className="inline-flex items-center gap-1 rounded border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                          >
                            <AlignCenterHorizontal className="w-3 h-3" />
                            Centrar entre sí
                          </button>
                        </>
                      )}
                      {!isMulti && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleBatchSetSelectedProperty((p) => ({
                                operation:
                                  p.operation === 'subtract'
                                    ? 'add'
                                    : 'subtract',
                              }))
                            }
                            title="Alternar entre elemento sólido o cortador que resta volumen de otros elementos"
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-semibold ${
                              firstPart.operation === 'subtract'
                                ? 'border-red-600 bg-red-600 text-white'
                                : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                            }`}
                          >
                            <MinusCircle className="w-3 h-3" />
                            {firstPart.operation === 'subtract'
                              ? 'Cortador activo'
                              : 'Usar para cortar'}
                          </button>
                          {(firstPart.shape === 'box' ||
                            firstPart.shape === 'cylinder' ||
                            firstPart.shape === 'prism' ||
                            firstPart.shape === 'cone' ||
                            firstPart.shape === 'deck_plate') && (
                            <button
                              type="button"
                              onClick={() => {
                                const converted =
                                  convertPartToPolygonNodes(firstPart);
                                handleBatchPartTransform(
                                  [
                                    {
                                      index: validSelected[0],
                                      patch: {
                                        shape: 'polygon',
                                        nodes: converted.nodes,
                                        width: converted.width,
                                        depth: converted.depth,
                                      },
                                    },
                                  ],
                                  'convert_nodes'
                                );
                              }}
                              title="Convierte esta figura en nodos editables para deformar su contorno"
                              className="inline-flex items-center gap-1 rounded border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-50"
                            >
                              <Pentagon className="w-3 h-3" />
                              Editar nodos
                            </button>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCenterParts(validSelected, 'bed')}
                        title="Centra la selección en (0, 0) de la cama"
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Crosshair className="w-3 h-3" />
                        Centrar en cama
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSplitParts(validSelected)}
                        className="inline-flex items-center gap-1 rounded border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                      >
                        <Scissors className="w-3 h-3" />
                        Dividir altura en 2
                      </button>
                      {activeDesign.parts.length > validSelected.length && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSeparateParts(validSelected)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Layers className="w-3 h-3" />
                            Separar en cama
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteSelectedParts(validSelected)
                            }
                            title="Eliminar elemento(s) seleccionado(s)"
                            className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            Quitar
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedPartIndices([])}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-900 px-1.5"
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                    {allRadial ? (
                      <>
                        <label>
                          <span className="text-slate-600">Radio ext</span>
                          <input
                            type="number"
                            min={2}
                            max={105}
                            step={0.5}
                            value={firstPart.radiusTop}
                            onChange={(e) => {
                              const r = Number(e.target.value) || 2;
                              handleBatchSetSelectedProperty(() => ({
                                radiusTop: r,
                                width: r * 2,
                                depth: r * 2,
                              }));
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                        <label>
                          <span className="text-slate-600">
                            {firstPart.shape === 'torus'
                              ? 'Grosor aro'
                              : 'Radio int'}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            step={0.5}
                            value={
                              firstPart.shape === 'torus'
                                ? firstPart.tubeRadius
                                : firstPart.radiusBottom
                            }
                            onChange={(e) => {
                              const v = Number(e.target.value) || 1;
                              handleBatchSetSelectedProperty((p) =>
                                p.shape === 'torus'
                                  ? { tubeRadius: v }
                                  : { radiusBottom: v }
                              );
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                      </>
                    ) : (
                      <>
                        <label>
                          <span className="text-slate-600">Ancho X</span>
                          <input
                            type="number"
                            min={1}
                            max={210}
                            step={0.5}
                            value={firstPart.width}
                            onChange={(e) => {
                              const v = Math.max(2, Number(e.target.value) || 2);
                              handleBatchSetSelectedProperty((p) => {
                                if (
                                  p.shape === 'cylinder' ||
                                  p.shape === 'tube' ||
                                  p.shape === 'c_clip' ||
                                  p.shape === 'prism'
                                ) {
                                  return { width: v, depth: v, radiusTop: v / 2 };
                                }
                                if (
                                  p.shape === 'polygon' &&
                                  p.nodes &&
                                  p.nodes.length >= 3 &&
                                  p.width > 0
                                ) {
                                  const ratio = v / p.width;
                                  return {
                                    width: v,
                                    nodes: p.nodes.map((n) => ({
                                      x: Math.round(n.x * ratio * 10) / 10,
                                      z: n.z,
                                    })),
                                  };
                                }
                                return { width: v };
                              });
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                        <label>
                          <span className="text-slate-600">Prof. Z</span>
                          <input
                            type="number"
                            min={1}
                            max={210}
                            step={0.5}
                            value={firstPart.depth}
                            onChange={(e) => {
                              const v = Math.max(2, Number(e.target.value) || 2);
                              handleBatchSetSelectedProperty((p) => {
                                if (
                                  p.shape === 'polygon' &&
                                  p.nodes &&
                                  p.nodes.length >= 3 &&
                                  p.depth > 0
                                ) {
                                  const ratio = v / p.depth;
                                  return {
                                    depth: v,
                                    nodes: p.nodes.map((n) => ({
                                      x: n.x,
                                      z: Math.round(n.z * ratio * 10) / 10,
                                    })),
                                  };
                                }
                                return { depth: v };
                              });
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                      </>
                    )}
                    <label>
                      <span className="text-slate-600">Alto Y</span>
                      <input
                        type="number"
                        min={1}
                        max={220}
                        step={0.5}
                        value={firstPart.height}
                        onChange={(e) => {
                          const nextH = Math.max(
                            1,
                            Number(e.target.value) || 1
                          );
                          handleBatchSetSelectedProperty((p) => {
                            const origBottom = p.y - p.height / 2;
                            const nextY = Math.max(
                              nextH / 2,
                              Math.round((origBottom + nextH / 2) * 10) / 10
                            );
                            return { height: nextH, y: nextY };
                          });
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                      />
                    </label>
                    <label>
                      <span className="text-slate-600">Pos X</span>
                      <input
                        type="number"
                        min={-100}
                        max={100}
                        step={0.5}
                        value={firstPart.x}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          handleBatchSetSelectedProperty(() => ({ x: v }));
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                      />
                    </label>
                    <label>
                      <span className="text-slate-600">Pos Y</span>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        step={0.5}
                        value={firstPart.y}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          handleBatchSetSelectedProperty(() => ({ y: v }));
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                      />
                    </label>
                    <label>
                      <span className="text-slate-600">Pos Z</span>
                      <input
                        type="number"
                        min={-100}
                        max={100}
                        step={0.5}
                        value={firstPart.z}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          handleBatchSetSelectedProperty(() => ({ z: v }));
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                      />
                    </label>
                    {firstPart.shape === 'pool_return_fountain' && (
                      <>
                        <label>
                          <span className="text-slate-600">Ancho ranura (mm)</span>
                          <input
                            type="number"
                            min={1.8}
                            max={6.5}
                            step={0.2}
                            value={firstPart.tubeRadius}
                            onChange={(e) => {
                              const v = Math.max(1.8, Math.min(6.5, Number(e.target.value) || 3.4));
                              handleBatchSetSelectedProperty(() => ({ tubeRadius: v }));
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                        <label>
                          <span className="text-slate-600">Largo ranura (°)</span>
                          <input
                            type="number"
                            min={35}
                            max={150}
                            step={5}
                            value={firstPart.slotSpanDeg ?? 100}
                            onChange={(e) => {
                              const v = Math.max(35, Math.min(150, Number(e.target.value) || 100));
                              handleBatchSetSelectedProperty(() => ({ slotSpanDeg: v }));
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                        <label>
                          <span className="text-slate-600">Curva arco (°)</span>
                          <input
                            type="number"
                            min={80}
                            max={180}
                            step={5}
                            value={firstPart.archSweepDeg ?? 180}
                            onChange={(e) => {
                              const v = Math.max(80, Math.min(180, Number(e.target.value) || 180));
                              handleBatchSetSelectedProperty(() => ({ archSweepDeg: v }));
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                      </>
                    )}
                  </div>

                  {!isMulti &&
                    firstPart.shape === 'polygon' &&
                    firstPart.nodes &&
                    firstPart.nodes.length >= 3 && (
                      <NodeContourEditor
                        partName={firstPart.name}
                        nodes={firstPart.nodes}
                        isCutter={firstPart.operation === 'subtract'}
                        onChangeNodes={(nextNodes, polyBounds) =>
                          handleBatchPartTransform(
                            [
                              {
                                index: validSelected[0],
                                patch: {
                                  nodes: nextNodes,
                                  width: polyBounds.width,
                                  depth: polyBounds.depth,
                                },
                              },
                            ],
                            'subpart_input'
                          )
                        }
                      />
                    )}
                </div>
              );
            })()}
        </div>

        {/* Dimensions & Slicer Recipe */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Configuración recomendada para OrcaSlicer / Cura
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {activeDesign.summary}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono-tabular text-slate-700 shrink-0">
              <Box className="w-4 h-4 text-orange-600" />
              <span>
                {bounds.x} × {bounds.y} × {bounds.z} mm
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <div className="text-xs text-slate-500">Altura de capa</div>
              <div className="text-base font-semibold font-mono-tabular text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.layerHeightMm} mm
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Boquilla / Cama</div>
              <div className="text-base font-semibold font-mono-tabular text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.nozzleTempC}° /{' '}
                {activeDesign.slicerRecipe.bedTempC}°C
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Paredes / Relleno</div>
              <div className="text-base font-semibold font-mono-tabular text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.wallsCount} /{' '}
                {activeDesign.slicerRecipe.infillPercent}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Consumo estimado</div>
              <div className="text-base font-semibold font-mono-tabular text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.estimatedGrams} g ·{' '}
                {activeDesign.slicerRecipe.estimatedMinutes} min
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-700 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Soportes:{' '}
                <strong>
                  {activeDesign.slicerRecipe.needsSupports ? 'Sí (Árbol)' : 'No necesita'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Adhesión Brim:{' '}
                <strong>
                  {activeDesign.slicerRecipe.needsBrim ? 'Sí (5 mm)' : 'Opcional'}
                </strong>
              </span>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-800">
              <input
                type="checkbox"
                checked={includeBrim}
                onChange={(e) => setIncludeBrim(e.target.checked)}
                className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              Incluir Brim 5 mm al descargar .GCODE
            </label>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
            <strong>Consejo práctico:</strong> {activeDesign.slicerRecipe.printTip}
          </div>

          <SlicerRecipeGuide
            recipe={activeDesign.slicerRecipe}
            material={material}
            onOpenGuide={onOpenGuide}
          />
        </div>
      </div>
    </div>
  );
}
