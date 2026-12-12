import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { FilamentMaterial, SavedProject } from '../types/studio';
import {
  exportProjectsBackup,
  parseImportedProjects,
} from '../utils/projectStorage';

interface SavedProjectsPanelProps {
  projects: SavedProject[];
  onOpenProject: (project: SavedProject) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (project: SavedProject) => void;
  onUpdateProjectMeta: (id: string, name: string, notes: string) => void;
  onImportProjects: (imported: SavedProject[]) => void;
  onGoToStudio: () => void;
}

type MaterialFilter = 'Todos' | FilamentMaterial;

export function SavedProjectsPanel({
  projects,
  onOpenProject,
  onDeleteProject,
  onDuplicateProject,
  onUpdateProjectMeta,
  onImportProjects,
  onGoToStudio,
}: SavedProjectsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [materialFilter, setMaterialFilter] = useState<MaterialFilter>('Todos');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  const filteredProjects = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return projects.filter((p) => {
      const matchesMaterial =
        materialFilter === 'Todos' || p.material === materialFilter;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q) ||
        p.design.title.toLowerCase().includes(q);
      return matchesMaterial && matchesSearch;
    });
  }, [projects, searchTerm, materialFilter]);

  const startEditing = (project: SavedProject) => {
    setEditingId(project.id);
    setEditName(project.name);
    setEditNotes(project.notes);
    setConfirmDeleteId(null);
  };

  const saveEdit = (id: string) => {
    if (!editName.trim()) return;
    onUpdateProjectMeta(id, editName.trim(), editNotes.trim());
    setEditingId(null);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedProjects(text);
      if (imported.length === 0) {
        throw new Error('No se encontraron proyectos válidos en el archivo.');
      }
      onImportProjects(imported);
      setImportFeedback({
        type: 'ok',
        message: `Se importaron ${imported.length} proyecto(s) correctamente.`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo leer el archivo de respaldo.',
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Biblioteca personal de proyectos ({projects.length})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Tus diseños se guardan en este navegador para volver a abrirlos, ajustar medidas y exportar el .STL cuando quieras.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar respaldo
            </button>
            <button
              type="button"
              disabled={projects.length === 0}
              onClick={() => exportProjectsBackup(projects)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar respaldo (.json)
            </button>
          </div>
        </div>

        {importFeedback && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              importFeedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {importFeedback.message}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar proyecto o nota (ej. barral, PETG, llavero)..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
            {(['Todos', 'PLA', 'PLA+', 'PETG', 'TPU 95A'] as MaterialFilter[]).map(
              (mat) => (
                <button
                  key={mat}
                  type="button"
                  onClick={() => setMaterialFilter(mat)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    materialFilter === mat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mat}
                </button>
              )
            )}
          </div>
        </div>
      </section>

      {/* Empty State or Grid */}
      {projects.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            Todavía no guardaste ningún proyecto
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Crea o ajusta una pieza en el Estudio 3D (como tu Tope Barral Piscina) y pulsa{' '}
            <strong>Guardar en Proyectos</strong> para tenerla siempre a mano.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onGoToStudio}
              className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 transition-colors"
            >
              Ir a Diseñar con IA
            </button>
          </div>
        </section>
      ) : filteredProjects.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            No hay proyectos que coincidan con tu búsqueda
          </h3>
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setMaterialFilter('Todos');
            }}
            className="text-xs font-medium text-orange-600 hover:text-orange-700 underline"
          >
            Limpiar filtros
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProjects.map((project) => {
            const isEditing = editingId === project.id;
            const isConfirmingDelete = confirmDeleteId === project.id;
            const dateLabel = new Date(project.updatedAt).toLocaleDateString(
              'es-AR',
              { day: '2-digit', month: '2-digit', year: 'numeric' }
            );

            return (
              <article
                key={project.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Quiet metadata line */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: project.filamentColor }}
                      />
                      <span className="truncate">
                        {project.mode === 'canvas'
                          ? 'Canvas 3D (Foto a Objeto)'
                          : project.mode === 'custom'
                            ? 'Pieza a Medida'
                            : project.mode === 'image'
                              ? 'Imagen JPG a 3D'
                              : project.mode === 'ai'
                                ? 'Generado con IA'
                                : 'Plantilla Base'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{project.material}</span>
                    </div>
                    <span className="font-mono-tabular shrink-0">{dateLabel}</span>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:outline-none focus:border-orange-600"
                      />
                      <textarea
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Notas (medidas reales, temperatura, cliente)..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-orange-600"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEdit(project.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                        >
                          Guardar cambios
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {project.name}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {project.notes || project.design.summary}
                      </p>
                    </div>
                  )}

                  {/* Tabular specs */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <div className="text-slate-500">Medidas</div>
                      <div className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                        {project.bounds.x}×{project.bounds.y}×{project.bounds.z}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Filamento</div>
                      <div className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                        {project.design.slicerRecipe.estimatedGrams} g
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Tiempo</div>
                      <div className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                        {project.design.slicerRecipe.estimatedMinutes} min
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProject(project)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Abrir en Estudio 3D
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Editar nombre y notas"
                      onClick={() => startEditing(project)}
                      className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicar proyecto"
                      onClick={() => onDuplicateProject(project)}
                      className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {isConfirmingDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteProject(project.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors whitespace-nowrap"
                      >
                        Confirmar
                      </button>
                    ) : (
                      <button
                        type="button"
                        title="Eliminar proyecto"
                        onClick={() => setConfirmDeleteId(project.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
