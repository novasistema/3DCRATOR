import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  Box,
  Check,
  Download,
  FolderOpen,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AiModelDesign,
  BoundingDimensions,
  CanvasProjectData,
  CanvasStudioSettings,
  FilamentMaterial,
  ImageCanvasEngine,
  ImageReliefSettings,
  ParametricParams,
  ParametricPresetId,
  PrintablePart,
  ReferenceImageItem,
  SavedProject,
} from '../types/studio';
import {
  PARAMETRIC_PRESETS,
  buildParametricDesign,
} from '../utils/parametricModels';
import {
  DEFAULT_IMAGE_RELIEF_SETTINGS,
  buildImageReliefDesign,
  buildImageReliefGeometries,
  fileToCompactDataUrl,
  loadImageElement,
} from '../utils/imageTo3D';
import {
  DEFAULT_CANVAS_SETTINGS,
  ExtractedForeground,
  buildCanvasObjectDesign,
  buildCanvasObjectGeometries,
  extractForegroundMask,
  generateSampleImageDataUrl,
} from '../utils/imageTo3DObject';
import { scaleDesignParts } from '../utils/customPartBuilder';
import { postJson } from '../utils/apiClient';
import {
  BedViewport3D,
  BedViewportHandle,
  CustomMeshEntry,
  FreehandDims,
} from './BedViewport3D';
import { SlicerRecipeGuide } from './SlicerRecipeGuide';

interface LupaCanvasStudioProps {
  loadedProject: SavedProject | null;
  savedCount: number;
  onSaveProject: (payload: {
    existingId?: string;
    name: string;
    notes: string;
    mode: 'canvas';
    presetId: ParametricPresetId;
    params: ParametricParams;
    aiPrompt: string;
    material: FilamentMaterial;
    filamentColor: string;
    design: AiModelDesign;
    bounds: BoundingDimensions;
    canvasData: CanvasProjectData;
  }) => SavedProject;
  onOpenProjectsTab: () => void;
  onOpenGuide?: () => void;
}

const EMPTY_PARTS: PrintablePart[] = [];

const FILAMENT_SWATCHES = [
  { name: 'Naranja Taller', hex: '#ea580c' },
  { name: 'Gris Grafito', hex: '#334155' },
  { name: 'Azul Cobalto', hex: '#2563eb' },
  { name: 'Verde Bosque', hex: '#15803d' },
  { name: 'Blanco Marfil', hex: '#e2e8f0' },
];

const ENGINE_OPTIONS: {
  id: ImageCanvasEngine;
  title: string;
  tag: string;
  desc: string;
}[] = [
  {
    id: 'silhouette_3d',
    title: 'Silueta 3D Corpórea',
    tag: 'Gratis · Local',
    desc: 'Convierte fotos, logos o dibujos en un volumen 3D orgánico con base plana o doble cara.',
  },
  {
    id: 'lathe_360',
    title: 'Torno 360° Simétrico',
    tag: 'Gratis · Local',
    desc: 'Revoluciona el perfil de la foto en 360° para vasos, macetas, copas, perillas y trofeos.',
  },
  {
    id: 'ai_multiview',
    title: 'IA Multi-Pieza 3D',
    tag: 'Gratis · Gemini',
    desc: 'Analiza 1 a 3 fotos y construye piezas compuestas reales con huecos y encastres en mm.',
  },
  {
    id: 'relief_badge',
    title: 'Relieve / Llavero',
    tag: 'Gratis · Local',
    desc: 'Placa o llavero con anilla reforzada y relieve nítido ideal para cambio de filamento.',
  },
];

export function LupaCanvasStudio({
  loadedProject,
  savedCount,
  onSaveProject,
  onOpenProjectsTab,
  onOpenGuide,
}: LupaCanvasStudioProps) {
  const viewportRef = useRef<BedViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const node1Ref = useRef<HTMLElement | null>(null);
  const node2Ref = useRef<HTMLElement | null>(null);
  const node3Ref = useRef<HTMLElement | null>(null);
  const node4Ref = useRef<HTMLElement | null>(null);

  const [activeNode, setActiveNode] = useState<1 | 2 | 3 | 4>(1);
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(
    undefined
  );

  // Node 1: Input images
  const [images, setImages] = useState<ReferenceImageItem[]>(() => {
    const sampleUrl = generateSampleImageDataUrl('bird_emblem');
    return sampleUrl
      ? [
          {
            id: 'sample-bird',
            name: 'Emblema_Ejemplo.png',
            note: 'Vista frontal',
            dataUrl: sampleUrl,
          },
        ]
      : [];
  });
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [loadedImgEl, setLoadedImgEl] = useState<HTMLImageElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Node 2 & 3: Engine & 3D dimensions
  const [settings, setSettings] = useState<CanvasStudioSettings>(
    DEFAULT_CANVAS_SETTINGS
  );
  const [reliefSettings, setReliefSettings] = useState<ImageReliefSettings>(
    DEFAULT_IMAGE_RELIEF_SETTINGS
  );
  const [description, setDescription] = useState('');
  const [material, setMaterial] = useState<FilamentMaterial>('PLA');
  const [filamentColor, setFilamentColor] = useState('#ea580c');

  // AI Multi-View state
  const [aiDesign, setAiDesign] = useState<AiModelDesign | null>(null);
  const [selectedPartIndices, setSelectedPartIndices] = useState<number[]>([]);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Viewport & Export state
  const [bounds, setBounds] = useState<BoundingDimensions>({
    x: 78,
    y: 78,
    z: 18,
    fitsEnder3: true,
  });
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [saveDrawerOpen, setSaveDrawerOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectNotes, setProjectNotes] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  // Load saved project if user opens one from "Mis Proyectos"
  useEffect(() => {
    if (!loadedProject || loadedProject.mode !== 'canvas') return;
    setActiveProjectId(loadedProject.id);
    setMaterial(loadedProject.material);
    setFilamentColor(loadedProject.filamentColor);
    setProjectName(loadedProject.name);
    setProjectNotes(loadedProject.notes);
    if (loadedProject.canvasData) {
      setImages(loadedProject.canvasData.images ?? []);
      setSelectedImageIdx(0);
      setDescription(loadedProject.canvasData.description ?? '');
      setSettings(loadedProject.canvasData.settings ?? DEFAULT_CANVAS_SETTINGS);
      if (loadedProject.canvasData.settings?.engine === 'ai_multiview') {
        setAiDesign(loadedProject.design);
      }
    }
  }, [loadedProject]);

  const activeImage = images[selectedImageIdx] ?? images[0] ?? null;

  // Load active image into HTMLImageElement whenever it changes
  useEffect(() => {
    let cancelled = false;
    if (!activeImage?.dataUrl) {
      setLoadedImgEl(null);
      return;
    }
    loadImageElement(activeImage.dataUrl)
      .then((el) => {
        if (!cancelled) setLoadedImgEl(el);
      })
      .catch(() => {
        if (!cancelled) setLoadedImgEl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeImage?.dataUrl]);

  // Node 1 foreground segmentation (100% local & instant)
  const extracted: ExtractedForeground | null = useMemo(() => {
    if (!loadedImgEl) return null;
    return extractForegroundMask(loadedImgEl, {
      bgTolerance: settings.bgTolerance,
      invertMask: settings.invertMask,
      targetRes: 92,
    });
  }, [loadedImgEl, settings.bgTolerance, settings.invertMask]);

  // Node 2/3 local 3D mesh reconstruction (100% local & instant)
  const localMeshBuild = useMemo<{
    meshes: CustomMeshEntry[] | null;
    volumeCm3?: number;
  }>(() => {
    if (settings.engine === 'ai_multiview') {
      return { meshes: null };
    }
    if (settings.engine === 'relief_badge') {
      if (!loadedImgEl) return { meshes: null };
      const relief = buildImageReliefGeometries(
        loadedImgEl,
        { x: 0, y: 0, w: 1, h: 1 },
        {
          ...reliefSettings,
          maxSizeMm: settings.targetSizeMm,
          threshold: Math.min(230, Math.max(40, 100 + settings.bgTolerance * 1.4)),
          invert: settings.invertMask,
          smoothEdges: settings.smoothSurface,
        }
      );
      return { meshes: relief.geometries };
    }
    if (!extracted) return { meshes: null };
    const built = buildCanvasObjectGeometries(extracted, settings);
    return {
      meshes: built.geometries,
      volumeCm3: built.volumeCm3,
    };
  }, [
    settings,
    reliefSettings,
    loadedImgEl,
    extracted,
  ]);

  // Dispose geometries cleanly when replaced or unmounted
  useEffect(() => {
    const meshes = localMeshBuild.meshes;
    return () => {
      if (meshes) {
        meshes.forEach((m) => m.geometry.dispose());
      }
    };
  }, [localMeshBuild.meshes]);

  const activeDesign: AiModelDesign = useMemo(() => {
    const imgName = activeImage?.name ?? 'Objeto_3D';
    if (settings.engine === 'ai_multiview') {
      if (aiDesign) return aiDesign;
      return {
        ...buildCanvasObjectDesign(imgName, material, settings),
        summary:
          'Pulsa "Reconstruir 3D con IA Gratis" en el Nodo 02 para que la IA analice tus fotos y arme el objeto compuesto en milímetros.',
        parts: buildParametricDesign(
          'phone_stand',
          PARAMETRIC_PRESETS[2].defaults
        ).parts,
      };
    }
    if (settings.engine === 'relief_badge') {
      return buildImageReliefDesign(imgName, material, {
        ...reliefSettings,
        maxSizeMm: settings.targetSizeMm,
      });
    }
    return buildCanvasObjectDesign(
      imgName,
      material,
      settings,
      localMeshBuild.volumeCm3
    );
  }, [
    activeImage?.name,
    settings,
    aiDesign,
    material,
    reliefSettings,
    localMeshBuild.volumeCm3,
  ]);

  const customMeshesToRender: CustomMeshEntry[] | null =
    settings.engine === 'ai_multiview' ? null : localMeshBuild.meshes;

  const partsToRender: PrintablePart[] =
    settings.engine === 'ai_multiview' ? activeDesign.parts : EMPTY_PARTS;

  const handleBoundsChange = (next: BoundingDimensions) => {
    setBounds((prev) =>
      prev.x === next.x &&
      prev.y === next.y &&
      prev.z === next.z &&
      prev.fitsEnder3 === next.fitsEnder3
        ? prev
        : next
    );
  };

  const scrollToNode = (n: 1 | 2 | 3 | 4) => {
    setActiveNode(n);
    const refMap = { 1: node1Ref, 2: node2Ref, 3: node3Ref, 4: node4Ref };
    refMap[n].current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const addImageFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;

    const remaining = Math.max(0, 3 - images.length);
    const toProcess = list.slice(0, remaining > 0 ? remaining : 1);
    const added: ReferenceImageItem[] = [];

    for (const file of toProcess) {
      try {
        const dataUrl = await fileToCompactDataUrl(file, 960);
        added.push({
          id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          note:
            images.length + added.length === 0
              ? 'Vista principal'
              : `Vista ${images.length + added.length + 1}`,
          dataUrl,
        });
      } catch {
        // Ignore corrupt file
      }
    }

    if (added.length > 0) {
      setImages((prev) => {
        const next =
          prev.length === 1 && prev[0].id.startsWith('sample-')
            ? added
            : [...prev, ...added].slice(0, 3);
        setSelectedImageIdx(Math.max(0, next.length - added.length));
        return next;
      });
      setAiError(null);
      setExportMessage(null);
    }
  };

  const handleFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await addImageFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files?.length) {
      await addImageFiles(e.dataTransfer.files);
    }
  };

  const handleLoadSample = (kind: 'vase' | 'bird_emblem' | 'bracket') => {
    const url = generateSampleImageDataUrl(kind);
    if (!url) return;
    const labelMap = {
      vase: 'Jarron_Ejemplo.png',
      bird_emblem: 'Emblema_Escudo.png',
      bracket: 'Soporte_Escuadra.png',
    };
    setImages([
      {
        id: `sample-${kind}`,
        name: labelMap[kind],
        note: 'Vista principal de prueba',
        dataUrl: url,
      },
    ]);
    setSelectedImageIdx(0);
    setAiError(null);
    setExportMessage(null);

    if (kind === 'vase') {
      setSettings((s) => ({
        ...s,
        engine: 'lathe_360',
        hollowMode: true,
        targetSizeMm: 90,
        wallThicknessMm: 3.2,
        bgTolerance: 36,
        invertMask: false,
      }));
    } else if (kind === 'bird_emblem') {
      setSettings((s) => ({
        ...s,
        engine: 'silhouette_3d',
        targetSizeMm: 78,
        depthThicknessMm: 8,
        sculptHeightMm: 10,
        doubleSided: false,
        bgTolerance: 36,
        invertMask: false,
      }));
    } else {
      setSettings((s) => ({
        ...s,
        engine: 'silhouette_3d',
        targetSizeMm: 85,
        depthThicknessMm: 12,
        sculptHeightMm: 2,
        doubleSided: false,
        bgTolerance: 36,
        invertMask: false,
      }));
      setDescription(
        'Soporte en L con nervio de refuerzo central y dos agujeros pasantes para tornillos M5'
      );
    }
  };

  const handleRunAiReconstruction = async () => {
    if (images.length === 0 && !description.trim()) {
      setAiError('Sube al menos una imagen o escribe qué objeto quieres reconstruir.');
      return;
    }
    setIsGeneratingAi(true);
    setAiError(null);
    setExportMessage(null);
    try {
      const result = await postJson<AiModelDesign>('/api/ai/image-to-3d', {
        images: images.map((im) => ({
          name: im.name,
          note: im.note,
          dataUrl: im.dataUrl,
        })),
        description,
        targetSizeMm: settings.targetSizeMm,
        material,
      });
      setAiDesign(result);
      setSelectedPartIndices([]);
      setSettings((s) => ({ ...s, engine: 'ai_multiview' }));
      setActiveNode(4);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la reconstrucción 3D con IA.'
      );
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleViewportResize = (dims: FreehandDims) => {
    const nextMain = Math.max(25, Math.min(195, Math.round(Math.max(dims.widthMm, dims.depthMm))));
    if (settings.engine === 'ai_multiview' && aiDesign) {
      const base = Math.max(bounds.x, bounds.y, 20);
      const factor = nextMain / base;
      setAiDesign((prev) =>
        prev
          ? {
              ...prev,
              parts: scaleDesignParts(prev.parts, bounds, dims),
            }
          : prev
      );
    } else if (settings.engine === 'lathe_360') {
      const nextH = Math.max(25, Math.min(210, Math.round(dims.heightMm)));
      setSettings((s) => ({ ...s, targetSizeMm: nextH }));
    } else {
      const nextHeight = Math.max(3, Math.min(60, Math.round(dims.heightMm)));
      setSettings((s) => ({
        ...s,
        targetSizeMm: nextMain,
        depthThicknessMm: Math.max(2, Math.round(nextHeight * 0.5)),
        sculptHeightMm: Math.max(0, Math.round(nextHeight * 0.5)),
      }));
    }
  };

  const handleBatchPartsTransform = (
    updates: Array<{ index: number; patch: Partial<PrintablePart> }>
  ) => {
    if (!aiDesign) return;
    setAiDesign((prev) => {
      if (!prev) return prev;
      const nextParts = prev.parts.map((part, i) => {
        const found = updates.find((u) => u.index === i);
        return found ? { ...part, ...found.patch } : part;
      });
      return { ...prev, parts: nextParts };
    });
  };

  const handleExportStl = () => {
    const slug = (activeDesign.title || 'objeto_3d')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_|_$/g, '');
    viewportRef.current?.exportBinaryStl(slug || 'objeto_canvas_3d');
    setExportMessage(
      'Archivo .STL binario descargado. Ábrelo en OrcaSlicer o Cura o usa la descarga .GCODE directa.'
    );
  };

  const handleExportGcode = () => {
    if (!viewportRef.current) return;
    const slug = (activeDesign.title || 'objeto_3d')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_|_$/g, '');
    const res = viewportRef.current.exportEnder3Gcode(slug || 'objeto_canvas_3d', {
      recipe: activeDesign.slicerRecipe,
      material,
      includeBrim: activeDesign.slicerRecipe.needsBrim,
    });
    setExportMessage(
      `GCODE Ender 3 Pro listo (${res.layerCount} capas · ~${res.estimatedGrams} g · ~${res.estimatedMinutes} min). Cópialo a la tarjeta microSD.`
    );
  };

  const handleConfirmSave = () => {
    const saved = onSaveProject({
      existingId: activeProjectId,
      name: projectName.trim() || activeDesign.title,
      notes: projectNotes.trim() || activeDesign.summary,
      mode: 'canvas',
      presetId: 'phone_stand',
      params: PARAMETRIC_PRESETS[2].defaults,
      aiPrompt: description,
      material,
      filamentColor,
      design: activeDesign,
      bounds,
      canvasData: {
        images,
        description,
        settings,
      },
    });
    setActiveProjectId(saved.id);
    setSaveDrawerOpen(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2600);
  };

  const activeEngineMeta =
    ENGINE_OPTIONS.find((e) => e.id === settings.engine) ?? ENGINE_OPTIONS[0];

  return (
    <div className="space-y-5">
      {/* Connected 4-Node Lupa-Style Visual Pipeline */}
      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          {[
            {
              step: 1 as const,
              code: '01 · Entrada',
              title: 'Imagen de referencia',
              summary:
                images.length > 0
                  ? `${images.length} imagen(es) · ${activeImage?.name ?? ''}`
                  : 'Sube JPG, PNG o WEBP',
            },
            {
              step: 2 as const,
              code: '02 · Reconstrucción',
              title: activeEngineMeta.title,
              summary: activeEngineMeta.tag,
            },
            {
              step: 3 as const,
              code: '03 · Cama Ender 3',
              title: `${bounds.x} × ${bounds.y} × ${bounds.z} mm`,
              summary: `${material} · ${bounds.fitsEnder3 ? 'Cabe en cama' : 'Excede 220 mm'}`,
            },
            {
              step: 4 as const,
              code: '04 · Impresora',
              title: 'Exportar .STL / .GCODE',
              summary: `~${activeDesign.slicerRecipe.estimatedGrams} g · ~${activeDesign.slicerRecipe.estimatedMinutes} min`,
            },
          ].map((node, i) => {
            const isActive = activeNode === node.step;
            return (
              <div key={node.step} className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => scrollToNode(node.step)}
                  className={`flex-1 text-left rounded-lg border px-3.5 py-2.5 transition-colors min-w-0 ${
                    isActive
                      ? 'border-orange-500 bg-orange-50/50'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500">
                    {node.code}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                    {node.title}
                  </div>
                  <div className="text-xs text-slate-600 truncate font-mono-tabular mt-0.5">
                    {node.summary}
                  </div>
                </button>
                {i < 3 && (
                  <ArrowRight className="hidden lg:block w-4 h-4 text-slate-400 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Two-Column Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Pipeline Inspector (Nodes 1, 2, 3) */}
        <div className="lg:col-span-5 space-y-4">
          {/* NODE 1: Upload & Cutout */}
          <section
            ref={node1Ref}
            onClick={() => setActiveNode(1)}
            className={`bg-white border rounded-xl p-5 space-y-4 transition-colors ${
              activeNode === 1 ? 'border-slate-300' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Nodo 01 · Imagen de entrada (100% gratis)
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  Sube tu foto, silueta o boceto
                </h2>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                multiple
                onChange={handleFileInput}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Subir imagen
              </button>
            </div>

            {/* Drag-drop zone & sample switcher */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed p-3 transition-colors ${
                isDraggingFile
                  ? 'border-orange-500 bg-orange-50/40'
                  : 'border-slate-300 bg-slate-50/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                  Arrastra hasta 3 vistas (JPG, PNG, WEBP)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleLoadSample('bird_emblem')}
                    className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-slate-400"
                  >
                    Ejemplo Emblema
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadSample('vase')}
                    className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-slate-400"
                  >
                    Ejemplo Jarrón 360°
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadSample('bracket')}
                    className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-slate-400"
                  >
                    Ejemplo Soporte
                  </button>
                </div>
              </div>
            </div>

            {/* Uploaded Thumbnails */}
            {images.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {images.map((img, idx) => (
                  <div
                    key={img.id}
                    className={`rounded-lg border p-1.5 cursor-pointer transition-colors ${
                      selectedImageIdx === idx
                        ? 'border-orange-500 bg-orange-50/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                    onClick={() => setSelectedImageIdx(idx)}
                  >
                    <div className="relative h-16 rounded bg-slate-100 overflow-hidden flex items-center justify-center">
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        className="max-h-full max-w-full object-contain"
                      />
                      <button
                        type="button"
                        title="Quitar imagen"
                        onClick={(e) => {
                          e.stopPropagation();
                          setImages((prev) => {
                            const next = prev.filter((_, i) => i !== idx);
                            setSelectedImageIdx(0);
                            return next;
                          });
                        }}
                        className="absolute top-1 right-1 p-1 rounded bg-white/90 text-slate-600 hover:text-red-600 border border-slate-200"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={img.note}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setImages((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, note: val } : item
                          )
                        );
                      }}
                      placeholder="Ej. Vista frontal"
                      className="mt-1.5 w-full text-[11px] px-1.5 py-1 rounded border border-slate-200 text-slate-700 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Original vs Extracted Foreground Cutout Preview */}
            {activeImage && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    Original
                  </div>
                  <div className="h-28 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={activeImage.dataUrl}
                      alt={activeImage.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    Recorte 3D detectado
                  </div>
                  <div className="h-28 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center p-2 overflow-hidden">
                    {extracted?.previewDataUrl ? (
                      <img
                        src={extracted.previewDataUrl}
                        alt="Silueta detectada"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">Procesando...</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Cutout cleanup controls */}
            {settings.engine !== 'ai_multiview' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Limpieza de fondo</span>
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {settings.bgTolerance}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={95}
                    step={2}
                    value={settings.bgTolerance}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        bgTolerance: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-orange-600"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 self-end pb-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.invertMask}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, invertMask: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  Invertir fondo / objeto
                </label>
              </div>
            )}
          </section>

          {/* NODE 2: Free 3D Engine */}
          <section
            ref={node2Ref}
            onClick={() => setActiveNode(2)}
            className={`bg-white border rounded-xl p-5 space-y-4 transition-colors ${
              activeNode === 2 ? 'border-slate-300' : 'border-slate-200'
            }`}
          >
            <div>
              <div className="text-xs font-medium text-slate-500">
                Nodo 02 · Forma de trabajo 3D
              </div>
              <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                Elige cómo convertir tu imagen a 3D
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ENGINE_OPTIONS.map((opt) => {
                const selected = settings.engine === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSettings((s) => ({ ...s, engine: opt.id }));
                      setExportMessage(null);
                    }}
                    className={`text-left rounded-lg border p-3 transition-colors ${
                      selected
                        ? 'border-orange-600 bg-orange-50/50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {opt.title}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {opt.tag}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {settings.engine === 'ai_multiview' && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Describe qué objeto es o qué partes debe tener (opcional si la foto es clara)
                  </span>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ej. Soporte de pared visto en las fotos con 2 agujeros para tornillo y pestaña superior..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
                  />
                </label>

                {aiError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {aiError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isGeneratingAi}
                  onClick={handleRunAiReconstruction}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60 transition-colors"
                >
                  {isGeneratingAi ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Analizando imágenes y construyendo piezas 3D...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Reconstruir 3D con IA Gratis ({images.length} imagen/es)
                    </>
                  )}
                </button>
              </div>
            )}
          </section>

          {/* NODE 3: Scale, Thickness, Material */}
          <section
            ref={node3Ref}
            onClick={() => setActiveNode(3)}
            className={`bg-white border rounded-xl p-5 space-y-4 transition-colors ${
              activeNode === 3 ? 'border-slate-300' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Nodo 03 · Escala en milímetros y material
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  Ajusta el volumen antes de imprimir
                </h2>
              </div>
              <SlidersHorizontal className="w-4 h-4 text-slate-400" />
            </div>

            {/* Material selector */}
            <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(['PLA', 'PLA+', 'PETG', 'TPU 95A'] as FilamentMaterial[]).map(
                (mat) => (
                  <button
                    key={mat}
                    type="button"
                    onClick={() => setMaterial(mat)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      material === mat
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mat}
                  </button>
                )
              )}
            </div>

            {/* Target size */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-700 font-medium">
                  {settings.engine === 'lathe_360'
                    ? 'Altura total del objeto'
                    : 'Medida principal (ancho / largo)'}
                </span>
                <span className="font-mono-tabular font-semibold text-orange-700">
                  {settings.targetSizeMm} mm
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={195}
                step={1}
                value={settings.targetSizeMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSettings((s) => ({ ...s, targetSizeMm: val }));
                }}
                className="w-full accent-orange-600"
              />
            </label>

            {settings.engine === 'silhouette_3d' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Espesor base</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {settings.depthThicknessMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={35}
                      step={0.5}
                      value={settings.depthThicknessMm}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          depthThicknessMm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-orange-600"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Volumen esculpido</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {settings.sculptHeightMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={35}
                      step={0.5}
                      value={settings.sculptHeightMm}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          sculptHeightMm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-orange-600"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Detalle de luces y sombras</span>
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {settings.detailStrength}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={settings.detailStrength}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        detailStrength: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-orange-600"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.doubleSided}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          doubleSided: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    Doble cara simétrica
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.smoothSurface}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          smoothSurface: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    Suavizar contornos
                  </label>
                </div>
              </div>
            )}

            {settings.engine === 'lathe_360' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.hollowMode}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          hollowMode: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    Recipiente hueco (vaso / maceta)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.smoothSurface}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          smoothSurface: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    Suavizar perfil 360°
                  </label>
                </div>

                {settings.hollowMode && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Grosor de pared</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {settings.wallThicknessMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.8}
                      max={8}
                      step={0.2}
                      value={settings.wallThicknessMm}
                      onChange={(e) =>
                        setSettings((s) => ({
                          ...s,
                          wallThicknessMm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-orange-600"
                    />
                  </label>
                )}
              </div>
            )}

            {settings.engine === 'relief_badge' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                  {[
                    { id: 'keychain_rect' as const, label: 'Llavero Rect.' },
                    { id: 'keychain_round' as const, label: 'Llavero Redondo' },
                    { id: 'plaque' as const, label: 'Placa' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setReliefSettings((r) => ({ ...r, baseShape: item.id }))
                      }
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                        reliefSettings.baseShape === item.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Base</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {reliefSettings.baseHeightMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.4}
                      max={6}
                      step={0.2}
                      value={reliefSettings.baseHeightMm}
                      onChange={(e) =>
                        setReliefSettings((r) => ({
                          ...r,
                          baseHeightMm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-orange-600"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Relieve</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {reliefSettings.reliefHeightMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={5}
                      step={0.2}
                      value={reliefSettings.reliefHeightMm}
                      onChange={(e) =>
                        setReliefSettings((r) => ({
                          ...r,
                          reliefHeightMm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-orange-600"
                    />
                  </label>
                </div>
              </div>
            )}

            {settings.engine === 'ai_multiview' && aiDesign && (
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-600">
                  <Layers className="w-3.5 h-3.5 inline mr-1 text-slate-500" />
                  {aiDesign.parts.length} partes editables en el visor 3D
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const base = Math.max(bounds.x, bounds.y, 20);
                    const factor = settings.targetSizeMm / base;
                    setAiDesign((prev) =>
                      prev
                        ? {
                            ...prev,
                            parts: scaleDesignParts(prev.parts, bounds, {
                              widthMm: Math.round(bounds.x * factor * 10) / 10,
                              depthMm: Math.round(bounds.y * factor * 10) / 10,
                              heightMm: Math.round(bounds.z * factor * 10) / 10,
                            }),
                          }
                        : prev
                    );
                  }}
                  className="px-2.5 py-1 rounded border border-slate-300 font-medium text-slate-700 hover:bg-slate-50"
                >
                  Aplicar {settings.targetSizeMm} mm
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Right 3D Stage & Export (Node 4) */}
        <section
          ref={node4Ref}
          onClick={() => setActiveNode(4)}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          {/* Header + Export Actions */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">
                Nodo 04 · Vista previa en cama Ender 3 y exportación
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5 truncate">
                {activeDesign.title}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {activeDesign.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setProjectName(activeDesign.title);
                  setProjectNotes(activeDesign.summary);
                  setSaveDrawerOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                {justSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Guardado
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Guardar
                  </>
                )}
              </button>

              {savedCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenProjectsTab}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Proyectos ({savedCount})
                </button>
              )}

              <button
                type="button"
                onClick={handleExportStl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar .STL
              </button>

              <button
                type="button"
                onClick={handleExportGcode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
              >
                <Box className="w-3.5 h-3.5" />
                Descargar .GCODE
              </button>
            </div>
          </div>

          {/* Inline Save Drawer */}
          {saveDrawerOpen && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                Guardar objeto en Mis Proyectos
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Nombre del proyecto"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                />
                <input
                  type="text"
                  value={projectNotes}
                  onChange={(e) => setProjectNotes(e.target.value)}
                  placeholder="Notas (medidas, uso, filamento)..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-orange-600"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  className="px-3 py-1.5 rounded-md bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700"
                >
                  Confirmar guardado
                </button>
                <button
                  type="button"
                  onClick={() => setSaveDrawerOpen(false)}
                  className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {exportMessage && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {exportMessage}
            </div>
          )}

          {/* Interactive 3D Ender 3 Bed Viewport */}
          <div className="h-[480px]">
            <BedViewport3D
              ref={viewportRef}
              parts={partsToRender}
              customMeshes={customMeshesToRender}
              modelTitle={activeDesign.title}
              filamentColor={filamentColor}
              selectedPartIndices={selectedPartIndices}
              onSelectPartIndices={setSelectedPartIndices}
              onFreehandResize={handleViewportResize}
              onBatchPartsTransform={
                settings.engine === 'ai_multiview'
                  ? handleBatchPartsTransform
                  : undefined
              }
              onBoundsChange={handleBoundsChange}
            />
          </div>

          {/* Camera + Swatches bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'iso', label: 'Isométrica' },
                  { id: 'front', label: 'Frente' },
                  { id: 'top', label: 'Superior' },
                  { id: 'side', label: 'Lateral' },
                ] as const
              ).map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => viewportRef.current?.setCameraPreset(cam.id)}
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSettings(DEFAULT_CANVAS_SETTINGS);
                  setAiError(null);
                  setExportMessage(null);
                }}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reiniciar
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Color:</span>
              {FILAMENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.name}
                  onClick={() => setFilamentColor(swatch.hex)}
                  className={`w-5 h-5 rounded-full border transition-transform ${
                    filamentColor === swatch.hex
                      ? 'border-slate-900 scale-110 ring-2 ring-orange-500/40'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              ))}
            </div>
          </div>

          {/* Quiet Tabular Telemetry Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div>
              <div className="text-slate-500">Dimensiones (X×Y×Z)</div>
              <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                {bounds.x} × {bounds.y} × {bounds.z} mm
              </div>
            </div>
            <div>
              <div className="text-slate-500">Consumo estimado</div>
              <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.estimatedGrams} g ·{' '}
                {activeDesign.slicerRecipe.estimatedMinutes} min
              </div>
            </div>
            <div>
              <div className="text-slate-500">Boquilla / Cama ({material})</div>
              <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.nozzleTempC} °C /{' '}
                {activeDesign.slicerRecipe.bedTempC} °C
              </div>
            </div>
            <div>
              <div className="text-slate-500">Soportes / Capa</div>
              <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                {activeDesign.slicerRecipe.needsSupports ? 'Sí (Árbol)' : 'Sin soportes'} ·{' '}
                {activeDesign.slicerRecipe.layerHeightMm} mm
              </div>
            </div>
          </div>

          <SlicerRecipeGuide
            recipe={activeDesign.slicerRecipe}
            material={material}
            onOpenGuide={onOpenGuide}
          />
        </section>
      </div>
    </div>
  );
}
