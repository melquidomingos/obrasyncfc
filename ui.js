/* ============================================================
   ui.js — Renderização da Interface e Manipulação do DOM
   ObraSyncFC — Módulo de UI
   ============================================================ */

'use strict';

/**
 * Módulo UI — responsável por:
 * - Renderizar listas de projetos e modelos
 * - Atualizar painel de propriedades
 * - Controlar indicadores de status
 * - Renderizar tabela de elementos com filtros
 * - Atualizar dashboard de KPIs
 * - Exibir toasts e indicadores de progresso
 * - Abrir/fechar modais
 */
const UI = (() => {

  // ────────────────────────────────────────────────────────────
  // LISTA DE PROJETOS
  // ────────────────────────────────────────────────────────────

  /**
   * Renderiza a lista de projetos na sidebar esquerda.
   *
   * @param {Object} projects - Mapa { id: projeto }
   * @param {string|null} currentProjectId - Projeto ativo
   * @param {Object} callbacks - { onSelect(id), onDelete(id) }
   */
  function renderProjectsList(projects, currentProjectId, callbacks) {
    const container = document.getElementById('projectsList');
    container.innerHTML = '';

    const list = Object.values(projects);

    if (list.length === 0) {
      container.innerHTML = '<div class="empty-hint">Nenhum projeto criado.<br>Clique em + para criar.</div>';
      return;
    }

    list.forEach(project => {
      const isActive = project.id === currentProjectId;
      const el = document.createElement('div');
      el.className = `project-item${isActive ? ' active' : ''}`;
      el.dataset.id = project.id;

      el.innerHTML = `
        <div class="project-item-content">
          <div class="project-item-name">${esc(project.name)}</div>
          ${project.description
            ? `<div class="project-item-desc">${esc(project.description)}</div>`
            : ''}
        </div>
        <button class="btn-danger-sm proj-del-btn" title="Excluir projeto">
          <svg width="10" height="10" viewBox="0 0 10 10"><line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      `;

      // Clique no corpo → selecionar projeto
      el.querySelector('.project-item-content').addEventListener('click', () => {
        callbacks.onSelect(project.id);
      });

      // Clique no ×  → excluir (com confirmação)
      el.querySelector('.proj-del-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Excluir o projeto "${project.name}"?\nTodos os dados de status serão mantidos para reimportação.`)) {
          callbacks.onDelete(project.id);
        }
      });

      container.appendChild(el);
    });
  }

  // ────────────────────────────────────────────────────────────
  // LISTA DE MODELOS IFC
  // ────────────────────────────────────────────────────────────

  /**
   * Renderiza a lista de modelos IFC do projeto selecionado.
   *
   * @param {Array} models - Lista de metadados de modelos
   * @param {Object} callbacks - { onToggleVisibility(key), onRemove(key) }
   */
  function renderModelsList(models, callbacks) {
    const container = document.getElementById('modelsList');
    container.innerHTML = '';

    if (models.length === 0) {
      container.innerHTML = '<div class="empty-hint">Nenhum modelo carregado.<br>Clique em + para adicionar arquivos IFC.</div>';
      return;
    }

    models.forEach(model => {
      const el = document.createElement('div');
      el.className = 'model-item';
      el.id = `mi_${model.modelKey}`;

      el.innerHTML = `
        <button class="model-vis-btn" data-key="${esc(model.modelKey)}" title="Mostrar/Ocultar modelo">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
            <circle cx="7.5" cy="7.5" r="2.5" stroke="currentColor" stroke-width="1.4"/>
            <path d="M1 7.5C2.5 4 4.8 2 7.5 2s5 2 6.5 5.5C12.5 11 10.2 13 7.5 13S2.5 11 1 7.5z" stroke="currentColor" stroke-width="1.4" fill="none"/>
          </svg>
        </button>
        <div class="model-item-info">
          <div class="model-item-name">${esc(model.modelName)}</div>
          <div class="model-item-meta" id="mc_${model.modelKey}">
            ${model.elementCount ? `${model.elementCount} elementos` : '…'}
          </div>
        </div>
        <span class="model-status-dot loading" id="msd_${model.modelKey}" title="Carregando..."></span>
        <button class="btn-danger-sm" data-remove="${esc(model.modelKey)}" title="Remover modelo">
          <svg width="10" height="10" viewBox="0 0 10 10"><line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      `;

      el.querySelector('.model-vis-btn').addEventListener('click', () => {
        callbacks.onToggleVisibility(model.modelKey);
      });

      el.querySelector('[data-remove]').addEventListener('click', () => {
        if (confirm(`Remover o modelo "${model.modelName}" da cena?\nOs dados de status serão mantidos.`)) {
          callbacks.onRemove(model.modelKey);
        }
      });

      container.appendChild(el);
    });
  }

  /**
   * Atualiza o indicador de status de um modelo na lista.
   * @param {string} modelKey
   * @param {'loading'|'loaded'|'error'} status
   * @param {number|null} elementCount
   */
  function setModelLoadStatus(modelKey, status, elementCount = null) {
    const dot = document.getElementById(`msd_${modelKey}`);
    if (dot) {
      dot.className = `model-status-dot ${status}`;
      dot.title = status === 'loading' ? 'Carregando...'
                : status === 'loaded'  ? 'Carregado'
                :                       'Erro ao carregar';
    }

    if (elementCount !== null) {
      const meta = document.getElementById(`mc_${modelKey}`);
      if (meta) meta.textContent = `${elementCount} elementos`;
    }
  }

  /**
   * Atualiza o ícone de visibilidade de um modelo.
   * @param {string} modelKey
   * @param {boolean} visible
   */
  function setModelVisibilityState(modelKey, visible) {
    const item = document.getElementById(`mi_${modelKey}`);
    if (!item) return;
    item.classList.toggle('hidden-model', !visible);

    const btn = item.querySelector('.model-vis-btn');
    if (btn) btn.style.opacity = visible ? '1' : '0.4';
  }

  // ────────────────────────────────────────────────────────────
  // PAINEL DE PROPRIEDADES
  // ────────────────────────────────────────────────────────────

  /**
   * Renderiza as propriedades de um elemento selecionado.
   *
   * @param {Object|null} props - Propriedades retornadas pelo Viewer
   * @param {string|null} currentStatus - Status atual do elemento
   */
  function renderProperties(props, currentStatus) {
    const panel         = document.getElementById('propertiesPanel');
    const statusSection = document.getElementById('statusSection');

    if (!props) {
      panel.innerHTML = `
        <div class="no-selection">
          <div class="no-sel-icon">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none" opacity="0.3">
              <circle cx="16" cy="16" r="12" stroke="currentColor" stroke-width="2"/>
              <path d="M12 12l8 8M20 12l-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <span>Clique em um elemento<br>no modelo 3D</span>
        </div>
      `;
      statusSection.style.display = 'none';
      return;
    }

    const badgeClass = statusBadgeClass(currentStatus);
    const badgeLabel = currentStatus || 'Não iniciado';

    panel.innerHTML = `
      <div class="prop-header">
        <div class="prop-type">${esc(props.type)}</div>
        <span class="status-badge status-badge-${badgeClass}">${esc(badgeLabel)}</span>
      </div>

      <table class="prop-table">
        <tr>
          <td class="prop-key">GlobalId</td>
          <td class="prop-val mono" title="${esc(props.globalId)}">${esc(shortenId(props.globalId))}</td>
        </tr>
        <tr>
          <td class="prop-key">Nome</td>
          <td class="prop-val">${esc(props.name)}</td>
        </tr>
        <tr>
          <td class="prop-key">Tipo</td>
          <td class="prop-val">${esc(props.type)}</td>
        </tr>
        ${props.objectType ? `
        <tr>
          <td class="prop-key">Obj. Tipo</td>
          <td class="prop-val">${esc(props.objectType)}</td>
        </tr>` : ''}
        ${props.description ? `
        <tr>
          <td class="prop-key">Descrição</td>
          <td class="prop-val">${esc(props.description)}</td>
        </tr>` : ''}
        <tr>
          <td class="prop-key">Modelo</td>
          <td class="prop-val">${esc(props.modelName)}</td>
        </tr>
        <tr>
          <td class="prop-key">ExpressID</td>
          <td class="prop-val mono">${props.expressID}</td>
        </tr>
      </table>
    `;

    // Mostra seção de status e atualiza botão ativo
    statusSection.style.display = 'block';
    document.querySelectorAll('.status-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.status === badgeLabel);
    });
  }

  // ────────────────────────────────────────────────────────────
  // DASHBOARD
  // ────────────────────────────────────────────────────────────

  /**
   * Atualiza os KPIs do dashboard no topbar.
   * @param {Object} stats - Retorno de Data.aggregateDashboard()
   */
  function updateDashboard(stats) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    const pNone  = stats.percentages['Não iniciado'] || 0;
    const pProg  = stats.percentages['Em execução']  || 0;
    const pDone  = stats.percentages['Concluído']     || 0;

    set('statTotal',      stats.total);
    set('statNotStarted', stats.total ? `${pNone}%` : '–');
    set('statInProgress', stats.total ? `${pProg}%` : '–');
    set('statCompleted',  stats.total ? `${pDone}%` : '–');

    // Barra de progresso tripartida
    const setW = (id, w) => {
      const el = document.getElementById(id);
      if (el) el.style.width = `${w}%`;
    };

    setW('pbDone', pDone);
    setW('pbProg', pProg);
    setW('pbNone', pNone);
  }

  // ────────────────────────────────────────────────────────────
  // RESUMO DE ELEMENTOS (sidebar direita)
  // ────────────────────────────────────────────────────────────

  /**
   * Renderiza o resumo visual de elementos na sidebar direita.
   * @param {Object} stats
   */
  function renderElementSummary(stats) {
    const container = document.getElementById('elementSummary');
    if (!container) return;

    if (stats.total === 0) {
      container.innerHTML = '<div class="empty-hint">Nenhum elemento carregado</div>';
      return;
    }

    const pNone = stats.percentages['Não iniciado'] || 0;
    const pProg = stats.percentages['Em execução']  || 0;
    const pDone = stats.percentages['Concluído']     || 0;

    // Top 6 tipos por contagem
    const topTypes = Object.entries(stats.byType)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const maxTypeCount = topTypes.length ? topTypes[0][1] : 1;

    // Top 4 modelos
    const modelEntries = Object.entries(stats.byModel).slice(0, 4);

    container.innerHTML = `
      <!-- Barra de progresso -->
      <div class="summary-bar-wrap">
        <div class="summary-bar">
          <div class="bar-done" style="width:${pDone}%"></div>
          <div class="bar-prog" style="width:${pProg}%"></div>
          <div class="bar-none" style="width:${pNone}%"></div>
        </div>
        <div class="summary-bar-legend">
          <span class="legend-item">
            <span class="legend-dot" style="background:var(--s-done)"></span>${pDone}% concluído
          </span>
          <span class="legend-item">
            <span class="legend-dot" style="background:var(--s-prog)"></span>${pProg}% em execução
          </span>
        </div>
      </div>

      <!-- Tipos mais frequentes -->
      ${topTypes.length ? `
        <div class="summary-types-title">POR TIPO</div>
        ${topTypes.map(([type, count]) => `
          <div class="type-row">
            <span class="type-name">${esc(type.replace('IFC', ''))}</span>
            <div class="type-bar-wrap">
              <div class="type-bar-fill" style="width:${Math.round((count / maxTypeCount) * 100)}%"></div>
            </div>
            <span class="type-count">${count}</span>
          </div>
        `).join('')}
      ` : ''}

      <!-- Por modelo -->
      ${modelEntries.length > 1 ? `
        <div class="summary-types-title" style="margin-top:12px">POR MODELO</div>
        ${modelEntries.map(([model, count]) => `
          <div class="model-stat-row">
            <span class="model-stat-name" title="${esc(model)}">${esc(model)}</span>
            <span class="model-stat-count">${count}</span>
          </div>
        `).join('')}
      ` : ''}
    `;
  }

  // ────────────────────────────────────────────────────────────
  // TABELA DE ELEMENTOS
  // ────────────────────────────────────────────────────────────

  /**
   * Renderiza a tabela de elementos com os dados filtrados.
   *
   * @param {Array}  elements  - Lista de elementos
   * @param {Object} statusMap - Mapa de status
   * @param {Array}  types     - Tipos únicos para popular o select
   */
  function renderTable(elements, statusMap, types = []) {
    const tbody    = document.getElementById('elementsTableBody');
    const countEl  = document.getElementById('tableCount');
    const typeSelect = document.getElementById('tableTypeFilter');

    if (!tbody) return;

    // Popula select de tipos (apenas se houver opções novas)
    if (types.length && typeSelect) {
      const current = new Set(Array.from(typeSelect.options).map(o => o.value));
      types.forEach(t => {
        if (!current.has(t)) {
          const opt = document.createElement('option');
          opt.value = t;
          opt.textContent = t.replace('IFC', '');
          typeSelect.appendChild(opt);
        }
      });
    }

    if (countEl) countEl.textContent = `${elements.length} elementos`;

    // Renderiza linhas
    const fragment = document.createDocumentFragment();

    elements.forEach(el => {
      const key        = `${el.modelKey}::${el.globalId}`;
      const statusData = statusMap[key];
      const status     = statusData ? statusData.status : 'Não iniciado';
      const badgeClass = statusBadgeClass(status);

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="mono" title="${esc(el.globalId)}">${esc(shortenId(el.globalId))}</td>
        <td>${esc(el.type.replace('IFC', ''))}</td>
        <td title="${esc(el.name)}">${esc(truncate(el.name, 28))}</td>
        <td title="${esc(el.modelName)}">${esc(truncate(el.modelName, 20))}</td>
        <td><span class="status-badge status-badge-${badgeClass}">${esc(status)}</span></td>
      `;

      fragment.appendChild(tr);
    });

    tbody.innerHTML = '';
    tbody.appendChild(fragment);
  }

  // ────────────────────────────────────────────────────────────
  // PROGRESSO
  // ────────────────────────────────────────────────────────────

  /**
   * Exibe a barra de progresso na sidebar.
   * @param {string} message
   * @param {boolean} indeterminate
   */
  function showProgress(message, indeterminate = true) {
    const block = document.getElementById('progressBlock');
    const label = document.getElementById('progressLabel');
    const fill  = document.getElementById('progressFill');
    const pct   = document.getElementById('progressPct');

    block.style.display = 'block';
    label.textContent   = message;

    if (indeterminate) {
      fill.style.width = '100%';
      fill.classList.add('indeterminate');
      if (pct) pct.textContent = '';
    } else {
      fill.classList.remove('indeterminate');
    }
  }

  /**
   * Oculta a barra de progresso.
   */
  function hideProgress() {
    const block = document.getElementById('progressBlock');
    const fill  = document.getElementById('progressFill');
    block.style.display = 'none';
    fill.classList.remove('indeterminate');
  }

  // ────────────────────────────────────────────────────────────
  // MODAIS
  // ────────────────────────────────────────────────────────────

  function showModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'flex';
  }

  function hideModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  }

  // ────────────────────────────────────────────────────────────
  // TOAST NOTIFICATIONS
  // ────────────────────────────────────────────────────────────

  /**
   * Exibe uma notificação toast.
   * @param {string} message
   * @param {'success'|'error'|'info'} type
   * @param {number} duration - ms
   */
  function toast(message, type = 'info', duration = 3500) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;

    container.appendChild(el);

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 350);
    }, duration);
  }

  // ────────────────────────────────────────────────────────────
  // HELPERS
  // ────────────────────────────────────────────────────────────

  /**
   * Escapa HTML para evitar XSS.
   */
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Trunca texto longo.
   */
  function truncate(str, maxLen) {
    if (!str || str.length <= maxLen) return str || '';
    return str.slice(0, maxLen - 1) + '…';
  }

  /**
   * Encurta um GlobalId IFC para exibição compacta.
   * GlobalIds IFC têm 22 caracteres; mostra os primeiros e últimos.
   */
  function shortenId(id) {
    if (!id || id.length <= 14) return id || '';
    return `${id.slice(0, 8)}…${id.slice(-4)}`;
  }

  /**
   * Mapeia status para classe CSS.
   */
  function statusBadgeClass(status) {
    if (status === 'Concluído')    return 'done';
    if (status === 'Em execução')  return 'progress';
    return 'none';
  }

  // ────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ────────────────────────────────────────────────────────────
  return {
    renderProjectsList,
    renderModelsList,
    setModelLoadStatus,
    setModelVisibilityState,
    renderProperties,
    updateDashboard,
    renderElementSummary,
    renderTable,
    showProgress,
    hideProgress,
    showModal,
    hideModal,
    toast,
    esc,
    statusBadgeClass
  };

})();
