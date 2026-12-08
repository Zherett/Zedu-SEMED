// ============================================================================
// Gerador de Cartão-Resposta A4 Imprimível (Provisório Modular)
// Usa exatamente as coordenadas de js/omr/templates.js para garantir precisão
// submilimétrica com o motor OMR, incluindo o marcador assimétrico no canto
// superior esquerdo (alvo concêntrico anti-inversão 180°).
// ============================================================================

import { buildTemplateGeometry } from './omr/templates.js';
import { getSerieLabel } from './config.js';
import { esc, getProvaAreas } from './utils.js';

export function openPrintableAnswerSheet(prova, { escolaNome = '', turmaNome = '', alunoNome = '' } = {}) {
  const geom = buildTemplateGeometry(prova.total_questoes, prova.alternativas_qtd);
  const areas = getProvaAreas(prova);
  const areasLegend = areas.length > 1
    ? areas.map((a) => `Q${String(a.inicio).padStart(2, '0')}–Q${String(a.fim).padStart(2, '0')} ${a.nome}`).join(' • ')
    : '';

  // Dimensões da folha A4 em mm (210 x 297) e caixa fiducial (182 x 262 mm)
  const pageW = 210;
  const pageH = 297;
  const fidX = 14; // centro X do marcador esquerdo
  const fidY = 17.5; // centro Y do marcador superior
  const fidW = 182;
  const fidH = 262;
  const markerSize = 10; // mm
  const bubbleR = (geom.bubbleRadiusX * fidW).toFixed(2);

  let questionsSvg = '';
  for (const q of geom.questions) {
    const lx = (fidX + q.labelNx * fidW).toFixed(2);
    const y = (fidY + q.ny * fidH).toFixed(2);
    questionsSvg += `<text x="${lx}" y="${(Number(y) + 1.3).toFixed(2)}" font-size="3.6" font-weight="700" fill="#0F172A">${String(q.numero).padStart(2, '0')}</text>`;
    for (const b of q.bubbles) {
      const cx = (fidX + b.nx * fidW).toFixed(2);
      const cy = (fidY + b.ny * fidH).toFixed(2);
      questionsSvg += `
        <circle cx="${cx}" cy="${cy}" r="${bubbleR}" fill="#FFFFFF" stroke="#0F172A" stroke-width="0.5" />
        <text x="${cx}" y="${(Number(cy) + 1.1).toFixed(2)}" text-anchor="middle" font-size="2.9" font-weight="400" fill="#94A3B8">${b.letter}</text>
      `;
    }
  }

  const mHalf = markerSize / 2;
  const tlX = fidX - mHalf;
  const tlY = fidY - mHalf;
  const trX = fidX + fidW - mHalf;
  const trY = fidY - mHalf;
  const blX = fidX - mHalf;
  const blY = fidY + fidH - mHalf;
  const brX = fidX + fidW - mHalf;
  const brY = fidY + fidH - mHalf;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Cartão-Resposta A4 — ${esc(prova.titulo)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #1E293B;
      font-family: Arial, Helvetica, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .toolbar {
      display: flex;
      gap: 10px;
      align-items: center;
      color: #F8FAFC;
      font-size: 14px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 10px 18px;
      border-radius: 8px;
      border: 0;
      background: #4F6EF7;
      color: #fff;
      font-weight: 700;
      cursor: pointer;
    }
    .a4-sheet {
      width: 210mm;
      height: 297mm;
      background: #FFFFFF;
      box-shadow: 0 10px 35px rgba(0,0,0,0.45);
      overflow: hidden;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none !important; }
      .a4-sheet { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>Modelo Modular ${esc(geom.templateId)}</strong> — Imprima em escala 100% (A4, sem ajustar à página).</span>
    <button class="btn" onclick="window.print()">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="6" y="4" width="12" height="5" rx="1" />
        <rect x="4" y="9" width="16" height="7" rx="2" />
        <rect x="7" y="13.5" width="10" height="6.5" rx="1" />
      </svg>
      Imprimir / Salvar PDF A4
    </button>
  </div>
  <div class="a4-sheet">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pageW} ${pageH}" width="210mm" height="297mm">
      <!-- 4 MARCADORES FIDUCIAIS NOS CANTOS -->
      <!-- Canto Superior Esquerdo ASSIMÉTRICO (Alvo Concêntrico anti-inversão 180°) -->
      <rect x="${tlX}" y="${tlY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${tlX + 2}" y="${tlY + 2}" width="${markerSize - 4}" height="${markerSize - 4}" fill="#FFFFFF" />
      <rect x="${tlX + 3.6}" y="${tlY + 3.6}" width="${markerSize - 7.2}" height="${markerSize - 7.2}" fill="#000000" />

      <!-- Outros 3 cantos: quadrados pretos sólidos -->
      <rect x="${trX}" y="${trY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${blX}" y="${blY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${brX}" y="${brY}" width="${markerSize}" height="${markerSize}" fill="#000000" />

      <!-- CABEÇALHO INSTITUCIONAL (Dentro da faixa superior reservada 0..24%) -->
      <rect x="26" y="14" width="158" height="58" rx="2.5" fill="#F8FAFC" stroke="#0F172A" stroke-width="0.5" />
      <text x="31" y="22" font-size="4.6" font-weight="800" fill="#0F172A">SEMED — CARTÃO-RESPOSTA OFICIAL (${esc(geom.templateId)})</text>
      <text x="179" y="22" text-anchor="end" font-size="3.4" font-weight="700" fill="#334155">${esc(prova.total_questoes)} QUESTÕES • ${esc(geom.letters.join('/'))}</text>

      <line x1="26" y1="25" x2="184" y2="25" stroke="#CBD5E1" stroke-width="0.4" />

      <text x="31" y="32" font-size="3.4" font-weight="700" fill="#334155">PROVA: <tspan fill="#0F172A">${esc(prova.titulo)} (${esc(prova.disciplina)} • ${esc(getSerieLabel(prova.serie))})</tspan></text>
      <text x="31" y="39" font-size="3.4" font-weight="700" fill="#334155">ESCOLA: <tspan fill="#0F172A">${esc(escolaNome || '________________________________________________')}</tspan></text>
      <text x="31" y="46" font-size="3.4" font-weight="700" fill="#334155">TURMA: <tspan fill="#0F172A">${esc(turmaNome || '________________________')}</tspan>   DATA: ____/____/______</text>
      <text x="31" y="53" font-size="3.4" font-weight="700" fill="#334155">ALUNO(A): <tspan fill="#0F172A">${esc(alunoNome || '______________________________________________')}</tspan></text>

      <line x1="26" y1="57" x2="184" y2="57" stroke="#CBD5E1" stroke-width="0.4" />
      ${areasLegend
        ? `<text x="31" y="62.2" font-size="2.75" font-weight="700" fill="#1E293B">ÁREAS: ${esc(areasLegend.slice(0, 105))}</text>
      <text x="31" y="67.5" font-size="2.7" fill="#334155">Preencha totalmente a bolinha com caneta preta/azul escura. 2+ marcações anulam a questão. Não dobre os 4 cantos.</text>`
        : `<text x="31" y="63" font-size="2.9" fill="#334155">INSTRUÇÕES: Preencha totalmente a bolinha com caneta preta ou azul escura. Não rasure.</text>
      <text x="31" y="68" font-size="2.9" fill="#334155">Duas ou mais marcações na mesma questão anulam a questão. Não dobre nem risque os 4 quadrados dos cantos.</text>`}

      <!-- GRADE DE QUESTÕES SINCRONIZADA COM templates.js -->
      ${questionsSvg}

      <!-- RODAPÉ -->
      <text x="105" y="287" text-anchor="middle" font-size="2.8" fill="#64748B">Zedu SEMED • Layout ${esc(geom.templateId)} • Mantenha os 4 marcadores de canto visíveis no escaneamento</text>
    </svg>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) {
    alert('Permita pop-ups para abrir e imprimir o Cartão-Resposta A4.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
