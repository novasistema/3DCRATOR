import dotenv from "dotenv";
dotenv.config();

import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: "12mb" }));

const PORT = 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY_MISSING");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function handleGeminiError(err: unknown, res: express.Response) {
  const message = err instanceof Error ? err.message : String(err);
  if (message === "GEMINI_API_KEY_MISSING") {
    return res.status(400).json({
      error:
        "Falta configurar la clave GEMINI_API_KEY en Settings > Secrets de AI Studio. Mientras tanto puedes usar las Plantillas Base (como el Tope Barral Piscina) para descargar tu .STL al instante.",
    });
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(message)) {
    return res.status(502).json({
      error:
        "La clave de Gemini no tiene permisos o falta habilitarla en Settings > Secrets. Mientras tanto, puedes usar los bloques y medidas locales para descargar tu .STL.",
    });
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(message)) {
    return res.status(429).json({
      error:
        "Límite de cuota alcanzado temporalmente. Espera unos segundos e intenta de nuevo.",
    });
  }
  console.error("Gemini API error:", message);
  return res.status(500).json({
    error: "No se pudo procesar la solicitud con IA. Intenta nuevamente.",
  });
}

app.post("/api/ai/design", async (req, res) => {
  try {
    const { prompt, material = "PLA" } = req.body ?? {};
    if (typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ error: "Describe qué pieza quieres crear." });
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Diseña un modelo 3D imprimible para una impresora Creality Ender 3 Pro (cama máxima 220 x 220 x 250 mm, boquilla 0.4 mm, filamento ${material}).
Solicitud del usuario: "${prompt.trim()}"

Reglas estrictas para la geometría en milímetros (1 unidad = 1 mm):
1. Usa entre 3 y 12 piezas compuestas bien proporcionadas para formar el objeto solicitado (sin piezas flotantes desconectadas).
2. El eje Y es la altura vertical desde la cama (y = 0 es la cama). Cada pieza debe estar ubicada con su centro en (x, y, z) de modo que ninguna parte quede debajo de y = 0 (para una caja de altura h centrada verticalmente, y >= h / 2).
3. Todas las dimensiones deben caber cómodamente dentro de 200 x 200 x 220 mm.
4. Usa formas disponibles: "box", "cylinder", "cone", "torus", "hollow_cylinder", "tube", "prism", "c_clip".
   - Para "box": usa width (X), height (Y), depth (Z).
   - Para "cylinder" / "cone" / "prism": usa radiusTop, radiusBottom, height, sides (para prism usa 3 a 8 lados; para cylinder usa 24-32).
   - Para "hollow_cylinder" (vaso/recipiente con base cerrada): usa radiusTop, radiusBottom, height, wallThickness (3 a 6 mm), sides (6 a 32).
   - Para "tube" (buje, adaptador o arandela pasante abierta de lado a lado): usa radiusTop (radio exterior), radiusBottom (radio interior del hueco), height, sides.
   - Para "c_clip" (abrazadera abierta para caños/barrales): usa radiusTop (radio exterior), radiusBottom (radio interior), height, arcDeg (260 a 300 grados).
   - Para "torus": usa radiusTop (radio mayor), tubeRadius (grosor del tubo), sides.
5. Incluye además:
   - slicerRecipe con parámetros realistas para Ender 3 Pro y ${material}.
   - externalAiPrompt en inglés optimizado para generadores Mesh 3D (Meshy/Tripo/MakerLab) pidiendo base plana y malla sólida sin partes flotantes.
   - searchKeywords con 3 términos cortos en inglés/español para buscar archivos STL similares gratis.`,
      config: {
        systemInstruction:
          "Eres un ingeniero CAD especializado en impresión 3D FDM para Creality Ender 3 Pro. Responde siempre en español claro (salvo externalAiPrompt que va en inglés para mejor resultado en herramientas Mesh IA) y devuelve JSON válido exacto según el esquema.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            parts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  shape: {
                    type: Type.STRING,
                    enum: [
                      "box",
                      "cylinder",
                      "cone",
                      "torus",
                      "hollow_cylinder",
                      "tube",
                      "prism",
                      "c_clip",
                    ],
                  },
                  width: { type: Type.NUMBER },
                  height: { type: Type.NUMBER },
                  depth: { type: Type.NUMBER },
                  radiusTop: { type: Type.NUMBER },
                  radiusBottom: { type: Type.NUMBER },
                  tubeRadius: { type: Type.NUMBER },
                  wallThickness: { type: Type.NUMBER },
                  sides: { type: Type.INTEGER },
                  arcDeg: { type: Type.NUMBER },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  z: { type: Type.NUMBER },
                  rotX: { type: Type.NUMBER },
                  rotY: { type: Type.NUMBER },
                  rotZ: { type: Type.NUMBER },
                  role: {
                    type: Type.STRING,
                    enum: ["primary", "secondary", "accent"],
                  },
                },
                required: [
                  "name",
                  "shape",
                  "width",
                  "height",
                  "depth",
                  "radiusTop",
                  "radiusBottom",
                  "tubeRadius",
                  "wallThickness",
                  "sides",
                  "x",
                  "y",
                  "z",
                  "rotX",
                  "rotY",
                  "rotZ",
                  "role",
                ],
              },
            },
            slicerRecipe: {
              type: Type.OBJECT,
              properties: {
                layerHeightMm: { type: Type.NUMBER },
                nozzleTempC: { type: Type.INTEGER },
                bedTempC: { type: Type.INTEGER },
                infillPercent: { type: Type.INTEGER },
                wallsCount: { type: Type.INTEGER },
                needsSupports: { type: Type.BOOLEAN },
                needsBrim: { type: Type.BOOLEAN },
                estimatedGrams: { type: Type.INTEGER },
                estimatedMinutes: { type: Type.INTEGER },
                printTip: { type: Type.STRING },
              },
              required: [
                "layerHeightMm",
                "nozzleTempC",
                "bedTempC",
                "infillPercent",
                "wallsCount",
                "needsSupports",
                "needsBrim",
                "estimatedGrams",
                "estimatedMinutes",
                "printTip",
              ],
            },
            externalAiPrompt: { type: Type.STRING },
            searchKeywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "title",
            "summary",
            "parts",
            "slicerRecipe",
            "externalAiPrompt",
            "searchKeywords",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    return res.json(parsed);
  } catch (err) {
    return handleGeminiError(err, res);
  }
});

app.post("/api/ai/custom-part", async (req, res) => {
  try {
    const {
      description = "",
      material = "PETG",
      specType = "free_assembly",
      measurements = {},
      images = [],
    } = req.body ?? {};

    const cleanDesc = typeof description === "string" ? description.trim() : "";
    if (!cleanDesc && (!Array.isArray(images) || images.length === 0)) {
      return res.status(400).json({
        error: "Describe la pieza o adjunta al menos una imagen de referencia.",
      });
    }

    const ai = getAiClient();

    const m = {
      widthMm: Number(measurements?.widthMm) || 60,
      depthMm: Number(measurements?.depthMm) || 60,
      heightMm: Number(measurements?.heightMm) || 25,
      innerDiameterMm: Number(measurements?.innerDiameterMm) || 0,
      wallThicknessMm: Number(measurements?.wallThicknessMm) || 3.5,
      clearanceMm: Number(measurements?.clearanceMm) || 0.3,
    };

    const multimodalParts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];
    const imageNotesSummary: string[] = [];

    if (Array.isArray(images)) {
      images.slice(0, 3).forEach((img, idx) => {
        const rawUrl = typeof img?.dataUrl === "string" ? img.dataUrl : "";
        const imgName = typeof img?.name === "string" ? img.name : `Imagen ${idx + 1}`;
        const imgNote = typeof img?.note === "string" ? img.note.trim() : "";
        const match = rawUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const label = `Imagen ${idx + 1} (${imgName}): ${imgNote || "Sin explicación adicional"}`;
          imageNotesSummary.push(label);
          multimodalParts.push({ text: label });
          multimodalParts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          });
        }
      });
    }

    const textPrompt = `Diseña una pieza mecánica o funcional imprimible en 3D para Creality Ender 3 Pro (cama máxima 220 x 220 x 250 mm, boquilla 0.4 mm, filamento ${material}).
Tipo base seleccionado: "${specType}".
Descripción general del usuario: "${cleanDesc || "Crear pieza funcional según las imágenes, explicaciones y medidas adjuntas."}"

MEDIDAS EXACTAS EN MILÍMETROS QUE DEBES RESPETAR (1 unidad = 1 mm):
- Ancho total (X): ${m.widthMm} mm
- Largo / Profundidad (Z): ${m.depthMm} mm
- Alto total (Y): ${m.heightMm} mm
- Diámetro interior / hueco / caño: ${m.innerDiameterMm > 0 ? `${m.innerDiameterMm} mm (aplica holgura +${m.clearanceMm} mm si es encastre)` : "Sin hueco circular especificado"}
- Grosor de pared / espesor: ${m.wallThicknessMm} mm

${imageNotesSummary.length > 0 ? `EXPLICACIONES POR IMAGEN DEL USUARIO:\n${imageNotesSummary.map((s) => `- ${s}`).join("\n")}\nAnaliza cada imagen junto con su explicación y las medidas exactas anteriores.` : ""}

Reglas estrictas para la geometría (1 unidad = 1 mm):
1. Usa entre 2 y 12 piezas compuestas conectadas entre sí (sin piezas flotantes).
2. El eje Y es vertical desde la cama (y = 0). Para una caja de altura h centrada verticalmente, su centro Y debe ser >= h / 2.
3. Formas disponibles:
   - "box": width (X), height (Y), depth (Z).
   - "cylinder" / "cone" / "prism": radiusTop, radiusBottom, height, sides.
   - "hollow_cylinder" (base cerrada): radiusTop, radiusBottom, height, wallThickness, sides.
   - "tube" (cilindro pasante abierto de lado a lado, ideal para bujes/adaptadores): radiusTop (radio ext), radiusBottom (radio int), height, sides.
   - "c_clip" (abrazadera abierta para caños/barrales): radiusTop (radio ext), radiusBottom (radio int), height, arcDeg (260 a 300).
   - "torus": radiusTop, tubeRadius, sides.
4. Devuelve también slicerRecipe optimizado para ${material} en Ender 3 Pro, externalAiPrompt en inglés y searchKeywords.`;

    const contents =
      multimodalParts.length > 0
        ? { parts: [...multimodalParts, { text: textPrompt }] }
        : textPrompt;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents,
      config: {
        systemInstruction:
          "Eres un ingeniero de diseño CAD para impresión 3D FDM en Creality Ender 3 Pro. Respetas estrictamente las medidas en milímetros enviadas por el usuario y analizas sus fotos/planos para crear piezas sólidas, sin voladizos innecesarios y listas para exportar a STL.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            parts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  shape: {
                    type: Type.STRING,
                    enum: [
                      "box",
                      "cylinder",
                      "cone",
                      "torus",
                      "hollow_cylinder",
                      "tube",
                      "prism",
                      "c_clip",
                    ],
                  },
                  width: { type: Type.NUMBER },
                  height: { type: Type.NUMBER },
                  depth: { type: Type.NUMBER },
                  radiusTop: { type: Type.NUMBER },
                  radiusBottom: { type: Type.NUMBER },
                  tubeRadius: { type: Type.NUMBER },
                  wallThickness: { type: Type.NUMBER },
                  sides: { type: Type.INTEGER },
                  arcDeg: { type: Type.NUMBER },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  z: { type: Type.NUMBER },
                  rotX: { type: Type.NUMBER },
                  rotY: { type: Type.NUMBER },
                  rotZ: { type: Type.NUMBER },
                  role: {
                    type: Type.STRING,
                    enum: ["primary", "secondary", "accent"],
                  },
                },
                required: [
                  "name",
                  "shape",
                  "width",
                  "height",
                  "depth",
                  "radiusTop",
                  "radiusBottom",
                  "tubeRadius",
                  "wallThickness",
                  "sides",
                  "x",
                  "y",
                  "z",
                  "rotX",
                  "rotY",
                  "rotZ",
                  "role",
                ],
              },
            },
            slicerRecipe: {
              type: Type.OBJECT,
              properties: {
                layerHeightMm: { type: Type.NUMBER },
                nozzleTempC: { type: Type.INTEGER },
                bedTempC: { type: Type.INTEGER },
                infillPercent: { type: Type.INTEGER },
                wallsCount: { type: Type.INTEGER },
                needsSupports: { type: Type.BOOLEAN },
                needsBrim: { type: Type.BOOLEAN },
                estimatedGrams: { type: Type.INTEGER },
                estimatedMinutes: { type: Type.INTEGER },
                printTip: { type: Type.STRING },
              },
              required: [
                "layerHeightMm",
                "nozzleTempC",
                "bedTempC",
                "infillPercent",
                "wallsCount",
                "needsSupports",
                "needsBrim",
                "estimatedGrams",
                "estimatedMinutes",
                "printTip",
              ],
            },
            externalAiPrompt: { type: Type.STRING },
            searchKeywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "title",
            "summary",
            "parts",
            "slicerRecipe",
            "externalAiPrompt",
            "searchKeywords",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    return res.json(parsed);
  } catch (err) {
    return handleGeminiError(err, res);
  }
});

app.post("/api/ai/image-to-3d", async (req, res) => {
  try {
    const {
      images = [],
      description = "",
      targetSizeMm = 80,
      material = "PLA",
    } = req.body ?? {};

    const cleanDesc = typeof description === "string" ? description.trim() : "";
    const validImages: Array<{
      name: string;
      note: string;
      mimeType: string;
      data: string;
    }> = [];

    if (Array.isArray(images)) {
      images.slice(0, 3).forEach((img, idx) => {
        const rawUrl = typeof img?.dataUrl === "string" ? img.dataUrl : "";
        const match = rawUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          validImages.push({
            name: typeof img?.name === "string" ? img.name : `Vista ${idx + 1}`,
            note: typeof img?.note === "string" ? img.note.trim() : "",
            mimeType: match[1],
            data: match[2],
          });
        }
      });
    }

    if (validImages.length === 0 && !cleanDesc) {
      return res.status(400).json({
        error: "Sube al menos una imagen o describe el objeto que deseas reconstruir en 3D.",
      });
    }

    const sizeMm = Math.max(25, Math.min(190, Number(targetSizeMm) || 80));
    const ai = getAiClient();

    const multimodalParts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    validImages.forEach((img, idx) => {
      multimodalParts.push({
        text: `Vista ${idx + 1} (${img.name})${img.note ? `: ${img.note}` : ""}`,
      });
      multimodalParts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      });
    });

    const textPrompt = `Reconstruye en 3D imprimible para Creality Ender 3 Pro (cama 220 x 220 x 250 mm, filamento ${material}) el objeto mostrado en la(s) imagen(es) adjunta(s).
Escala principal aproximada del objeto: ${sizeMm} mm (1 unidad = 1 mm).
Notas del usuario: "${cleanDesc || "Reconstruir fielmente el volumen, silueta, proporciones y cavidades del objeto en las imágenes."}"

Reglas estrictas de geometría (1 unidad = 1 mm):
1. Analiza las proporciones reales, cuerpo principal, detalles sobresalientes y huecos/agujeros visibles en la foto.
2. Usa entre 3 y 14 piezas compuestas bien conectadas entre sí (sin piezas flotantes).
3. El eje Y es vertical desde la cama (y = 0). Para una pieza de altura h apoyada en la cama, su centro Y es h / 2.
4. Formas disponibles:
   - "box": width (X), height (Y), depth (Z).
   - "cylinder" / "cone" / "prism": radiusTop, radiusBottom, height, sides.
   - "hollow_cylinder": recipiente hueco con base cerrada (radiusTop, radiusBottom, height, wallThickness, sides).
   - "tube": cilindro pasante abierto (radiusTop ext, radiusBottom int, height, sides).
   - "c_clip": abrazadera abierta (radiusTop ext, radiusBottom int, height, arcDeg 240-310).
   - "torus": aro (radiusTop, tubeRadius, sides).
   - "polygon": perfil 2D extruido en altura Y usando "nodes": [{ x, z }, ...] (entre 4 y 12 puntos cerrados en mm).
5. Puedes usar "operation": "subtract" para crear agujeros pasantes, ranuras o rebajes reales sobre piezas con "operation": "add".
6. Devuelve JSON válido con title, summary, parts, slicerRecipe para ${material}, externalAiPrompt y searchKeywords.`;

    const contents =
      multimodalParts.length > 0
        ? { parts: [...multimodalParts, { text: textPrompt }] }
        : textPrompt;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents,
      config: {
        systemInstruction:
          "Eres un ingeniero de reconstrucción 3D CAD para impresión FDM en Ender 3 Pro. Conviertes fotografías en ensamblajes sólidos multi-pieza en milímetros, con base plana y listos para exportar a STL.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            parts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  shape: {
                    type: Type.STRING,
                    enum: [
                      "box",
                      "cylinder",
                      "cone",
                      "torus",
                      "hollow_cylinder",
                      "tube",
                      "prism",
                      "c_clip",
                      "polygon",
                    ],
                  },
                  operation: {
                    type: Type.STRING,
                    enum: ["add", "subtract"],
                  },
                  width: { type: Type.NUMBER },
                  height: { type: Type.NUMBER },
                  depth: { type: Type.NUMBER },
                  radiusTop: { type: Type.NUMBER },
                  radiusBottom: { type: Type.NUMBER },
                  tubeRadius: { type: Type.NUMBER },
                  wallThickness: { type: Type.NUMBER },
                  sides: { type: Type.INTEGER },
                  arcDeg: { type: Type.NUMBER },
                  nodes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        z: { type: Type.NUMBER },
                      },
                      required: ["x", "z"],
                    },
                  },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  z: { type: Type.NUMBER },
                  rotX: { type: Type.NUMBER },
                  rotY: { type: Type.NUMBER },
                  rotZ: { type: Type.NUMBER },
                  role: {
                    type: Type.STRING,
                    enum: ["primary", "secondary", "accent"],
                  },
                },
                required: [
                  "name",
                  "shape",
                  "width",
                  "height",
                  "depth",
                  "radiusTop",
                  "radiusBottom",
                  "tubeRadius",
                  "wallThickness",
                  "sides",
                  "x",
                  "y",
                  "z",
                  "rotX",
                  "rotY",
                  "rotZ",
                  "role",
                ],
              },
            },
            slicerRecipe: {
              type: Type.OBJECT,
              properties: {
                layerHeightMm: { type: Type.NUMBER },
                nozzleTempC: { type: Type.INTEGER },
                bedTempC: { type: Type.INTEGER },
                infillPercent: { type: Type.INTEGER },
                wallsCount: { type: Type.INTEGER },
                needsSupports: { type: Type.BOOLEAN },
                needsBrim: { type: Type.BOOLEAN },
                estimatedGrams: { type: Type.INTEGER },
                estimatedMinutes: { type: Type.INTEGER },
                printTip: { type: Type.STRING },
              },
              required: [
                "layerHeightMm",
                "nozzleTempC",
                "bedTempC",
                "infillPercent",
                "wallsCount",
                "needsSupports",
                "needsBrim",
                "estimatedGrams",
                "estimatedMinutes",
                "printTip",
              ],
            },
            externalAiPrompt: { type: Type.STRING },
            searchKeywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "title",
            "summary",
            "parts",
            "slicerRecipe",
            "externalAiPrompt",
            "searchKeywords",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    if (Array.isArray(parsed.parts)) {
      parsed.parts = parsed.parts.map((part: Record<string, unknown>) => {
        if (
          part.shape === "polygon" &&
          (!Array.isArray(part.nodes) || part.nodes.length < 3)
        ) {
          return { ...part, shape: "box" };
        }
        return part;
      });
    }
    return res.json(parsed);
  } catch (err) {
    return handleGeminiError(err, res);
  }
});

app.post("/api/ai/keywords", async (req, res) => {
  try {
    const { query } = req.body ?? {};
    if (typeof query !== "string" || !query.trim()) {
      return res.status(400).json({ error: "Escribe qué tipo de modelo buscas." });
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `El usuario busca archivos STL gratuitos para imprimir en una Ender 3 Pro. Su idea es: "${query.trim()}".
Genera términos de búsqueda precisos en inglés (que tienen 10x más resultados en Printables, MakerWorld, Thingiverse y GrabCAD) y en español, además de indicar qué categoría conviene y un consejo rápido sobre licencias comerciales.`,
      config: {
        systemInstruction:
          "Eres especialista en repositorios gratuitos de impresión 3D. Responde con JSON válido.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            englishQueries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            spanishQueries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendedCategory: { type: Type.STRING },
            commercialTip: { type: Type.STRING },
          },
          required: [
            "englishQueries",
            "spanishQueries",
            "recommendedCategory",
            "commercialTip",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    return res.json(parsed);
  } catch (err) {
    return handleGeminiError(err, res);
  }
});

app.post("/api/ai/troubleshoot", async (req, res) => {
  try {
    const { problem, material = "PLA" } = req.body ?? {};
    if (typeof problem !== "string" || !problem.trim()) {
      return res.status(400).json({ error: "Describe el problema de impresión." });
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Un principiante con una Creality Ender 3 / Ender 3 Pro (extrusión Bowden, nivelación manual, filamento ${material}) tiene este problema: "${problem.trim()}".
Dale un diagnóstico práctico, claro y directo sin tecnicismos innecesarios.`,
      config: {
        systemInstruction:
          "Eres técnico experto en Creality Ender 3 Pro. Responde en español práctico y conciso.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cause: { type: Type.STRING },
            immediateFix: { type: Type.STRING },
            slicerAdjustment: { type: Type.STRING },
            mechanicalCheck: { type: Type.STRING },
          },
          required: [
            "cause",
            "immediateFix",
            "slicerAdjustment",
            "mechanicalCheck",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    return res.json(parsed);
  } catch (err) {
    return handleGeminiError(err, res);
  }
});

// Ensure unmatched /api/* routes always return JSON instead of SPA HTML
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "Ruta de API no encontrada." });
});

// Express JSON error middleware (e.g. malformed JSON request bodies)
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("Express error:", err.message);
    res.status(400).json({ error: "Solicitud inválida al servidor." });
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Taller 3D server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
