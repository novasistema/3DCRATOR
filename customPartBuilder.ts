import {
  AiModelDesign,
  ContourNode,
  CustomMeasurements,
  CustomSpecType,
  FilamentMaterial,
  PartShape,
  PrintablePart,
} from '../types/studio';

export interface CustomSpecMeta {
  id: CustomSpecType;
  label: string;
  subtitle: string;
  defaultMeasurements: CustomMeasurements;
}

export const CUSTOM_SPEC_TYPES: CustomSpecMeta[] = [
  {
    id: 'pool_return_fountain',
    label: 'Retorno Piscina 1½"',
    subtitle: 'Difusor curvo con rosca macho retorno piscina y ranura continua frontal-superior',
    defaultMeasurements: {
      widthMm: 114,
      depthMm: 47.8,
      heightMm: 86,
      innerDiameterMm: 3.4,
      wallThicknessMm: 3.2,
      clearanceMm: 0.4,
      slotSpanDeg: 100,
      archSweepDeg: 180,
    },
  },
  {
    id: 'clamp_stop',
    label: 'Abrazadera / Tope',
    subtitle: 'Para caños, barrales o mangueras con base de apoyo',
    defaultMeasurements: {
      widthMm: 80,
      depthMm: 95,
      heightMm: 35,
      innerDiameterMm: 30,
      wallThicknessMm: 4.5,
      clearanceMm: 0.4,
    },
  },
  {
    id: 'l_bracket',
    label: 'Escuadra / Soporte L',
    subtitle: 'Soporte en ángulo de 90° con refuerzo lateral',
    defaultMeasurements: {
      widthMm: 60,
      depthMm: 55,
      heightMm: 65,
      innerDiameterMm: 0,
      wallThicknessMm: 5,
      clearanceMm: 0.2,
    },
  },
  {
    id: 'adapter_bushing',
    label: 'Adaptador / Buje',
    subtitle: 'Cilindro pasante con hueco exacto y tope inferior',
    defaultMeasurements: {
      widthMm: 46,
      depthMm: 46,
      heightMm: 38,
      innerDiameterMm: 32,
      wallThicknessMm: 4,
      clearanceMm: 0.3,
    },
  },
  {
    id: 'radial_hub',
    label: 'Carrete / Acople Radial',
    subtitle: 'Disco con agujero central, borde y 6 trabas/nervios',
    defaultMeasurements: {
      widthMm: 78,
      depthMm: 78,
      heightMm: 24,
      innerDiameterMm: 16,
      wallThicknessMm: 3.5,
      clearanceMm: 0.3,
    },
  },
  {
    id: 'custom_box',
    label: 'Caja / Bandeja',
    subtitle: 'Contenedor rectangular a medida con paredes sólidas',
    defaultMeasurements: {
      widthMm: 110,
      depthMm: 75,
      heightMm: 36,
      innerDiameterMm: 0,
      wallThicknessMm: 3,
      clearanceMm: 0.2,
    },
  },
  {
    id: 'image_plaque',
    label: 'Relieve desde Imagen',
    subtitle: 'Llavero, sello o placa extruida desde JPG/PNG',
    defaultMeasurements: {
      widthMm: 65,
      depthMm: 65,
      heightMm: 4.2,
      innerDiameterMm: 0,
      wallThicknessMm: 2.4,
      clearanceMm: 0.2,
    },
  },
  {
    id: 'free_assembly',
    label: 'Pieza Libre (Bloques)',
    subtitle: 'Arma o combina cajas, tubos y cilindros por medida',
    defaultMeasurements: {
      widthMm: 70,
      depthMm: 50,
      heightMm: 24,
      innerDiameterMm: 20,
      wallThicknessMm: 4,
      clearanceMm: 0.3,
    },
  },
];

function slicerForMaterial(
  material: FilamentMaterial,
  grams: number,
  tip: string
) {
  const nozzleTempC =
    material === 'PETG'
      ? 235
      : material === 'TPU 95A'
        ? 225
        : material === 'PLA+'
          ? 210
          : 200;
  const bedTempC =
    material === 'PETG' ? 75 : material === 'TPU 95A' ? 50 : 60;
  return {
    layerHeightMm: 0.2,
    nozzleTempC,
    bedTempC,
    infillPercent: 30,
    wallsCount: 4,
    needsSupports: false,
    needsBrim: material === 'PETG',
    estimatedGrams: Math.max(4, Math.round(grams)),
    estimatedMinutes: Math.max(12, Math.round(grams * 2.4)),
    printTip: tip,
  };
}

export function buildCustomSpecDesign(
  specType: CustomSpecType,
  m: CustomMeasurements,
  material: FilamentMaterial,
  description: string
): AiModelDesign {
  const w = Math.max(10, Math.min(210, Number(m.widthMm) || 60));
  const d = Math.max(10, Math.min(210, Number(m.depthMm) || 60));
  const h = Math.max(2, Math.min(220, Number(m.heightMm) || 25));
  const wall = Math.max(1.5, Math.min(20, Number(m.wallThicknessMm) || 3.5));
  const clearance = Math.max(0, Math.min(2, Number(m.clearanceMm) || 0.3));
  const rawInner = Math.max(0, Math.min(180, Number(m.innerDiameterMm) || 0));

  const customLabel = description.trim()
    ? description.trim().slice(0, 48)
    : undefined;

  if (specType === 'pool_return_fountain') {
    const archSpan = Math.max(75, Math.min(180, w));
    const totalH = Math.max(60, Math.min(145, h));
    const rawThreadDia = Math.max(28, Math.min(68, d));
    const effectiveThreadDia =
      Math.round(Math.max(26, rawThreadDia - clearance) * 10) / 10;
    const slotW = Math.max(
      1.8,
      Math.min(6.5, rawInner > 0 && rawInner <= 10 ? rawInner : 3.4)
    );
    const slotSpanDeg = Math.max(30, Math.min(155, Number(m.slotSpanDeg) || 100));
    const archSweepDeg = Math.max(80, Math.min(180, Number(m.archSweepDeg) || 180));
    const tubeOuterR = Math.max(
      11,
      Math.min(23, Math.round(archSpan * 0.145 * 10) / 10)
    );

    const parts: PrintablePart[] = [
      {
        name: `Difusor curvo rosca Ø${effectiveThreadDia} mm`,
        shape: 'pool_return_fountain',
        width: archSpan,
        height: totalH,
        depth: effectiveThreadDia,
        radiusTop: effectiveThreadDia / 2,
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
      },
    ];

    const grams = (archSpan * 0.36 + totalH * 0.25 + effectiveThreadDia * 0.3) * (wall / 3.2);
    const recipe = slicerForMaterial(
      material,
      grams,
      'Imprime con la rosca hacia abajo apoyada en la cama y activa Soportes Árbol (solo desde la placa) para sostener los dos extremos planos del arco. Rosca 1½" BSP/MIP estándar con holgura aplicada.'
    );
    recipe.needsSupports = true;
    recipe.needsBrim = true;

    return {
      title:
        customLabel ||
        `Retorno Cascada Piscina (Ø${effectiveThreadDia} mm)`,
      summary: `Arco de ${archSpan} mm × alto ${totalH} mm, rosca macho Ø${effectiveThreadDia} mm (nominal ${rawThreadDia} mm - ${clearance} mm holgura), pared ${wall} mm y ranura continua frontal-superior de ${slotW.toFixed(1)} mm (${slotSpanDeg}° del arco).`,
      parts,
      slicerRecipe: recipe,
      externalAiPrompt: `3D printable 1.5 inch pool return fountain nozzle ${archSpan}mm span ${totalH}mm height ${effectiveThreadDia}mm OD male thread`,
      searchKeywords: ['pool return fountain stl', 'retorno cascada piscina'],
    };
  }

  if (specType === 'clamp_stop') {
    const innerD = Math.max(8, rawInner || 30) + clearance;
    const innerR = innerD / 2;
    const outerR = innerR + wall;
    const collarH = Math.max(12, h);
    const flangeH = Math.max(3.5, Math.min(10, wall + 1));
    const flangeLen = Math.max(40, d);
    const flangeW = Math.max(outerR * 2 + 12, w);

    const parts: PrintablePart[] = [
      {
        name: 'Abrazadera C para caño',
        shape: 'c_clip',
        width: outerR * 2,
        height: collarH,
        depth: outerR * 2,
        radiusTop: outerR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 40,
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
        name: 'Placa tope de apoyo',
        shape: 'deck_plate',
        width: flangeW,
        height: flangeH,
        depth: flangeLen,
        radiusTop: outerR - 0.5,
        radiusBottom: innerR + 0.5,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 32,
        x: 0,
        y: flangeH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
    ];

    const grams = (flangeW * flangeLen * flangeH + collarH * outerR * wall * 5) / 850;
    return {
      title: customLabel || `Abrazadera Tope Ø${Math.round(rawInner || 30)} mm`,
      summary: `Abrazadera abierta Ø${innerD.toFixed(1)} mm (con +${clearance} mm de holgura) y base de apoyo de ${flangeW} × ${flangeLen} mm.`,
      parts,
      slicerRecipe: slicerForMaterial(
        material,
        grams,
        'Imprime con la placa plana apoyada directo sobre la cama para lograr máxima resistencia y 0 soportes.'
      ),
      externalAiPrompt: `3D printable clamp stopper for ${Math.round(rawInner || 30)}mm pipe with ${flangeW}x${flangeLen}mm flat flange, FDM`,
      searchKeywords: ['pipe clamp stl', 'pool pole holder', 'c clip bracket'],
    };
  }

  if (specType === 'l_bracket') {
    const baseThick = wall;
    const armH = Math.max(15, h);
    const armD = Math.max(20, d);
    const gussetSize = Math.min(armD - baseThick, armH - baseThick) * 0.6;
    const gussetOffset = w > 35 ? w * 0.32 : 0;

    const parts: PrintablePart[] = [
      {
        name: 'Base horizontal',
        shape: 'box',
        width: w,
        height: baseThick,
        depth: armD,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: 0,
        y: baseThick / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared vertical 90°',
        shape: 'box',
        width: w,
        height: armH,
        depth: baseThick,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: 0,
        y: armH / 2,
        z: -armD / 2 + baseThick / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
    ];

    if (gussetSize >= 10) {
      const ribH = gussetSize;
      parts.push({
        name: 'Nervio de refuerzo izquierdo',
        shape: 'box',
        width: Math.max(3, wall * 0.9),
        height: ribH,
        depth: ribH,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: -gussetOffset,
        y: baseThick + ribH / 2 - 1,
        z: -armD / 2 + baseThick + ribH / 2 - 1,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      });
      if (gussetOffset > 0) {
        parts.push({
          name: 'Nervio de refuerzo derecho',
          shape: 'box',
          width: Math.max(3, wall * 0.9),
          height: ribH,
          depth: ribH,
          radiusTop: 0,
          radiusBottom: 0,
          tubeRadius: 0,
          wallThickness: wall,
          sides: 4,
          x: gussetOffset,
          y: baseThick + ribH / 2 - 1,
          z: -armD / 2 + baseThick + ribH / 2 - 1,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          role: 'secondary',
        });
      }
    }

    const grams = (w * armD * baseThick + w * armH * baseThick) / 800;
    return {
      title: customLabel || `Escuadra L ${w}×${armD}×${armH} mm`,
      summary: `Soporte en L de ${w} mm de ancho, base de ${armD} mm, altura ${armH} mm y espesor ${wall} mm.`,
      parts,
      slicerRecipe: slicerForMaterial(
        material,
        grams,
        'Si necesita soportar mucho peso, orienta la escuadra de costado en OrcaSlicer para que las líneas de capa trabajen a tracción.'
      ),
      externalAiPrompt: `Heavy duty L bracket ${w}x${armD}x${armH}mm with ${wall}mm wall thickness, FDM 3D print`,
      searchKeywords: ['l bracket stl', 'shelf bracket', 'corner brace 3d print'],
    };
  }

  if (specType === 'adapter_bushing') {
    const outerD = Math.max(14, w);
    const innerD = Math.max(4, Math.min(outerD - 3, (rawInner || outerD * 0.6) + clearance));
    const outerR = outerD / 2;
    const innerR = innerD / 2;
    const flangeR = Math.min(100, outerR + Math.max(4, wall * 1.4));
    const flangeH = Math.max(2.5, Math.min(10, wall));

    const parts: PrintablePart[] = [
      {
        name: 'Cuerpo cilíndrico pasante',
        shape: 'tube',
        width: outerD,
        height: h,
        depth: outerD,
        radiusTop: outerR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 48,
        x: 0,
        y: h / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Tope / arandela inferior',
        shape: 'tube',
        width: flangeR * 2,
        height: flangeH,
        depth: flangeR * 2,
        radiusTop: flangeR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 48,
        x: 0,
        y: flangeH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
    ];

    const volMm3 = Math.PI * (outerR * outerR - innerR * innerR) * h;
    return {
      title:
        customLabel ||
        `Buje Adaptador Ø${outerD} / Ø${Math.round(rawInner || innerD)} mm`,
      summary: `Buje pasante de Ø${outerD} mm exterior, hueco interior Ø${innerD.toFixed(1)} mm y altura ${h} mm.`,
      parts,
      slicerRecipe: slicerForMaterial(
        material,
        Math.max(4, volMm3 / 850),
        'Activa "Compensación de agujero XY" (+0.1 mm) en OrcaSlicer si necesitas ajuste milimétrico con el eje o caño.'
      ),
      externalAiPrompt: `Cylindrical bushing reducer ${outerD}mm OD ${innerD.toFixed(1)}mm ID height ${h}mm with flange`,
      searchKeywords: ['pipe reducer stl', 'hose adapter', 'bushing spacer'],
    };
  }

  if (specType === 'radial_hub') {
    const outerD = Math.max(24, w);
    const outerR = outerD / 2;
    const innerD = Math.max(4, Math.min(outerD - 10, (rawInner || 16) + clearance));
    const innerR = innerD / 2;
    const baseThick = Math.max(2.5, Math.min(8, wall));
    const hubOuterR = Math.min(outerR - wall, innerR + Math.max(4, wall * 1.3));
    const rimInnerR = Math.max(hubOuterR + 2, outerR - wall);
    const ribLen = Math.max(4, rimInnerR - hubOuterR + 1.5);
    const ribMidR = (hubOuterR + rimInnerR) / 2;
    const ribH = Math.max(4, h - baseThick);

    const parts: PrintablePart[] = [
      {
        name: 'Disco base con eje central',
        shape: 'tube',
        width: outerD,
        height: baseThick,
        depth: outerD,
        radiusTop: outerR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 48,
        x: 0,
        y: baseThick / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Buje central',
        shape: 'tube',
        width: hubOuterR * 2,
        height: h,
        depth: hubOuterR * 2,
        radiusTop: hubOuterR,
        radiusBottom: innerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 36,
        x: 0,
        y: h / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Aro / pared exterior',
        shape: 'tube',
        width: outerD,
        height: h,
        depth: outerD,
        radiusTop: outerR,
        radiusBottom: rimInnerR,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 48,
        x: 0,
        y: h / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
    ];

    for (let i = 0; i < 6; i++) {
      const angleDeg = i * 60;
      const rad = (angleDeg * Math.PI) / 180;
      parts.push({
        name: `Nervio / traba ${i + 1}`,
        shape: 'box',
        width: ribLen,
        height: ribH,
        depth: Math.max(2.5, wall * 0.85),
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: Math.round(Math.cos(rad) * ribMidR * 10) / 10,
        y: baseThick + ribH / 2 - 0.5,
        z: Math.round(-Math.sin(rad) * ribMidR * 10) / 10,
        rotX: 0,
        rotY: angleDeg,
        rotZ: 0,
        role: 'secondary',
      });
    }

    const grams = (Math.PI * outerR * outerR * baseThick + 6 * ribLen * ribH * wall) / 700;
    return {
      title: customLabel || `Acople / Carrete Ø${outerD} mm (eje Ø${Math.round(rawInner || 16)} mm)`,
      summary: `Disco Ø${outerD} mm, eje pasante Ø${innerD.toFixed(1)} mm (con +${clearance} mm holgura), altura ${h} mm y 6 nervios radiales editables.`,
      parts,
      slicerRecipe: slicerForMaterial(
        material,
        grams,
        'Imprime en PETG con 4 paredes y 35% de relleno gyroid para soportar giro y vibración sin romperse.'
      ),
      externalAiPrompt: `3D printable trimmer spool hub ${outerD}mm OD ${innerD.toFixed(1)}mm center bore ${h}mm height with 6 radial ribs`,
      searchKeywords: ['trimmer spool stl', 'hub adapter 3d print', 'radial rib coupling'],
    };
  }

  if (specType === 'custom_box') {
    const innerW = Math.max(12, w - wall * 2);
    const innerD = Math.max(12, d - wall * 2);
    const wallH = Math.max(4, h - wall);
    const parts: PrintablePart[] = [
      {
        name: 'Base de la caja',
        shape: 'box',
        width: w,
        height: wall,
        depth: d,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: 0,
        y: wall / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared frontal',
        shape: 'box',
        width: w,
        height: wallH,
        depth: wall,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: 0,
        y: wall + wallH / 2,
        z: d / 2 - wall / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared trasera',
        shape: 'box',
        width: w,
        height: wallH,
        depth: wall,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: 0,
        y: wall + wallH / 2,
        z: -d / 2 + wall / 2,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'primary',
      },
      {
        name: 'Pared izquierda',
        shape: 'box',
        width: wall,
        height: wallH,
        depth: innerD,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: -w / 2 + wall / 2,
        y: wall + wallH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
      {
        name: 'Pared derecha',
        shape: 'box',
        width: wall,
        height: wallH,
        depth: innerD,
        radiusTop: 0,
        radiusBottom: 0,
        tubeRadius: 0,
        wallThickness: wall,
        sides: 4,
        x: w / 2 - wall / 2,
        y: wall + wallH / 2,
        z: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        role: 'secondary',
      },
    ];

    const grams = (w * d * wall + (w * 2 + innerD * 2) * wall * wallH) / 850;
    return {
      title: customLabel || `Caja a Medida ${w}×${d}×${h} mm`,
      summary: `Espacio útil interior aproximado de ${innerW.toFixed(0)} × ${innerD.toFixed(0)} mm con paredes de ${wall} mm.`,
      parts,
      slicerRecipe: slicerForMaterial(
        material,
        grams,
        'Usa 3 paredes y 15% de relleno gyroid para imprimir rápido y sin deformaciones en las esquinas.'
      ),
      externalAiPrompt: `Custom rectangular organizer box ${w}x${d}x${h}mm with ${wall}mm walls`,
      searchKeywords: ['custom box stl', 'organizer tray', 'gridfinity box'],
    };
  }

  // Free assembly / fallback block + optional center bore
  const parts: PrintablePart[] = [
    rawInner > 2
      ? {
          name: 'Cuerpo con hueco central',
          shape: 'tube',
          width: w,
          height: h,
          depth: d,
          radiusTop: Math.max(rawInner / 2 + wall, Math.min(w, d) / 2),
          radiusBottom: (rawInner + clearance) / 2,
          tubeRadius: 0,
          wallThickness: wall,
          sides: 40,
          x: 0,
          y: h / 2,
          z: 0,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          role: 'primary',
        }
      : {
          name: 'Bloque principal',
          shape: 'box',
          width: w,
          height: h,
          depth: d,
          radiusTop: 0,
          radiusBottom: 0,
          tubeRadius: 0,
          wallThickness: wall,
          sides: 4,
          x: 0,
          y: h / 2,
          z: 0,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          role: 'primary',
        },
  ];

  const grams = (w * d * h) / 1400;
  return {
    title: customLabel || `Pieza a Medida ${w}×${d}×${h} mm`,
    summary: `Pieza base de ${w} × ${d} × ${h} mm${rawInner > 0 ? ` con hueco Ø${rawInner} mm` : ''}. Puedes editar o agregar más bloques debajo de la cama 3D.`,
    parts,
    slicerRecipe: slicerForMaterial(
      material,
      grams,
      'Ajusta cada sub-pieza abajo en milímetros exactos y descarga el .STL combinado para OrcaSlicer.'
    ),
    externalAiPrompt: `Custom 3D printable part ${w}x${d}x${h}mm for Ender 3 Pro`,
    searchKeywords: ['custom bracket stl', 'mechanical part 3d print'],
  };
}

export function createNewSubPart(
  shape: PartShape,
  index: number
): PrintablePart {
  const baseName =
    shape === 'box'
      ? 'Cuadrado / Bloque'
      : shape === 'cylinder'
        ? 'Círculo / Cilindro'
        : shape === 'tube'
          ? 'Tubo con hueco'
          : shape === 'c_clip'
            ? 'Abrazadera C'
            : shape === 'cone'
              ? 'Cono'
              : shape === 'torus'
                ? 'Aro / Anillo'
                : shape === 'polygon'
                  ? 'Forma con Nodos'
                  : 'Prisma';

  const isTorus = shape === 'torus';
  const isPolygon = shape === 'polygon';
  const defaultH = isTorus ? 8 : shape === 'cylinder' ? 12 : 20;
  const defaultR = 18;

  const defaultNodes: ContourNode[] | undefined = isPolygon
    ? Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return {
          x: Math.round(Math.cos(a) * 22 * 10) / 10,
          z: Math.round(Math.sin(a) * 22 * 10) / 10,
        };
      })
    : undefined;

  return {
    name: `${baseName} ${index + 1}`,
    shape,
    width: isTorus ? (defaultR + 4) * 2 : isPolygon ? 44 : 30,
    height: defaultH,
    depth: isTorus ? (defaultR + 4) * 2 : isPolygon ? 38 : 30,
    radiusTop: defaultR,
    radiusBottom: shape === 'tube' || shape === 'c_clip' ? 12 : defaultR,
    tubeRadius: 4,
    wallThickness: 4,
    sides: shape === 'prism' ? 6 : 36,
    arcDeg: 270,
    nodes: defaultNodes,
    operation: 'add',
    x: 0,
    y: isTorus ? 4 : defaultH / 2,
    z: 0,
    rotX: isTorus ? 90 : 0,
    rotY: 0,
    rotZ: 0,
    role: index % 2 === 0 ? 'primary' : 'secondary',
  };
}

export function scaleDesignParts(
  parts: PrintablePart[],
  prevBounds: { x: number; y: number; z: number },
  nextDims: { widthMm: number; depthMm: number; heightMm: number }
): PrintablePart[] {
  const bx = Math.max(1, prevBounds.x || 1);
  const bz = Math.max(1, prevBounds.y || 1);
  const by = Math.max(1, prevBounds.z || 1);
  const sx = nextDims.widthMm / bx;
  const sz = nextDims.depthMm / bz;
  const sy = nextDims.heightMm / by;
  const rScale = (sx + sz) / 2;

  return parts.map((p) => ({
    ...p,
    width: Math.max(1, Math.round(p.width * sx * 10) / 10),
    depth: Math.max(1, Math.round(p.depth * sz * 10) / 10),
    height: Math.max(0.5, Math.round(p.height * sy * 10) / 10),
    radiusTop: p.radiusTop
      ? Math.max(1, Math.round(p.radiusTop * rScale * 10) / 10)
      : 0,
    radiusBottom: p.radiusBottom
      ? Math.max(0.5, Math.round(p.radiusBottom * rScale * 10) / 10)
      : 0,
    nodes: p.nodes
      ? p.nodes.map((n) => ({
          x: Math.round(n.x * sx * 10) / 10,
          z: Math.round(n.z * sz * 10) / 10,
          ...(n.cx !== undefined && n.cz !== undefined
            ? {
                cx: Math.round(n.cx * sx * 10) / 10,
                cz: Math.round(n.cz * sz * 10) / 10,
              }
            : {}),
        }))
      : undefined,
    x: Math.round(p.x * sx * 10) / 10,
    y: Math.round(p.y * sy * 10) / 10,
    z: Math.round(p.z * sz * 10) / 10,
  }));
}

export function splitPartVertically(
  part: PrintablePart,
  splitRatio = 0.5
): [PrintablePart, PrintablePart] {
  const safeH = Math.max(2, Number(part.height) || 10);
  const ratio = Math.max(0.15, Math.min(0.85, splitRatio));
  const hBottom = Math.max(1, Math.round(safeH * ratio * 10) / 10);
  const hTop = Math.max(1, Math.round((safeH - hBottom) * 10) / 10);

  const bottomEdge = (Number(part.y) || safeH / 2) - safeH / 2;
  const yBottom = Math.round((bottomEdge + hBottom / 2) * 10) / 10;
  const yTop = Math.round((bottomEdge + hBottom + hTop / 2) * 10) / 10;

  const cleanName = part.name.replace(/\s*\((Inf\.|Sup\.)\)\s*$/i, '').trim();

  let lowerPart: PrintablePart = {
    ...part,
    name: `${cleanName} (Inf.)`,
    height: hBottom,
    y: yBottom,
  };

  let upperShape: PartShape = part.shape;
  if (part.shape === 'hollow_cylinder') {
    upperShape = 'tube';
  }

  let upperPart: PrintablePart = {
    ...part,
    name: `${cleanName} (Sup.)`,
    shape: upperShape,
    height: hTop,
    y: yTop,
    role: part.role === 'primary' ? 'secondary' : 'primary',
  };

  if (part.shape === 'cone') {
    const rBot = Number(part.radiusBottom) || part.width / 2;
    const rSplit = Math.max(1.5, Math.round(rBot * (1 - ratio) * 10) / 10);
    lowerPart = {
      ...lowerPart,
      shape: 'cylinder',
      radiusTop: rSplit,
      radiusBottom: rBot,
    };
    upperPart = {
      ...upperPart,
      radiusBottom: rSplit,
      radiusTop: Math.max(1, Math.round(rSplit * 0.4 * 10) / 10),
    };
  } else if (part.shape === 'hollow_cylinder') {
    const rOuter = Number(part.radiusTop) || part.width / 2;
    const rInner = Math.max(2, rOuter - (Number(part.wallThickness) || 3.5));
    upperPart = {
      ...upperPart,
      radiusTop: rOuter,
      radiusBottom: rInner,
    };
  }

  return [lowerPart, upperPart];
}

export function separatePartToBed(
  parts: PrintablePart[],
  index: number
): PrintablePart[] {
  const target = parts[index];
  if (!target) return parts;

  let maxRightX = 20;
  parts.forEach((p, idx) => {
    if (idx === index) return;
    const halfSpan =
      Math.max(Number(p.width) || 0, (Number(p.radiusTop) || 0) * 2) / 2;
    maxRightX = Math.max(maxRightX, (Number(p.x) || 0) + halfSpan);
  });

  const targetHalf =
    Math.max(Number(target.width) || 0, (Number(target.radiusTop) || 0) * 2) /
    2;
  const nextX = Math.min(95, Math.round((maxRightX + targetHalf + 10) * 10) / 10);
  const groundedY = Math.round((Math.max(1, Number(target.height) || 10) / 2) * 10) / 10;

  return parts.map((p, idx) =>
    idx === index
      ? {
          ...p,
          x: nextX,
          y: groundedY,
          z: 0,
        }
      : p
  );
}

export function duplicateSubPart(part: PrintablePart): PrintablePart {
  const halfW =
    Math.max(Number(part.width) || 20, (Number(part.radiusTop) || 10) * 2) / 2;
  return {
    ...part,
    name: `${part.name} (Copia)`,
    x: Math.min(85, Math.round(((Number(part.x) || 0) + halfW + 14) * 10) / 10),
    y: Math.round((Math.max(1, Number(part.height) || 10) / 2) * 10) / 10,
  };
}

export function splitPartsVertically(
  parts: PrintablePart[],
  indices: number[],
  splitRatio = 0.5
): { nextParts: PrintablePart[]; nextSelectedIndices: number[] } {
  const indexSet = new Set(
    indices.filter((i) => i >= 0 && i < parts.length)
  );
  if (indexSet.size === 0) {
    return { nextParts: parts, nextSelectedIndices: [] };
  }

  const nextParts: PrintablePart[] = [];
  const nextSelectedIndices: number[] = [];

  parts.forEach((part, idx) => {
    if (indexSet.has(idx)) {
      const [lower, upper] = splitPartVertically(part, splitRatio);
      nextParts.push(lower);
      nextSelectedIndices.push(nextParts.length);
      nextParts.push(upper);
    } else {
      nextParts.push(part);
    }
  });

  return { nextParts, nextSelectedIndices };
}

export function separatePartsToBed(
  parts: PrintablePart[],
  indices: number[]
): PrintablePart[] {
  const indexSet = new Set(
    indices.filter((i) => i >= 0 && i < parts.length)
  );
  if (indexSet.size === 0) return parts;

  let maxRightX = 20;
  parts.forEach((p, idx) => {
    if (indexSet.has(idx)) return;
    const halfSpan =
      Math.max(Number(p.width) || 0, (Number(p.radiusTop) || 0) * 2) / 2;
    maxRightX = Math.max(maxRightX, (Number(p.x) || 0) + halfSpan);
  });

  let cursorX = maxRightX;
  const result = parts.map((p) => ({ ...p }));

  for (const idx of Array.from(indexSet).sort((a, b) => a - b)) {
    const target = result[idx];
    if (!target) continue;
    const targetHalf =
      Math.max(Number(target.width) || 0, (Number(target.radiusTop) || 0) * 2) /
      2;
    const nextX = Math.min(95, Math.round((cursorX + targetHalf + 10) * 10) / 10);
    const groundedY =
      Math.round((Math.max(1, Number(target.height) || 10) / 2) * 10) / 10;
    result[idx] = {
      ...target,
      x: nextX,
      y: groundedY,
      z: 0,
    };
    cursorX = nextX + targetHalf;
  }

  return result;
}

export function centerPartsConcentric(
  parts: PrintablePart[],
  indices: number[]
): PrintablePart[] {
  const valid = indices.filter((i) => i >= 0 && i < parts.length);
  if (valid.length === 0) return parts;
  const indexSet = new Set(valid);

  let sumX = 0;
  let sumZ = 0;
  for (const idx of valid) {
    sumX += Number(parts[idx].x) || 0;
    sumZ += Number(parts[idx].z) || 0;
  }
  const avgX = Math.round((sumX / valid.length) * 10) / 10;
  const avgZ = Math.round((sumZ / valid.length) * 10) / 10;

  return parts.map((p, idx) =>
    indexSet.has(idx) ? { ...p, x: avgX, z: avgZ } : p
  );
}

export function centerPartsOnBed(
  parts: PrintablePart[],
  indices: number[]
): PrintablePart[] {
  const valid = indices.filter((i) => i >= 0 && i < parts.length);
  if (valid.length === 0) return parts;
  const indexSet = new Set(valid);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const idx of valid) {
    const p = parts[idx];
    const cx = Number(p.x) || 0;
    const cz = Number(p.z) || 0;
    const halfX = Math.max(Number(p.width) || 10, (Number(p.radiusTop) || 0) * 2) / 2;
    const halfZ = Math.max(Number(p.depth) || 10, (Number(p.radiusTop) || 0) * 2) / 2;
    minX = Math.min(minX, cx - halfX);
    maxX = Math.max(maxX, cx + halfX);
    minZ = Math.min(minZ, cz - halfZ);
    maxZ = Math.max(maxZ, cz + halfZ);
  }

  const groupCenterX = (minX + maxX) / 2;
  const groupCenterZ = (minZ + maxZ) / 2;

  return parts.map((p, idx) =>
    indexSet.has(idx)
      ? {
          ...p,
          x: Math.round(((Number(p.x) || 0) - groupCenterX) * 10) / 10,
          z: Math.round(((Number(p.z) || 0) - groupCenterZ) * 10) / 10,
        }
      : p
  );
}

export function recomputePolygonBounds(nodes: ContourNode[]): {
  width: number;
  depth: number;
} {
  if (nodes.length === 0) return { width: 20, depth: 20 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minZ = Math.min(minZ, n.z);
    maxZ = Math.max(maxZ, n.z);
    if (n.cx !== undefined && n.cz !== undefined) {
      const next = nodes[(i + 1) % nodes.length];
      for (const t of [0.25, 0.5, 0.75]) {
        const mt = 1 - t;
        const px = mt * mt * n.x + 2 * mt * t * n.cx + t * t * next.x;
        const pz = mt * mt * n.z + 2 * mt * t * n.cz + t * t * next.z;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minZ = Math.min(minZ, pz);
        maxZ = Math.max(maxZ, pz);
      }
    }
  }
  return {
    width: Math.max(2, Math.round((maxX - minX) * 10) / 10),
    depth: Math.max(2, Math.round((maxZ - minZ) * 10) / 10),
  };
}

export function createCurvedSideNodes(
  width = 60,
  depth = 30
): ContourNode[] {
  const hw = Math.round((Math.max(10, width) / 2) * 10) / 10;
  const hd = Math.round((Math.max(8, depth) / 2) * 10) / 10;
  return [
    { x: -hw, z: -hd },
    { x: 0, z: -hd, cx: hw, cz: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
}

export function convertPartToPolygonNodes(part: PrintablePart): PrintablePart {
  if (part.shape === 'polygon' && part.nodes && part.nodes.length >= 3) {
    return part;
  }

  let nodes: ContourNode[];
  if (
    part.shape === 'cylinder' ||
    part.shape === 'prism' ||
    part.shape === 'cone'
  ) {
    const count =
      part.shape === 'prism'
        ? Math.max(5, Math.min(12, Math.round(part.sides || 6)))
        : 12;
    const r = Math.max(3, Number(part.radiusTop) || Number(part.width) / 2 || 18);
    nodes = Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2;
      return {
        x: Math.round(Math.cos(a) * r * 10) / 10,
        z: Math.round(Math.sin(a) * r * 10) / 10,
      };
    });
  } else {
    const hw = Math.max(2, (Number(part.width) || 30) / 2);
    const hd = Math.max(2, (Number(part.depth) || 30) / 2);
    nodes = [
      { x: Math.round(-hw * 10) / 10, z: Math.round(-hd * 10) / 10 },
      { x: Math.round(hw * 10) / 10, z: Math.round(-hd * 10) / 10 },
      { x: Math.round(hw * 10) / 10, z: Math.round(hd * 10) / 10 },
      { x: Math.round(-hw * 10) / 10, z: Math.round(hd * 10) / 10 },
    ];
  }

  const bounds = recomputePolygonBounds(nodes);
  return {
    ...part,
    shape: 'polygon',
    nodes,
    width: bounds.width,
    depth: bounds.depth,
  };
}





