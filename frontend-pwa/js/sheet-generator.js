// ============================================================================
// Gerador de Cartão-Resposta (Padrão SEMED p/ Word + Modular A4 Legado)
// - SEMED_2X20_4A: Gera SOMENTE o bloco "FOLHA DE RESPOSTAS" (LP 1–20 + MAT 1–20)
//   com os 4 marcadores fiduciais sincronizados com templates.js, pronto para
//   baixar como imagem PNG (300 DPI) ou SVG e anexar no documento Word.
// - T20 / T30 / T60: Mantém o gerador A4 completo para provas legadas.
// ============================================================================

import {
  SEMED_SHEET_SPEC, buildTemplateGeometry, isSemedLayout
} from './omr/templates.js';
import { getSerieLabel } from './config.js';
import { esc, formatAreaRangeLabel, getProvaAreas } from './utils.js';

export function buildSemedCardSvgString() {
  const s = SEMED_SHEET_SPEC;
  const mHalf = s.markerSize / 2;
  const tlX = s.fidX - mHalf;
  const tlY = s.fidY - mHalf;
  const trX = s.fidX + s.fidW - mHalf;
  const trY = s.fidY - mHalf;
  const blX = s.fidX - mHalf;
  const blY = s.fidY + s.fidH - mHalf;
  const brX = s.fidX + s.fidW - mHalf;
  const brY = s.fidY + s.fidH - mHalf;

  const letters = ['A', 'B', 'C', 'D'];
  let blocksSvg = '';

  for (const block of s.blocks) {
    // Barra escura da matéria (Língua Portuguesa / Matemática)
    blocksSvg += `
      <rect x="${block.headerX}" y="${s.subjectBarY}" width="${block.headerW}" height="${s.subjectBarH}" fill="#262626" />
      <text x="${(block.headerX + block.headerW / 2).toFixed(2)}" y="${(s.subjectBarY + s.subjectBarH * 0.70).toFixed(2)}"
        text-anchor="middle" font-size="4.4" font-weight="700" fill="#FFFFFF" letter-spacing="0.15">${esc(block.title)}</text>
    `;

    // 2 subcolunas por matéria (1–10 e 11–20)
    for (let subIdx = 0; subIdx < block.subColsX.length; subIdx++) {
      const colX = block.subColsX[subIdx];
      const tableH = s.rowsPerSubCol * s.rowH;

      // Fundo branco + borda externa da subcoluna
      blocksSvg += `<rect x="${colX}" y="${s.gridTopY}" width="${s.subColW}" height="${tableH.toFixed(2)}" fill="#FFFFFF" stroke="#64748B" stroke-width="0.35" />`;

      // Linhas verticais internas (número | A | B | C | D)
      const numSepX = colX + s.numColW;
      blocksSvg += `<line x1="${numSepX.toFixed(2)}" y1="${s.gridTopY}" x2="${numSepX.toFixed(2)}" y2="${(s.gridTopY + tableH).toFixed(2)}" stroke="#94A3B8" stroke-width="0.28" />`;
      for (let c = 1; c < 4; c++) {
        const vx = numSepX + c * s.altColW;
        blocksSvg += `<line x1="${vx.toFixed(2)}" y1="${s.gridTopY}" x2="${vx.toFixed(2)}" y2="${(s.gridTopY + tableH).toFixed(2)}" stroke="#CBD5E1" stroke-width="0.22" />`;
      }

      // Linhas horizontais + números + bolhas A B C D
      for (let r = 0; r < s.rowsPerSubCol; r++) {
        const rowY = s.gridTopY + r * s.rowH;
        const cy = rowY + s.rowH / 2;
        const qNum = subIdx * s.rowsPerSubCol + r + 1;

        if (r > 0) {
          blocksSvg += `<line x1="${colX}" y1="${rowY.toFixed(2)}" x2="${(colX + s.subColW).toFixed(2)}" y2="${rowY.toFixed(2)}" stroke="#94A3B8" stroke-width="0.25" />`;
        }

        // Fundo leve cinza na coluna do número (igual ao cartão oficial)
        blocksSvg += `<rect x="${(colX + 0.18).toFixed(2)}" y="${(rowY + 0.14).toFixed(2)}" width="${(s.numColW - 0.34).toFixed(2)}" height="${(s.rowH - 0.28).toFixed(2)}" fill="#F1F5F9" />`;
        blocksSvg += `<text x="${(colX + s.numColW / 2).toFixed(2)}" y="${(cy + 1.35).toFixed(2)}" text-anchor="middle" font-size="3.9" font-weight="700" fill="#1E293B">${qNum}</text>`;

        for (let aIdx = 0; aIdx < 4; aIdx++) {
          const cx = numSepX + (aIdx + 0.5) * s.altColW;
          blocksSvg += `
            <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${s.bubbleRadiusMm.toFixed(2)}" fill="#FFFFFF" stroke="#334155" stroke-width="0.42" />
            <text x="${cx.toFixed(2)}" y="${(cy + 1.05).toFixed(2)}" text-anchor="middle" font-size="2.85" font-weight="600" fill="#64748B">${letters[aIdx]}</text>
          `;
        }
      }
    }
  }

  return `<svg id="semed-card-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.sheetW} ${s.sheetH}" width="${s.sheetW}mm" height="${s.sheetH}mm" style="display:block;font-family:Arial,Helvetica,sans-serif;">
  <rect x="0" y="0" width="${s.sheetW}" height="${s.sheetH}" fill="#FFFFFF" />

  <!-- 4 MARCADORES FIDUCIAIS DE CANTO (8x8 mm, zona branca limpa >= 4 mm) -->
  <!-- Canto Superior Esquerdo ASSIMÉTRICO (Alvo Concêntrico anti-rotação 0/90/180/270°) -->
  <rect x="${tlX}" y="${tlY}" width="${s.markerSize}" height="${s.markerSize}" fill="#000000" />
  <rect x="${(tlX + 1.6).toFixed(2)}" y="${(tlY + 1.6).toFixed(2)}" width="${(s.markerSize - 3.2).toFixed(2)}" height="${(s.markerSize - 3.2).toFixed(2)}" fill="#FFFFFF" />
  <rect x="${(tlX + 2.9).toFixed(2)}" y="${(tlY + 2.9).toFixed(2)}" width="${(s.markerSize - 5.8).toFixed(2)}" height="${(s.markerSize - 5.8).toFixed(2)}" fill="#000000" />

  <!-- Outros 3 cantos: quadrados pretos sólidos -->
  <rect x="${trX}" y="${trY}" width="${s.markerSize}" height="${s.markerSize}" fill="#000000" />
  <rect x="${blX}" y="${blY}" width="${s.markerSize}" height="${s.markerSize}" fill="#000000" />
  <rect x="${brX}" y="${brY}" width="${s.markerSize}" height="${s.markerSize}" fill="#000000" />

  <!-- BARRA SUPERIOR: FOLHA DE RESPOSTAS (recuada 6 mm dos marcadores TL e TR) -->
  <rect x="${s.topBar.x}" y="${s.topBar.y}" width="${s.topBar.w}" height="${s.topBar.h}" fill="#262626" />
  <text x="${(s.topBar.x + s.topBar.w / 2).toFixed(2)}" y="${(s.topBar.y + s.topBar.h * 0.72).toFixed(2)}"
    text-anchor="middle" font-size="6.4" font-weight="800" fill="#FFFFFF" letter-spacing="0.45">FOLHA DE RESPOSTAS</text>

  <!-- BLOCOS LÍNGUA PORTUGUESA (1–20) E MATEMÁTICA (1–20) -->
  ${blocksSvg}
</svg>`;
}

export function openPrintableAnswerSheet(prova, { escolaNome = '', turmaNome = '', alunoNome = '' } = {}) {
  const areas = getProvaAreas(prova);
  if (isSemedLayout(prova?.layout_cartao_id)) {
    openSemedWordCardWindow(prova, areas);
    return;
  }
  openLegacyA4SheetWindow(prova, areas, { escolaNome, turmaNome, alunoNome });
}

function openSemedWordCardWindow(prova, areas) {
  const s = SEMED_SHEET_SPEC;
  const svgMarkup = buildSemedCardSvgString();
  const areasSummary = areas.map((a) => `${a.nome}: ${formatAreaRangeLabel(a)}`).join(' • ');
  const safeFileBase = 'cartao_resposta_semed_2x20_marcadores';

  // 300 DPI exato: mm / 25.4 * 300 -> 204mm = 2409px, 128mm = 1512px
  const pngW = Math.round((s.sheetW / 25.4) * 300);
  const pngH = Math.round((s.sheetH / 25.4) * 300);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Cartão-Resposta Padrão SEMED (Imagem p/ Word)</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: #0F172A;
      color: #F8FAFC;
      font-family: Arial, Helvetica, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: center;
      max-width: 920px;
      background: #1E293B;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 12px 16px;
    }
    .info {
      font-size: 13px;
      color: #CBD5E1;
      text-align: center;
      max-width: 860px;
      line-height: 1.45;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 10px 16px;
      border-radius: 8px;
      border: 1px solid #475569;
      background: #334155;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 13.5px;
      cursor: pointer;
    }
    .btn:hover { filter: brightness(1.08); }
    .btn-primary {
      background: #2563EB;
      border-color: #3B82F6;
    }
    .btn-success {
      background: #16A34A;
      border-color: #22C55E;
    }
    .card-frame {
      background: #FFFFFF;
      padding: 0;
      box-shadow: 0 12px 38px rgba(0, 0, 0, 0.5);
      border-radius: 4px;
      overflow: hidden;
      max-width: 100%;
    }
    .card-frame svg {
      width: 204mm;
      height: auto;
      max-width: 95vw;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .toolbar, .info { display: none !important; }
      .card-frame { box-shadow: none; border-radius: 0; }
      .card-frame svg { width: 204mm; height: 128mm; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn btn-success" id="btn-dl-png">Baixar Imagem PNG (300 DPI p/ Word)</button>
    <button class="btn btn-primary" id="btn-dl-svg">Baixar SVG Vetorial</button>
    <button class="btn" onclick="window.print()">Imprimir</button>
  </div>

  <div class="info">
    <strong>Cartão Padrão SEMED (20 LP + 20 MAT — com 4 marcadores fiduciais)</strong><br />
    ${prova?.titulo ? `Prova selecionada: <strong>${esc(prova.titulo)}</strong> (${esc(areasSummary || `${prova.total_questoes}Q`)}) — o sistema lerá automaticamente apenas as questões ativas desta prova.<br />` : ''}
    <strong>Dica para o Word:</strong> insira a imagem PNG baixada no rodapé do seu documento mantendo a proporção (redimensione sempre pelo canto) e deixe os 4 quadrados pretos dos cantos totalmente visíveis sem encostar em bordas coloridas.
  </div>

  <div class="card-frame" id="card-preview">
    ${svgMarkup}
  </div>

  <script>
    (function () {
      const svgEl = document.getElementById('semed-card-svg');
      const fileBase = ${JSON.stringify(safeFileBase)};
      const pngW = ${pngW};
      const pngH = ${pngH};

      function getSvgSource() {
        const serializer = new XMLSerializer();
        let src = serializer.serializeToString(svgEl);
        if (!src.includes('xmlns="http://www.w3.org/2000/svg"')) {
          src = src.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        }
        return '<?xml version="1.0" encoding="UTF-8"?>\\n' + src;
      }

      document.getElementById('btn-dl-svg').addEventListener('click', function () {
        const blob = new Blob([getSvgSource()], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileBase + '.svg';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });

      document.getElementById('btn-dl-png').addEventListener('click', function () {
        const btn = this;
        btn.disabled = true;
        btn.textContent = 'Gerando PNG 300 DPI...';
        const svgBlob = new Blob([getSvgSource()], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = function () {
          const canvas = document.createElement('canvas');
          canvas.width = pngW;
          canvas.height = pngH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, pngW, pngH);
          ctx.drawImage(img, 0, 0, pngW, pngH);
          URL.revokeObjectURL(url);

          canvas.toBlob(function (pngBlob) {
            if (pngBlob) {
              const dlUrl = URL.createObjectURL(pngBlob);
              const a = document.createElement('a');
              a.href = dlUrl;
              a.download = fileBase + '.png';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(dlUrl);
            }
            btn.disabled = false;
            btn.textContent = 'Baixar Imagem PNG (300 DPI p/ Word)';
          }, 'image/png');
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          btn.disabled = false;
          btn.textContent = 'Baixar Imagem PNG (300 DPI p/ Word)';
          alert('Não foi possível gerar o PNG neste navegador. Utilize o botão Baixar SVG Vetorial.');
        };
        img.src = url;
      });
    })();
  </script>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) {
    alert('Permita pop-ups para abrir e baixar a imagem do Cartão-Resposta SEMED.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function openLegacyA4SheetWindow(prova, areas, { escolaNome = '', turmaNome = '', alunoNome = '' } = {}) {
  const geom = buildTemplateGeometry(prova.total_questoes, prova.alternativas_qtd, {
    layoutCartaoId: prova.layout_cartao_id,
    areas
  });
  const areasLegend = areas.length > 1
    ? areas.map((a) => `Q${String(a.inicio).padStart(2, '0')}–Q${String(a.fim).padStart(2, '0')} ${a.nome}`).join(' • ')
    : '';

  const pageW = 210;
  const pageH = 297;
  const fidX = 14;
  const fidY = 17.5;
  const fidW = 182;
  const fidH = 262;
  const markerSize = 10;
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
    .toolbar { display: flex; gap: 10px; align-items: center; color: #F8FAFC; font-size: 14px; }
    .btn {
      display: inline-flex; align-items: center; gap: 7px; padding: 10px 18px;
      border-radius: 8px; border: 0; background: #4F6EF7; color: #fff; font-weight: 700; cursor: pointer;
    }
    .a4-sheet { width: 210mm; height: 297mm; background: #FFFFFF; box-shadow: 0 10px 35px rgba(0,0,0,0.45); overflow: hidden; }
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
    <button class="btn" onclick="window.print()">Imprimir / Salvar PDF A4</button>
  </div>
  <div class="a4-sheet">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pageW} ${pageH}" width="210mm" height="297mm">
      <rect x="${tlX}" y="${tlY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${tlX + 2}" y="${tlY + 2}" width="${markerSize - 4}" height="${markerSize - 4}" fill="#FFFFFF" />
      <rect x="${tlX + 3.6}" y="${tlY + 3.6}" width="${markerSize - 7.2}" height="${markerSize - 7.2}" fill="#000000" />
      <rect x="${trX}" y="${trY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${blX}" y="${blY}" width="${markerSize}" height="${markerSize}" fill="#000000" />
      <rect x="${brX}" y="${brY}" width="${markerSize}" height="${markerSize}" fill="#000000" />

      <rect x="26" y="14" width="158" height="58" rx="2.5" fill="#F8FAFC" stroke="#0F172A" stroke-width="0.5" />
      <text x="31" y="22" font-size="4.6" font-weight="800" fill="#0F172A">ZENSUS — CARTÃO-RESPOSTA OFICIAL (${esc(geom.templateId)})</text>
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

      ${questionsSvg}
      <text x="105" y="287" text-anchor="middle" font-size="2.8" fill="#64748B">Zensus • Layout ${esc(geom.templateId)} • Mantenha os 4 marcadores de canto visíveis no escaneamento</text>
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
