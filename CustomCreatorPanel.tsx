import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  BookmarkPlus,
  Box,
  Copy,
  Crosshair,
  Download,
  FolderOpen,
  ImagePlus,
  Layers,
  MinusCircle,
  Pentagon,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  AiModelDesign,
  BoundingDimensions,
  CustomMeasurements,
  CustomProjectData,
  CustomSpecType,
  FilamentMaterial,
  ImageCropRect,
  ImageReliefProjectData,
  ImageReliefSettings,
  ParametricParams,
  ParametricPresetId,
  PartShape,
  PrintablePart,
  ReferenceImageItem,
  SavedProject,
} from '../types/studio';
import {
  CUSTOM_SPEC_TYPES,
  buildCustomSpecDesign,
  centerPartsConcentric,
  centerPartsOnBed,
  convertPartToPolygonNodes,
  createNewSubPart,
  duplicateSubPart,
  scaleDesignParts,
  separatePartsToBed,
  splitPartsVertically,
} from '../utils/customPartBuilder';
import {
  DEFAULT_IMAGE_RELIEF_SETTINGS,
  buildImageReliefDesign,
  buildImageReliefGeometries,
  fileToCompactDataUrl,
  loadImageElement,
} from '../utils/imageTo3D';
import { postJson } from '../utils/apiClient';
import {
  BedViewport3D,
  BedViewportHandle,
  CustomMeshEntry,
  FreehandDims,
} from './BedViewport3D';
import { ImageTo3DPanel } from './ImageTo3DPanel';
import { NodeContourEditor } from './NodeContourEditor';
import { SlicerRecipeGuide } from './SlicerRecipeGuide';
import { PARAMETRIC_PRESETS } from '../utils/parametricModels';
import { GcodeSliceResult } from '../utils/gcodeSlicer';

interface CustomCreatorPanelProps {
  loadedProject: SavedProject | null;
  savedCount: number;
  onSaveProject: (payload: {
    existingId?: string;
    name: string;
    notes: string;
    mode: 'ai' | 'parametric' | 'image' | 'custom';
    presetId: ParametricPresetId;
    params: ParametricParams;
    aiPrompt: string;
    material: FilamentMaterial;
    filamentColor: string;
    design: AiModelDesign;
    bounds: BoundingDimensions;
    imageRelief?: ImageReliefProjectData;
    customData?: CustomProjectData;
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

export function CustomCreatorPanel({
  loadedProject,
  savedCount,
  onSaveProject,
  onOpenProjectsTab,
  onOpenGuide,
}: CustomCreatorPanelProps) {
  const viewportRef = useRef<BedViewportHandle | null>(null);
  const refImgInputRef = useRef<HTMLInputElement | null>(null);

  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(
    undefined
  );
  const [specType, setSpecType] = useState<CustomSpecType>(
    CUSTOM_SPEC_TYPES[0].id
  );
  const [description, setDescription] = useState('');
  const [measurements, setMeasurements] = useState<CustomMeasurements>(
    CUSTOM_SPEC_TYPES[0].defaultMeasurements
  );
  const [material, setMaterial] = useState<FilamentMaterial>('PETG');
  const [filamentColor, setFilamentColor] = useState('#ea580c');

  const [referenceImages, setReferenceImages] = useState<ReferenceImageItem[]>(
    []
  );
  const [useImageRelief, setUseImageRelief] = useState(false);
  const [imageCrop, setImageCrop] = useState<ImageCropRect>({
    x: 0,
    y: 0,
    w: 1,
    h: 1,
  });
  const [imageSettings, setImageSettings] = useState<ImageReliefSettings>(
    DEFAULT_IMAGE_RELIEF_SETTINGS
  );
  const [reliefImgEl, setReliefImgEl] = useState<HTMLImageElement | null>(null);
  const [customMeshes, setCustomMeshes] = useState<CustomMeshEntry[] | null>(
    null
  );

  const [design, setDesign] = useState<AiModelDesign>(() =>
    buildCustomSpecDesign(
      CUSTOM_SPEC_TYPES[0].id,
      CUSTOM_SPEC_TYPES[0].defaultMeasurements,
      'PETG',
      ''
    )
  );
  const [isAiOrManualEdited, setIsAiOrManualEdited] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);

  const [bounds, setBounds] = useState<BoundingDimensions>({
    x: 0,
    y: 0,
    z: 0,
    fitsEnder3: true,
  });

  const [showPartEditor, setShowPartEditor] = useState(false);
  const [selectedPartIndices, setSelectedPartIndices] = useState<number[]>([]);
  const [includeBrim, setIncludeBrim] = useState(true);
  const [gcodeStatus, setGcodeStatus] = useState<{
    result?: GcodeSliceResult;
    error?: string;
  } | null>(null);

  interface CustomHistorySnapshot {
    specType: CustomSpecType;
    description: string;
    measurements: CustomMeasurements;
    useImageRelief: boolean;
    imageCrop: ImageCropRect;
    imageSettings: ImageReliefSettings;
    design: AiModelDesign;
    isAiOrManualEdited: boolean;
    selectedPartIndices: number[];
  }

  const [undoStack, setUndoStack] = useState<CustomHistorySnapshot[]>([]);
  const lastHistoryMetaRef = useRef<{ tag?: string; time: number }>({
    time: 0,
  });

  const [showSaveDrawer, setShowSaveDrawer] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNotes, setSaveNotes] = useState('');
  const [justSavedMsg, setJustSavedMsg] = useState<string | null>(null);

  const pushUndo = (tag?: string) => {
    const now = Date.now();
    const isBurstTag = tag === 'measurement' || tag === 'subpart_input';
    if (
      isBurstTag &&
      lastHistoryMetaRef.current.tag === tag &&
      now - lastHistoryMetaRef.current.time < 650
    ) {
      lastHistoryMetaRef.current.time = now;
      return;
    }
    lastHistoryMetaRef.current = { tag, time: now };

    const snapshot: CustomHistorySnapshot = {
      specType,
      description,
      measurements: { ...measurements },
      useImageRelief,
      imageCrop: { ...imageCrop },
      imageSettings: { ...imageSettings },
      design: {
        ...design,
        parts: design.parts.map((p) => ({ ...p })),
      },
      isAiOrManualEdited,
      selectedPartIndices: [...selectedPartIndices],
    };
    setUndoStack((prev) => [...prev.slice(-34), snapshot]);
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setSpecType(last.specType);
      setDescription(last.description);
      setMeasurements(last.measurements);
      setUseImageRelief(last.useImageRelief);
      setImageCrop(last.imageCrop);
      setImageSettings(last.imageSettings);
      setDesign(last.design);
      setIsAiOrManualEdited(last.isAiOrManualEdited);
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

  // Restore saved custom project
  useEffect(() => {
    if (!loadedProject || loadedProject.mode !== 'custom') return;
    viewportRef.current?.clearUploadedModel();
    setActiveProjectId(loadedProject.id);
    setMaterial(loadedProject.material);
    setFilamentColor(loadedProject.filamentColor);
    setDesign(loadedProject.design);
    setIsAiOrManualEdited(true);
    setUndoStack([]);
    setSelectedPartIndices([]);
    if (loadedProject.customData) {
      setSpecType(loadedProject.customData.specType);
      setDescription(loadedProject.customData.description);
      setMeasurements(loadedProject.customData.measurements);
      setUseImageRelief(loadedProject.customData.useImageRelief);
      setReferenceImages(loadedProject.customData.referenceImages || []);
    }
    if (loadedProject.imageRelief) {
      setImageCrop(loadedProject.imageRelief.crop);
      setImageSettings(loadedProject.imageRelief.settings);
    }
    setSaveName(loadedProject.name);
    setSaveNotes(loadedProject.notes);
    setShowSaveDrawer(false);
    setAiError(null);
  }, [loadedProject]);

  // Keep local design synced with measurements unless user switched to custom AI/manual parts
  useEffect(() => {
    if (specType === 'image_plaque' || useImageRelief || isAiOrManualEdited) {
      return;
    }
    setDesign(
      buildCustomSpecDesign(specType, measurements, material, description)
    );
  }, [
    specType,
    measurements,
    material,
    description,
    useImageRelief,
    isAiOrManualEdited,
  ]);

  const primaryRefImage = referenceImages[0] ?? null;

  useEffect(() => {
    if (!primaryRefImage) {
      setReliefImgEl(null);
      return;
    }
    let cancelled = false;
    loadImageElement(primaryRefImage.dataUrl)
      .then((el) => {
        if (!cancelled) setReliefImgEl(el);
      })
      .catch(() => {
        if (!cancelled) setReliefImgEl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [primaryRefImage]);

  const reliefActive =
    (specType === 'image_plaque' || useImageRelief) && Boolean(reliefImgEl);

  useEffect(() => {
    if (!reliefActive || !reliefImgEl) {
      setCustomMeshes(null);
      return;
    }
    const syncedSettings: ImageReliefSettings = {
      ...imageSettings,
      maxSizeMm: Math.max(35, Math.min(180, measurements.widthMm || 65)),
      baseHeightMm: Math.max(
        1.4,
        Math.min(8, measurements.wallThicknessMm || 2.4)
      ),
    };
    const built = buildImageReliefGeometries(
      reliefImgEl,
      imageCrop,
      syncedSettings
    );
    setCustomMeshes(built.geometries);
    return () => {
      built.geometries.forEach((m) => m.geometry.dispose());
    };
  }, [
    reliefActive,
    reliefImgEl,
    imageCrop,
    imageSettings,
    measurements.widthMm,
    measurements.wallThicknessMm,
  ]);

  const activeDesign = useMemo<AiModelDesign>(() => {
    if (reliefActive && primaryRefImage) {
      return buildImageReliefDesign(primaryRefImage.name, material, {
        ...imageSettings,
        maxSizeMm: Math.max(35, Math.min(180, measurements.widthMm || 65)),
        baseHeightMm: Math.max(
          1.4,
          Math.min(8, measurements.wallThicknessMm || 2.4)
        ),
      });
    }
    return design;
  }, [
    reliefActive,
    primaryRefImage,
    material,
    imageSettings,
    measurements.widthMm,
    measurements.wallThicknessMm,
    design,
  ]);

  const handleSelectSpecType = (nextType: CustomSpecType) => {
    pushUndo('spec');
    const meta =
      CUSTOM_SPEC_TYPES.find((t) => t.id === nextType) ?? CUSTOM_SPEC_TYPES[0];
    setActiveProjectId(undefined);
    setSaveName('');
    setSaveNotes('');
    setSpecType(nextType);
    setMeasurements(meta.defaultMeasurements);
    setUseImageRelief(nextType === 'image_plaque');
    setIsAiOrManualEdited(false);
    setSelectedPartIndices([]);
    setAiError(null);
    if (nextType !== 'image_plaque') {
      setDesign(
        buildCustomSpecDesign(
          nextType,
          meta.defaultMeasurements,
          material,
          description
        )
      );
    }
  };

  const handleMeasurementChange = (
    field: keyof CustomMeasurements,
    value: number
  ) => {
    pushUndo('measurement');
    const safeVal = Number.isFinite(value) ? value : 0;
    setMeasurements((prev) => ({ ...prev, [field]: safeVal }));
    if (isAiOrManualEdited) {
      setIsAiOrManualEdited(false);
    }
  };

  const handleUploadReferenceImages = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImgError(null);

    const remainingSlots = Math.max(0, 3 - referenceImages.length);
    const toProcess = files.slice(0, remainingSlots);
    const added: ReferenceImageItem[] = [];

    for (const file of toProcess) {
      const isImg =
        file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|svg)$/i.test(file.name);
      if (!isImg) {
        setImgError('Solo se permiten imágenes .JPG, .PNG o .WEBP.');
        continue;
      }
      try {
        const dataUrl = await fileToCompactDataUrl(file, 800);
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          note: '',
          dataUrl,
        });
      } catch (err) {
        setImgError(
          err instanceof Error ? err.message : 'No se pudo leer la imagen.'
        );
      }
    }

    if (added.length > 0) {
      setReferenceImages((prev) => [...prev, ...added].slice(0, 3));
      if (referenceImages.length === 0) {
        setImageCrop({ x: 0, y: 0, w: 1, h: 1 });
      }
    }
    e.target.value = '';
  };

  const handleUpdateImageNote = (id: string, note: string) => {
    setReferenceImages((prev) =>
      prev.map((img) => (img.id === id ? { ...img, note } : img))
    );
  };

  const handleRemoveImage = (id: string) => {
    setReferenceImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleBuildWithMultimodalAi = async () => {
    setLoadingAi(true);
    setAiError(null);
    setUseImageRelief(false);
    if (specType === 'image_plaque') {
      setSpecType('free_assembly');
    }

    try {
      const aiResult = await postJson<AiModelDesign>('/api/ai/custom-part', {
        description,
        material,
        specType,
        measurements,
        images: referenceImages.map((img) => ({
          name: img.name,
          note: img.note,
          dataUrl: img.dataUrl,
        })),
      });
      pushUndo('ai');
      setDesign(aiResult);
      setIsAiOrManualEdited(true);
      setSelectedPartIndices([]);
      setShowPartEditor(true);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con la IA. Igualmente ya tienes cargado el modelo paramétrico exacto con tus medidas.'
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const handleApplyLocalMeasurements = () => {
    pushUndo('apply_measurements');
    setIsAiOrManualEdited(false);
    setAiError(null);
    setSelectedPartIndices([]);
    setDesign(
      buildCustomSpecDesign(
        specType === 'image_plaque' ? 'free_assembly' : specType,
        measurements,
        material,
        description
      )
    );
  };

  const handleBatchUpdateSubParts = (
    updates: Array<{ index: number; patch: Partial<PrintablePart> }>,
    pushTag = 'gizmo'
  ) => {
    if (updates.length === 0) return;
    pushUndo(pushTag);
    const map = new Map(updates.map((u) => [u.index, u.patch]));
    setIsAiOrManualEdited(true);
    setDesign((prev) => ({
      ...prev,
      parts: prev.parts.map((part, i) => {
        const patch = map.get(i);
        return patch ? { ...part, ...patch } : part;
      }),
    }));
  };

  const handleUpdateSubPart = (
    idx: number,
    patch: Partial<PrintablePart>,
    pushTag = 'subpart_input'
  ) => {
    handleBatchUpdateSubParts([{ index: idx, patch }], pushTag);
  };

  const handleBatchSetSelectedProperty = (
    buildPatch: (part: PrintablePart) => Partial<PrintablePart>
  ) => {
    const valid = selectedPartIndices.filter(
      (i) => i >= 0 && i < design.parts.length
    );
    if (valid.length === 0) return;
    const updates = valid.map((idx) => ({
      index: idx,
      patch: buildPatch(design.parts[idx]),
    }));
    handleBatchUpdateSubParts(updates, 'subpart_input');
  };

  const handleAddSubPart = (shape: PartShape) => {
    pushUndo('add_part');
    const nextIdx = design.parts.length;
    setIsAiOrManualEdited(true);
    setDesign((prev) => ({
      ...prev,
      parts: [...prev.parts, createNewSubPart(shape, prev.parts.length)],
    }));
    setSelectedPartIndices([nextIdx]);
    setShowPartEditor(true);
  };

  const handleDeleteSubPart = (idx: number) => {
    pushUndo('delete_part');
    setIsAiOrManualEdited(true);
    setSelectedPartIndices((prev) =>
      prev
        .filter((i) => i !== idx)
        .map((i) => (i > idx ? i - 1 : i))
    );
    setDesign((prev) => ({
      ...prev,
      parts: prev.parts.filter((_, i) => i !== idx),
    }));
  };

  const handleSplitSubParts = (indices: number[]) => {
    const valid = indices.filter((i) => i >= 0 && i < design.parts.length);
    if (valid.length === 0) return;
    pushUndo('split_parts');
    setIsAiOrManualEdited(true);
    const { nextParts, nextSelectedIndices } = splitPartsVertically(
      design.parts,
      valid,
      0.5
    );
    setDesign((prev) => ({ ...prev, parts: nextParts }));
    setSelectedPartIndices(nextSelectedIndices);
    setShowPartEditor(true);
  };

  const handleSeparateSubParts = (indices: number[]) => {
    const valid = indices.filter((i) => i >= 0 && i < design.parts.length);
    if (valid.length === 0) return;
    pushUndo('separate_parts');
    setIsAiOrManualEdited(true);
    setDesign((prev) => ({
      ...prev,
      parts: separatePartsToBed(prev.parts, valid),
    }));
    setShowPartEditor(true);
  };

  const handleCenterParts = (
    indices: number[],
    centerMode: 'concentric' | 'bed'
  ) => {
    const valid = indices.filter((i) => i >= 0 && i < design.parts.length);
    if (valid.length === 0) return;
    pushUndo('center_parts');
    setIsAiOrManualEdited(true);
    setDesign((prev) => ({
      ...prev,
      parts:
        centerMode === 'concentric'
          ? centerPartsConcentric(prev.parts, valid)
          : centerPartsOnBed(prev.parts, valid),
    }));
    setShowPartEditor(true);
  };

  const handleDuplicateSubPart = (idx: number) => {
    const target = design.parts[idx];
    if (!target) return;
    pushUndo('duplicate_part');
    const nextIdx = design.parts.length;
    setIsAiOrManualEdited(true);
    setDesign((prev) => ({
      ...prev,
      parts: [...prev.parts, duplicateSubPart(target)],
    }));
    setSelectedPartIndices([nextIdx]);
    setShowPartEditor(true);
  };

  const handleFreehandResize = (nextDims: FreehandDims) => {
    pushUndo('freehand');
    const nextW = Math.max(8, Math.min(210, nextDims.widthMm));
    const nextD = Math.max(8, Math.min(210, nextDims.depthMm));
    const nextH = Math.max(2, Math.min(220, nextDims.heightMm));

    setMeasurements((prev) => ({
      ...prev,
      widthMm: nextW,
      depthMm: nextD,
      heightMm: nextH,
    }));

    if (reliefActive) {
      setImageSettings((prev) => ({
        ...prev,
        maxSizeMm: Math.max(35, Math.min(180, nextW)),
        reliefHeightMm: Math.max(
          0.6,
          Math.min(6, Math.round((nextH - prev.baseHeightMm) * 10) / 10)
        ),
      }));
      return;
    }

    if (isAiOrManualEdited) {
      setDesign((prev) => ({
        ...prev,
        parts: scaleDesignParts(prev.parts, bounds, {
          widthMm: nextW,
          depthMm: nextD,
          heightMm: nextH,
        }),
      }));
    }
  };

  const buildSavePayload = (asNew: boolean) => {
    const cleanName = saveName.trim() || activeDesign.title;
    return {
      existingId: asNew ? undefined : activeProjectId,
      name: cleanName,
      notes:
        saveNotes.trim() ||
        `${measurements.widthMm}×${measurements.depthMm}×${measurements.heightMm} mm`,
      mode: 'custom' as const,
      presetId: PARAMETRIC_PRESETS[0].id,
      params: PARAMETRIC_PRESETS[0].defaults,
      aiPrompt: description,
      material,
      filamentColor,
      design: activeDesign,
      bounds,
      imageRelief:
        reliefActive && primaryRefImage
          ? {
              imageName: primaryRefImage.name,
              imageDataUrl: primaryRefImage.dataUrl,
              crop: imageCrop,
              settings: imageSettings,
            }
          : undefined,
      customData: {
        specType,
        description,
        measurements,
        useImageRelief,
        referenceImages,
      },
    };
  };

  const handleQuickSave = () => {
    const saved = onSaveProject(buildSavePayload(false));
    setActiveProjectId(saved.id);
    setSaveName(saved.name);
    setShowSaveDrawer(false);
    setJustSavedMsg(`Guardado en Mis Proyectos: "${saved.name}"`);
    setTimeout(() => setJustSavedMsg(null), 5000);
  };

  const handleConfirmSave = (asNew: boolean) => {
    const saved = onSaveProject(buildSavePayload(asNew));
    setActiveProjectId(saved.id);
    setSaveName(saved.name);
    setShowSaveDrawer(false);
    setJustSavedMsg(`Guardado en Mis Proyectos: "${saved.name}"`);
    setTimeout(() => setJustSavedMsg(null), 5000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Specification Workbench */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Crear pieza con medidas e imágenes
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Ingresa las medidas reales en milímetros, adjunta fotos o un logo y arma la pieza lista para imprimir en tu Ender 3 Pro.
            </p>
          </div>

          {/* 1. Base type */}
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              1. Tipo de pieza
            </span>
            <div className="grid grid-cols-2 gap-2">
              {CUSTOM_SPEC_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectSpecType(item.id)}
                  className={`text-left p-2.5 rounded-lg border transition-colors ${
                    specType === item.id
                      ? 'border-orange-600 bg-orange-50/50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                    {item.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Description */}
          <div>
            <label
              htmlFor="custom-part-desc"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              2. ¿Qué necesitas que haga la pieza?
            </label>
            <textarea
              id="custom-part-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej.: Tope para barral de 30 mm, soporte para pared con base ancha, adaptador de manguera..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
            />
          </div>

          {/* 3. Exact Measurements */}
          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700">
                3. Medidas exactas (en milímetros)
              </span>
              {isAiOrManualEdited && (
                <button
                  type="button"
                  onClick={handleApplyLocalMeasurements}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 hover:text-orange-800"
                >
                  <RefreshCw className="w-3 h-3" />
                  Recalcular con estas medidas
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="block text-xs">
                <span className="text-slate-600">
                  {specType === 'pool_return_fountain'
                    ? 'Ancho arco (mm)'
                    : 'Ancho / Ø ext. (mm)'}
                </span>
                <input
                  type="number"
                  min={8}
                  max={210}
                  step={0.5}
                  value={measurements.widthMm}
                  onChange={(e) =>
                    handleMeasurementChange('widthMm', Number(e.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-600">
                  {specType === 'pool_return_fountain'
                    ? 'Ø Rosca nominal (mm)'
                    : 'Largo / Prof. (mm)'}
                </span>
                <input
                  type="number"
                  min={8}
                  max={210}
                  step={0.2}
                  value={measurements.depthMm}
                  onChange={(e) =>
                    handleMeasurementChange('depthMm', Number(e.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-600">Alto total (mm)</span>
                <input
                  type="number"
                  min={2}
                  max={220}
                  step={0.5}
                  value={measurements.heightMm}
                  onChange={(e) =>
                    handleMeasurementChange('heightMm', Number(e.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-600">
                  {specType === 'pool_return_fountain'
                    ? 'Ancho ranura (mm)'
                    : 'Ø hueco / caño (mm)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  step={0.2}
                  value={measurements.innerDiameterMm}
                  onChange={(e) =>
                    handleMeasurementChange(
                      'innerDiameterMm',
                      Number(e.target.value)
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-600">Grosor pared (mm)</span>
                <input
                  type="number"
                  min={1.5}
                  max={20}
                  step={0.2}
                  value={measurements.wallThicknessMm}
                  onChange={(e) =>
                    handleMeasurementChange(
                      'wallThicknessMm',
                      Number(e.target.value)
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-600">
                  {specType === 'pool_return_fountain'
                    ? 'Holgura rosca (mm)'
                    : 'Holgura (mm)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={measurements.clearanceMm}
                  onChange={(e) =>
                    handleMeasurementChange(
                      'clearanceMm',
                      Number(e.target.value)
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </label>
            </div>

            {specType === 'pool_return_fountain' && (
              <div className="mt-3 pt-2.5 border-t border-slate-100">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">
                    Largo de la ranura (recorrido en el arco)
                  </span>
                  <span className="font-mono-tabular font-medium text-slate-900">
                    {measurements.slotSpanDeg ?? 100}° (~
                    {Math.round(
                      Math.max(20, measurements.widthMm * 0.45) *
                        (((measurements.slotSpanDeg ?? 100) * Math.PI) / 180)
                    )}{' '}
                    mm)
                  </span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={150}
                  step={5}
                  value={measurements.slotSpanDeg ?? 100}
                  onChange={(e) =>
                    handleMeasurementChange(
                      'slotSpanDeg',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-orange-600"
                />

                <div className="flex justify-between text-xs mt-3 mb-1">
                  <span className="text-slate-600">
                    Largo de la curva (caída de los extremos)
                  </span>
                  <span className="font-mono-tabular font-medium text-slate-900">
                    {measurements.archSweepDeg ?? 180}°
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={180}
                  step={5}
                  value={measurements.archSweepDeg ?? 180}
                  onChange={(e) =>
                    handleMeasurementChange(
                      'archSweepDeg',
                      Number(e.target.value)
                    )
                  }
                  className="w-full accent-orange-600"
                />
              </div>
            )}
          </div>

          {/* 4. Images */}
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                4. Imágenes de referencia o logo (hasta 3)
              </span>
              <input
                ref={refImgInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png"
                onChange={handleUploadReferenceImages}
                className="hidden"
              />
              {referenceImages.length < 3 && (
                <button
                  type="button"
                  onClick={() => refImgInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-orange-600" />
                  Subir JPG / PNG
                </button>
              )}
            </div>

            {referenceImages.length === 0 ? (
              <button
                type="button"
                onClick={() => refImgInputRef.current?.click()}
                className="w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center text-xs text-slate-600 hover:border-orange-400 hover:bg-orange-50/30 transition-colors"
              >
                Adjunta fotos de la pieza rota, un dibujo con medidas o el logo de tu empresa
              </button>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2.5">
                  {referenceImages.map((img, idx) => (
                    <div
                      key={img.id}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        className="w-20 h-20 rounded-md object-cover shrink-0 border border-slate-200"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-700 truncate">
                            Foto {idx + 1} · {img.name}
                          </span>
                          <button
                            type="button"
                            title="Quitar imagen"
                            onClick={() => handleRemoveImage(img.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={img.note ?? ''}
                          onChange={(e) =>
                            handleUpdateImageNote(img.id, e.target.value)
                          }
                          placeholder={`Explica qué muestra la Foto ${idx + 1} o qué necesitas hacer con ella (ej.: "Esta es la pieza rota", "Tiene que encastrar aquí adentro")...`}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={specType === 'image_plaque' || useImageRelief}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUseImageRelief(next);
                      if (!next && specType === 'image_plaque') {
                        setSpecType('free_assembly');
                      }
                    }}
                    className="accent-orange-600 rounded"
                  />
                  <span>
                    Convertir imagen en relieve 3D directo (llavero, sello o placa)
                  </span>
                </label>

                {(specType === 'image_plaque' || useImageRelief) &&
                  primaryRefImage && (
                    <div className="pt-2 border-t border-slate-100">
                      <ImageTo3DPanel
                        imageName={primaryRefImage.name}
                        imageDataUrl={primaryRefImage.dataUrl}
                        crop={imageCrop}
                        settings={{
                          ...imageSettings,
                          maxSizeMm: measurements.widthMm || 65,
                          baseHeightMm: measurements.wallThicknessMm || 2.4,
                        }}
                        material={material}
                        onImageLoaded={(name, dataUrl) => {
                          setReferenceImages((prev) => [
                            {
                              id: `img_${Date.now()}`,
                              name,
                              note: prev[0]?.note ?? '',
                              dataUrl,
                            },
                            ...prev.slice(1),
                          ]);
                          setImageCrop({ x: 0, y: 0, w: 1, h: 1 });
                        }}
                        onCropChange={setImageCrop}
                        onSettingsChange={(next) => {
                          setImageSettings(next);
                          setMeasurements((prev) => ({
                            ...prev,
                            widthMm: next.maxSizeMm,
                            wallThicknessMm: next.baseHeightMm,
                          }));
                        }}
                        onMaterialChange={setMaterial}
                        onSaveProject={handleQuickSave}
                      />
                    </div>
                  )}
              </div>
            )}

            {imgError && (
              <p className="text-xs text-red-700">{imgError}</p>
            )}
          </div>

          {/* 5. Filament + Actions */}
          <div className="pt-2 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-700">
                Filamento:
              </span>
              {(['PLA', 'PLA+', 'PETG', 'TPU 95A'] as FilamentMaterial[]).map(
                (mat) => (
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
                )
              )}
            </div>

            <div className="flex flex-col gap-2">
              {!reliefActive && (
                <button
                  type="button"
                  onClick={() => {
                    handleApplyLocalMeasurements();
                    setShowPartEditor(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 transition-colors"
                >
                  <Box className="w-4 h-4" />
                  Crear / Actualizar Pieza con estas Medidas
                </button>
              )}

              <button
                type="button"
                disabled={loadingAi}
                onClick={handleBuildWithMultimodalAi}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-600" />
                {loadingAi
                  ? 'Analizando medidas e imágenes...'
                  : 'Interpretar Medidas + Fotos con IA'}
              </button>

              <button
                type="button"
                onClick={handleQuickSave}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100 transition-colors"
              >
                <BookmarkPlus className="w-4 h-4 text-orange-600" />
                Guardar en Proyectos
              </button>
            </div>

            {aiError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 space-y-1.5">
                <p>{aiError}</p>
                {!reliefActive && (
                  <button
                    type="button"
                    onClick={() => {
                      handleApplyLocalMeasurements();
                      setShowPartEditor(true);
                    }}
                    className="font-semibold underline text-amber-950 hover:text-orange-700"
                  >
                    Abrir editor de bloques con mis medidas ahora
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right 3D Bed + Sub-Part Editor Column */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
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
                {activeDesign.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleQuickSave}
                className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100 transition-colors whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-orange-600" />
                Guardar en Proyectos
              </button>
              <button
                type="button"
                onClick={() =>
                  viewportRef.current?.exportBinaryStl(activeDesign.title)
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
                    const result = viewportRef.current?.exportEnder3Gcode(
                      activeDesign.title,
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

          {showSaveDrawer && (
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
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-medium text-slate-700">
                    Notas (medida o ajuste)
                  </span>
                  <input
                    type="text"
                    value={saveNotes}
                    onChange={(e) => setSaveNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmSave(false)}
                    className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                  >
                    {activeProjectId ? 'Actualizar proyecto' : 'Guardar'}
                  </button>
                  {activeProjectId && (
                    <button
                      type="button"
                      onClick={() => handleConfirmSave(true)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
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

          <div className="h-[460px] w-full">
            <BedViewport3D
              ref={viewportRef}
              parts={activeDesign.parts}
              customMeshes={customMeshes}
              modelTitle={activeDesign.title}
              filamentColor={filamentColor}
              selectedPartIndices={selectedPartIndices}
              onSelectPartIndices={(indices) => {
                setSelectedPartIndices(indices);
                if (indices.length > 0) setShowPartEditor(true);
              }}
              onFreehandResize={handleFreehandResize}
              onBatchPartsTransform={(updates) =>
                handleBatchUpdateSubParts(updates, 'gizmo')
              }
              onSplitParts={handleSplitSubParts}
              onSeparateParts={handleSeparateSubParts}
              onCenterParts={handleCenterParts}
              onAddShape={handleAddSubPart}
              canUndo={undoStack.length > 0}
              onUndo={handleUndo}
              onBoundsChange={setBounds}
            />
          </div>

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
        </div>

        {/* Sub-parts millimeter assembler */}
        {!reliefActive && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Editor de bloques y formas en mm ({design.parts.length})
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Agrega cuadrados, círculos o tubos, y mantén Ctrl+clic (en el 3D o abajo) para seleccionar varios y modificarlos o centrarlos por igual.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Deshacer último cambio (Ctrl+Z)"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Deshacer
                </button>
                <button
                  type="button"
                  onClick={() => setShowPartEditor((v) => !v)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {showPartEditor ? 'Ocultar editor' : 'Editar sub-piezas'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs text-slate-500 mr-0.5">
                Agregar elemento:
              </span>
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
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-orange-50 hover:border-orange-300 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 text-orange-600" />
                  {label}
                </button>
              ))}
            </div>

            {showPartEditor && (() => {
              const validSelected = selectedPartIndices.filter(
                (i) => i >= 0 && i < design.parts.length
              );
              const selectedSet = new Set(validSelected);
              const firstSelected =
                validSelected.length > 0
                  ? design.parts[validSelected[0]]
                  : null;
              const allSelectedRadial =
                validSelected.length > 1 &&
                validSelected.every((i) => {
                  const s = design.parts[i]?.shape;
                  return (
                    s === 'cylinder' ||
                    s === 'tube' ||
                    s === 'c_clip' ||
                    s === 'cone' ||
                    s === 'prism' ||
                    s === 'hollow_cylinder'
                  );
                });

              return (
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Clic selecciona 1 parte · Ctrl+clic suma o quita varias
                  </span>
                  <div className="flex items-center gap-2">
                    {design.parts.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPartIndices(
                            design.parts.map((_, idx) => idx)
                          )
                        }
                        className="font-medium text-orange-700 hover:text-orange-800"
                      >
                        Seleccionar todas
                      </button>
                    )}
                    {validSelected.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedPartIndices([])}
                        className="font-medium text-slate-600 hover:text-slate-900"
                      >
                        Deseleccionar ({validSelected.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Batch equal editor when 2+ elements are selected */}
                {validSelected.length >= 2 && firstSelected && (
                  <div className="rounded-lg border border-orange-300 bg-orange-50/50 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          {validSelected.length} elementos seleccionados · Modificar por igual
                        </div>
                        <div className="text-[11px] text-slate-600 truncate max-w-[360px]">
                          {validSelected
                            .map((i) => design.parts[i]?.name)
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const cutterIdx =
                              validSelected[validSelected.length - 1];
                            handleBatchUpdateSubParts(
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
                          className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                        >
                          <MinusCircle className="w-3 h-3" />
                          Cortar con último
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleCenterParts(validSelected, 'concentric')
                          }
                          title="Alinea todos los elementos seleccionados al mismo centro X/Z entre sí"
                          className="inline-flex items-center gap-1 rounded border border-orange-300 bg-white px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                        >
                          <AlignCenterHorizontal className="w-3 h-3" />
                          Centrar entre sí
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleCenterParts(validSelected, 'bed')
                          }
                          title="Centra el grupo en (0, 0) de la cama"
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Crosshair className="w-3 h-3" />
                          Centrar en cama
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSplitSubParts(validSelected)}
                          className="inline-flex items-center gap-1 rounded border border-orange-300 bg-white px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                        >
                          <Scissors className="w-3 h-3" />
                          Dividir alto
                        </button>
                        {design.parts.length > validSelected.length && (
                          <button
                            type="button"
                            onClick={() => handleSeparateSubParts(validSelected)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Layers className="w-3 h-3" />
                            Separar
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                      {allSelectedRadial ? (
                        <>
                          <label>
                            <span className="text-slate-600">Radio ext</span>
                            <input
                              type="number"
                              min={2}
                              max={105}
                              step={0.5}
                              value={firstSelected.radiusTop}
                              onChange={(e) => {
                                const r = Math.max(
                                  2,
                                  Number(e.target.value) || 2
                                );
                                handleBatchSetSelectedProperty(() => ({
                                  radiusTop: r,
                                  width: r * 2,
                                  depth: r * 2,
                                }));
                              }}
                              className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                            />
                          </label>
                          <label>
                            <span className="text-slate-600">Radio int</span>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              step={0.5}
                              value={firstSelected.radiusBottom}
                              onChange={(e) => {
                                const r = Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                );
                                handleBatchSetSelectedProperty(() => ({
                                  radiusBottom: r,
                                }));
                              }}
                              className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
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
                              value={firstSelected.width}
                              onChange={(e) => {
                                const v = Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                );
                                handleBatchSetSelectedProperty((p) =>
                                  p.shape === 'cylinder' ||
                                  p.shape === 'tube' ||
                                  p.shape === 'c_clip' ||
                                  p.shape === 'prism'
                                    ? { width: v, depth: v, radiusTop: v / 2 }
                                    : { width: v }
                                );
                              }}
                              className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                            />
                          </label>
                          <label>
                            <span className="text-slate-600">Prof. Z</span>
                            <input
                              type="number"
                              min={1}
                              max={210}
                              step={0.5}
                              value={firstSelected.depth}
                              onChange={(e) => {
                                const v = Math.max(
                                  1,
                                  Number(e.target.value) || 1
                                );
                                handleBatchSetSelectedProperty(() => ({
                                  depth: v,
                                }));
                              }}
                              className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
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
                          value={firstSelected.height}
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
                          className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                        />
                      </label>

                      <label>
                        <span className="text-slate-600">Pos X</span>
                        <input
                          type="number"
                          min={-100}
                          max={100}
                          step={1}
                          value={firstSelected.x}
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            handleBatchSetSelectedProperty(() => ({ x: v }));
                          }}
                          className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                        />
                      </label>

                      <label>
                        <span className="text-slate-600">Pos Y</span>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={1}
                          value={firstSelected.y}
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            handleBatchSetSelectedProperty(() => ({ y: v }));
                          }}
                          className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                        />
                      </label>

                      <label>
                        <span className="text-slate-600">Pos Z</span>
                        <input
                          type="number"
                          min={-100}
                          max={100}
                          step={1}
                          value={firstSelected.z}
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            handleBatchSetSelectedProperty(() => ({ z: v }));
                          }}
                          className="mt-0.5 w-full rounded border border-orange-300 bg-white px-1.5 py-1 font-mono-tabular"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {design.parts.map((part, idx) => {
                  const isRadial =
                    part.shape === 'cylinder' ||
                    part.shape === 'tube' ||
                    part.shape === 'c_clip' ||
                    part.shape === 'cone' ||
                    part.shape === 'prism' ||
                    part.shape === 'torus';
                  const isSelected = selectedSet.has(idx);
                  const isCutter = part.operation === 'subtract';
                  const canConvertToNodes =
                    part.shape === 'box' ||
                    part.shape === 'cylinder' ||
                    part.shape === 'prism' ||
                    part.shape === 'cone' ||
                    part.shape === 'deck_plate';

                  return (
                    <div
                      key={`${part.name}_${idx}`}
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
                      className={`rounded-lg border p-3 space-y-2 transition-colors cursor-pointer ${
                        isCutter
                          ? isSelected
                            ? 'border-red-600 bg-red-50/70'
                            : 'border-red-300 bg-red-50/40'
                          : isSelected
                            ? 'border-orange-500 bg-orange-50/40'
                            : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="text"
                          value={part.name}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            handleUpdateSubPart(idx, { name: e.target.value })
                          }
                          className="text-xs font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-orange-500 focus:outline-none min-w-0 flex-1"
                        />
                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUpdateSubPart(
                                idx,
                                {
                                  operation: isCutter ? 'add' : 'subtract',
                                },
                                'boolean_toggle'
                              );
                            }}
                            title="Alternar entre elemento sólido o cortador que resta volumen de otros elementos"
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              isCutter
                                ? 'border-red-600 bg-red-600 text-white'
                                : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                            }`}
                          >
                            <MinusCircle className="w-3 h-3" />
                            {isCutter ? 'Cortador (Resta)' : 'Restar'}
                          </button>
                          {canConvertToNodes && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const converted =
                                  convertPartToPolygonNodes(part);
                                handleUpdateSubPart(
                                  idx,
                                  {
                                    shape: 'polygon',
                                    nodes: converted.nodes,
                                    width: converted.width,
                                    depth: converted.depth,
                                  },
                                  'convert_nodes'
                                );
                                setSelectedPartIndices([idx]);
                              }}
                              title="Convierte esta figura en nodos editables para deformar su contorno"
                              className="inline-flex items-center gap-1 rounded border border-orange-200 bg-white px-2 py-0.5 text-[11px] font-medium text-orange-800 hover:bg-orange-50"
                            >
                              <Pentagon className="w-3 h-3" />
                              Editar nodos
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSplitSubParts([idx]);
                            }}
                            title="Dividir el alto de esta parte en 2 piezas (inferior y superior)"
                            className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800 hover:bg-orange-100"
                          >
                            <Scissors className="w-3 h-3" />
                            Dividir alto
                          </button>
                          {design.parts.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSeparateSubParts([idx]);
                              }}
                              title="Separar esta parte al costado sobre la cama de impresión"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Layers className="w-3 h-3" />
                              Separar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDuplicateSubPart(idx);
                            }}
                            title="Duplicar sub-pieza"
                            className="p-1 text-slate-400 hover:text-slate-700"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={design.parts.length <= 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSubPart(idx);
                            }}
                            className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                            title="Eliminar sub-pieza"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                        {isRadial ? (
                          <>
                            <label>
                              <span className="text-slate-500">Radio ext</span>
                              <input
                                type="number"
                                min={2}
                                max={105}
                                step={0.5}
                                value={part.radiusTop}
                                onChange={(e) =>
                                  handleUpdateSubPart(idx, {
                                    radiusTop: Number(e.target.value),
                                    width: Number(e.target.value) * 2,
                                    depth: Number(e.target.value) * 2,
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                            <label>
                              <span className="text-slate-500">
                                {part.shape === 'tube' || part.shape === 'c_clip'
                                  ? 'Radio int'
                                  : part.shape === 'torus'
                                    ? 'Grosor aro'
                                    : 'Radio inf'}
                              </span>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                step={0.5}
                                value={
                                  part.shape === 'torus'
                                    ? part.tubeRadius
                                    : part.radiusBottom
                                }
                                onChange={(e) =>
                                  handleUpdateSubPart(
                                    idx,
                                    part.shape === 'torus'
                                      ? { tubeRadius: Number(e.target.value) }
                                      : { radiusBottom: Number(e.target.value) }
                                  )
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                          </>
                        ) : (
                          <>
                            <label>
                              <span className="text-slate-500">Ancho X</span>
                              <input
                                type="number"
                                min={1}
                                max={210}
                                step={0.5}
                                value={part.width}
                                onChange={(e) => {
                                  const nextW = Math.max(
                                    2,
                                    Number(e.target.value) || 2
                                  );
                                  if (
                                    part.shape === 'polygon' &&
                                    part.nodes &&
                                    part.nodes.length >= 3 &&
                                    part.width > 0
                                  ) {
                                    const ratio = nextW / part.width;
                                    handleUpdateSubPart(idx, {
                                      width: nextW,
                                      nodes: part.nodes.map((n) => ({
                                        x: Math.round(n.x * ratio * 10) / 10,
                                        z: n.z,
                                      })),
                                    });
                                  } else {
                                    handleUpdateSubPart(idx, { width: nextW });
                                  }
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                            <label>
                              <span className="text-slate-500">Prof. Z</span>
                              <input
                                type="number"
                                min={1}
                                max={210}
                                step={0.5}
                                value={part.depth}
                                onChange={(e) => {
                                  const nextD = Math.max(
                                    2,
                                    Number(e.target.value) || 2
                                  );
                                  if (
                                    part.shape === 'polygon' &&
                                    part.nodes &&
                                    part.nodes.length >= 3 &&
                                    part.depth > 0
                                  ) {
                                    const ratio = nextD / part.depth;
                                    handleUpdateSubPart(idx, {
                                      depth: nextD,
                                      nodes: part.nodes.map((n) => ({
                                        x: n.x,
                                        z: Math.round(n.z * ratio * 10) / 10,
                                      })),
                                    });
                                  } else {
                                    handleUpdateSubPart(idx, { depth: nextD });
                                  }
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                          </>
                        )}

                        <label>
                          <span className="text-slate-500">Alto Y</span>
                          <input
                            type="number"
                            min={1}
                            max={220}
                            step={0.5}
                            value={part.height}
                            onChange={(e) => {
                              const nextH = Math.max(
                                1,
                                Number(e.target.value) || 1
                              );
                              const origBottom = part.y - part.height / 2;
                              const nextY = Math.max(
                                nextH / 2,
                                Math.round((origBottom + nextH / 2) * 10) / 10
                              );
                              handleUpdateSubPart(idx, {
                                height: nextH,
                                y: nextY,
                              });
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>

                        <label>
                          <span className="text-slate-500">Pos X</span>
                          <input
                            type="number"
                            min={-100}
                            max={100}
                            step={1}
                            value={part.x}
                            onChange={(e) =>
                              handleUpdateSubPart(idx, {
                                x: Number(e.target.value),
                              })
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>

                        <label>
                          <span className="text-slate-500">Pos Y</span>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step={1}
                            value={part.y}
                            onChange={(e) =>
                              handleUpdateSubPart(idx, {
                                y: Number(e.target.value),
                              })
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>

                        <label>
                          <span className="text-slate-500">Pos Z</span>
                          <input
                            type="number"
                            min={-100}
                            max={100}
                            step={1}
                            value={part.z}
                            onChange={(e) =>
                              handleUpdateSubPart(idx, {
                                z: Number(e.target.value),
                              })
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                          />
                        </label>
                        {part.shape === 'pool_return_fountain' && (
                          <>
                            <label>
                              <span className="text-slate-500">Ancho ranura</span>
                              <input
                                type="number"
                                min={1.8}
                                max={6.5}
                                step={0.2}
                                value={part.tubeRadius}
                                onChange={(e) =>
                                  handleUpdateSubPart(idx, {
                                    tubeRadius: Math.max(1.8, Math.min(6.5, Number(e.target.value) || 3.4)),
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                            <label>
                              <span className="text-slate-500">Largo ranura (°)</span>
                              <input
                                type="number"
                                min={35}
                                max={150}
                                step={5}
                                value={part.slotSpanDeg ?? 100}
                                onChange={(e) =>
                                  handleUpdateSubPart(idx, {
                                    slotSpanDeg: Math.max(35, Math.min(150, Number(e.target.value) || 100)),
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                            <label>
                              <span className="text-slate-500">Curva arco (°)</span>
                              <input
                                type="number"
                                min={80}
                                max={180}
                                step={5}
                                value={part.archSweepDeg ?? 180}
                                onChange={(e) =>
                                  handleUpdateSubPart(idx, {
                                    archSweepDeg: Math.max(80, Math.min(180, Number(e.target.value) || 180)),
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-tabular"
                              />
                            </label>
                          </>
                        )}
                      </div>

                      {part.shape === 'polygon' &&
                        part.nodes &&
                        part.nodes.length >= 3 &&
                        (isSelected || design.parts.length === 1) && (
                          <div
                            className="pt-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <NodeContourEditor
                              partName={part.name}
                              nodes={part.nodes}
                              isCutter={isCutter}
                              onChangeNodes={(nextNodes, polyBounds) =>
                                handleUpdateSubPart(idx, {
                                  nodes: nextNodes,
                                  width: polyBounds.width,
                                  depth: polyBounds.depth,
                                })
                              }
                            />
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
              );
            })()}
          </div>
        )}

        {/* Slicer Summary Card */}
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
