export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const rawText = await res.text();
  let parsed: Record<string, unknown> | null = null;

  try {
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
  } catch {
    const trimmed = rawText.trim().toLowerCase();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
      const pageTitle = titleMatch ? titleMatch[1].trim() : '';
      if (res.status === 200 && rawText.includes('Taller 3D')) {
        throw new Error(
          'Estás usando el enlace compartido estático donde el servidor de IA no está activo. Usa la vista previa de desarrollo (ais-dev) para IA, o construye tu pieza directamente con las medidas exactas y manijas 3D.'
        );
      }
      if (res.redirected || /sign in|iniciar sesión|accounts\.google|auth/i.test(pageTitle)) {
        throw new Error(
          `El recuadro de vista previa redirigió la sesión de IA${pageTitle ? ` ("${pageTitle}")` : ''}. Abre la app en una pestaña nueva desde el botón superior derecho de la vista previa, o sigue editando la pieza localmente en 3D.`
        );
      }
      if (res.status === 403) {
        throw new Error(
          'La conexión con la IA respondió 403 (sesión de vista previa expirada o falta habilitar GEMINI_API_KEY en Settings > Secrets). Recarga la página; mientras tanto puedes editar en 3D con medidas locales.'
        );
      }
      throw new Error(
        `El proxy de vista previa devolvió HTML (${res.status}${pageTitle ? `: ${pageTitle}` : ''}) en lugar de JSON. Abre la vista previa en una pestaña nueva o edita tu pieza directamente en 3D con medidas locales.`
      );
    }
    throw new Error(
      `Respuesta inesperada del servidor (${res.status}). Intenta nuevamente.`
    );
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed.error === 'string'
        ? parsed.error
        : `Error del servidor (${res.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}
