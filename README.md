# Z-read SEMED — Sistema de Monitoramento de Provas Municipais

Aplicação web responsiva (**PWA mobile-first** para leitura óptica por câmera OMR e lançamento manual em sala de aula; **desktop** para painéis gerenciais, homologação SEMED e auditoria) integrada a **Google Sheets** + **Google Apps Script**.

## Estrutura do Projeto

- `frontend-pwa/` — Aplicação web estática pronta para **GitHub Pages**, **Cloudflare Pages**, **Vercel** ou **Firebase Hosting** (todos os caminhos são relativos `./`).
- `backend-gas/` — **Ignorada no `.gitignore`** por segurança para repositórios públicos. Contém `Code.gs` e o guia `README_DEPLOY_GAS.md`.

## Recursos Principais
- **Modo Escuro de Alto Contraste** (com alternância opcional para Modo Claro Diurno) + menu lateral retrátil dinâmico por perfil (`ADM`, `TECNICO_SEMED`, `ESCOLA`) + barra de navegação inferior no celular.
- **Provas configuráveis:** padrão de **4 alternativas (`A–D`)** com opção de **5 (`A–E`)** e quantidade de questões digitável (padrão **20**, de `1` a `60`), com anulação pela banca e pesos.
- **Correção Híbrida:**
  - **OMR por Câmera (Client-side):** 4 marcadores com canto superior esquerdo assimétrico (imune a rotação 180°), homografia, limiar relativo híbrido, lanterna condicional e fallback para foto nativa.
  - **Lançamento Manual:** bolinhas virtuais (`A–D` ou `A–E`), `Em Branco`, `Anulada` (2+ marcações do aluno) e bloqueio de conclusão incompleta com contador de pendências.
- **Duas Tabelas de Resultados & Homologação:**
  - `ESCOLA` envia para `Resultados_Enviados` (`PENDENTE_APROVACAO`).
  - `TECNICO_SEMED` e `ADM` homologam (individual ou turma inteira em lote) para `Resultados_Oficiais`, ou lançam **direto em `Resultados_Oficiais`**.
  - Alunos `AUSENTE` fecham a coleta da turma e compõem a Taxa de Participação sem entrar como nota `0` na média dos presentes.
- **Offline-First (`IndexedDB`):** download prévio de turmas para zona rural, fila local de envio em lote e detecção de conflito (`CONFLITO_JA_APROVADO`).
- **Auditoria (`Logs_Auditoria`):** registro append-only no servidor; consulta, filtros e exportação exclusivos para `ADM`.

## Como Publicar no GitHub Pages (Repositório Público com Segurança)
1. Verifique que `.gitignore` mantém `backend-gas/` fora do commit (`git status` não deve exibir `backend-gas/`).
2. Configure `DEFAULT_API_URL` em `frontend-pwa/js/config.js` com a URL `/exec` do seu Apps Script (ou informe pela tela de Login).
3. Publique a pasta `frontend-pwa/` no GitHub Pages (ou copie o conteúdo de `frontend-pwa/` para a branch `gh-pages` / raiz).
4. Para testar localmente com câmera e ES Modules, sirva `frontend-pwa/` com um servidor HTTP local (ex.: `npx serve frontend-pwa` ou `python -m http.server 8080 --directory frontend-pwa`).
