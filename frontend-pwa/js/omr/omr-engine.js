// ============================================================================
// Motor OMR Client-Side em JavaScript Puro + Canvas 2D (100% Offline)
// Versão 2.2 — Suporte a rotação 0°/90°/180°/270° imune ao miolo interno,
// limiar por linha resistente a 3–5 bolhas marcadas (ANULADA) e buffer único.
// ============================================================================

import { buildTemplateGeometry } from './templates.js';

const CANON_W = 800;
const CANON_H = 1152; // Proporção exata 182 / 262 ~ 800 / 1152

export function processOmrSource(sourceEl, { totalQuestoes, alternativasQtd }) {
  const geom = buildTemplateGeometry(totalQuestoes, alternativasQtd);

  const srcW = sourceEl.videoWidth || sourceEl.naturalWidth || sourceEl.width;
  const srcH = sourceEl.videoHeight || sourceEl.naturalHeight || sourceEl.height;
  if (!srcW || !srcH) {
    throw new Error('Imagem inválida ou câmera ainda não pronta.');
  }

  const maxSide = 1200;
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

  const corners = detectFourFiducials(gray, w, h);
  if (!corners) {
    throw new Error(
      'Não foi possível localizar os 4 marcadores pretos nos cantos. ' +
      'Aproxime o cartão-resposta A4 dentro da moldura com boa iluminação.'
    );
  }

  // Identifica qual dos 4 cantos é o alvo concêntrico (corrige 0°, 90°, 180° e 270°)
  const oriented = orientCornersByTopLeftTarget(gray, w, h, corners);

  const dstPts = [
    { x: 0, y: 0 },
    { x: CANON_W - 1, y: 0 },
    { x: CANON_W - 1, y: CANON_H - 1 },
    { x: 0, y: CANON_H - 1 }
  ];
  const srcPts = [oriented.tl, oriented.tr, oriented.br, oriented.bl];
  const H = computeHomography(dstPts, srcPts);
  if (!H) {
    throw new Error('Falha na correção de perspectiva. Evite inclinação extrema da câmera.');
  }

  const rectCanvas = warpImage(imgData, w, h, H, CANON_W, CANON_H);
  const rctx = rectCanvas.getContext('2d', { willReadFrequently: true });
  const rectData = rctx.getImageData(0, 0, CANON_W, CANON_H);
  const rectGray = toGrayscale(rectData.data, CANON_W, CANON_H);

  const radiusPx = Math.max(6, Math.round(geom.bubbleRadiusX * CANON_W * 0.66));
  const rawSamples = [];

  for (const q of geom.questions) {
    const rowScores = q.bubbles.map((b) => {
      const cx = Math.round(b.nx * CANON_W);
      const cy = Math.round(b.ny * CANON_H);
      const darkness = sampleBubbleDarkness(rectGray, CANON_W, CANON_H, cx, cy, radiusPx);
      return { letter: b.letter, cx, cy, darkness };
    });
    rawSamples.push({ numero: q.numero, bubbles: rowScores });
  }

  const { respostas, uncertainCount, markedByRow } = classifyBubbleRows(rawSamples);

  rctx.lineWidth = 4;
  for (let i = 0; i < rawSamples.length; i++) {
    const row = rawSamples[i];
    const marked = markedByRow[i];
    const lowConfidence = respostas[i].lowConfidence;
    for (const b of row.bubbles) {
      const isChosen = marked.some((m) => m.letter === b.letter);
      if (isChosen) {
        rctx.strokeStyle = marked.length >= 2 ? '#EF4444' : (lowConfidence ? '#F59E0B' : '#22C55E');
        rctx.beginPath();
        rctx.arc(b.cx, b.cy, radiusPx + 5, 0, Math.PI * 2);
        rctx.stroke();
      }
    }
  }

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = 400;
  previewCanvas.height = Math.round(400 * (CANON_H / CANON_W));
  previewCanvas.getContext('2d').drawImage(rectCanvas, 0, 0, previewCanvas.width, previewCanvas.height);

  return {
    templateId: geom.templateId,
    rotationDeg: oriented.rotationDeg,
    rotated180: oriented.rotationDeg === 180,
    uncertainCount,
    respostas,
    previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.82)
  };
}

/**
 * Classifica cada questão usando limiar relativo híbrido (global + linha).
 * Protegido contra marcação de 3, 4 ou 5 bolhas na mesma questão (ANULADA):
 * a linha de base usa a menor bolha da linha limitada ao teto de bolha vazia,
 * impedindo que bolhas marcadas elevem o limiar e mascarem uma ANULADA como BRANCO.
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
  let uncertainCount = 0;

  for (const row of rawSamples) {
    const sortedRow = [...row.bubbles].sort((a, b) => a.darkness - b.darkness);
    const minRowDarkness = sortedRow.length > 0 ? sortedRow[0].darkness : globalEmptyBaseline;
    // Teto garante que 3, 4 ou 5 bolhas marcadas na mesma linha nunca contaminem rowBaseline
    const rowBaseline = Math.min(minRowDarkness, globalEmptyBaseline + 0.16, 0.36);
    const rowThreshold = Math.max(REL_THRESHOLD, rowBaseline + 0.145);

    const marked = [];
    let lowConfidence = false;

    for (const b of row.bubbles) {
      const delta = b.darkness - rowThreshold;
      if (delta >= 0) {
        marked.push(b);
        if (delta < AMBIGUOUS_BAND) lowConfidence = true;
      } else if (delta > -AMBIGUOUS_BAND) {
        lowConfidence = true;
      }
    }

    let finalChoice = 'BRANCO';
    if (marked.length === 1) {
      finalChoice = marked[0].letter;
    } else if (marked.length >= 2) {
      finalChoice = 'ANULADA';
      lowConfidence = true;
    }

    if (lowConfidence) uncertainCount++;

    markedByRow.push(marked);
    respostas.push({
      numero: row.numero,
      marcada: finalChoice,
      lowConfidence,
      scores: row.bubbles.map((b) => ({ letter: b.letter, darkness: Math.round(b.darkness * 100) }))
    });
  }

  return { respostas, uncertainCount, markedByRow };
}

export function toGrayscale(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return out;
}

export function detectFourFiducials(gray, w, h) {
  const integral = new Uint32Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[(y - 1) * w + (x - 1)];
      integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + rowSum;
    }
  }

  const win = Math.max(25, Math.round(Math.min(w, h) * 0.08));
  const half = win >> 1;
  const bin = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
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

  const quads = [
    { name: 'tl', x0: 0, y0: 0, x1: Math.floor(w * 0.42), y1: Math.floor(h * 0.40), cornerX: 0, cornerY: 0 },
    { name: 'tr', x0: Math.floor(w * 0.58), y0: 0, x1: w, y1: Math.floor(h * 0.40), cornerX: w, cornerY: 0 },
    { name: 'br', x0: Math.floor(w * 0.58), y0: Math.floor(h * 0.60), x1: w, y1: h, cornerX: w, cornerY: h },
    { name: 'bl', x0: 0, y0: Math.floor(h * 0.60), x1: Math.floor(w * 0.42), y1: h, cornerX: 0, cornerY: h }
  ];

  // Buffer único de visitados compartilhado entre os 4 quadrantes (economiza RAM)
  const visited = new Uint8Array(w * h);
  const found = {};
  const minDim = Math.max(8, Math.round(Math.min(w, h) * 0.015));
  const maxDim = Math.round(Math.min(w, h) * 0.14);

  for (const q of quads) {
    const best = findBestSquareInRegion(bin, visited, w, h, q, minDim, maxDim);
    if (!best) return null;
    found[q.name] = best;
  }

  const topW = Math.hypot(found.tr.x - found.tl.x, found.tr.y - found.tl.y);
  const leftH = Math.hypot(found.bl.x - found.tl.x, found.bl.y - found.tl.y);
  if (topW < w * 0.25 || leftH < h * 0.25) return null;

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
          // Continua marcando visitados no quadrante sem acumular estatística para não reentrar na mesma borda escura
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

  // Descarta miolos internos estritamente contidos em um marcador externo maior (ex.: núcleo 2.8mm dentro do alvo 10mm)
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

/**
 * Avalia todos os 4 cantos procurando o alvo concêntrico (anel branco em r = 0.23 * bw
 * ao redor de núcleo escuro central). Corrige automaticamente rotações de 0°, 90°, 180° e 270°.
 */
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

  // Mapeia na ordem horária [TL, TR, BR, BL] a partir do canto identificado como TL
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
