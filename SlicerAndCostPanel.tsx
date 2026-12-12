import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { FilamentMaterial } from '../types/studio';

type QualityMode = '0.12' | '0.16' | '0.20' | '0.28';
type PieceMode = 'figura' | 'articulado' | 'funcional' | 'lampara';

interface SlicerConfig {
  nozzleTemp: string;
  bedTemp: string;
  retractionDist: string;
  retractionSpeed: string;
  outerWallSpeed: string;
  innerSpeed: string;
  firstLayerSpeed: string;
  fanPercent: string;
  walls: number;
  infill: string;
  supports: string;
  brim: string;
}

const MATERIAL_BASE: Record<
  FilamentMaterial,
  {
    nozzle: string;
    bed: string;
    retractDist: string;
    retractSpeed: string;
    fan: string;
    maxSpeedFactor: number;
  }
> = {
  PLA: {
    nozzle: '205 °C',
    bed: '60 °C',
    retractDist: '5.5 mm',
    retractSpeed: '45 mm/s',
    fan: '100% (desde capa 2)',
    maxSpeedFactor: 1,
  },
  'PLA+': {
    nozzle: '212 °C',
    bed: '60 °C',
    retractDist: '5.5 mm',
    retractSpeed: '45 mm/s',
    fan: '100% (desde capa 2)',
    maxSpeedFactor: 1,
  },
  PETG: {
    nozzle: '235 °C',
    bed: '75 °C',
    retractDist: '6.0 mm',
    retractSpeed: '30 mm/s',
    fan: '35% (desde capa 3)',
    maxSpeedFactor: 0.8,
  },
  'TPU 95A': {
    nozzle: '225 °C',
    bed: '50 °C',
    retractDist: '1.5 mm (o desactivada)',
    retractSpeed: '20 mm/s',
    fan: '60% (desde capa 3)',
    maxSpeedFactor: 0.45,
  },
};

export function SlicerAndCostPanel() {
  const [material, setMaterial] = useState<FilamentMaterial>('PLA');
  const [quality, setQuality] = useState<QualityMode>('0.16');
  const [pieceType, setPieceType] = useState<PieceMode>('figura');
  const [copiedProfile, setCopiedProfile] = useState(false);

  // Cost calculator state
  const [spoolPrice, setSpoolPrice] = useState(24000);
  const [spoolGrams, setSpoolGrams] = useState(1000);
  const [pieceGrams, setPieceGrams] = useState(48);
  const [printHours, setPrintHours] = useState(3.5);
  const [kwhPrice, setKwhPrice] = useState(180);
  const [riskMarginPct, setRiskMarginPct] = useState(15);
  const [saleMultiplier, setSaleMultiplier] = useState(3);

  const profile = useMemo<SlicerConfig>(() => {
    const base = MATERIAL_BASE[material];
    const outerSpeed = Math.round(
      (quality === '0.12' ? 30 : quality === '0.28' ? 45 : 35) *
        base.maxSpeedFactor
    );
    const innerSpeed = Math.round(
      (quality === '0.12' ? 45 : quality === '0.28' ? 65 : 55) *
        base.maxSpeedFactor
    );

    const walls =
      pieceType === 'funcional' ? 4 : pieceType === 'lampara' ? 3 : 3;
    const infill =
      pieceType === 'funcional'
        ? '35% Gyroid'
        : pieceType === 'lampara'
          ? '100% (si es litofanía) o 15% base'
          : '15% Gyroid';
    const supports =
      pieceType === 'articulado'
        ? 'Desactivados (Print-in-Place)'
        : pieceType === 'figura'
          ? 'Árbol / Orgánico > 50°'
          : 'Solo si hay voladizos > 55°';
    const brim =
      pieceType === 'articulado'
        ? 'Solo si se despegan piezas chicas (4 mm)'
        : pieceType === 'funcional'
          ? 'Sí, 5 mm si es base ancha'
          : 'Opcional (Falda / Skirt)';

    return {
      nozzleTemp: base.nozzle,
      bedTemp: base.bed,
      retractionDist: base.retractDist,
      retractionSpeed: base.retractSpeed,
      outerWallSpeed: `${outerSpeed} mm/s`,
      innerSpeed: `${innerSpeed} mm/s`,
      firstLayerSpeed: '20 mm/s',
      fanPercent: base.fan,
      walls,
      infill,
      supports,
      brim,
    };
  }, [material, quality, pieceType]);

  const costBreakdown = useMemo(() => {
    const safeSpoolG = Math.max(100, spoolGrams);
    const filamentCost = (pieceGrams / safeSpoolG) * spoolPrice;
    // Ender 3 Pro consumes ~0.12 kWh average during steady printing
    const energyCost = printHours * 0.12 * kwhPrice;
    const machineWear = printHours * 150;
    const baseCost = filamentCost + energyCost + machineWear;
    const withRisk = baseCost * (1 + riskMarginPct / 100);
    const suggestedPrice = withRisk * saleMultiplier;
    const netProfit = suggestedPrice - withRisk;
    return {
      filamentCost,
      energyCost,
      machineWear,
      totalCost: withRisk,
      suggestedPrice,
      netProfit,
    };
  }, [
    spoolPrice,
    spoolGrams,
    pieceGrams,
    printHours,
    kwhPrice,
    riskMarginPct,
    saleMultiplier,
  ]);

  const handleCopyProfile = async () => {
    const text = [
      `Perfil Ender 3 Pro — ${material} | Capa ${quality} mm | Tipo: ${pieceType}`,
      `Boquilla: ${profile.nozzleTemp} | Cama: ${profile.bedTemp}`,
      `Retracción: ${profile.retractionDist} @ ${profile.retractionSpeed}`,
      `Velocidades: Capa 1 ${profile.firstLayerSpeed}, Pared ext ${profile.outerWallSpeed}, Relleno ${profile.innerSpeed}`,
      `Paredes: ${profile.walls} | Relleno: ${profile.infill}`,
      `Ventilador: ${profile.fanPercent}`,
      `Soportes: ${profile.supports} | Brim: ${profile.brim}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedProfile(true);
      setTimeout(() => setCopiedProfile(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Slicer Profile Generator */}
      <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Perfiles exactos para Ender 3 / Ender 3 Pro
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Copia estos parámetros en OrcaSlicer, PrusaSlicer o Cura según lo que vayas a imprimir.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            {copiedProfile ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Perfil copiado
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copiar perfil
              </>
            )}
          </button>
        </div>

        {/* Selectors */}
        <div className="space-y-3 pt-1">
          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">
              1. Filamento
            </div>
            <div className="flex flex-wrap gap-2">
              {(['PLA', 'PLA+', 'PETG', 'TPU 95A'] as FilamentMaterial[]).map(
                (m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMaterial(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      material === m
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {m}
                  </button>
                )
              )}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">
              2. Calidad (múltiplos de 0.04 mm de tu eje Z)
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['0.12', '0.12 mm · Detalle fino'],
                  ['0.16', '0.16 mm · Equilibrado'],
                  ['0.20', '0.20 mm · Estándar'],
                  ['0.28', '0.28 mm · Rápido'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setQuality(val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    quality === val
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">
              3. Tipo de pieza
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['figura', 'Figura / Auto / Maqueta'],
                  ['articulado', 'Dragón o Articulado'],
                  ['funcional', 'Soporte / Gancho / Repuesto'],
                  ['lampara', 'Lámpara / Decoración'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPieceType(val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    pieceType === val
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Settings Table */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs">
            <tbody className="divide-y divide-slate-200">
              {[
                ['Temperatura de boquilla', profile.nozzleTemp],
                ['Temperatura de cama', profile.bedTemp],
                ['Altura de capa', `${quality} mm (Primera capa: 0.20 mm)`],
                [
                  'Retracción (Bowden)',
                  `${profile.retractionDist} a ${profile.retractionSpeed}`,
                ],
                ['Velocidad primera capa', profile.firstLayerSpeed],
                ['Velocidad pared exterior', profile.outerWallSpeed],
                ['Velocidad pared interior / relleno', profile.innerSpeed],
                ['Paredes (perímetros)', `${profile.walls} paredes`],
                ['Relleno (Infill)', profile.infill],
                ['Ventilador de capa', profile.fanPercent],
                ['Soportes', profile.supports],
                ['Adhesión (Brim)', profile.brim],
              ].map(([param, val]) => (
                <tr key={param} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 text-slate-600 font-medium">
                    {param}
                  </td>
                  <td className="px-4 py-2.5 text-slate-900 font-mono-tabular font-semibold text-right">
                    {val}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right: Real Cost & Pricing Calculator */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Calculadora de costo y precio de venta
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Ingresa los gramos y horas que te muestra el laminador antes de guardar en la microSD.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="block">
            <span className="text-slate-600 font-medium">
              Precio rollo filamento ($)
            </span>
            <input
              type="number"
              min={0}
              value={spoolPrice}
              onChange={(e) => setSpoolPrice(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">Peso rollo (g)</span>
            <input
              type="number"
              min={100}
              value={spoolGrams}
              onChange={(e) => setSpoolGrams(Number(e.target.value) || 1000)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">
              Gramos de tu pieza (g)
            </span>
            <input
              type="number"
              min={1}
              value={pieceGrams}
              onChange={(e) => setPieceGrams(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">
              Tiempo impresión (horas)
            </span>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={printHours}
              onChange={(e) => setPrintHours(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">Costo kWh ($)</span>
            <input
              type="number"
              min={0}
              value={kwhPrice}
              onChange={(e) => setKwhPrice(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">
              Margen fallos (%)
            </span>
            <input
              type="number"
              min={0}
              max={100}
              value={riskMarginPct}
              onChange={(e) => setRiskMarginPct(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-slate-900 focus:outline-none focus:border-orange-600"
            />
          </label>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-600 font-medium">
              Multiplicador comercial
            </span>
            <span className="font-mono-tabular font-semibold text-slate-900">
              {saleMultiplier}x sobre costo
            </span>
          </div>
          <input
            type="range"
            min={1.5}
            max={6}
            step={0.5}
            value={saleMultiplier}
            onChange={(e) => setSaleMultiplier(Number(e.target.value))}
            className="w-full accent-orange-600"
          />
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-2 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Filamento usado</span>
            <span className="font-mono-tabular text-slate-900">
              ${Math.round(costBreakdown.filamentCost).toLocaleString('es-AR')}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Electricidad estimada (120W prom.)</span>
            <span className="font-mono-tabular text-slate-900">
              ${Math.round(costBreakdown.energyCost).toLocaleString('es-AR')}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Desgaste boquilla/correas</span>
            <span className="font-mono-tabular text-slate-900">
              ${Math.round(costBreakdown.machineWear).toLocaleString('es-AR')}
            </span>
          </div>
          <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-100">
            <span>Costo real total (con margen fallos)</span>
            <span className="font-mono-tabular">
              ${Math.round(costBreakdown.totalCost).toLocaleString('es-AR')}
            </span>
          </div>
          <div className="flex justify-between items-baseline pt-2">
            <span className="text-sm font-semibold text-slate-900">
              Precio sugerido de venta
            </span>
            <span className="text-xl font-bold font-mono-tabular text-orange-600">
              ${Math.round(costBreakdown.suggestedPrice).toLocaleString('es-AR')}
            </span>
          </div>
          <div className="flex justify-between text-emerald-700 font-medium">
            <span>Ganancia neta estimada</span>
            <span className="font-mono-tabular">
              +${Math.round(costBreakdown.netProfit).toLocaleString('es-AR')}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
