// ============================================================================
// Interface Fullscreen de Câmera OMR em Tempo Real (AR Overlay + Auto-Registro)
// - Loop contínuo (~6 FPS) desenhando os 4 cantos e bolhas lidas sobre o vídeo
//   com correção exata de `object-fit: cover`
// - Auto-registro após 3 frames estáveis sem ambiguidade (inclui branco/anulada)
// - Botão "Registrar o que foi lido" (captura parcial/assistida) + Modo Foto
// - Proteção contra vazamento de câmera e limpeza imediata de buffers RAM
// ============================================================================

import { esc, getProvaAreas, showToast } from '../utils.js';
import { icon } from '../icons.js';
import { isSemedLayout } from './templates.js';
import {
  analyzeOmrFrame,
  createOmrLiveScratch,
  disposeOmrLiveScratch,
  processOmrSource
} from './omr-engine.js';

let activeScannerCleanup = null;

export function closeActiveOmrScanner() {
  if (typeof activeScannerCleanup === 'function') {
    const fn = activeScannerCleanup;
    activeScannerCleanup = null;
    fn();
  }
}

export function openOmrScanner({ alunoNome, prova, onResult, onSwitchManual, onCancel }) {
  closeActiveOmrScanner();

  const areas = getProvaAreas(prova);
  const isSemed = isSemedLayout(prova?.layout_cartao_id);
  const totalQ = Number(prova?.total_questoes || 20);
  const omrConfig = {
    totalQuestoes: totalQ,
    alternativasQtd: Number(prova?.alternativas_qtd || 4),
    layoutCartaoId: prova?.layout_cartao_id || '',
    areas
  };

  const root = document.createElement('div');
  root.className = 'omr-fullscreen';
  root.innerHTML = `
    <div class="omr-topbar">
      <button class="btn btn-ghost btn-sm" id="omr-back-btn">${icon('arrow-left', { size: 15 })} Voltar</button>
      <div style="text-align:center;min-width:0;flex:1;">
        <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(alunoNome)}</div>
        <div style="font-size:11px;color:#94A3B8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${esc(prova.titulo)} • ${totalQ}Q (${omrConfig.alternativasQtd === 5 ? 'A–E' : 'A–D'})
        </div>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-sm btn-icon" id="omr-torch-btn" style="display:none;" title="Lanterna">${icon('flashlight', { size: 16 })}</button>
        <label class="btn btn-sm" title="Usar foto ou galeria" style="cursor:pointer;">
          ${icon('image', { size: 15 })} Foto
          <input type="file" id="omr-file-input" accept="image/*" capture="environment" style="display:none;" />
        </label>
      </div>
    </div>

    <div class="omr-stage" id="omr-stage">
      <video class="omr-video" id="omr-video" playsinline autoplay muted></video>
      <canvas class="omr-overlay-canvas" id="omr-overlay-canvas"></canvas>
      <div class="omr-live-pill" id="omr-live-pill">
        <span class="omr-live-dot"></span>
        <span id="omr-live-pill-text">Iniciando leitura em tempo real...</span>
      </div>
      <div class="omr-guide-box ${isSemed ? 'landscape' : ''}" id="omr-guide-box">
        <div class="omr-corner tl"></div>
        <div class="omr-corner tr"></div>
        <div class="omr-corner bl"></div>
        <div class="omr-corner br"></div>
        <div class="omr-tl-tag">ALVO CANTO SUP. ESQ.</div>
      </div>
    </div>

    <div class="omr-bottombar" style="flex-wrap:wrap;justify-content:space-between;">
      <button class="btn btn-sm" id="omr-manual-btn">${icon('edit', { size: 14 })} Manual</button>
      <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:170px;">
        <div style="display:flex;align-items:center;gap:10px;justify-content:center;">
          <button class="omr-shutter" id="omr-capture-btn" aria-label="Capturar cartão-resposta" title="Capturar agora"></button>
          <button class="btn btn-sm btn-warning" id="omr-partial-btn" style="display:none;" title="Registrar o que o leitor já identificou e revisar o restante manualmente">
            ${icon('check-circle', { size: 14 })} <span id="omr-partial-label">Registrar leitura</span>
          </button>
        </div>
        <span id="omr-status-hint" style="font-size:11px;color:#94A3B8;font-weight:700;text-align:center;">
          ${isSemed ? 'Enquadre a Folha de Respostas (4 marcadores pretos)' : 'Alinhe os 4 marcadores pretos nos cantos'}
        </span>
      </div>
      <div style="min-width:74px;text-align:right;font-size:10.5px;color:#94A3B8;">
        ${isSemed ? 'SEMED 2×20' : `A4 • ${esc(prova.layout_cartao_id || '')}`}
      </div>
    </div>
  `;

  document.body.appendChild(root);

  let stream = null;
  let videoTrack = null;
  let torchOn = false;
  let disposed = false;
  let capturing = false;
  let liveTimer = null;

  let stableStreak = 0;
  let lastSignature = '';
  let lastCorners = null;
  let lastDetectedLive = null;
  let missedFrames = 0;

  const liveScratch = createOmrLiveScratch();

  const stageEl = root.querySelector('#omr-stage');
  const videoEl = root.querySelector('#omr-video');
  const overlayCanvas = root.querySelector('#omr-overlay-canvas');
  const overlayCtx = overlayCanvas.getContext('2d');
  const guideBox = root.querySelector('#omr-guide-box');
  const livePill = root.querySelector('#omr-live-pill');
  const livePillText = root.querySelector('#omr-live-pill-text');
  const torchBtn = root.querySelector('#omr-torch-btn');
  const statusHint = root.querySelector('#omr-status-hint');
  const partialBtn = root.querySelector('#omr-partial-btn');
  const partialLabel = root.querySelector('#omr-partial-label');

  const cleanup = () => {
    disposed = true;
    if (liveTimer) {
      clearTimeout(liveTimer);
      liveTimer = null;
    }
    disposeOmrLiveScratch(liveScratch);
    if (overlayCanvas) {
      overlayCanvas.width = 0;
      overlayCanvas.height = 0;
    }
    if (activeScannerCleanup === cleanup) {
      activeScannerCleanup = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    root.remove();
  };
  activeScannerCleanup = cleanup;

  function clearOverlay() {
    if (!overlayCanvas || !overlayCtx) return;
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  }

  function drawArOverlay(liveRes) {
    if (!stageEl || !overlayCanvas || !overlayCtx || !liveRes?.detected) {
      clearOverlay();
      return;
    }

    const stageW = stageEl.clientWidth || 1;
    const stageH = stageEl.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(stageW * dpr);
    const targetH = Math.round(stageH * dpr);
    if (overlayCanvas.width !== targetW || overlayCanvas.height !== targetH) {
      overlayCanvas.width = targetW;
      overlayCanvas.height = targetH;
    }

    overlayCtx.save();
    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    overlayCtx.clearRect(0, 0, stageW, stageH);

    // Transformação exata do `object-fit: cover` para alinhamento pixel a pixel
    const vidW = liveRes.srcW || videoEl.videoWidth || stageW;
    const vidH = liveRes.srcH || videoEl.videoHeight || stageH;
    const coverScale = Math.max(stageW / vidW, stageH / vidH);
    const offsetX = (stageW - vidW * coverScale) / 2;
    const offsetY = (stageH - vidH * coverScale) / 2;
    const toStage = (pt) => ({
      x: pt.x * coverScale + offsetX,
      y: pt.y * coverScale + offsetY
    });

    const tl = toStage(liveRes.corners.tl);
    const tr = toStage(liveRes.corners.tr);
    const br = toStage(liveRes.corners.br);
    const bl = toStage(liveRes.corners.bl);

    const allClear = liveRes.ambiguousCount === 0;
    const strokeMain = allClear ? '#22C55E' : '#F59E0B';

    // Polígono dos 4 marcadores detectados
    overlayCtx.strokeStyle = strokeMain;
    overlayCtx.lineWidth = 3;
    overlayCtx.beginPath();
    overlayCtx.moveTo(tl.x, tl.y);
    overlayCtx.lineTo(tr.x, tr.y);
    overlayCtx.lineTo(br.x, br.y);
    overlayCtx.lineTo(bl.x, bl.y);
    overlayCtx.closePath();
    overlayCtx.stroke();

    // Pontos dos 4 cantos (TL destacado em azul)
    [
      { pt: tl, color: '#3B82F6' },
      { pt: tr, color: strokeMain },
      { pt: br, color: strokeMain },
      { pt: bl, color: strokeMain }
    ].forEach(({ pt, color }) => {
      overlayCtx.fillStyle = color;
      overlayCtx.beginPath();
      overlayCtx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      overlayCtx.fill();
    });

    // Bolhas identificadas ao vivo
    overlayCtx.lineWidth = 2.5;
    for (const b of liveRes.overlayBubbles || []) {
      const p = toStage(b);
      const r = Math.max(4, b.r * coverScale);
      if (b.status === 'marked') {
        overlayCtx.strokeStyle = '#22C55E';
        overlayCtx.fillStyle = 'rgba(34, 197, 94, 0.28)';
      } else if (b.status === 'double') {
        overlayCtx.strokeStyle = '#EF4444';
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.28)';
      } else {
        overlayCtx.strokeStyle = '#F59E0B';
        overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.24)';
      }
      overlayCtx.beginPath();
      overlayCtx.arc(p.x, p.y, r, 0, Math.PI * 2);
      overlayCtx.fill();
      overlayCtx.stroke();
    }

    overlayCtx.restore();
  }

  function maxCornerMovement(c1, c2) {
    if (!c1 || !c2) return Infinity;
    return Math.max(
      Math.hypot(c1.tl.x - c2.tl.x, c1.tl.y - c2.tl.y),
      Math.hypot(c1.tr.x - c2.tr.x, c1.tr.y - c2.tr.y),
      Math.hypot(c1.br.x - c2.br.x, c1.br.y - c2.br.y),
      Math.hypot(c1.bl.x - c2.bl.x, c1.bl.y - c2.bl.y)
    );
  }

  function buildFallbackResultFromLive(liveRes) {
    return {
      templateId: liveRes.templateId,
      rotationDeg: liveRes.rotationDeg || 0,
      rotated180: liveRes.rotationDeg === 180,
      uncertainCount: liveRes.uncertainCount || 0,
      ambiguousCount: liveRes.ambiguousCount || 0,
      doubleMarkedCount: liveRes.doubleMarkedCount || 0,
      blankCount: liveRes.blankCount || 0,
      extraMarkedSlots: [],
      respostas: liveRes.respostas || [],
      previewDataUrl: ''
    };
  }

  function finalizeCapture(sourceEl, { fallbackLive = null, isAuto = false, allowLowerHalfFallback = false } = {}) {
    if (disposed || capturing) return;
    capturing = true;
    if (liveTimer) {
      clearTimeout(liveTimer);
      liveTimer = null;
    }
    livePill.className = 'omr-live-pill ok';
    livePillText.textContent = isAuto ? 'Leitura estável! Registrando em HD...' : 'Processando leitura óptica em HD...';
    statusHint.textContent = 'Finalizando leitura...';

    if (isAuto && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(60); } catch { /* ignora */ }
    }

    setTimeout(() => {
      if (disposed) return;
      try {
        const result = processOmrSource(sourceEl, {
          ...omrConfig,
          allowLowerHalfFallback
        });
        cleanup();
        onResult(result);
      } catch (err) {
        if (fallbackLive && Array.isArray(fallbackLive.respostas) && fallbackLive.respostas.length > 0) {
          const fallbackRes = buildFallbackResultFromLive(fallbackLive);
          cleanup();
          onResult(fallbackRes);
          return;
        }
        capturing = false;
        stableStreak = 0;
        statusHint.textContent = err.message;
        livePill.className = 'omr-live-pill warn';
        livePillText.textContent = 'Ajuste o enquadramento e tente novamente';
        showToast(err.message, 'danger', 4500);
        scheduleLiveLoop(260);
      }
    }, 35);
  }

  function runLiveTick() {
    if (disposed || capturing) return;
    if (!videoEl.videoWidth || videoEl.readyState < 2) {
      scheduleLiveLoop(200);
      return;
    }

    try {
      const res = analyzeOmrFrame(videoEl, omrConfig, liveScratch);
      if (res.detected) {
        missedFrames = 0;
        lastDetectedLive = res;
        drawArOverlay(res);

        const sig = res.respostas.map((r) => r.marcada).join('|');
        const movePx = maxCornerMovement(res.corners, lastCorners);
        lastCorners = res.corners;

        // Habilita botão de captura parcial assim que o cartão é detectado
        partialBtn.style.display = 'inline-flex';
        partialLabel.textContent = `Registrar (${res.confidentCount}/${totalQ} ok)`;

        if (res.ambiguousCount === 0) {
          guideBox.classList.remove('partial');
          guideBox.classList.add('aligned');
          if (sig === lastSignature && movePx < 28) {
            stableStreak++;
          } else {
            stableStreak = 1;
            lastSignature = sig;
          }

          livePill.className = 'omr-live-pill ok';
          const extras = [];
          if (res.blankCount > 0) extras.push(`${res.blankCount} em branco`);
          if (res.doubleMarkedCount > 0) extras.push(`${res.doubleMarkedCount} anulada(s)`);
          const extraTxt = extras.length > 0 ? ` • ${extras.join(', ')}` : '';
          livePillText.textContent = `Cartão alinhado (${stableStreak}/3)${extraTxt}`;
          statusHint.textContent = 'Mantenha firme — registro automático em andamento...';

          if (stableStreak >= 3) {
            finalizeCapture(videoEl, { fallbackLive: res, isAuto: true, allowLowerHalfFallback: false });
            return;
          }
        } else {
          stableStreak = 0;
          lastSignature = sig;
          guideBox.classList.remove('aligned');
          guideBox.classList.add('partial');
          livePill.className = 'omr-live-pill warn';
          livePillText.textContent = `${res.confidentCount}/${totalQ} lidas • ${res.ambiguousCount} em dúvida (amarelo)`;
          statusHint.textContent = 'Aproxime/melhore a luz ou toque em "Registrar" para ajustar manualmente';
        }
      } else {
        missedFrames++;
        stableStreak = 0;
        lastSignature = '';
        lastCorners = null;
        clearOverlay();
        guideBox.classList.remove('aligned', 'partial');
        livePill.className = 'omr-live-pill';
        livePillText.textContent = res.reason || 'Encaixe os 4 marcadores pretos na moldura';
        statusHint.textContent = isSemed
          ? 'Aponte para a Folha de Respostas (LP + MAT)'
          : 'Alinhe os 4 marcadores pretos nos cantos';
        if (missedFrames >= 10) {
          lastDetectedLive = null;
          partialBtn.style.display = 'none';
        }
      }
    } catch {
      // Ignora erro transitório de frame de vídeo
    }

    scheduleLiveLoop(160);
  }

  function scheduleLiveLoop(delayMs = 160) {
    if (disposed || capturing) return;
    liveTimer = setTimeout(runLiveTick, delayMs);
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      livePillText.textContent = 'Câmera indisponível — use o botão Foto';
      statusHint.textContent = 'Câmera indisponível neste navegador — use o botão Foto acima.';
      return;
    }
    try {
      const obtainedStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      if (disposed) {
        obtainedStream.getTracks().forEach((t) => t.stop());
        return;
      }

      stream = obtainedStream;
      videoEl.srcObject = stream;
      await videoEl.play();

      videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        const caps = videoTrack.getCapabilities();
        if (caps && caps.torch) {
          torchBtn.style.display = 'inline-flex';
        }
      }
      livePillText.textContent = 'Leitura ao vivo ativa — enquadre os 4 marcadores';
      statusHint.textContent = 'Ao estabilizar todas as questões, registra automaticamente';
      scheduleLiveLoop(250);
    } catch {
      if (disposed) return;
      livePill.className = 'omr-live-pill warn';
      livePillText.textContent = 'Sem acesso à câmera — use Foto ou Manual';
      statusHint.textContent = 'Permissão da câmera negada — use Foto ou Manual.';
      showToast('Não foi possível abrir a câmera ao vivo. Use "Foto" ou "Manual".', 'warning');
    }
  }

  torchBtn.addEventListener('click', async () => {
    if (!videoTrack) return;
    try {
      torchOn = !torchOn;
      await videoTrack.applyConstraints({ advanced: [{ torch: torchOn }] });
      torchBtn.classList.toggle('btn-warning', torchOn);
    } catch {
      showToast('Lanterna não suportada neste dispositivo.', 'warning');
    }
  });

  root.querySelector('#omr-capture-btn').addEventListener('click', () => {
    if (!videoEl.videoWidth) {
      showToast('Câmera não iniciada. Utilize o botão Foto.', 'warning');
      return;
    }
    finalizeCapture(videoEl, { fallbackLive: lastDetectedLive, isAuto: false, allowLowerHalfFallback: false });
  });

  partialBtn.addEventListener('click', () => {
    if (!videoEl.videoWidth && !lastDetectedLive) return;
    finalizeCapture(videoEl, { fallbackLive: lastDetectedLive, isAuto: false, allowLowerHalfFallback: false });
  });

  root.querySelector('#omr-file-input').addEventListener('change', (ev) => {
    const input = ev.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      finalizeCapture(img, { fallbackLive: null, isAuto: false, allowLowerHalfFallback: true });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('Erro ao carregar a imagem selecionada.', 'danger');
    };
    img.src = url;
  });

  root.querySelector('#omr-back-btn').addEventListener('click', () => {
    cleanup();
    if (onCancel) onCancel();
  });

  root.querySelector('#omr-manual-btn').addEventListener('click', () => {
    cleanup();
    if (onSwitchManual) onSwitchManual();
  });

  startCamera();
}
