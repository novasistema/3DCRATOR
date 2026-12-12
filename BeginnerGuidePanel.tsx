import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Wrench } from 'lucide-react';
import { FilamentMaterial, TroubleshootAdvice } from '../types/studio';
import { postJson } from '../utils/apiClient';

interface ChecklistStep {
  id: string;
  title: string;
  detail: string;
}

const STARTUP_STEPS: ChecklistStep[] = [
  {
    id: 'mechanics',
    title: '01. Revisar que la cama y el cabezal no bailen',
    detail:
      'Con la máquina apagada, mueve suave la cama y el cabezal con la mano. Si notas juego, ajusta apenitas la tuerca hexagonal excéntrica de las rueditas hasta que corran firmes sin trabarse.',
  },
  {
    id: 'leveling',
    title: '02. Nivelar la cama caliente con hoja de papel A4',
    detail:
      'Primero calienta la cama a 60 °C (o 75 °C si usas PETG) desde Prepare → Preheat. Luego Prepare → Auto Home y Prepare → Disable Steppers. Coloca una hoja A4 en las 4 esquinas (justo sobre cada rueda) y gira cada perilla hasta sentir un roce firme pero sin trabar el papel.',
  },
  {
    id: 'filament',
    title: '03. Cargar filamento PLA o PETG sin residuos',
    detail:
      'Precalienta la boquilla (200 °C PLA / 235 °C PETG). Corta la punta del filamento en diagonal a 45°, aprieta la palanca del extrusor y empuja el hilo por el tubo blanco hasta que salga plástico continuo por la boquilla.',
  },
  {
    id: 'slice',
    title: '04. Pasar de .STL a .GCODE en OrcaSlicer o Cura',
    detail:
      'La Ender 3 no lee .STL directo. Abre el archivo en OrcaSlicer (perfil Creality Ender-3 Pro 0.4 nozzle), carga la receta recomendada (primera capa a 20 mm/s), presiona Laminar y guarda el archivo .GCODE en la tarjeta microSD.',
  },
  {
    id: 'first_layer',
    title: '05. Vigilar la primera capa (primeros 2 minutos)',
    detail:
      'Entra en Print from TF y elige tu archivo. Si el hilo sale redondo y la boquilla lo arrastra, entra a Tune → Babystep Z y baja -0.05 a -0.10 mm (o sube apenitas las 4 perillas). Si hace "tac-tac" y no sale plástico, súbela apenas un toque.',
  },
];

interface LocalFaultEntry {
  id: string;
  label: string;
  keywords: string[];
  getAdvice: (material: FilamentMaterial) => TroubleshootAdvice;
}

const LOCAL_FAULT_GUIDES: LocalFaultEntry[] = [
  {
    id: 'bed_adhesion',
    label: 'No se pega a la cama y la boquilla arrastra el filamento',
    keywords: [
      'pega',
      'adher',
      'arrastra',
      'suelta',
      'bollo',
      'cama',
      'despega',
      'primera capa',
      'capa 1',
    ],
    getAdvice: (material) => {
      const bedTemp =
        material === 'PETG'
          ? '75–80 °C'
          : material === 'TPU 95A'
            ? '50 °C'
            : '60 °C';
      const nozzleTemp =
        material === 'PETG'
          ? '235–240 °C'
          : material === 'PLA+'
            ? '205–210 °C'
            : material === 'TPU 95A'
              ? '220 °C'
              : '200–205 °C';

      return {
        cause:
          'La boquilla queda demasiado alta respecto a la cama (el hilo cae suelto sin aplastarse levemente contra la placa), la cama tiene grasitud invisible de los dedos o polvo, o la primera capa imprime demasiado rápido / con el ventilador encendido.',
        immediateFix:
          '1) Lava la placa magnética o vidrio con agua tibia y detergente común, enjuaga bien y sécala sin tocar la superficie con los dedos (o pásale alcohol isopropílico). 2) Apenas empiece a imprimir la línea de purga o falda, entra en la pantalla de la Ender 3 → Tune → Babystep Z y baja de a -0.05 mm (normalmente entre -0.05 y -0.15 mm) hasta ver que la línea queda levemente chata como cinta pegada y no redonda.',
        slicerAdjustment: `En OrcaSlicer / Cura para ${material}: pon Velocidad de primera capa = 20 mm/s, Altura de primera capa = 0.20 mm, Ancho de línea inicial = 0.48 mm (120%), Ventilador = 0% en las primeras 2–3 capas, Boquilla primera capa = ${nozzleTemp}, Cama = ${bedTemp}, y activa Borde (Brim) de 5 mm para piezas chicas o angostas.`,
        mechanicalCheck:
          'Nivela SIEMPRE con la cama caliente (porque el aluminio se dilata). En Prepare → Auto Home → Disable Steppers, pasa una hoja A4 sobre las 4 esquinas: debe raspar firme sin doblar la hoja, y recuerda que el centro de la Ender 3 Pro a veces queda 0.05 mm más hundido que las esquinas (si pasa eso, ajusta guiándote por el centro o pon un trocito de papel aluminio debajo de la lámina magnética en el medio). Revisa también que la cama no tenga juego lateral ajustando las tuercas excéntricas inferiores.',
      };
    },
  },
  {
    id: 'warping',
    label: 'Las esquinas de la pieza se levantan hacia arriba (warping)',
    keywords: ['esquina', 'levanta', 'warp', 'curva', 'dobla', 'puntas'],
    getAdvice: (material) => ({
      cause:
        'El plástico superior se enfría y se contrae antes de tiempo tirando de las esquinas, usualmente por corrientes de aire frío en la habitación, ventilador prendido en la primera capa o falta de Brim.',
      immediateFix:
        'Cierra ventanas o evita aire acondicionado/ventiladores apuntando a la impresora. Limpia bien los bordes de la cama y verifica que la primera capa quede bien aplastada en las 4 esquinas.',
      slicerAdjustment: `Activa Tipo de borde (Brim) = Exterior 6–8 mm, mantén el ventilador de capa en 0% durante las primeras 3 capas (${
        material === 'PETG' ? 'máximo 30–40% después' : 'y 100% recién desde la capa 4'
      }) y deja la cama en ${material === 'PETG' ? '80 °C' : '60 °C'}.`,
      mechanicalCheck:
        'Confirma que las esquinas de la cama estén niveladas con la misma presión de hoja A4 que el centro y que la lámina magnética apoye plana sin burbujas ni restos secos debajo.',
    }),
  },
  {
    id: 'stringing',
    label: 'Quedan muchos hilos finos (pelitos) entre partes de la pieza',
    keywords: ['hilo', 'pelito', 'telaraña', 'string', 'babea'],
    getAdvice: (material) => ({
      cause:
        material === 'PETG'
          ? 'El PETG tiende a hilar naturalmente si está un poco húmedo o si la temperatura está muy alta / la retracción es corta.'
          : 'Temperatura de boquilla demasiado alta para tu marca de filamento, retracción insuficiente o filamento que absorbió humedad.',
      immediateFix:
        'Para salvar una pieza ya impresa con pelitos finos, pásale muy rápido aire caliente de un secador o pistola de calor a 20 cm (sin derretir paredes) y se encogen al instante.',
      slicerAdjustment: `Baja la temperatura de boquilla 5 °C (ej. ${
        material === 'PETG' ? '230–235 °C' : '195–200 °C'
      }) y en el perfil de Filamento / Impresora de la Ender 3 Pro (Bowden) usa Retracción = 5.5–6.5 mm a 45 mm/s. Activa "Evitar cruzar perímetros" si está disponible.`,
      mechanicalCheck:
        'Revisa que los racores neumáticos del tubo blanco Bowden (en el extrusor y en el hotend) no se muevan hacia adentro y afuera durante las retracciones; coloca el clip azul de traba si falta.',
    }),
  },
  {
    id: 'extruder_click',
    label: 'El extrusor hace ruido tac-tac y deja de salir filamento',
    keywords: ['tac', 'click', 'tapa', 'atasca', 'atasc', 'no sale', 'salta'],
    getAdvice: (material) => ({
      cause:
        'Al motor del extrusor le cuesta empujar el filamento porque: (1) la boquilla quedó pegada contra la cama en la capa 1 y tapona la salida, (2) la temperatura está muy fría para ese material, o (3) hay un atasco parcial entre el tubo blanco y la boquilla.',
      immediateFix:
        'Si ocurre solo en la primera capa, sube +0.05 a +0.10 mm desde Tune → Babystep Z. Si ocurre a mitad de pieza, sube +5 °C la boquilla y limpia la punta con la aguja de 0.4 mm con la boquilla caliente.',
      slicerAdjustment: `Verifica que la temperatura sea acorde a tu filamento (${
        material === 'PETG' ? '235–245 °C' : '200–210 °C'
      }) y que el flujo (Flow) esté entre 95% y 100%, no por encima.`,
      mechanicalCheck:
        'Con el hotend caliente a 210 °C, retira el filamento, revisa que el tubo PTFE blanco llegue bien a tope contra la boquilla (sin espacio donde se forme un tapón), verifica que el engranaje de bronce no tenga dientes llenos de polvillo y que el brazo plástico del extrusor no esté fisurado.',
    }),
  },
  {
    id: 'weak_layers',
    label: 'La pieza queda débil, rayada o con huecos entre líneas',
    keywords: ['hueco', 'debil', 'débil', 'raya', 'separa', 'subextrusion', 'poco plastico'],
    getAdvice: (material) => ({
      cause:
        'Subextrusión (sale menos plástico del debido), capas demasiado altas para boquilla de 0.4 mm (> 0.28 mm), o temperatura baja para la velocidad de impresión.',
      immediateFix:
        'Reduce la velocidad general desde Tune → Speed a 80% y sube +5 °C la boquilla para comprobar si las líneas vuelven a fundirse bien entre sí.',
      slicerAdjustment: `Usa Altura de capa = 0.20 mm (máximo 0.28 mm para boquilla 0.4 mm), Bucles de pared = 3 o 4, y Temperatura ${
        material === 'PETG' ? '235–240 °C' : '205 °C'
      }. Verifica que el diámetro de filamento en el laminador esté en 1.75 mm (no 2.85 mm).`,
      mechanicalCheck:
        'Revisa que la bobina gire libre sin trabarse en el soporte, que el resorte del extrusor presione firme el filamento y que el ventilador frontal del disipador (el que enfría el bloque superior) gire siempre al 100%.',
    }),
  },
];

function matchLocalFaultGuide(
  query: string,
  material: FilamentMaterial
): TroubleshootAdvice {
  const normalized = query.toLowerCase();
  for (const entry of LOCAL_FAULT_GUIDES) {
    if (entry.keywords.some((kw) => normalized.includes(kw))) {
      return entry.getAdvice(material);
    }
  }
  return LOCAL_FAULT_GUIDES[0].getAdvice(material);
}

const MATERIAL_OPTIONS: FilamentMaterial[] = ['PLA', 'PLA+', 'PETG', 'TPU 95A'];

export function BeginnerGuidePanel() {
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ender3_startup_steps');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [material, setMaterial] = useState<FilamentMaterial>('PLA');
  const [problem, setProblem] = useState(LOCAL_FAULT_GUIDES[0].label);
  const [loadingFix, setLoadingFix] = useState(false);
  const [sourceNote, setSourceNote] = useState<string | null>(
    'Guía calibrada para Ender 3 Pro (boquilla 0.4 mm).'
  );
  const [advice, setAdvice] = useState<TroubleshootAdvice>(() =>
    LOCAL_FAULT_GUIDES[0].getAdvice('PLA')
  );

  useEffect(() => {
    try {
      localStorage.setItem('ender3_startup_steps', JSON.stringify(completed));
    } catch {
      // ignore storage failure
    }
  }, [completed]);

  const toggleStep = (id: string) => {
    setCompleted((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectQuickFault = (
    entry: LocalFaultEntry,
    nextMat: FilamentMaterial = material
  ) => {
    setProblem(entry.label);
    setAdvice(entry.getAdvice(nextMat));
    setSourceNote(
      `Guía calibrada para Ender 3 Pro con ${nextMat} (diagnóstico inmediato).`
    );
  };

  const handleMaterialChange = (nextMat: FilamentMaterial) => {
    setMaterial(nextMat);
    const matched =
      LOCAL_FAULT_GUIDES.find((g) => g.label === problem) ?? null;
    if (matched) {
      setAdvice(matched.getAdvice(nextMat));
      setSourceNote(
        `Guía calibrada para Ender 3 Pro con ${nextMat} (diagnóstico inmediato).`
      );
    }
  };

  const handleTroubleshoot = async (customProblem?: string) => {
    const query = (customProblem ?? problem).trim();
    if (!query) return;
    if (customProblem) setProblem(customProblem);

    const exactLocal = LOCAL_FAULT_GUIDES.find((g) => g.label === query);
    if (exactLocal) {
      setAdvice(exactLocal.getAdvice(material));
      setSourceNote(
        `Guía calibrada para Ender 3 Pro con ${material} (diagnóstico inmediato).`
      );
      return;
    }

    setLoadingFix(true);
    setSourceNote(null);

    try {
      const data = await postJson<TroubleshootAdvice>('/api/ai/troubleshoot', {
        problem: query,
        material,
      });
      setAdvice(data);
      setSourceNote(`Diagnóstico generado con IA para ${material}.`);
    } catch {
      setAdvice(matchLocalFaultGuide(query, material));
      setSourceNote(
        `Guía integrada para Ender 3 Pro con ${material} (el servicio de IA en la nube no está disponible en esta sesión).`
      );
    } finally {
      setLoadingFix(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest comparison on paid courses vs learning here */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">
              Guía de arranque y solución de errores en tu Ender 3 Pro
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Si una pieza no se pega a la cama, hace ruido o sale con hilos, sigue la lista de arranque de la izquierda y revisa el diagnóstico exacto a la derecha según tu filamento. No necesitas pagar cursos externos para dominar la primera capa ni la nivelación.
            </p>
          </div>
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
              <div className="font-semibold text-slate-900">Regla de oro (Capa 1)</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Cama limpia con detergente, nivelada en caliente a 60 °C y primera capa lenta a 20 mm/s con ventilador apagado.
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
              <div className="font-semibold text-slate-900">Mejora útil de bajo costo</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Resortes amarillos rígidos para no perder nivelación entre impresiones y alcohol isopropílico para limpiar la placa.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Startup Checklist */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Lista de arranque desde cero (Ender 3 Pro)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Marca cada paso a medida que lo completes con tu impresora encendida.
              </p>
            </div>
            <span className="text-xs font-mono-tabular font-semibold text-slate-700 shrink-0">
              {completed.length} / {STARTUP_STEPS.length} listos
            </span>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {STARTUP_STEPS.map((step) => {
              const done = completed.includes(step.id);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => toggleStep(step.id)}
                  className="w-full text-left p-4 flex items-start gap-3.5 hover:bg-slate-50 transition-colors"
                >
                  {done ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div
                      className={`text-sm font-semibold ${
                        done ? 'text-slate-500 line-through' : 'text-slate-900'
                      }`}
                    >
                      {step.title}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {step.detail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Print Troubleshooter */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Cómo corregir errores de impresión
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Elige tu filamento y el fallo que viste (o descríbelo abajo) para ver qué ajustar en la máquina y en OrcaSlicer / Cura.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
              {MATERIAL_OPTIONS.map((mat) => (
                <button
                  key={mat}
                  type="button"
                  onClick={() => handleMaterialChange(mat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    material === mat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-600">
              Fallos frecuentes (clic para ver la solución):
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {LOCAL_FAULT_GUIDES.map((entry) => {
                const isSelected = problem === entry.label;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={loadingFix}
                    onClick={() => handleSelectQuickFault(entry)}
                    className={`w-full text-left text-xs border rounded-md px-3 py-2 transition-colors ${
                      isSelected
                        ? 'border-orange-500 bg-orange-50/70 text-orange-900 font-semibold'
                        : 'border-slate-200 text-slate-700 hover:text-orange-700 hover:bg-orange-50/40'
                    }`}
                  >
                    {entry.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label
              htmlFor="troubleshoot-problem"
              className="block text-xs font-medium text-slate-600"
            >
              O escribe otro fallo específico:
            </label>
            <textarea
              id="troubleshoot-problem"
              rows={2}
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              placeholder="Ej.: La primera capa queda rayada o se despega en una esquina..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
            />
            <button
              type="button"
              disabled={loadingFix}
              onClick={() => handleTroubleshoot()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              <Wrench className="w-4 h-4" />
              {loadingFix ? 'Analizando falla...' : 'Ver diagnóstico paso a paso'}
            </button>
          </div>

          {sourceNote && (
            <div className="text-xs text-slate-500">{sourceNote}</div>
          )}

          <div className="border-t border-slate-200 pt-4 space-y-3 text-xs">
            <div>
              <div className="font-semibold text-slate-900">1. Causa probable</div>
              <p className="text-slate-700 mt-0.5 leading-relaxed">
                {advice.cause}
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">2. Solución inmediata en tu impresora</div>
              <p className="text-slate-700 mt-0.5 leading-relaxed">
                {advice.immediateFix}
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">
                3. Ajuste en OrcaSlicer / Cura
              </div>
              <p className="text-slate-700 mt-0.5 leading-relaxed">
                {advice.slicerAdjustment}
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">
                4. Revisión física en la Ender 3 Pro
              </div>
              <p className="text-slate-700 mt-0.5 leading-relaxed">
                {advice.mechanicalCheck}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
