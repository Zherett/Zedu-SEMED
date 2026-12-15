// ============================================================================
// Motor OMR Client-Side em JavaScript Puro + Canvas 2D (100% Offline)
// Versão 3.0 — Suporte ao Cartão Padrão SEMED (SEMED_2X20_4A em paisagem) +
// Layouts Modulares A4 (T20/T30/T60), análise em tempo real (AR Overlay sem
// warp completo), captura final HD, fallback de folha inteira e limpeza de RAM.
// ============================================================================

import { buildTemplateGeometry } from './templates.js';

function resolveGeometryFromConfig(config = {}) {
  return buildTemplateGeometry(
    config.totalQuestoes,
    config.alternativasQtd,
    {
      layoutCartaoId: config.layoutCartaoId || '',
      areas: config.areas || []
    }
  );
}

function projectPoint(H, x, y) {
  const denom = H[2][0] * x + H[2][1] * y + H[2][2];
  if (Math.abs(denom) < 1e-8) return { x: -1, y: -1 };
  return {
    x: (H[0][0] * x + H[0][1] * y + H[0][2]) / denom,
    y: (H[1][0] * x + H[1][1] * y + H[1][2]) / denom
  };
}

/**
 * Amostragem direta no grayscale da câmera usando homografia (sem warp de imagem inteira).
 * Extremamente rápida para o loop em tempo real (~15–30 ms por frame em celulares intermediários).
 */
function sampleBubbleDarknessProjected(gray, w, h, H, canonX, canonY, canonR) {
  let sum = 0;
  let count = 0;
  // Anel central + 2 anéis concêntricos dentro de ~65% do raio da bolha
  const offsets = [
    [0, 0],
    [-0.35, 0], [0.35, 0], [0, -0.35], [0, 0.35],
    [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25],
    [-0.65, 0], [0.65, 0], [0, -0.65], [0, 0.65],
    [-0.46, -0.46], [0.46, -0.46], [-0.46, 0.46], [0.46, 0.46],
    [-0.60, -0.26], [0.60, -0.26], [-0.60, 0.26], [0.60, 0.26],
    [-0.26, -0.60], [0.26, -0.60], [-0.26, 0.60], [0.26, 0.60]
  ];
  for (let i = 0; i < offsets.length; i++) {
    const pt = projectPoint(H, canonX + offsets[i][0] * canonR, canonY + offsets[i][1] * canonR);
    const sx = Math.round(pt.x);
    const sy = Math.round(pt.y);
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
      sum += 255 - gray[sy * w + sx];
      count++;
    }
  }
  return count > 0 ? (sum / (count * 255)) : 0;
}

/**
 * Cria/reutiliza buffers temporários para o loop em tempo real (evita pressão de RAM).
 */
export function createOmrLiveScratch() {
  return {
    canvas: document.createElement('canvas'),
    ctx: null
  };
}

export function disposeOmrLiveScratch(scratch) {
  if (!scratch) return;
  if (scratch.canvas) {
    scratch.canvas.width = 0;
    scratch.canvas.height = 0;
  }
  scratch.ctx = null;
}

/**
 * Analisa um frame de vídeo em tempo real (baixa latência) e devolve:
 * - detecção dos 4 cantos (em coordenadas originais do vídeo)
 * - leitura instantânea das questões ativas
 * - pontos projetados para o AR Overlay no canvas sobre o vídeo
 */
export function analyzeOmrFrame(sourceEl, config = {}, scratch = null) {
  const geom = resolveGeometryFromConfig(config);
  const srcW = sourceEl.videoWidth || sourceEl.naturalWidth || sourceEl.width;
  const srcH = sourceEl.videoHeight || sourceEl.naturalHeight || sourceEl.height;
  if (!srcW || !srcH) {
    return { detected: false, reason: 'Câmera inicializando...' };
  }

  const maxSide = 640;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const workCanvas = scratch?.canvas || document.createElement('canvas');
  if (workCanvas.width !== w || workCanvas.height !== h) {
    workCanvas.width = w;
    workCanvas.height = h;
  }
  const wctx = (scratch && scratch.ctx) || workCanvas.getContext('2d', { willReadFrequently: true });
  if (scratch) scratch.ctx = wctx;
  wctx.drawImage(sourceEl, 0, 0, w, h);

  const imgData = wctx.getImageData(0, 0, w, h);
  const gray = toGrayscale(imgData.data, w, h);

  const corners = detectFourFiducialsWithFallback(gray, w, h, geom, false);
  if (!corners) {
    return {
      detected: false,
      srcW,
      srcH,
      reason: 'Alinhe os 4 marcadores pretos nos cantos da moldura'
    };
  }

  const oriented = orientCornersByTopLeftTarget(gray, w, h, corners);
  const canonW = geom.canonW;
  const canonH = geom.canonH;
  const dstPts = [
    { x: 0, y: 0 },
    { x: canonW - 1, y: 0 },
    { x: canonW - 1, y: canonH - 1 },
    { x: 0, y: canonH - 1 }
  ];
  const srcPts = [oriented.tl, oriented.tr, oriented.br, oriented.bl];
  const H = computeHomography(dstPts, srcPts);
  if (!H) {
    return {
      detected: false,
      srcW,
      srcH,
      reason: 'Evite inclinação extrema da câmera'
    };
  }

  const canonR = Math.max(6, geom.bubbleRadiusX * canonW * 0.68);
  const invScale = 1 / scale;
  const rawSamples = [];
  const overlayBubbles = [];

  for (const q of geom.questions) {
    const rowScores = q.bubbles.map((b) => {
      const cx = b.nx * canonW;
      const cy = b.ny * canonH;
      const darkness = sampleBubbleDarknessProjected(gray, w, h, H, cx, cy, canonR);
      const proj = projectPoint(H, cx, cy);
      const projEdge = projectPoint(H, cx + canonR * 1.35, cy);
      const rSrc = Math.max(4, Math.hypot(projEdge.x - proj.x, projEdge.y - proj.y) * invScale);
      return {
        letter: b.letter,
        cx,
        cy,
        darkness,
        srcX: proj.x * invScale,
        srcY: proj.y * invScale,
        srcR: rSrc
      };
    });
    rawSamples.push({
      numero: q.numero,
      displayLabel: q.displayLabel || `Q${String(q.numero).padStart(2, '0')}`,
      bubbles: rowScores
    });
  }

  const classified = classifyBubbleRows(rawSamples);

  for (let i = 0; i < rawSamples.length; i++) {
    const row = rawSamples[i];
    const resp = classified.respostas[i];
    const marked = classified.markedByRow[i];
    for (const b of row.bubbles) {
      const isChosen = marked.some((m) => m.letter === b.letter);
      if (isChosen) {
        overlayBubbles.push({
          x: b.srcX,
          y: b.srcY,
          r: b.srcR,
          letter: b.letter,
          status: resp.doubleMarked ? 'double' : (resp.ambiguous ? 'ambiguous' : 'marked')
        });
      } else if (resp.ambiguous && b.darkness >= classified.rowThresholds[i] - 0.055) {
        overlayBubbles.push({
          x: b.srcX,
          y: b.srcY,
          r: b.srcR,
          letter: b.letter,
          status: 'ambiguous'
        });
      }
    }
  }

  return {
    detected: true,
    templateId: geom.templateId,
    srcW,
    srcH,
    rotationDeg: oriented.rotationDeg,
    corners: {
      tl: { x: oriented.tl.x * invScale, y: oriented.tl.y * invScale },
      tr: { x: oriented.tr.x * invScale, y: oriented.tr.y * invScale },
      br: { x: oriented.br.x * invScale, y: oriented.br.y * invScale },
      bl: { x: oriented.bl.x * invScale, y: oriented.bl.y * invScale }
    },
    respostas: classified.respostas,
    uncertainCount: classified.uncertainCount,
    ambiguousCount: classified.ambiguousCount,
    doubleMarkedCount: classified.doubleMarkedCount,
    blankCount: classified.blankCount,
    confidentCount: classified.respostas.length - classified.ambiguousCount,
    overlayBubbles
  };
}

/**
 * Processamento final em alta resolução (usado na auto-captura, captura parcial HD e modo Foto).
 * Gera a prévia retificada temporária em RAM e libera os buffers intermediários imediatamente.
 */
export function processOmrSource(sourceEl, config = {}) {
  const geom = resolveGeometryFromConfig(config);
  const allowLowerHalfFallback = config.allowLowerHalfFallback !== false;

  const srcW = sourceEl.videoWidth || sourceEl.naturalWidth || sourceEl.width;
  const srcH = sourceEl.videoHeight || sourceEl.naturalHeight || sourceEl.height;
  if (!srcW || !srcH) {
    throw new Error('Imagem inválida ou câmera ainda não pronta.');
  }

  const maxSide = 1400;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(sourceEl, 0, 0, w, h);

  const imgData = wctx.getImageData(0, 0, w, h);
  const gray = toGrayscale(imgData.data, w, h);

  const corners = detectFourFiducialsWithFallback(gray, w, h, geom, allowLowerHalfFallback);
  if (!corners) {
    workCanvas.width = 0;
    workCanvas.height = 0;
    throw new Error(
      geom.isSemed
        ? 'Não foi possível localizar os 4 marcadores pretos da Folha de Respostas. Aproxime a câmera da área das questões com boa iluminação.'
        : 'Não foi possível localizar os 4 marcadores pretos nos cantos. Aproxime o cartão-resposta A4 dentro da moldura com boa iluminação.'
    );
  }

  const oriented = orientCornersByTopLeftTarget(gray, w, h, corners);
  const canonW = geom.canonW;
  const canonH = geom.canonH;

  const dstPts = [
    { x: 0, y: 0 },
    { x: canonW - 1, y: 0 },
    { x: canonW - 1, y: canonH - 1 },
    { x: 0, y: canonH - 1 }
  ];
  const srcPts = [oriented.tl, oriented.tr, oriented.br, oriented.bl];
  const H = computeHomography(dstPts, srcPts);
  if (!H) {
    workCanvas.width = 0;
    workCanvas.height = 0;
    throw new Error('Falha na correção de perspectiva. Evite inclinação extrema da câmera.');
  }

  const rectCanvas = warpImage(imgData, w, h, H, canonW, canonH);
  workCanvas.width = 0;
  workCanvas.height = 0;

  const rctx = rectCanvas.getContext('2d', { willReadFrequently: true });
  const rectData = rctx.getImageData(0, 0, canonW, canonH);
  const rectGray = toGrayscale(rectData.data, canonW, canonH);

  const radiusPx = Math.max(6, Math.round(geom.bubbleRadiusX * canonW * 0.66));
  const rawSamples = [];

  for (const q of geom.questions) {
    const rowScores = q.bubbles.map((b) => {
      const cx = Math.round(b.nx * canonW);
      const cy = Math.round(b.ny * canonH);
      const darkness = sampleBubbleDarkness(rectGray, canonW, canonH, cx, cy, radiusPx);
      return { letter: b.letter, cx, cy, darkness };
    });
    rawSamples.push({
      numero: q.numero,
      displayLabel: q.displayLabel || `Q${String(q.numero).padStart(2, '0')}`,
      bubbles: rowScores
    });
  }

  const {
    respostas,
    uncertainCount,
    ambiguousCount,
    doubleMarkedCount,
    blankCount,
    markedByRow,
    globalThreshold
  } = classifyBubbleRows(rawSamples);

  // Verifica se o aluno marcou alguma bolinha nas questões excedentes (ex.: 16..20 no 2º ano)
  const extraMarkedSlots = [];
  if (Array.isArray(geom.inactiveSlots) && geom.inactiveSlots.length > 0) {
    const extraThreshold = Math.max(globalThreshold + 0.04, 0.30);
    for (const slot of geom.inactiveSlots) {
      let hasMark = false;
      for (const b of slot.bubbles) {
        const cx = Math.round(b.nx * canonW);
        const cy = Math.round(b.ny * canonH);
        const d = sampleBubbleDarkness(rectGray, canonW, canonH, cx, cy, radiusPx);
        if (d >= extraThreshold) {
          hasMark = true;
          break;
        }
      }
      if (hasMark) {
        extraMarkedSlots.push(slot.displayLabel);
      }
    }
  }

  // Desenha marcações de conferência sobre a folha retificada
  rctx.lineWidth = geom.isSemed ? 4.5 : 4;
  for (let i = 0; i < rawSamples.length; i++) {
    const row = rawSamples[i];
    const marked = markedByRow[i];
    const resp = respostas[i];
    for (const b of row.bubbles) {
      const isChosen = marked.some((m) => m.letter === b.letter);
      if (isChosen) {
        rctx.strokeStyle = resp.doubleMarked ? '#EF4444' : (resp.ambiguous ? '#F59E0B' : '#22C55E');
        rctx.beginPath();
        rctx.arc(b.cx, b.cy, radiusPx + 5, 0, Math.PI * 2);
        rctx.stroke();
      }
    }
  }

  // Atenua visualmente slots inativos (ex.: 16..20) na prévia de conferência
  if (Array.isArray(geom.inactiveSlots) && geom.inactiveSlots.length > 0) {
    rctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
    for (const slot of geom.inactiveSlots) {
      const first = slot.bubbles[0];
      const last = slot.bubbles[slot.bubbles.length - 1];
      if (!first || !last) continue;
      const x0 = Math.round(first.nx * canonW - radiusPx * 1.5);
      const x1 = Math.round(last.nx * canonW + radiusPx * 1.5);
      const y0 = Math.round(first.ny * canonH - radiusPx * 1.35);
      const hBar = Math.round(radiusPx * 2.7);
      rctx.fillRect(x0, y0, x1 - x0, hBar);
    }
  }

  const previewW = geom.isSemed ? 560 : 400;
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = previewW;
  previewCanvas.height = Math.round(previewW * (canonH / canonW));
  previewCanvas.getContext('2d').drawImage(rectCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
  const previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.82);

  // Libera memória imediatamente
  rectCanvas.width = 0;
  rectCanvas.height = 0;
  previewCanvas.width = 0;
  previewCanvas.height = 0;

  return {
    templateId: geom.templateId,
    rotationDeg: oriented.rotationDeg,
    rotated180: oriented.rotationDeg === 180,
    uncertainCount,
    ambiguousCount,
    doubleMarkedCount,
    blankCount,
    extraMarkedSlots,
    respostas,
    previewDataUrl
  };
}

/**
 * Classifica cada questão usando limiar relativo híbrido (global + linha).
 * Separa `ambiguous` (sombra/traço fraco próximo ao limiar — bloqueia auto-captura)
 * de `doubleMarked` (2+ bolhas claramente marcadas = ANULADA) e `blank` (BRANCO claro).
 */
export function classifyBubbleRows(rawSamples) {
  const allScores = [];
  for (const row of rawSamples) {
    for (const b of row.bubbles) allScores.push(b.darkness);
  }

  const sortedGlobal = [...allScores].sort((a, b) => a - b);
  const rawGlobalEmpty = sortedGlobal[Math.floor(sortedGlobal.length * 0.40)] ?? 0.10;
  const globalEmptyBaseline = Math.min(rawGlobalEmpty, 0.28);
  const globalUpper = sortedGlobal[Math.floor(sortedGlobal.length * 0.92)] ?? 0.45;
  const dynamicRange = Math.max(globalUpper - globalEmptyBaseline, 0.18);

  const MIN_ABS_DARKNESS = Math.max(globalEmptyBaseline + 0.14, 0.24);
  const REL_THRESHOLD = Math.max(MIN_ABS_DARKNESS, globalEmptyBaseline + dynamicRange * 0.44);
  const AMBIGUOUS_BAND = 0.055;

  const respostas = [];
  const markedByRow = [];
  const rowThresholds = [];
  let uncertainCount = 0;
  let ambiguousCount = 0;
  let doubleMarkedCount = 0;
  let blankCount = 0;

  for (const row of rawSamples) {
    const sortedRow = [...row.bubbles].sort((a, b) => a.darkness - b.darkness);
    const minRowDarkness = sortedRow.length > 0 ? sortedRow[0].darkness : globalEmptyBaseline;
    const rowBaseline = Math.min(minRowDarkness, globalEmptyBaseline + 0.16, 0.36);
    const rowThreshold = Math.max(REL_THRESHOLD, rowBaseline + 0.145);
    rowThresholds.push(rowThreshold);

    const marked = [];
    let ambiguous = false;

    for (const b of row.bubbles) {
      const delta = b.darkness - rowThreshold;
      if (delta >= 0) {
        marked.push(b);
        if (delta < AMBIGUOUS_BAND) ambiguous = true;
      } else if (delta > -AMBIGUOUS_BAND) {
        ambiguous = true;
      }
    }

    let finalChoice = 'BRANCO';
    let doubleMarked = false;
    if (marked.length === 1) {
      finalChoice = marked[0].letter;
    } else if (marked.length >= 2) {
      finalChoice = 'ANULADA';
      doubleMarked = true;
      doubleMarkedCount++;
    } else {
      blankCount++;
    }

    const lowConfidence = ambiguous || doubleMarked;
    if (ambiguous) ambiguousCount++;
    if (lowConfidence) uncertainCount++;

    markedByRow.push(marked);
    respostas.push({
      numero: row.numero,
      displayLabel: row.displayLabel || `Q${String(row.numero).padStart(2, '0')}`,
      marcada: finalChoice,
      ambiguous,
      doubleMarked,
      lowConfidence,
      scores: row.bubbles.map((b) => ({ letter: b.letter, darkness: Math.round(b.darkness * 100) }))
    });
  }

  return {
    respostas,
    uncertainCount,
    ambiguousCount,
    doubleMarkedCount,
    blankCount,
    markedByRow,
    rowThresholds,
    globalThreshold: REL_THRESHOLD
  };
}

export function toGrayscale(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return out;
}

function detectFourFiducialsWithFallback(gray, w, h, geom, allowLowerHalfFallback) {
  const opts = {
    expectedAspect: geom?.fiducialAspect || (182 / 262),
    minWidthFrac: 0.22,
    minHeightFrac: geom?.isSemed ? 0.12 : 0.24,
    yStartFrac: 0
  };

  const primary = detectFourFiducials(gray, w, h, opts);
  if (primary) return primary;

  // Fallback para foto da folha A4 inteira contendo o bloco SEMED na metade inferior
  if (allowLowerHalfFallback && geom?.isSemed) {
    return detectFourFiducials(gray, w, h, {
      ...opts,
      yStartFrac: 0.40,
      minHeightFrac: 0.10
    });
  }
  return null;
}

export function detectFourFiducials(gray, w, h, opts = {}) {
  const yStartFrac = Number(opts.yStartFrac || 0);
  const yOffset = Math.floor(h * yStartFrac);
  const roiH = h - yOffset;
  if (roiH < 60) return null;

  const integral = new Uint32Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[(y - 1) * w + (x - 1)];
      integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + rowSum;
    }
  }

  const win = Math.max(21, Math.round(Math.min(w, roiH) * 0.08));
  const half = win >> 1;
  const bin = new Uint8Array(w * h);

  for (let y = yOffset; y < h; y++) {
    const y1 = Math.max(0, y - half);
    const y2 = Math.min(h - 1, y + half);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - half);
      const x2 = Math.min(w - 1, x + half);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * (w + 1) + (x2 + 1)] -
        integral[y1 * (w + 1) + (x2 + 1)] -
        integral[(y2 + 1) * (w + 1) + x1] +
        integral[y1 * (w + 1) + x1];
      const mean = sum / area;
      bin[y * w + x] = gray[y * w + x] < mean * 0.72 ? 1 : 0;
    }
  }

  const topEndY = yOffset + Math.floor(roiH * 0.44);
  const botStartY = yOffset + Math.floor(roiH * 0.56);

  const quads = [
    { name: 'tl', x0: 0, y0: yOffset, x1: Math.floor(w * 0.44), y1: topEndY, cornerX: 0, cornerY: yOffset },
    { name: 'tr', x0: Math.floor(w * 0.56), y0: yOffset, x1: w, y1: topEndY, cornerX: w, cornerY: yOffset },
    { name: 'br', x0: Math.floor(w * 0.56), y0: botStartY, x1: w, y1: h, cornerX: w, cornerY: h },
    { name: 'bl', x0: 0, y0: botStartY, x1: Math.floor(w * 0.44), y1: h, cornerX: 0, cornerY: h }
  ];

  const visited = new Uint8Array(w * h);
  const found = {};
  const minDim = Math.max(7, Math.round(Math.min(w, roiH) * 0.015));
  const maxDim = Math.round(Math.min(w, roiH) * 0.14);

  for (const q of quads) {
    const best = findBestSquareInRegion(bin, visited, w, h, q, minDim, maxDim);
    if (!best) return null;
    found[q.name] = best;
  }

  const topW = Math.hypot(found.tr.x - found.tl.x, found.tr.y - found.tl.y);
  const botW = Math.hypot(found.br.x - found.bl.x, found.br.y - found.bl.y);
  const leftH = Math.hypot(found.bl.x - found.tl.x, found.bl.y - found.tl.y);
  const rightH = Math.hypot(found.br.x - found.tr.x, found.br.y - found.tr.y);

  const minWidthFrac = Number(opts.minWidthFrac ?? 0.25);
  const minHeightFrac = Number(opts.minHeightFrac ?? 0.25);
  if (topW < w * minWidthFrac || botW < w * minWidthFrac) return null;
  if (leftH < h * minHeightFrac || rightH < h * minHeightFrac) return null;

  // Coerência entre lados opostos (evita falso positivo com bordas aleatórias)
  const wBalance = Math.min(topW, botW) / Math.max(topW, botW);
  const hBalance = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  if (wBalance < 0.65 || hBalance < 0.65) return null;

  // Valida proporção do quadrilátero (aceita 0°/180° e 90°/270°)
  if (opts.expectedAspect) {
    const avgW = (topW + botW) / 2;
    const avgH = (leftH + rightH) / 2;
    const measured = avgW / Math.max(avgH, 1);
    const exp = opts.expectedAspect;
    const errNormal = Math.max(measured / exp, exp / measured);
    const expRot = 1 / exp;
    const errRot = Math.max(measured / expRot, expRot / measured);
    if (Math.min(errNormal, errRot) > 1.50) return null;
  }

  return found;
}

function findBestSquareInRegion(bin, visited, w, h, region, minDim, maxDim) {
  const candidates = [];
  const maxPixels = maxDim * maxDim * 2;

  for (let y = region.y0 + 2; y < region.y1 - 2; y += 2) {
    for (let x = region.x0 + 2; x < region.x1 - 2; x += 2) {
      const idx = y * w + x;
      if (!bin[idx] || visited[idx]) continue;

      const stack = [idx];
      visited[idx] = 1;
      let minX = x, maxX = x, minY = y, maxY = y;
      let count = 0;
      let sumX = 0, sumY = 0;
      let overflowed = false;

      while (stack.length > 0) {
        const cur = stack.pop();
        const cx = cur % w;
        const cy = (cur - cx) / w;
        count++;
        if (count > maxPixels) {
          overflowed = true;
          if (count > maxPixels * 4) break;
        } else {
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
        }

        const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
        for (const n of neighbors) {
          if (n < 0 || n >= bin.length || visited[n] || !bin[n]) continue;
          const nx = n % w;
          const ny = (n - nx) / w;
          if (nx < region.x0 || nx >= region.x1 || ny < region.y0 || ny >= region.y1) continue;
          visited[n] = 1;
          stack.push(n);
        }
      }

      if (overflowed) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minDim || bh < minDim || bw > maxDim || bh > maxDim) continue;

      const aspect = Math.min(bw, bh) / Math.max(bw, bh);
      if (aspect < 0.65) continue;

      const fillRatio = count / (bw * bh);
      if (fillRatio < 0.38 || fillRatio > 1.0) continue;

      const cx = sumX / count;
      const cy = sumY / count;
      const distNorm = Math.hypot(cx - region.cornerX, cy - region.cornerY) / Math.hypot(w, h);
      const sizeNorm = Math.min(Math.min(bw, bh) / Math.max(maxDim, 1), 1);
      const score = aspect * 2 + (1 - distNorm) * 1.5 + Math.min(fillRatio, 0.9) + sizeNorm * 0.6;

      candidates.push({ x: cx, y: cy, minX, maxX, minY, maxY, bw, bh, fillRatio, score });
    }
  }

  if (candidates.length === 0) return null;

  const filtered = candidates.filter((c) => {
    const cArea = c.bw * c.bh;
    return !candidates.some((outer) =>
      outer !== c &&
      outer.bw * outer.bh > cArea * 1.8 &&
      c.minX >= outer.minX &&
      c.maxX <= outer.maxX &&
      c.minY >= outer.minY &&
      c.maxY <= outer.maxY
    );
  });

  const pool = filtered.length > 0 ? filtered : candidates;
  pool.sort((a, b) => b.score - a.score);
  const top = pool[0];
  return { x: top.x, y: top.y, bw: top.bw, bh: top.bh, fillRatio: top.fillRatio };
}

export function orientCornersByTopLeftTarget(gray, w, h, corners) {
  const ringScore = (pt) => {
    const rWhite = Math.max(3, Math.round(Math.min(pt.bw, pt.bh) * 0.23));
    let ringSum = 0;
    let ringCount = 0;
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      const sx = Math.round(pt.x + Math.cos(rad) * rWhite);
      const sy = Math.round(pt.y + Math.sin(rad) * rWhite);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        ringSum += gray[sy * w + sx];
        ringCount++;
      }
    }
    const cx = Math.min(w - 1, Math.max(0, Math.round(pt.x)));
    const cy = Math.min(h - 1, Math.max(0, Math.round(pt.y)));
    const centerVal = gray[cy * w + cx] || 0;
    const ringMean = ringCount > 0 ? ringSum / ringCount : 0;
    return ringMean - centerVal * 0.4;
  };

  const scores = [
    { key: 'tl', score: ringScore(corners.tl) },
    { key: 'tr', score: ringScore(corners.tr) },
    { key: 'br', score: ringScore(corners.br) },
    { key: 'bl', score: ringScore(corners.bl) }
  ].sort((a, b) => b.score - a.score);

  const winner = scores[0];
  const runnerUp = scores[1];
  const targetCorner = (winner.score - runnerUp.score >= 22) ? winner.key : 'tl';

  if (targetCorner === 'tr') {
    return { tl: corners.tr, tr: corners.br, br: corners.bl, bl: corners.tl, rotationDeg: 270 };
  }
  if (targetCorner === 'br') {
    return { tl: corners.br, tr: corners.bl, br: corners.tl, bl: corners.tr, rotationDeg: 180 };
  }
  if (targetCorner === 'bl') {
    return { tl: corners.bl, tr: corners.tl, br: corners.tr, bl: corners.br, rotationDeg: 90 };
  }
  return { tl: corners.tl, tr: corners.tr, br: corners.br, bl: corners.bl, rotationDeg: 0 };
}

export function computeHomography(fromPts, toPts) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const x = fromPts[i].x;
    const y = fromPts[i].y;
    const u = toPts[i].x;
    const v = toPts[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinearSystem(A, b);
  if (!h) return null;
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1]
  ];
}

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function warpImage(srcImgData, srcW, srcH, H, dstW, dstH) {
  const outCanvas = document.createElement('canvas');
  outCanvas.width = dstW;
  outCanvas.height = dstH;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  const outImg = ctx.createImageData(dstW, dstH);
  const src = srcImgData.data;
  const dst = outImg.data;

  const h00 = H[0][0], h01 = H[0][1], h02 = H[0][2];
  const h10 = H[1][0], h11 = H[1][1], h12 = H[1][2];
  const h20 = H[2][0], h21 = H[2][1], h22 = H[2][2];

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const denom = h20 * x + h21 * y + h22;
      const sx = Math.round((h00 * x + h01 * y + h02) / denom);
      const sy = Math.round((h10 * x + h11 * y + h12) / denom);
      const di = (y * dstW + x) * 4;
      if (sx >= 0 && sx < srcW && sy >= 0 && sy < srcH) {
        const si = (sy * srcW + sx) * 4;
        dst[di] = src[si];
        dst[di + 1] = src[si + 1];
        dst[di + 2] = src[si + 2];
        dst[di + 3] = 255;
      } else {
        dst[di] = dst[di + 1] = dst[di + 2] = 255;
        dst[di + 3] = 255;
      }
    }
  }

  ctx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function sampleBubbleDarkness(gray, w, h, cx, cy, r) {
  const r2 = r * r;
  let sum = 0;
  let count = 0;
  const y0 = Math.max(0, cy - r);
  const y1 = Math.min(h - 1, cy + r);
  const x0 = Math.max(0, cx - r);
  const x1 = Math.min(w - 1, cx + r);

  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        sum += 255 - gray[y * w + x];
        count++;
      }
    }
  }
  return count > 0 ? (sum / (count * 255)) : 0;
}
