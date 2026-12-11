#!/usr/bin/env bash
# ==============================================================================
# OpenJarvis — Slim Branch Split Script (main / arquivo / repo-page)
# ==============================================================================
# Prepares the 3-branch Git strategy so `main` stays safely below Google AI
# Studio's 1,000-file import limit without losing documentation, academic
# benchmarks, examples, or the GitHub Pages portal:
#
#   1. `arquivo`   — Snapshot preserving full docs/, mkdocs.yml, examples/,
#                    academic evals datasets/scorers, hybrid agents, and their
#                    tests before slimming `main`.
#   2. `repo-page` — Dedicated branch for GitHub Pages Portal deployment
#                    (.github/workflows/pages.yml).
#   3. `main`      — Slim production codebase (Python + Rust + Tauri Desktop +
#                    consolidated CLI helpers & frontend tests).
#
# Usage:
#   bash scripts/prepare-slim-branches.sh --dry-run   # preview only
#   bash scripts/prepare-slim-branches.sh             # apply locally (no push)
# ==============================================================================
set -euo pipefail

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Erro: execute este script na raiz do clone Git completo do OpenJarvis." >&2
  exit 1
fi

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
BEFORE_COUNT="$(git ls-files | wc -l | tr -d ' ')"

echo "==> Branch atual: ${CURRENT_BRANCH}"
echo "==> Arquivos rastreados antes da limpeza: ${BEFORE_COUNT}"

if [[ "${DRY_RUN}" == "false" ]] && [[ -n "$(git status --porcelain)" ]]; then
  echo "Erro: há alterações não commitadas no working tree. Faça commit ou stash antes." >&2
  exit 1
fi

# Paths archived exclusively on branch `arquivo` (Level 1)
ARCHIVE_PATHS=(
  "docs"
  "mkdocs.yml"
  "examples"
  "src/openjarvis/agents/hybrid"
  "src/openjarvis/evals/datasets"
  "src/openjarvis/evals/scorers"
  "src/openjarvis/evals/configs"
  "src/openjarvis/evals/execution"
  "src/openjarvis/evals/environments"
  "src/openjarvis/evals/comparison"
  "src/openjarvis/evals/trackers"
  "src/openjarvis/evals/tests"
  "src/openjarvis/evals/backends/external"
  "src/openjarvis/evals/backends/tb_agent.py"
  "src/openjarvis/evals/backends/terminalbench_native.py"
  "src/openjarvis/evals/__main__.py"
  "tests/agents/hybrid"
  "tests/evals"
)

# Superseded Level 2 files (removed only when consolidated replacements exist)
SUPERSEDED_FRONTEND_TESTS=(
  "frontend/src/lib/agent-schedule.test.ts"
  "frontend/src/lib/chat-telemetry.test.ts"
  "frontend/src/lib/message-text.test.ts"
  "frontend/src/lib/model-capabilities.test.ts"
  "frontend/src/lib/polyfills.test.ts"
  "frontend/src/lib/timezone.test.ts"
  "frontend/src/lib/tool-call.test.ts"
  "frontend/src/lib/store.models.test.ts"
  "frontend/src/lib/store.stream-ownership.test.ts"
  "frontend/src/lib/store.tool-call-repair.test.ts"
  "frontend/src/lib/api.auth.test.ts"
  "frontend/src/lib/api.memory.test.ts"
  "frontend/src/lib/connectors-api.auth.test.ts"
)

SUPERSEDED_CLI_FILES=(
  "src/openjarvis/cli/_analytics_consent.py"
  "src/openjarvis/cli/_banner.py"
  "src/openjarvis/cli/_chat_banner.py"
  "src/openjarvis/cli/_chat_notifications.py"
  "src/openjarvis/cli/_first_run.py"
  "src/openjarvis/cli/_install_detect.py"
  "src/openjarvis/cli/_presets.py"
  "src/openjarvis/cli/_screen.py"
  "src/openjarvis/cli/_tool_names.py"
  "src/openjarvis/cli/hints.py"
  "src/openjarvis/cli/auth_cmd.py"
  "src/openjarvis/cli/gateway_cmd.py"
  "src/openjarvis/cli/tool_cmd.py"
  "src/openjarvis/cli/tunnel_cmd.py"
  "src/openjarvis/cli/workflow_cmd.py"
  "src/openjarvis/cli/add_cmd.py"
  "src/openjarvis/cli/pearl_cmd.py"
  "src/openjarvis/cli/registry_cmd.py"
  "src/openjarvis/cli/vault_cmd.py"
)

if [[ "${DRY_RUN}" == "true" ]]; then
  echo ""
  echo "[DRY-RUN] Preview das ações:"
  echo "  1) Criar/atualizar branch 'arquivo' a partir de ${CURRENT_BRANCH} (preserva tudo)."
  echo "  2) Criar/atualizar branch 'repo-page' a partir de ${CURRENT_BRANCH} (GitHub Pages)."
  echo "  3) Copiar docs/assets/OpenJarvis_Architecture.png -> assets/OpenJarvis_Architecture.png (se necessário)."
  REMOVABLE=0
  for p in "${ARCHIVE_PATHS[@]}"; do
    if [[ -e "${p}" ]]; then
      CNT="$(git ls-files "${p}" | wc -l | tr -d ' ')"
      REMOVABLE=$((REMOVABLE + CNT))
      echo "     - Removeria de main (arquivado em arquivo): ${p} (${CNT} arquivo(s))"
    fi
  done
  ESTIMATED=$((BEFORE_COUNT - REMOVABLE))
  echo ""
  echo "[DRY-RUN] Estimativa após Level 1: ~${ESTIMATED} arquivos rastreados (antes: ${BEFORE_COUNT})."
  exit 0
fi

# 1. Preserve complete tree on branch `arquivo`
echo "==> Criando/atualizando branch 'arquivo' com o histórico completo..."
git branch -f arquivo HEAD

# 2. Preserve portal diagram in assets/ before removing docs/
if [[ -f "docs/assets/OpenJarvis_Architecture.png" && ! -f "assets/OpenJarvis_Architecture.png" ]]; then
  cp "docs/assets/OpenJarvis_Architecture.png" "assets/OpenJarvis_Architecture.png"
  git add "assets/OpenJarvis_Architecture.png"
fi

# 3. Create/update dedicated GitHub Pages branch `repo-page`
echo "==> Criando/atualizando branch 'repo-page' para o GitHub Pages..."
git branch -f repo-page HEAD

# 4. Remove Level 1 archived paths from current branch (`main`)
echo "==> Removendo pastas arquivadas (Nível 1) do branch ${CURRENT_BRANCH}..."
for p in "${ARCHIVE_PATHS[@]}"; do
  if [[ -e "${p}" ]]; then
    git rm -rf --quiet --ignore-unmatch "${p}"
  fi
done

# 5. Remove superseded Level 2 files only if consolidated modules are present
if [[ -f "frontend/src/lib/pure-utils.test.ts" && -f "frontend/src/lib/store.test.ts" && -f "frontend/src/lib/api-clients.test.ts" ]]; then
  for f in "${SUPERSEDED_FRONTEND_TESTS[@]}"; do
    [[ -f "${f}" ]] && git rm -f --quiet --ignore-unmatch "${f}"
  done
fi

if [[ -f "src/openjarvis/cli/_ui_helpers.py" && -f "src/openjarvis/cli/_ops_cmds.py" && -f "src/openjarvis/cli/_extra_cmds.py" ]]; then
  for f in "${SUPERSEDED_CLI_FILES[@]}"; do
    [[ -f "${f}" ]] && git rm -f --quiet --ignore-unmatch "${f}"
  done
fi

AFTER_COUNT="$(git ls-files | wc -l | tr -d ' ')"
SAVED=$((BEFORE_COUNT - AFTER_COUNT))

echo ""
echo "=============================================================================="
echo "Concluído localmente!"
echo "  Antes : ${BEFORE_COUNT} arquivos rastreados"
echo "  Depois: ${AFTER_COUNT} arquivos rastreados (-${SAVED} arquivos)"
echo "=============================================================================="
if (( AFTER_COUNT >= 1000 )); then
  echo "AVISO: Ainda >= 1000 arquivos. Consolide testes unitários em tests/ antes de reimportar no AI Studio."
else
  HEADROOM=$((1000 - AFTER_COUNT))
  echo "OK: ${HEADROOM} arquivos abaixo do teto de 1.000 arquivos do Google AI Studio!"
fi

echo ""
echo "Próximos passos sugeridos:"
echo "  1) Revisar e commitar em ${CURRENT_BRANCH}:"
echo "       git status"
echo "       git commit -m \"chore: archive docs/examples/academic evals to arquivo and slim main\""
echo "  2) Publicar os 3 branches no GitHub:"
echo "       git push -u origin arquivo"
echo "       git push -u origin repo-page"
echo "       git push origin ${CURRENT_BRANCH}"
echo "  3) No GitHub:"
echo "       - Settings -> Pages: Source = GitHub Actions"
echo "       - Settings -> Environments -> github-pages: autorizar branch 'repo-page'"
echo "         (o workflow pages.yml publica automaticamente a partir de repo-page)."
