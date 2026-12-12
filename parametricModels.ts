import {
  AiModelDesign,
  ParametricParams,
  ParametricPresetId,
  PrintablePart,
} from '../types/studio';

export interface ParametricPresetMeta {
  id: ParametricPresetId;
  label: string;
  subtitle: string;
  defaults: ParametricParams;
  supportsAngle?: boolean;
  supportsCompartments?: boolean;
  widthLabel?: string;
  widthMin?: number;
  widthMax?: number;
  widthStep?: number;
  depthLabel?: string;
  depthMin?: number;
  depthMax?: number;
  heightLabel?: string;
  heightMin?: number;
  heightMax?: number;
  thicknessLabel?: string;
  thicknessMin?: number;
  thicknessMax?: number;
  angleLabel?: string;
  angleMin?: number;
  angleMax?: number;
  angleStep?: number;
  supportsSlotSpan?: boolean;
  slotSpanLabel?: string;
  slotSpanMin?: number;
  slotSpanMax?: number;
  slotSpanStep?: number;
  supportsArchSweep?: boolean;
  archSweepLabel?: string;
  archSweepMin?: number;
  archSweepMax?: number;
  archSweepStep?: number;
}

export const PARAMETRIC_PRESETS: ParametricPresetMeta[] = [
  {
    id: 'pool_return_fountain',
    label: 'Retorno Cascada 1½"',
    subtitle: 'Difusor curvo con rosca estándar retorno de piscina y ranura continua frontal-superior',
    defaults: {
      width: 47.4, // Ø exterior rosca 1½" BSP/MIP retorno piscina
      depth: 114,  // Envergadura total del arco
      height: 86,  // Altura total desde base de rosca al lomo
      thickness: 3.2, // Grosor de pared del tubo
      angleDeg: 3.4, // Ancho de ranura continua (mm)
      compartments: 1,
      slotSpanDeg: 100, // Largo de ranura continua (grados del arco)
      archSweepDeg: 180, // Recorrido total de la curva del arco (hasta dónde baja)
    },
    widthLabel: 'Ø Rosca retorno piscina (mm)',
    widthMin: 32,
    widthMax: 62,
    widthStep: 0.2,
    depthLabel: 'Ancho total del arco (mm)',
    depthMin: 80,
    depthMax: 170,
    heightLabel: 'Altura total (mm)',
    heightMin: 65,
    heightMax: 135,
    thicknessLabel: 'Grosor de pared (mm)',
    thicknessMin: 2.2,
    thicknessMax: 5.0,
    supportsAngle: true,
    angleLabel: 'Ancho de ranura continua (mm)',
    angleMin: 2.0,
    angleMax: 6.0,
    angleStep: 0.2,
    supportsSlotSpan: true,
    slotSpanLabel: 'Largo de la ranura (recorrido en el arco)',
    slotSpanMin: 40,
    slotSpanMax: 150,
    slotSpanStep: 5,
    supportsArchSweep: true,
    archSweepLabel: 'Largo de la curva (caída de los extremos)',
    archSweepMin: 80,
    archSweepMax: 180,
    archSweepStep: 5,
  },
  {
    id: 'pool_pole_stop',
    label: 'Tope Barral Piscina',
    subtitle: 'Clip abierto al barral + paleta plana continua para apoyar en el borde de la pileta',
    defaults: {
      width: 30,
      depth: 95,
      height: 30,
      thickness: 5.5,
      angleDeg: 0,
      compartments: 1,
    },
    widthLabel: 'Diámetro del barral (mm)',
    widthMin: 24,
    widthMax: 40,
    depthLabel: 'Largo apoyo en el borde (mm)',
    depthMin: 65,
    depthMax: 130,
  },
  {
    id: 'phone_stand',
    label: 'Soporte de Celular',
    subtitle: 'Base firme + respaldo inclinado + tope frontal antideslizante',
    defaults: {
      width: 78,
      depth: 96,
      height: 85,
      thickness: 4,
      angleDeg: 62,
      compartments: 1,
    },
    supportsAngle: true,
  },
  {
    id: 'keychain',
    label: 'Llavero Geométrico',
    subtitle: 'Placa biselada + aro reforzado + relieve superior para cambio de color',
    defaults: {
      width: 64,
      depth: 28,
      height: 5,
      thickness: 3,
      angleDeg: 0,
      compartments: 3,
    },
    supportsCompartments: true,
  },
  {
    id: 'organizer_box',
    label: 'Caja Organizadora',
    subtitle: 'Contenedor modular para escritorio con divisiones internas',
    defaults: {
      width: 140,
      depth: 90,
      height: 45,
      thickness: 3,
      angleDeg: 0,
      compartments: 3,
    },
    supportsCompartments: true,
  },
  {
    id: 'geometric_pot',
    label: 'Maceta Facetada',
    subtitle: 'Cuerpo poligonal hueco con borde superior y base sólida',
    defaults: {
      width: 95,
      depth: 95,
      height: 88,
      thickness: 4,
      angleDeg: 0,
      compartments: 8,
    },
    supportsCompartments: true,
  },
  {
    id: 'wall_hook',
    label: 'Gancho de Pared',
    subtitle: 'Placa con anclaje + brazo reforzado + tope para auriculares o llaves',
    defaults: {
      width: 34,
      depth: 65,
      height: 75,
      thickness: 5,
      angleDeg: 0,
      compartments: 2,
    },
  },
  {
    id: 'level_test',
    label: 'Test Nivelación 5 Puntos',
    subtitle: 'Impresión rápida de 0.4 mm para calibrar las 4 esquinas y el centro',
    defaults: {
      width: 170,
      depth: 170,
      height: 1,
      thickness: 1,
      angleDeg: 0,
      compartments: 1,
    },
  },
];

export function buildParametricDesign(
  presetId: ParametricPresetId,
  params: ParametricParams
): AiModelDesign {
  const { width, depth, height, thickness, angleDeg, compartments } = params;
  const parts: PrintablePart[] = [];

  if (presetId === 'pool_return_fountain') {
    const threadDia = Math.max(28, Math.min(68, Math.round(width * 10) / 10));
    const archSpan = Math.max(75, Math.min(180, Math.round(depth)));
    const totalH = Math.max(60, Math.min(145, Math.round(height)));
    const wall = Math.max(2.2, Math.min(5.2, thickness));
    const slotW = Math.max(1.8, Math.min(6.5, angleDeg || 3.4));
    const slotSpanDeg = Math.max(30, Math.min(155, params.slotSpanDeg ?? 100));
    const archSweepDeg = Math.max(80, Math.min(180, params.archSweepDeg ?? 180));
    const tubeOuterR = Math.max(11, Math.min(23, Math.round(archSpan * 0.145 * 10) / 10));

    parts.push({
      name: `Difusor curvo rosca Ø${threadDia} mm`,
      shape: 'pool_return_fountain',
      width: archSpan,
      height: totalH,
      depth: threadDia,
      radiusTop: threadDia / 2,
      radiusBottom: tubeOuterR,
      tubeRadius: slotW,
      wallThickness: wall,
      sides: 36,
      arcDeg: 19,
      slotSpanDeg,
      archSweepDeg,
      x: 0,
      y: totalH / 2,
      z: 0,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      role: 'primary',
    });

    const approxGrams = Math.round(
      (archSpan * 0.36 + totalH * 0.25 + threadDia * 0.3) * (wall / 3.2)
    );
    const approxMin = Math.round(approxGrams * 4.5);
    const threadLabel =
      Math.abs(threadDia - 47.4) <= 1.2
        ? '1½" estándar (Vulcano / Hayward / AstralPool)'
        : Math.abs(threadDia - 32.8) <= 1.2
          ? '1" estándar'
          : Math.abs(threadDia - 59.0) <= 1.5
            ? '2" estándar'
            : `Ø${threadDia} mm`;

    return {
      title: `Retorno Cascada Piscina (${threadLabel})`,
      summary: `Difusor curvo de ${archSpan} mm de ancho × ${totalH} mm de alto, con rosca macho de ${threadDia} mm (paso 2.31 mm / 11 TPI para retorno estándar de piscina), extremos cerrados y 1 ranura continua frontal-superior de ${slotW.toFixed(1)} mm (${slotSpanDeg}° del arco).`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.2,
        nozzleTempC: 235,
        bedTempC: 75,
        infillPercent: 30,
        wallsCount: 4,
        needsSupports: true,
        needsBrim: true,
        estimatedGrams: Math.max(25, approxGrams),
        estimatedMinutes: Math.max(90, approxMin),
        printTip:
          'Imprime en PETG o PLA+ con la rosca apoyada abajo sobre la cama y activa Soportes Árbol (solo desde la cama de impresión) en OrcaSlicer / Cura para sostener las dos puntas planas del arco. Usa 4 paredes para que resista la presión del agua y el ajuste manual (envuelve cinta teflón en la rosca si hace falta).',
      },
      externalAiPrompt:
        'one piece 3D printable swimming pool 1.5 inch BSP threaded return jet fountain nozzle with 180 degree curved hollow arch closed flat ends and dual top curved spray slots',
      searchKeywords: [
        'pool return fountain 1.5 inch',
        'pool waterfall return nozzle stl',
        'retorno cascada piscina 3d',
      ],
    };
  }

  if (presetId === 'pool_pole_stop') {
    const poleDia = Math.max(22, Math.min(45, width));
    const wall = Math.max(3.5, Math.min(8.5, thickness));
    const collarH = Math.max(18, Math.min(55, height));
    const innerR = poleDia / 2 + 0.35; // +0.35mm clearance
    const outerR = innerR + wall;
    const plateLen = Math.max(55, Math.min(140, depth));
    const plateW = Math.max(outerR * 2 + 28, Math.round(poleDia * 2.5));
    const plateH = Math.max(4.5, wall);

    parts.push(
      {
        name: 'Collar C-Clip para barral',
        shape: 'c_clip',
        width: outerR * 2,
        height: collarH,
        depth: outerR * 2,
        radiusTop: outerR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 48,
        arcDeg: 270,
        x: 0,
        y: collarH / 2,
        z: 0,
        rotX: 0,
        rotY: -90,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Paleta de apoyo al borde de la pileta',
        shape: 'deck_plate',
        width: plateW,
        height: plateH,
        depth: plateLen,
        radiusTop: outerR,
        radiusBottom: innerR + wall * 0.45,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 36,
        x: 0,
        y: plateH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      }
    );

    return {
      title: `Tope para Barral de Piscina (${poleDia} mm)`,
      summary: `Mismo diseño de la foto: abrazadera C-Clip para barral de ${poleDia} mm unida a una paleta plana de ${plateW}×${plateLen} mm. Ya viene apoyada boca abajo para imprimir sin soportes.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.2,
        nozzleTempC: 235,
        bedTempC: 75,
        infillPercent: 35,
        wallsCount: 4,
        needsSupports: false,
        needsBrim: false,
        estimatedGrams: Math.round((plateW * plateLen * plateH) / 900 + collarH * 0.65),
        estimatedMinutes: Math.round(50 + collarH * 1.1),
        printTip:
          'Se exporta apoyada boca abajo (cara superior plana tocando la cama) para que la imprimas en tu Ender 3 sin ningún soporte. Mide el diámetro exterior de tu barral (habitualmente 29 a 32 mm) y usa PETG o PLA+ con 4 paredes para que resista el sol y la carga.',
      },
      externalAiPrompt:
        'one-piece C-clip collar clamp seamlessly joined flush at top to a wide rounded flat rectangular deck flange plate, pool vacuum pole edge stopper, zero overhang upside down print orientation, 3D printable STL',
      searchKeywords: [
        'pool pole holder',
        'pool pole edge clip',
        '30mm pole clamp flange',
      ],
    };
  }

  if (presetId === 'phone_stand') {
    const t = Math.max(3, thickness);
    const rad = ((90 - angleDeg) * Math.PI) / 180;
    const tiltDeg = 90 - angleDeg;
    const backOffsetZ = Math.sin(rad) * (height * 0.42);
    const backCenterY = t + Math.cos(rad) * (height * 0.48);

    parts.push(
      {
        name: 'Base principal',
        shape: 'box',
        width,
        height: t,
        depth,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: t / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Respaldo inclinado',
        shape: 'box',
        width: width * 0.86,
        height: height,
        depth: t + 1,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: backCenterY,
        z: -depth * 0.16 - backOffsetZ * 0.35,
        rotX: -tiltDeg,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Tope frontal celular',
        shape: 'box',
        width: width * 0.86,
        height: 14,
        depth: t + 2,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: t + 7,
        z: depth * 0.34,
        rotX: 8,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Nervadura izquierda',
        shape: 'box',
        width: t,
        height: height * 0.34,
        depth: depth * 0.42,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: -width * 0.34,
        y: t + height * 0.16,
        z: -depth * 0.12,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      },
      {
        name: 'Nervadura derecha',
        shape: 'box',
        width: t,
        height: height * 0.34,
        depth: depth * 0.42,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: width * 0.34,
        y: t + height * 0.16,
        z: -depth * 0.12,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      }
    );

    return {
      title: 'Soporte de Celular Paramétrico',
      summary: `Base de ${width}×${depth} mm con respaldo a ${angleDeg}° y nervaduras laterales para evitar flexión.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.2,
        nozzleTempC: 205,
        bedTempC: 60,
        infillPercent: 20,
        wallsCount: 3,
        needsSupports: false,
        needsBrim: false,
        estimatedGrams: Math.round(width * depth * t * 0.0021 + height * 0.45),
        estimatedMinutes: Math.round(55 + height * 0.65),
        printTip:
          'Imprímelo apoyado de costado en tu Ender 3 si quieres eliminar cualquier voladizo y lograr máxima resistencia en las nervaduras.',
      },
      externalAiPrompt:
        'minimalist ergonomic smartphone desk stand with cable pass-through, flat bottom, solid manifold 3D printable STL',
      searchKeywords: ['phone stand', 'desk phone holder', 'soporte celular'],
    };
  }

  if (presetId === 'keychain') {
    const baseH = Math.max(2.6, thickness);
    const reliefCount = Math.max(1, Math.min(5, Math.round(compartments)));
    parts.push(
      {
        name: 'Cuerpo principal',
        shape: 'box',
        width,
        height: baseH,
        depth,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: baseH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Aro para argolla',
        shape: 'torus',
        width: 14,
        height: baseH,
        depth: 14,
        radiusTop: 6.5,
        radiusBottom: 6.5,
        tubeRadius: 2.2,
        wallThickness: 0,
        sides: 24,
        x: -width / 2 - 2,
        y: baseH / 2 + 0.4,
        z: 0,
        rotX: 90,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Marco perimetral',
        shape: 'box',
        width: width - 6,
        height: 1.4,
        depth: depth - 6,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: baseH + 0.7,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      }
    );

    const barSpan = width - 18;
    for (let i = 0; i < reliefCount; i++) {
      const offsetX =
        reliefCount === 1
          ? 0
          : -barSpan / 2 + (barSpan / (reliefCount - 1)) * i;
      parts.push({
        name: `Relieve ${i + 1}`,
        shape: 'prism',
        width: 7,
        height: 1.6,
        depth: depth * 0.48,
        radiusTop: 4.5,
        radiusBottom: 4.5,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 6,
        x: offsetX,
        y: baseH + 1.4 + 0.8,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      });
    }

    return {
      title: 'Llavero con Relieve Bicolor',
      summary: `Llavero compacto de ${width}×${depth} mm con aro reforzado y relieves superiores pensados para pausa y cambio de filamento.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.16,
        nozzleTempC: 205,
        bedTempC: 60,
        infillPercent: 25,
        wallsCount: 3,
        needsSupports: false,
        needsBrim: false,
        estimatedGrams: Math.max(6, Math.round((width * depth * baseH) / 950)),
        estimatedMinutes: Math.max(18, Math.round((width * depth) / 85)),
        printTip:
          'En OrcaSlicer puedes hacer clic derecho en la barra de capas para agregar una "Pausa" justo donde empieza el relieve y cambiar de color.',
      },
      externalAiPrompt:
        'embossed geometric keychain tag with thick keyring loop, flat back, 4mm thick, 3D printable STL',
      searchKeywords: ['custom keychain', 'keychain tag', 'llavero 3d'],
    };
  }

  if (presetId === 'organizer_box') {
    const t = Math.max(2.4, thickness);
    const divs = Math.max(1, Math.min(5, Math.round(compartments)));
    parts.push(
      {
        name: 'Piso sólido',
        shape: 'box',
        width,
        height: t,
        depth,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: t / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared frontal',
        shape: 'box',
        width,
        height,
        depth: t,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: height / 2,
        z: depth / 2 - t / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared trasera',
        shape: 'box',
        width,
        height,
        depth: t,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: height / 2,
        z: -depth / 2 + t / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared izquierda',
        shape: 'box',
        width: t,
        height,
        depth: depth - t * 2,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: -width / 2 + t / 2,
        y: height / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Pared derecha',
        shape: 'box',
        width: t,
        height,
        depth: depth - t * 2,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: width / 2 - t / 2,
        y: height / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      }
    );

    for (let i = 1; i < divs; i++) {
      const divX = -width / 2 + (width / divs) * i;
      parts.push({
        name: `División ${i}`,
        shape: 'box',
        width: Math.max(2, t * 0.8),
        height: height - 2,
        depth: depth - t * 2,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: divX,
        y: (height - 2) / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      });
    }

    return {
      title: 'Caja Organizadora Modular',
      summary: `Organizador de ${width}×${depth}×${height} mm con ${divs} compartimentos y paredes de ${t} mm.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.24,
        nozzleTempC: 205,
        bedTempC: 60,
        infillPercent: 15,
        wallsCount: 3,
        needsSupports: false,
        needsBrim: true,
        estimatedGrams: Math.round(width * depth * t * 0.0014 + height * 0.85),
        estimatedMinutes: Math.round(90 + (width * height) / 45),
        printTip:
          'Al ser una base ancha y rectangular, activa un Brim de 5 mm para evitar que las esquinas se levanten (warping).',
      },
      externalAiPrompt:
        'modular desk organizer tray with 3 compartments and rounded top lips, solid flat base, 3D printable STL',
      searchKeywords: ['desk organizer', 'gridfinity bin', 'caja organizadora'],
    };
  }

  if (presetId === 'geometric_pot') {
    const sides = Math.max(5, Math.min(16, Math.round(compartments) + 4));
    const outerR = Math.min(width, depth) / 2;
    const wall = Math.max(3, thickness);

    parts.push(
      {
        name: 'Base inferior cerrada',
        shape: 'prism',
        width: outerR * 2,
        height: wall + 2,
        depth: outerR * 2,
        radiusTop: outerR * 0.85,
        radiusBottom: outerR * 0.8,
        tubeRadius: 0,
        wallThickness: 0,
        sides,
        x: 0,
        y: (wall + 2) / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Cuerpo hueco facetado',
        shape: 'hollow_cylinder',
        width: outerR * 2,
        height,
        depth: outerR * 2,
        radiusTop: outerR,
        radiusBottom: outerR * 0.8,
        tubeRadius: 0,
        wallThickness: wall,
        sides,
        x: 0,
        y: height / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Borde superior reforzado',
        shape: 'torus',
        width: outerR * 2,
        height: wall,
        depth: outerR * 2,
        radiusTop: outerR - wall * 0.45,
        radiusBottom: outerR - wall * 0.45,
        tubeRadius: wall * 0.55,
        wallThickness: 0,
        sides,
        x: 0,
        y: height,
        z: 0,
        rotX: 90,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      }
    );

    return {
      title: 'Maceta Geométrica Poligonal',
      summary: `Maceta hueca de ${sides} caras, ${Math.round(outerR * 2)} mm de diámetro y ${height} mm de alto.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.2,
        nozzleTempC: 210,
        bedTempC: 60,
        infillPercent: 15,
        wallsCount: 3,
        needsSupports: false,
        needsBrim: false,
        estimatedGrams: Math.round((outerR * height * wall) / 145),
        estimatedMinutes: Math.round(75 + height * 1.1),
        printTip:
          'Con 3 o 4 paredes y 210 °C logras buena fusión entre capas para que no filtre humedad al regar.',
      },
      externalAiPrompt:
        'low poly geometric succulent planter pot with thick walls and flat base, modern minimalist, 3D printable STL',
      searchKeywords: ['geometric planter', 'low poly pot', 'maceta 3d'],
    };
  }

  if (presetId === 'wall_hook') {
    const t = Math.max(4, thickness);
    parts.push(
      {
        name: 'Placa de montaje',
        shape: 'box',
        width,
        height,
        depth: t,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: height / 2,
        z: -depth / 2 + t / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Brazo horizontal',
        shape: 'box',
        width: width * 0.72,
        height: t + 2,
        depth: depth,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: (t + 2) / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Tope frontal curvo',
        shape: 'box',
        width: width * 0.72,
        height: 18,
        depth: t + 1,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: 9,
        z: depth / 2 - (t + 1) / 2,
        rotX: -12,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Escuadra de refuerzo',
        shape: 'box',
        width: t + 1,
        height: height * 0.42,
        depth: depth * 0.52,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: 0,
        sides: 4,
        x: 0,
        y: t + height * 0.2,
        z: -depth * 0.18,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'accent',
      }
    );

    return {
      title: 'Gancho de Pared Reforzado',
      summary: `Soporte resistente con escuadra central de refuerzo para colgar auriculares, mochilas o cables.`,
      parts,
      slicerRecipe: {
        layerHeightMm: 0.2,
        nozzleTempC: 210,
        bedTempC: 60,
        infillPercent: 35,
        wallsCount: 4,
        needsSupports: false,
        needsBrim: false,
        estimatedGrams: Math.round((width * height * t) / 420),
        estimatedMinutes: Math.round(45 + height * 0.5),
        printTip:
          'Si va a cargar peso, imprímelo acostado de lado (girado 90° en Y) para que las líneas de capa recorran todo el gancho y no se parta.',
      },
      externalAiPrompt:
        'heavy duty wall hook headphone mount with gusset rib, flat side for 3D printing, STL',
      searchKeywords: ['headphone wall hook', 'heavy duty hook', 'gancho pared 3d'],
    };
  }

  // level_test
  const span = Math.min(185, Math.max(120, width)) / 2 - 14;
  const corners = [
    [-span, -span, 'Esquina trasera izq'],
    [span, -span, 'Esquina trasera der'],
    [-span, span, 'Esquina frontal izq'],
    [span, span, 'Esquina frontal der'],
    [0, 0, 'Centro cama'],
  ] as const;

  for (const [cx, cz, label] of corners) {
    parts.push({
      name: label,
      shape: 'cylinder',
      width: 24,
      height: 0.4,
      depth: 24,
      radiusTop: 12,
      radiusBottom: 12,
      tubeRadius: 0,
      wallThickness: 0,
      sides: 32,
      x: cx,
      y: 0.2,
      z: cz,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      role: cx === 0 && cz === 0 ? 'accent' : 'primary',
    });
  }

  parts.push(
    {
      name: 'Marco horizontal frontal',
      shape: 'box',
      width: span * 2,
      height: 0.4,
      depth: 2,
      radiusTop: 0,
      radiusBottom: 0,
      tubeRadius: 0,
      wallThickness: 0,
      sides: 4,
      x: 0,
      y: 0.2,
      z: span,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      role: 'secondary',
    },
    {
      name: 'Marco horizontal trasero',
      shape: 'box',
      width: span * 2,
      height: 0.4,
      depth: 2,
      radiusTop: 0,
      radiusBottom: 0,
      tubeRadius: 0,
      wallThickness: 0,
      sides: 4,
      x: 0,
      y: 0.2,
      z: -span,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      role: 'secondary',
    }
  );

  return {
    title: 'Test de Nivelación 5 Puntos (Ender 3)',
    summary: `Patrón de 0.4 mm (2 capas) en las 4 esquinas y el centro de la cama de 220×220 mm.`,
    parts,
    slicerRecipe: {
      layerHeightMm: 0.2,
      nozzleTempC: 205,
      bedTempC: 60,
      infillPercent: 100,
      wallsCount: 2,
      needsSupports: false,
      needsBrim: false,
      estimatedGrams: 2,
      estimatedMinutes: 7,
      printTip:
        'Al terminar, pasa el dedo por cada disco: deben sentirse lisos, sin huecos entre líneas ni bordes raspantes por exceso de presión.',
    },
    externalAiPrompt: '5 point bed leveling calibration test 200x200mm',
    searchKeywords: [
      'ender 3 bed level test',
      'leveling squares',
      'test nivelacion ender 3',
    ],
  };
}
