// ============================================================================
// Templates Geométricos Compartilhados (Cartão-Resposta A4 <-> Motor OMR)
// Coordenadas normalizadas [nx, ny] relativas ao retângulo formado pelos
// centros dos 4 marcadores fiduciais nos cantos (0..1 em X e 0..1 em Y).
//
// Arquitetura modular: quando o modelo padrão definitivo da SEMED for criado,
// basta adicionar/ajustar o preset aqui sem reescrever o motor OMR.
// ============================================================================

export function resolveTemplateId(totalQuestoes, alternativasQtd) {
  const q = Number(totalQuestoes || 20);
  const a = Number(alternativasQtd || 4) === 5 ? 5 : 4;
  const bucket = q <= 20 ? 'T20' : (q <= 30 ? 'T30' : 'T60');
  return `${bucket}_${a}A`;
}

export function buildTemplateGeometry(totalQuestoes, alternativasQtd) {
  const qCount = Math.min(Math.max(Number(totalQuestoes || 20), 1), 60);
  const altCount = Number(alternativasQtd || 4) === 5 ? 5 : 4;
  const letters = altCount === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
  const templateId = resolveTemplateId(qCount, altCount);

  // Estrutura de colunas:
  // T20 -> 2 colunas de 10 linhas
  // T30 -> 2 colunas de 15 linhas
  // T60 -> 3 colunas de 20 linhas
  const cols = qCount <= 30 ? 2 : 3;
  const rowsPerCol = qCount <= 20 ? 10 : (qCount <= 30 ? 15 : 20);

  // Área útil das bolhas dentro da caixa fiducial [0..1, 0..1]
  // Topo [0.00..0.24] reservado para cabeçalho (Escola/Turma/Aluno/Prova)
  const gridTop = 0.255;
  const gridBottom = 0.945;
  const gridLeft = 0.07;
  const gridRight = 0.93;

  const colGap = cols === 2 ? 0.08 : 0.045;
  const colWidth = (gridRight - gridLeft - colGap * (cols - 1)) / cols;
  const rowStep = (gridBottom - gridTop) / Math.max(rowsPerCol - 1, 1);

  // Raio normalizado da bolha (em relação à largura da caixa fiducial)
  const bubbleRadiusX = cols === 3
    ? (altCount === 5 ? 0.0155 : 0.0175)
    : (altCount === 5 ? 0.021 : 0.024);

  const questions = [];
  for (let i = 0; i < qCount; i++) {
    const colIdx = Math.floor(i / rowsPerCol);
    const rowIdx = i % rowsPerCol;
    const colStart = gridLeft + colIdx * (colWidth + colGap);

    // Reserva 22% da coluna à esquerda para o número da questão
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
      colIdx,
      rowIdx,
      labelNx: colStart + colWidth * 0.08,
      ny,
      bubbles
    });
  }

  return {
    templateId,
    totalQuestoes: qCount,
    alternativasQtd: altCount,
    letters,
    cols,
    rowsPerCol,
    bubbleRadiusX,
    // Proporção da caixa fiducial no A4 (largura 182mm x altura 262mm -> ~0.6947)
    fiducialAspect: 182 / 262,
    questions
  };
}
