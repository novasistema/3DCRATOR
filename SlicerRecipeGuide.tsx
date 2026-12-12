import { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal, Wrench } from 'lucide-react';
import { FilamentMaterial, SlicerRecipe } from '../types/studio';

interface SlicerRecipeGuideProps {
  recipe: SlicerRecipe;
  material: FilamentMaterial;
  onOpenGuide?: () => void;
}

type SlicerSoftware = 'orca' | 'cura';

interface SlicerRow {
  section: string;
  setting: string;
  value: string;
  where: string;
}

export function SlicerRecipeGuide({
  recipe,
  material,
  onOpenGuide,
}: SlicerRecipeGuideProps) {
  const [open, setOpen] = useState(false);
  const [slicer, setSlicer] = useState<SlicerSoftware>('orca');

  const bedFirstLayerNote =
    material === 'PETG'
      ? `${Math.max(recipe.bedTempC, 75)} °C (clave para PETG)`
      : `${recipe.bedTempC} °C`;

  const fanRule =
    material === 'PETG'
      ? '0% en capas 1–3, luego 30–40%'
      : material === 'TPU 95A'
        ? '0% en capas 1–2, luego 40–50%'
        : '0% en capas 1–2, luego 100%';

  const orcaRows: SlicerRow[] = [
    {
      section: '01. Impresora',
      setting: 'Perfil de máquina',
      value: 'Creality Ender-3 Pro 0.4 nozzle',
      where: 'Panel izquierdo arriba (Previsualizar / Preparar)',
    },
    {
      section: '02. Filamento',
      setting: `Material (${material}) — Boquilla`,
      value: `${recipe.nozzleTempC} °C`,
      where: 'Ícono del lápiz junto al filamento → Temperatura de boquilla',
    },
    {
      section: '02. Filamento',
      setting: 'Temperatura de cama',
      value: bedFirstLayerNote,
      where: 'Mismo menú de filamento → Placa lisa / texturizada',
    },
    {
      section: '03. Calidad',
      setting: 'Altura de capa / Primera capa',
      value: `${recipe.layerHeightMm} mm / 0.20 mm`,
      where: 'Pestaña Calidad → Altura de capa y Altura primera capa',
    },
    {
      section: '04. Fuerza',
      setting: 'Bucles de pared (Perímetros)',
      value: `${recipe.wallsCount} paredes`,
      where: 'Pestaña Fuerza → Paredes → Bucles de pared',
    },
    {
      section: '04. Fuerza',
      setting: 'Densidad de relleno disperso',
      value: `${recipe.infillPercent}% (Gyroid)`,
      where: 'Pestaña Fuerza → Relleno disperso',
    },
    {
      section: '05. Velocidad y Adherencia',
      setting: 'Primera capa y Borde (Brim)',
      value: recipe.needsBrim
        ? '20 mm/s · Borde exterior 5 mm'
        : '20 mm/s · Brim 5 mm si la base es chica',
      where: 'Velocidad → Primera capa | Otros → Tipo de borde (Brim)',
    },
    {
      section: '06. Soporte y Ventilador',
      setting: 'Soportes y Refrigeración',
      value: `${recipe.needsSupports ? 'Soporte Árbol (Auto)' : 'Sin soporte'} · Vent.: ${fanRule}`,
      where: 'Pestaña Soporte | Filamento → Refrigeración',
    },
  ];

  const curaRows: SlicerRow[] = [
    {
      section: '01. Impresora y Material',
      setting: 'Máquina / Filamento',
      value: `Creality Ender-3 Pro · ${material}`,
      where: 'Barra superior de Cura',
    },
    {
      section: '02. Calidad',
      setting: 'Altura de capa / Capa inicial',
      value: `${recipe.layerHeightMm} mm / 0.20 mm`,
      where: 'Configuración personalizada → Calidad',
    },
    {
      section: '03. Paredes',
      setting: 'Recuento de líneas de pared',
      value: `${recipe.wallsCount}`,
      where: 'Configuración personalizada → Paredes',
    },
    {
      section: '04. Relleno',
      setting: 'Densidad del relleno',
      value: `${recipe.infillPercent}% (Giroide)`,
      where: 'Configuración personalizada → Relleno',
    },
    {
      section: '05. Material',
      setting: 'Temp. impresión / Temp. placa',
      value: `${recipe.nozzleTempC} °C / ${bedFirstLayerNote}`,
      where: 'Configuración personalizada → Material',
    },
    {
      section: '06. Velocidad y Refrigeración',
      setting: 'Velocidad capa inicial / Ventilador',
      value: `20 mm/s · ${fanRule}`,
      where: 'Velocidad → Velocidad capa inicial | Refrigeración',
    },
    {
      section: '07. Soporte y Adherencia',
      setting: 'Soporte y Adherencia de placa',
      value: `${recipe.needsSupports ? 'Árbol (Activado)' : 'Desactivado'} · ${
        recipe.needsBrim ? 'Borde (Brim) 5 mm' : 'Falda o Borde (Brim) 5 mm'
      }`,
      where: 'Soporte | Adherencia de la placa de impresión',
    },
  ];

  const rows = slicer === 'orca' ? orcaRows : curaRows;

  return (
    <div className="pt-2 border-t border-slate-100 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-semibold text-orange-700 hover:text-orange-800 transition-colors whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>
            {open
              ? 'Ocultar guía paso a paso para OrcaSlicer / Cura'
              : '¿Cómo cargo estos datos en OrcaSlicer / Cura?'}
          </span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>

        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap shrink-0"
          >
            <Wrench className="w-3.5 h-3.5 text-slate-500" />
            <span>¿No se pega a la cama? Ver solución</span>
          </button>
        )}
      </div>

      {open && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700">
              Abre tu archivo <strong>.STL</strong> en el programa y copia estos campos exactos antes de presionar <strong>Laminar (Slice)</strong> y guardar el <strong>.GCODE</strong>:
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setSlicer('orca')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  slicer === 'orca'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                OrcaSlicer
              </button>
              <button
                type="button"
                onClick={() => setSlicer('cura')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  slicer === 'cura'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                UltiMaker Cura
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {rows.map((row) => (
              <div
                key={`${slicer}-${row.section}-${row.setting}`}
                className="py-2 grid grid-cols-1 md:grid-cols-12 gap-1.5 md:gap-3 text-xs items-baseline"
              >
                <div className="md:col-span-3 font-medium text-slate-500">
                  {row.section}
                </div>
                <div className="md:col-span-4 font-semibold text-slate-900">
                  {row.setting}
                </div>
                <div className="md:col-span-2 font-mono-tabular font-semibold text-orange-700">
                  {row.value}
                </div>
                <div className="md:col-span-3 text-slate-600">{row.where}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
