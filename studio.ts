export type PartShape =
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'torus'
  | 'hollow_cylinder'
  | 'tube'
  | 'prism'
  | 'c_clip'
  | 'deck_plate'
  | 'polygon'
  | 'pool_return_fountain';

export type PartRole = 'primary' | 'secondary' | 'accent';
export type PartBooleanOp = 'add' | 'subtract';

export interface ContourNode {
  x: number;
  z: number;
  cx?: number;
  cz?: number;
}

export type FilamentMaterial = 'PLA' | 'PLA+' | 'PETG' | 'TPU 95A';

export interface PrintablePart {
  name: string;
  shape: PartShape;
  width: number;
  height: number;
  depth: number;
  radiusTop: number;
  radiusBottom: number;
  tubeRadius: number;
  wallThickness: number;
  sides: number;
  arcDeg?: number;
  slotSpanDeg?: number;
  archSweepDeg?: number;
  nodes?: ContourNode[];
  operation?: PartBooleanOp;
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  role: PartRole;
}

export interface SlicerRecipe {
  layerHeightMm: number;
  nozzleTempC: number;
  bedTempC: number;
  infillPercent: number;
  wallsCount: number;
  needsSupports: boolean;
  needsBrim: boolean;
  estimatedGrams: number;
  estimatedMinutes: number;
  printTip: string;
}

export interface AiModelDesign {
  title: string;
  summary: string;
  parts: PrintablePart[];
  slicerRecipe: SlicerRecipe;
  externalAiPrompt: string;
  searchKeywords: string[];
}

export interface BoundingDimensions {
  x: number;
  y: number;
  z: number;
  fitsEnder3: boolean;
}

export interface TroubleshootAdvice {
  cause: string;
  immediateFix: string;
  slicerAdjustment: string;
  mechanicalCheck: string;
}

export interface RepoSearchResult {
  englishQueries: string[];
  spanishQueries: string[];
  recommendedCategory: string;
  commercialTip: string;
}

export type ParametricPresetId =
  | 'pool_return_fountain'
  | 'pool_pole_stop'
  | 'phone_stand'
  | 'keychain'
  | 'organizer_box'
  | 'geometric_pot'
  | 'wall_hook'
  | 'level_test';

export interface ParametricParams {
  width: number;
  depth: number;
  height: number;
  thickness: number;
  angleDeg: number;
  compartments: number;
  slotSpanDeg?: number;
  archSweepDeg?: number;
}

export interface ImageCropRect {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
}

export type ImageBaseShape = 'keychain_rect' | 'keychain_round' | 'plaque';
export type ImageReliefMode = 'logo' | 'grayscale';
export type KeychainRingSide = 'left' | 'top';

export interface ImageReliefSettings {
  baseShape: ImageBaseShape;
  reliefMode: ImageReliefMode;
  ringSide: KeychainRingSide;
  maxSizeMm: number;
  baseHeightMm: number;
  reliefHeightMm: number;
  threshold: number;
  invert: boolean;
  smoothEdges: boolean;
}

export interface ImageReliefProjectData {
  imageName: string;
  imageDataUrl: string;
  crop: ImageCropRect;
  settings: ImageReliefSettings;
}

export type CustomSpecType =
  | 'pool_return_fountain'
  | 'clamp_stop'
  | 'l_bracket'
  | 'adapter_bushing'
  | 'radial_hub'
  | 'custom_box'
  | 'image_plaque'
  | 'free_assembly';

export interface CustomMeasurements {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  innerDiameterMm: number;
  wallThicknessMm: number;
  clearanceMm: number;
  slotSpanDeg?: number;
  archSweepDeg?: number;
}

export interface ReferenceImageItem {
  id: string;
  name: string;
  note: string;
  dataUrl: string;
}

export interface CustomProjectData {
  specType: CustomSpecType;
  description: string;
  measurements: CustomMeasurements;
  useImageRelief: boolean;
  referenceImages: ReferenceImageItem[];
}

export type ImageCanvasEngine =
  | 'silhouette_3d'
  | 'lathe_360'
  | 'ai_multiview'
  | 'relief_badge';

export interface CanvasStudioSettings {
  engine: ImageCanvasEngine;
  targetSizeMm: number;
  depthThicknessMm: number;
  sculptHeightMm: number;
  wallThicknessMm: number;
  doubleSided: boolean;
  hollowMode: boolean;
  bgTolerance: number;
  invertMask: boolean;
  smoothSurface: boolean;
  detailStrength: number;
}

export interface CanvasProjectData {
  images: ReferenceImageItem[];
  description: string;
  settings: CanvasStudioSettings;
}

export interface SavedProject {
  id: string;
  name: string;
  notes: string;
  mode: 'ai' | 'parametric' | 'image' | 'custom' | 'canvas';
  presetId: ParametricPresetId;
  params: ParametricParams;
  aiPrompt: string;
  material: FilamentMaterial;
  filamentColor: string;
  design: AiModelDesign;
  bounds: BoundingDimensions;
  imageRelief?: ImageReliefProjectData;
  customData?: CustomProjectData;
  canvasData?: CanvasProjectData;
  createdAt: string;
  updatedAt: string;
}



