// ============================================================================
// Templates Geométricos Compartilhados (Cartão-Resposta <-> Motor OMR)
// Coordenadas normalizadas [nx, ny] relativas ao retângulo formado pelos
// centros dos 4 marcadores fiduciais nos cantos (0..1 em X e 0..1 em Y).
//
// Suporta:
// - SEMED_2X20_4A: Cartão padrão SEMED Coari (LP 1–20 + MAT 1–20, 4 alt. A–D)
//   focado exclusivamente na área essencial ("FOLHA DE RESPOSTAS") em paisagem.
// - T20 / T30 / T60 (4A ou 5A): Layouts modulares contínuos A4 retrato (legado).
// ============================================================================

export const SEMED_LAYOUT_ID = 'SEMED_2X20_4A';

// Especificação milimétrica única (fonte de verdade para sheet-generator.js e OMR)
export const SEMED_SHEET_SPEC = {
  sheetW: 204,
  sheetH: 128,
  markerSize: 8,
  fidX: 7,
  fidY: 7,
  fidW: 190,
  fidH: 114,
  canonW: 1140, // 6 px/mm (190 * 6)
  canonH: 684,  // 6 px/mm (114 * 6)
  topBar: { x: 17, y: 3.5, w: 170, h: 10 },
  subjectBarY: 16.5,
  subjectBarH: 8,
  gridTopY: 25.5,
  rowH: 8.8,
  rowsPerSubCol: 10,
  numColW: 8.8,
  altColW: 8.3,
  subColW: 42.0,
  bubbleRadiusMm: 2.65,
  blocks: [
    {
      key: 'LP',
      title: 'Língua Portuguesa',
      headerX: 14,
      headerW: 86,
      subColsX: [14, 58]
    },
    {
      key: 'MAT',
      title: 'Matemática',
      headerX: 104,
      headerW: 86,
      subColsX: [104, 148]
    }
  ]
};

export function isSemedLayout(layoutId) {
  return String(layoutId || '').trim().toUpperCase() === SEMED_LAYOUT_ID;
}

export function resolveTemplateId(totalQuestoes, alternativasQtd, layoutCartaoId = '') {
  if (isSemedLayout(layoutCartaoId)) {
    return SEMED_LAYOUT_ID;
  }
  const q = Number(totalQuestoes || 20);
  const a = Number(alternativasQtd || 4) === 5 ? 5 : 4;
  const bucket = q <= 20 ? 'T20' : (q <= 30 ? 'T30' : 'T60');
  return `${bucket}_${a}A`;
}

function normalizeSemedBlockKey(area, idx) {
  const explicit = String(area?.bloco_cartao || area?.sigla || '').trim().toUpperCase();
  if (explicit === 'LP' || explicit === 'MAT') return explicit;
  const normName = String(area?.nome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (normName.includes('MATEM')) return 'MAT';
  if (normName.includes('PORTUG') || normName.includes('LINGUA')) return 'LP';
  return idx === 0 ? 'LP' : 'MAT';
}

function buildSemedAllSlots() {
  const s = SEMED_SHEET_SPEC;
  const letters = ['A', 'B', 'C', 'D'];
  const slots = [];

  for (const block of s.blocks) {
    for (let subIdx = 0; subIdx < block.subColsX.length; subIdx++) {
      const colX = block.subColsX[subIdx];
      for (let rowIdx = 0; rowIdx < s.rowsPerSubCol; rowIdx++) {
        const localNumero = subIdx * s.rowsPerSubCol + rowIdx + 1;
        const centerY = s.gridTopY + (rowIdx + 0.5) * s.rowH;
        const ny = (centerY - s.fidY) / s.fidH;
        const labelNx = (colX + s.numColW * 0.5 - s.fidX) / s.fidW;

        const bubbles = letters.map((letter, aIdx) => {
          const centerX = colX + s.numColW + (aIdx + 0.5) * s.altColW;
          return {
            letter,
            nx: (centerX - s.fidX) / s.fidW,
            ny
          };
        });

        slots.push({
          slotId: `${block.key}_${localNumero}`,
          bloco: block.key,
          blocoTitle: block.title,
          localNumero,
          displayLabel: `${block.key} ${String(localNumero).padStart(2, '0')}`,
          labelNx,
          ny,
          bubbles
        });
      }
    }
  }

  return slots;
}

function buildSemedTemplateGeometry(totalQuestoes, areas = []) {
  const s = SEMED_SHEET_SPEC;
  const allSlots = buildSemedAllSlots();
  const slotMap = new Map(allSlots.map((sl) => [sl.slotId, sl]));
  const parsedAreas = Array.isArray(areas) ? areas : [];

  // Mapeia questões ativas (numero interno 1..totalQuestoes) para seus slots físicos LP_1..20 e MAT_1..20
  const activeQuestions = [];
  const usedSlotIds = new Set();

  if (parsedAreas.length > 0) {
    const sorted = [...parsedAreas].sort((a, b) => Number(a.inicio || 1) - Number(b.inicio || 1));
    sorted.forEach((area, idx) => {
      const blockKey = normalizeSemedBlockKey(area, idx);
      const ini = Math.max(1, Number(area.inicio || 1));
      const fim = Math.max(ini, Number(area.fim || ini));
      for (let qNum = ini; qNum <= fim; qNum++) {
        const localNumero = qNum - ini + 1;
        if (localNumero > 20) break;
        const slotId = `${blockKey}_${localNumero}`;
        const slot = slotMap.get(slotId);
        if (!slot) continue;
        usedSlotIds.add(slotId);
        activeQuestions.push({
          ...slot,
          numero: qNum,
          areaNome: String(area.nome || slot.blocoTitle),
          areaCor: String(area.cor_hex || (blockKey === 'LP' ? '#3B82F6' : '#22C55E'))
        });
      }
    });
  }

  // Fallback se areas não foi passado: divide igualmente LP e MAT (ou preenche sequencialmente)
  if (activeQuestions.length === 0) {
    const qTotal = Math.min(Math.max(Number(totalQuestoes || 40), 1), 40);
    const lpCount = Math.min(20, Math.ceil(qTotal / 2));
    const matCount = Math.min(20, qTotal - lpCount);
    let cursor = 1;
    for (let i = 1; i <= lpCount; i++) {
      const slot = slotMap.get(`LP_${i}`);
      usedSlotIds.add(slot.slotId);
      activeQuestions.push({ ...slot, numero: cursor++, areaNome: 'Língua Portuguesa', areaCor: '#3B82F6' });
    }
    for (let i = 1; i <= matCount; i++) {
      const slot = slotMap.get(`MAT_${i}`);
      usedSlotIds.add(slot.slotId);
      activeQuestions.push({ ...slot, numero: cursor++, areaNome: 'Matemática', areaCor: '#22C55E' });
    }
  }

  activeQuestions.sort((a, b) => a.numero - b.numero);
  const inactiveSlots = allSlots.filter((sl) => !usedSlotIds.has(sl.slotId));

  return {
    templateId: SEMED_LAYOUT_ID,
    isSemed: true,
    orientation: 'landscape',
    totalQuestoes: activeQuestions.length,
    alternativasQtd: 4,
    letters: ['A', 'B', 'C', 'D'],
    canonW: s.canonW,
    canonH: s.canonH,
    fiducialAspect: s.fidW / s.fidH,
    bubbleRadiusX: s.bubbleRadiusMm / s.fidW,
    questions: activeQuestions,
    inactiveSlots,
    allSlots
  };
}

export function buildTemplateGeometry(totalQuestoes, alternativasQtd, opts = {}) {
  const layoutCartaoId = typeof opts === 'string' ? opts : (opts?.layoutCartaoId || '');
  const areas = typeof opts === 'object' && opts ? (opts.areas || []) : [];

  if (isSemedLayout(layoutCartaoId)) {
    return buildSemedTemplateGeometry(totalQuestoes, areas);
  }

  const qCount = Math.min(Math.max(Number(totalQuestoes || 20), 1), 60);
  const altCount = Number(alternativasQtd || 4) === 5 ? 5 : 4;
  const letters = altCount === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
  const templateId = resolveTemplateId(qCount, altCount);

  // Estrutura de colunas (layouts modulares legados):
  // T20 -> 2 colunas de 10 linhas
  // T30 -> 2 colunas de 15 linhas
  // T60 -> 3 colunas de 20 linhas
  const cols = qCount <= 30 ? 2 : 3;
  const rowsPerCol = qCount <= 20 ? 10 : (qCount <= 30 ? 15 : 20);

  const gridTop = 0.255;
  const gridBottom = 0.945;
  const gridLeft = 0.07;
  const gridRight = 0.93;

  const colGap = cols === 2 ? 0.08 : 0.045;
  const colWidth = (gridRight - gridLeft - colGap * (cols - 1)) / cols;
  const rowStep = (gridBottom - gridTop) / Math.max(rowsPerCol - 1, 1);

  const bubbleRadiusX = cols === 3
    ? (altCount === 5 ? 0.0155 : 0.0175)
    : (altCount === 5 ? 0.021 : 0.024);

  const questions = [];
  for (let i = 0; i < qCount; i++) {
    const colIdx = Math.floor(i / rowsPerCol);
    const rowIdx = i % rowsPerCol;
    const colStart = gridLeft + colIdx * (colWidth + colGap);

    const bubblesStart = colStart + colWidth * 0.24;
    const bubblesSpan = colWidth * 0.72;
    const altStep = bubblesSpan / Math.max(altCount - 1, 1);
    const ny = rowsPerCol === 1 ? gridTop : gridTop + rowIdx * rowStep;

    const bubbles = letters.map((letter, aIdx) => ({
      letter,
      nx: bubblesStart + aIdx * altStep,
      ny
    }));

    questions.push({
      numero: i + 1,
      localNumero: i + 1,
      displayLabel: `Q${String(i + 1).padStart(2, '0')}`,
      colIdx,
      rowIdx,
      labelNx: colStart + colWidth * 0.08,
      ny,
      bubbles
    });
  }

  return {
    templateId,
    isSemed: false,
    orientation: 'portrait',
    totalQuestoes: qCount,
    alternativasQtd: altCount,
    letters,
    cols,
    rowsPerCol,
    canonW: 800,
    canonH: 1152,
    bubbleRadiusX,
    fiducialAspect: 182 / 262,
    questions,
    inactiveSlots: []
  };
}
