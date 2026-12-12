import { SavedProject } from '../types/studio';

const STORAGE_KEY = 'taller3d_saved_projects_v1';

export function loadSavedProjects(): SavedProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedProject[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedProjects(projects: SavedProject[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function exportProjectsBackup(projects: SavedProject[]): void {
  const payload = {
    app: 'Taller 3D — Estudio Ender 3 Pro',
    exportedAt: new Date().toISOString(),
    projects,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `proyectos_ender3_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function parseImportedProjects(rawText: string): SavedProject[] {
  const parsed = JSON.parse(rawText);
  const candidateList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.projects)
      ? parsed.projects
      : null;

  if (!candidateList) {
    throw new Error('El archivo no contiene una lista válida de proyectos.');
  }

  return candidateList.filter(
    (item: unknown): item is SavedProject =>
      Boolean(
        item &&
          typeof item === 'object' &&
          'id' in item &&
          'name' in item &&
          'design' in item
      )
  );
}
