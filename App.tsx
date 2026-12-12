import { useEffect, useState } from 'react';
import { LupaCanvasStudio } from './components/LupaCanvasStudio';
import { DesignStudio } from './components/DesignStudio';
import { CustomCreatorPanel } from './components/CustomCreatorPanel';
import { SavedProjectsPanel } from './components/SavedProjectsPanel';
import { SlicerAndCostPanel } from './components/SlicerAndCostPanel';
import { BeginnerGuidePanel } from './components/BeginnerGuidePanel';
import {
  CanvasProjectData,
  CustomProjectData,
  SavedProject,
} from './types/studio';
import {
  loadSavedProjects,
  persistSavedProjects,
} from './utils/projectStorage';

type ActiveTab =
  | 'canvas'
  | 'custom'
  | 'design'
  | 'projects'
  | 'profiles'
  | 'guide';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'canvas', label: 'Canvas 3D' },
  { id: 'custom', label: 'Crear a Medida' },
  { id: 'design', label: 'Plantillas e IA' },
  { id: 'projects', label: 'Mis Proyectos' },
  { id: 'profiles', label: 'Perfiles y Costos' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('canvas');
  const [savedProjects, setSavedProjects] = useState<SavedProject[]>(() =>
    loadSavedProjects()
  );
  const [loadedProject, setLoadedProject] = useState<SavedProject | null>(null);

  useEffect(() => {
    persistSavedProjects(savedProjects);
  }, [savedProjects]);

  const handleSaveProject = (
    payload: Omit<
      Parameters<
        React.ComponentProps<typeof DesignStudio>['onSaveProject']
      >[0],
      'mode'
    > & {
      mode: SavedProject['mode'];
      customData?: CustomProjectData;
      canvasData?: CanvasProjectData;
    }
  ): SavedProject => {
    const now = new Date().toISOString();
    if (payload.existingId) {
      const existing = savedProjects.find((p) => p.id === payload.existingId);
      if (existing) {
        const updated: SavedProject = {
          ...existing,
          name: payload.name,
          notes: payload.notes,
          mode: payload.mode,
          presetId: payload.presetId,
          params: payload.params,
          aiPrompt: payload.aiPrompt,
          material: payload.material,
          filamentColor: payload.filamentColor,
          design: payload.design,
          bounds: payload.bounds,
          imageRelief: payload.imageRelief,
          customData: payload.customData,
          canvasData: payload.canvasData,
          updatedAt: now,
        };
        setSavedProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
        return updated;
      }
    }

    const newProject: SavedProject = {
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `proj_${Date.now()}`,
      name: payload.name,
      notes: payload.notes,
      mode: payload.mode,
      presetId: payload.presetId,
      params: payload.params,
      aiPrompt: payload.aiPrompt,
      material: payload.material,
      filamentColor: payload.filamentColor,
      design: payload.design,
      bounds: payload.bounds,
      imageRelief: payload.imageRelief,
      customData: payload.customData,
      canvasData: payload.canvasData,
      createdAt: now,
      updatedAt: now,
    };

    setSavedProjects((prev) => [newProject, ...prev]);
    return newProject;
  };

  const handleOpenProject = (project: SavedProject) => {
    setLoadedProject({ ...project });
    setActiveTab(
      project.mode === 'canvas'
        ? 'canvas'
        : project.mode === 'custom'
          ? 'custom'
          : 'design'
    );
  };

  const handleDeleteProject = (id: string) => {
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
  };

  const handleDuplicateProject = (project: SavedProject) => {
    const now = new Date().toISOString();
    const copy: SavedProject = {
      ...project,
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `proj_${Date.now()}`,
      name: `${project.name} (Copia)`,
      createdAt: now,
      updatedAt: now,
    };
    setSavedProjects((prev) => [copy, ...prev]);
  };

  const handleUpdateProjectMeta = (id: string, name: string, notes: string) => {
    const now = new Date().toISOString();
    setSavedProjects((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, name, notes, updatedAt: now } : p
      )
    );
  };

  const handleImportProjects = (imported: SavedProject[]) => {
    setSavedProjects((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const merged = [...prev];
      for (const item of imported) {
        if (existingIds.has(item.id)) {
          merged.unshift({
            ...item,
            id: `${item.id}_${Date.now()}`,
          });
        } else {
          merged.unshift(item);
        }
      }
      return merged;
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar: 3-zone contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('canvas');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            Taller 3D
          </a>

          <nav className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                  activeTab === item.id
                    ? 'text-orange-600 border-orange-600'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {item.id === 'projects' && savedProjects.length > 0
                  ? `${item.label} (${savedProjects.length})`
                  : item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveTab(activeTab === 'guide' ? 'canvas' : 'guide')
              }
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {activeTab === 'guide' ? 'Abrir Canvas 3D' : 'Guía y Errores'}
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-orange-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {item.id === 'projects' && savedProjects.length > 0
                ? `${item.label} (${savedProjects.length})`
                : item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Creality Ender 3 / Ender 3 Pro</span>
              <span aria-hidden="true">·</span>
              <span>220 × 220 × 250 mm</span>
              <span aria-hidden="true">·</span>
              <span>Boquilla 0.4 mm</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1 text-balance">
              {activeTab === 'canvas' && 'Convierte imágenes en objetos 3D listos para imprimir'}
              {activeTab === 'custom' && 'Crea la pieza que necesitas con medidas e imágenes'}
              {activeTab === 'design' && 'Plantillas paramétricas, relieve y modelos con IA'}
              {activeTab === 'projects' && 'Tus proyectos 3D guardados listos para reutilizar'}
              {activeTab === 'profiles' && 'Perfiles calibrados y calculadora real de costos'}
              {activeTab === 'guide' && 'De la caja a tu primera impresión sin gastar de más'}
            </h1>
          </div>
        </div>

        <div className={activeTab === 'canvas' ? 'block' : 'hidden'}>
          <LupaCanvasStudio
            loadedProject={loadedProject}
            savedCount={savedProjects.length}
            onSaveProject={handleSaveProject}
            onOpenProjectsTab={() => setActiveTab('projects')}
            onOpenGuide={() => setActiveTab('guide')}
          />
        </div>
        <div className={activeTab === 'custom' ? 'block' : 'hidden'}>
          <CustomCreatorPanel
            loadedProject={loadedProject}
            savedCount={savedProjects.length}
            onSaveProject={handleSaveProject}
            onOpenProjectsTab={() => setActiveTab('projects')}
            onOpenGuide={() => setActiveTab('guide')}
          />
        </div>
        <div className={activeTab === 'design' ? 'block' : 'hidden'}>
          <DesignStudio
            loadedProject={loadedProject}
            savedCount={savedProjects.length}
            onSaveProject={handleSaveProject}
            onOpenProjectsTab={() => setActiveTab('projects')}
            onOpenGuide={() => setActiveTab('guide')}
          />
        </div>
        {activeTab === 'projects' && (
          <SavedProjectsPanel
            projects={savedProjects}
            onOpenProject={handleOpenProject}
            onDeleteProject={handleDeleteProject}
            onDuplicateProject={handleDuplicateProject}
            onUpdateProjectMeta={handleUpdateProjectMeta}
            onImportProjects={handleImportProjects}
            onGoToStudio={() => setActiveTab('canvas')}
          />
        )}
        {activeTab === 'profiles' && <SlicerAndCostPanel />}
        {activeTab === 'guide' && <BeginnerGuidePanel />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>Taller 3D — Estudio de Impresión para Ender 3 Pro</span>
          <span>Exportación directa .GCODE para Ender 3 Pro y .STL binario para OrcaSlicer / Cura</span>
        </div>
      </footer>
    </div>
  );
}
