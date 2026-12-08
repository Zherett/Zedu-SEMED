// ============================================================================
// Interface Fullscreen de Câmera OMR com Moldura Guia, Lanterna e Fallback Foto
// Inclui proteção contra vazamento de câmera (disposed) e reset de input file
// ============================================================================

import { esc, showToast } from '../utils.js';
import { icon } from '../icons.js';
import { processOmrSource } from './omr-engine.js';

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

  const root = document.createElement('div');
  root.className = 'omr-fullscreen';
  root.innerHTML = `
    <div class="omr-topbar">
      <button class="btn btn-ghost btn-sm" id="omr-back-btn">${icon('arrow-left', { size: 15 })} Voltar</button>
      <div style="text-align:center;min-width:0;flex:1;">
        <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(alunoNome)}</div>
        <div style="font-size:11px;color:#94A3B8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${esc(prova.titulo)} • ${prova.total_questoes}Q (${prova.alternativas_qtd === 5 ? 'A–E' : 'A–D'})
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

    <div class="omr-stage">
      <video class="omr-video" id="omr-video" playsinline autoplay muted></video>
      <div class="omr-guide-box" id="omr-guide-box">
        <div class="omr-corner tl"></div>
        <div class="omr-corner tr"></div>
        <div class="omr-corner bl"></div>
        <div class="omr-corner br"></div>
        <div class="omr-tl-tag">ALVO CANTO SUP. ESQ.</div>
      </div>
    </div>

    <div class="omr-bottombar">
      <button class="btn btn-sm" id="omr-manual-btn">${icon('edit', { size: 14 })} Manual</button>
      <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
        <button class="omr-shutter" id="omr-capture-btn" aria-label="Capturar cartão-resposta"></button>
        <span id="omr-status-hint" style="font-size:11px;color:#94A3B8;font-weight:700;">
          Alinhe os 4 marcadores pretos nos cantos
        </span>
      </div>
      <div style="width:82px;text-align:right;font-size:11px;color:#94A3B8;">
        A4 • ${esc(prova.layout_cartao_id || '')}
      </div>
    </div>
  `;

  document.body.appendChild(root);

  let stream = null;
  let videoTrack = null;
  let torchOn = false;
  let disposed = false;

  const videoEl = root.querySelector('#omr-video');
  const torchBtn = root.querySelector('#omr-torch-btn');
  const statusHint = root.querySelector('#omr-status-hint');

  const cleanup = () => {
    disposed = true;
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

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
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

      // Se o usuário fechou o scanner antes da permissão resolver, desliga a câmera imediatamente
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
      statusHint.textContent = 'Câmera pronta — enquadre os 4 cantos e toque para capturar';
    } catch {
      if (disposed) return;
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

  const handleCaptureElement = (el) => {
    statusHint.textContent = 'Processando leitura óptica...';
    setTimeout(() => {
      if (disposed) return;
      try {
        const result = processOmrSource(el, {
          totalQuestoes: Number(prova.total_questoes || 20),
          alternativasQtd: Number(prova.alternativas_qtd || 4)
        });
        cleanup();
        onResult(result);
      } catch (err) {
        statusHint.textContent = err.message;
        showToast(err.message, 'danger', 5000);
      }
    }, 30);
  };

  root.querySelector('#omr-capture-btn').addEventListener('click', () => {
    if (!videoEl.videoWidth) {
      showToast('Câmera não iniciada. Utilize o botão Foto.', 'warning');
      return;
    }
    handleCaptureElement(videoEl);
  });

  root.querySelector('#omr-file-input').addEventListener('change', (ev) => {
    const input = ev.target;
    const file = input.files?.[0];
    input.value = ''; // Permite re-selecionar/retirar foto mesmo após erro
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      handleCaptureElement(img);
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
