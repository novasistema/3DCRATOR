import { useState } from 'react';
import { ExternalLink, Search, Sparkles } from 'lucide-react';
import { RepoSearchResult } from '../types/studio';
import { postJson } from '../utils/apiClient';

interface QuickNiche {
  label: string;
  spanish: string;
  english: string;
  note: string;
}

const POPULAR_NICHES: QuickNiche[] = [
  {
    label: 'Lámpara Disco de Freno',
    spanish: 'lampara disco de freno',
    english: 'brake disc lamp',
    note: 'Imprime base y disco en PLA negro/gris y difusor blanco o tira LED 5V.',
  },
  {
    label: 'Motor a Escala (Ferrari / V8)',
    spanish: 'motor v8 escala',
    english: 'v8 engine scale model',
    note: 'Busca en GrabCAD o Printables por piezas separadas para evitar soportes.',
  },
  {
    label: 'Autos Deportivos y Camiones',
    spanish: 'auto deportivo camion escala',
    english: 'sports car scania truck scale',
    note: 'En MakerWorld y Thingiverse hay modelos divididos en chasis + carrocería.',
  },
  {
    label: 'Dragones Articulados',
    spanish: 'dragon articulado',
    english: 'articulated dragon print in place',
    note: 'No uses soportes. Asegúrate de tener bien nivelada la primera capa.',
  },
  {
    label: 'Pelota Sin Aire (Airless)',
    spanish: 'pelota sin aire airless',
    english: 'airless basketball',
    note: 'Para jugar necesita TPU; en PLA o PETG sirve solo de adorno.',
  },
  {
    label: 'Maquinaria CAT / Excavadora',
    spanish: 'excavadora caterpillar articulada',
    english: 'articulated excavator tractor',
    note: 'Modelos multipieza que se imprimen a 0.20 mm y se encastran con pasadores.',
  },
];

const REPOSITORIES = [
  {
    id: 'makerworld',
    name: 'MakerWorld',
    strength: 'Modelos modernos, virales y archivos listos para imprimir sin errores',
    buildUrl: (q: string) =>
      `https://makerworld.com/es/search/models?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'printables',
    name: 'Printables',
    strength: 'Altísima calidad técnica, licencias claras y fotos reales de impresiones',
    buildUrl: (q: string) =>
      `https://www.printables.com/search/models?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'thingiverse',
    name: 'Thingiverse',
    strength: 'El archivo histórico más grande: repuestos, soportes, herramientas y juguetes',
    buildUrl: (q: string) =>
      `https://www.thingiverse.com/search?q=${encodeURIComponent(q)}&type=things`,
  },
  {
    id: 'thangs',
    name: 'Thangs',
    strength: 'Buscador global que rastrea múltiples sitios 3D al mismo tiempo',
    buildUrl: (q: string) =>
      `https://thangs.com/search/${encodeURIComponent(q)}?scope=all`,
  },
  {
    id: 'grabcad',
    name: 'GrabCAD',
    strength: 'Ingeniería real: motores, piezas mecánicas, vehículos y maquinaria técnica',
    buildUrl: (q: string) =>
      `https://grabcad.com/library?page=1&time=all_time&sort=recent&query=${encodeURIComponent(q)}`,
  },
];

export function FreeRepoFinder() {
  const [queryInput, setQueryInput] = useState('lámpara con forma de disco de freno');
  const [activeSearchTerm, setActiveSearchTerm] = useState('brake disc lamp');
  const [loadingKeywords, setLoadingKeywords] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<RepoSearchResult | null>(null);

  const handleTranslateWithAi = async () => {
    const trimmed = queryInput.trim();
    if (!trimmed) return;
    setLoadingKeywords(true);
    setAiError(null);

    try {
      const typed = await postJson<RepoSearchResult>('/api/ai/keywords', {
        query: trimmed,
      });
      setAiResult(typed);
      if (typed.englishQueries.length > 0) {
        setActiveSearchTerm(typed.englishQueries[0]);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error de conexión');
    } finally {
      setLoadingKeywords(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Answer to buying STL packs */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">
              ¿Es necesario comprar paquetes de 10.000 archivos STL?
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              <strong>No hace falta comprarlos.</strong> Casi todos esos paquetes masivos que venden en redes sociales son carpetas recopiladas de modelos gratuitos que ya existen en Printables, Thingiverse o MakerWorld —muchas veces desactualizados, con nombres en inglés sin ordenar y <strong>sin licencia comercial real</strong> del autor original.
            </p>
          </div>
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
              <div className="font-semibold text-slate-900">Qué conviene hacer</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Descargar gratis modelos puntuales con fotos reales de gente que ya los imprimió en Ender 3 y revisar su licencia.
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
              <div className="font-semibold text-slate-900">Cuándo sí pagar</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Solo si un diseñador concreto vende un modelo exclusivo que no existe gratis o incluye licencia comercial verificada.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* AI Search Translator & Repo Launcher */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Buscador inteligente en bibliotecas gratuitas
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            En los repositorios 3D se encuentran 10 veces más archivos buscando en inglés. Escribe lo que quieres imprimir y la IA te da las búsquedas exactas para abrirlas en 1 clic.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleTranslateWithAi();
              }}
              placeholder="Ej.: maceta con forma de calavera, soporte para joystick ps5, motor ferrari..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
            />
          </div>
          <button
            type="button"
            disabled={loadingKeywords}
            onClick={handleTranslateWithAi}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            {loadingKeywords ? 'Optimizando...' : 'Optimizar búsqueda con IA'}
          </button>
        </div>

        {aiError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                Categoría sugerida: {aiResult.recommendedCategory}
              </span>
              <span className="text-slate-600">{aiResult.commercialTip}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {aiResult.englishQueries.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setActiveSearchTerm(term)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    activeSearchTerm === term
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {term}
                </button>
              ))}
              {aiResult.spanishQueries.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setActiveSearchTerm(term)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    activeSearchTerm === term
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active Search Term + Direct Repo Links */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600">
              Buscando ahora:{' '}
              <strong className="font-mono text-slate-900">
                {activeSearchTerm}
              </strong>
            </span>
            <input
              type="text"
              value={activeSearchTerm}
              onChange={(e) => setActiveSearchTerm(e.target.value)}
              aria-label="Editar término exacto de búsqueda"
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:border-orange-600"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {REPOSITORIES.map((repo) => (
              <a
                key={repo.id}
                href={repo.buildUrl(activeSearchTerm)}
                target="_blank"
                rel="noreferrer"
                className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 hover:border-orange-500 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-orange-700">
                      {repo.name}
                    </span>
                    <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-orange-600" />
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {repo.strength}
                  </p>
                </div>
                <div className="text-xs font-medium text-orange-600 mt-3">
                  Buscar &ldquo;{activeSearchTerm}&rdquo; gratis
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Popular Niches from the reference store */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Atajos de los nichos más buscados (autos, lámparas, dragones y maquinaria)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Haz clic en cualquiera para cargar los términos exactos en el buscador gratuito de arriba.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {POPULAR_NICHES.map((niche) => (
            <button
              key={niche.label}
              type="button"
              onClick={() => {
                setQueryInput(niche.spanish);
                setActiveSearchTerm(niche.english);
              }}
              className="text-left rounded-lg border border-slate-200 p-4 hover:border-orange-500 hover:bg-orange-50/30 transition-colors"
            >
              <div className="text-sm font-semibold text-slate-900">
                {niche.label}
              </div>
              <div className="text-xs font-mono text-orange-700 mt-1">
                {niche.english}
              </div>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                {niche.note}
              </p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
