/* ============================================================
   app.js — Orquestrador Principal da Aplicação ObraSyncFC
   Conecta os módulos: Data ↔ Viewer ↔ UI
   ============================================================ */

'use strict';

const App = (() => {

  // ── Estado Global ───────────────────────────────────────────
  let currentProjectId = null;
  let allElements      = [];
  let pendingUploads   = 0;

  // ────────────────────────────────────────────────────────────
  // INICIALIZAÇÃO
  // ────────────────────────────────────────────────────────────

  async function init() {
    console.log('[App] Inicializando ObraSyncFC...');

    try {
      const ready = await Viewer.init('ifcCanvas');
      console.log(ready ? '[App] Viewer pronto.' : '[App] Viewer com restrições.');
    } catch (err) {
      console.error('[App] Falha viewer:', err);
      UI.toast('Erro ao inicializar o visualizador 3D.', 'error');
    }

    Viewer.setOnElementSelected(onElementSelected);
    bindEvents();
    renderProjects();

    const saved = sessionStorage.getItem('obrasynfc_active_project');
    if (saved && Data.getProject(saved)) openProject(saved);

    console.log('[App] Pronto!');
  }

  // ────────────────────────────────────────────────────────────
  // EVENT LISTENERS
  // ────────────────────────────────────────────────────────────

  function bindEvents() {

    // Botões de novo projeto (sidebar + welcome)
    ['btnNewProject', 'btnNewProjectWelcome'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openNewProjectModal);
    });

    // Confirmar criação de projeto
    const btnCreate = document.getElementById('btnCreateProject');
    if (btnCreate) btnCreate.addEventListener('click', handleCreateProject);

    // Enter no input de nome
    const nameInput = document.getElementById('projectNameInput');
    if (nameInput) nameInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') handleCreateProject();
    });

    // Fechar modal projeto
    const btnCloseProj = document.getElementById('btnCloseProject');
    if (btnCloseProj) btnCloseProj.addEventListener('click', () => UI.hideModal('projectModal'));

    // Fechar modal tabela
    const btnCloseTable = document.getElementById('btnCloseTable');
    if (btnCloseTable) btnCloseTable.addEventListener('click', () => UI.hideModal('tableModal'));

    // Clique no overlay fecha modal
    ['projectModal', 'tableModal'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', e => { if (e.target === el) UI.hideModal(id); });
    });

    // ESC fecha modais
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        ['projectModal', 'tableModal'].forEach(id => UI.hideModal(id));
      }
    });

    // Upload IFC via input file
    const ifcUpload = document.getElementById('ifcUpload');
    if (ifcUpload) {
      ifcUpload.addEventListener('change', e => {
        const files = Array.from(e.target.files);
        if (!currentProjectId) { UI.toast('Selecione um projeto primeiro.', 'warning'); ifcUpload.value=''; return; }
        if (files.length) handleIFCUpload(files);
        ifcUpload.value = '';
      });
    }

    // Drag & Drop no viewer
    const viewerWrap = document.getElementById('viewerWrap');
    if (viewerWrap) {
      viewerWrap.addEventListener('dragover', e => { e.preventDefault(); viewerWrap.classList.add('drag-over'); });
      viewerWrap.addEventListener('dragleave', () => viewerWrap.classList.remove('drag-over'));
      viewerWrap.addEventListener('drop', e => {
        e.preventDefault();
        viewerWrap.classList.remove('drag-over');
        if (!currentProjectId) { UI.toast('Selecione um projeto primeiro.', 'warning'); return; }
        const files = Array.from(e.dataTransfer.files).filter(f => /\.ifc$/i.test(f.name));
        if (files.length) handleIFCUpload(files);
        else UI.toast('Apenas arquivos .ifc são aceitos.', 'warning');
      });
    }

    // HUD: fit camera
    const btnFit = document.getElementById('btnFitView');
    if (btnFit) btnFit.addEventListener('click', () => { Viewer.fitCameraToScene(); UI.toast('Vista ajustada.', 'info'); });

    // HUD: toggle grid
    const btnGrid = document.getElementById('btnToggleGrid');
    if (btnGrid) btnGrid.addEventListener('click', () => {
      const v = Viewer.toggleGrid();
      btnGrid.classList.toggle('active', v);
    });

    // Abrir tabela
    const btnTable = document.getElementById('btnToggleTable');
    if (btnTable) btnTable.addEventListener('click', () => {
      if (!allElements.length) { UI.toast('Nenhum elemento carregado.', 'warning'); return; }
      openElementTable();
    });

    // Filtros da tabela
    ['tableSearch', 'tableTypeFilter', 'tableStatusFilter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', renderFilteredTable);
    });

    // Exportar JSON
    const btnExport = document.getElementById('btnExportJSON');
    if (btnExport) btnExport.addEventListener('click', handleExportJSON);

    // Status de obra — delegação
    document.addEventListener('click', e => {
      const btn = e.target.closest('.status-btn');
      if (btn && btn.dataset.status) handleStatusChange(btn.dataset.status);
    });
  }

  function openNewProjectModal() {
    const ni = document.getElementById('projectNameInput');
    const di = document.getElementById('projectDescInput');
    if (ni) ni.value = '';
    if (di) di.value = '';
    UI.showModal('projectModal');
    setTimeout(() => { if (ni) ni.focus(); }, 50);
  }

  // ────────────────────────────────────────────────────────────
  // PROJETOS
  // ────────────────────────────────────────────────────────────

  function renderProjects() {
    UI.renderProjectsList(Data.getProjects(), currentProjectId, {
      onSelect: id => openProject(id),
      onDelete: id => handleDeleteProject(id)
    });
  }

  function handleCreateProject() {
    const name = (document.getElementById('projectNameInput')?.value || '').trim();
    const desc = (document.getElementById('projectDescInput')?.value || '').trim();

    if (!name) { UI.toast('Digite um nome para o projeto.', 'warning'); return; }

    const project = Data.createProject(name, desc);
    UI.hideModal('projectModal');
    UI.toast(`Projeto "${project.name}" criado!`, 'success');
    renderProjects();
    openProject(project.id);
  }

  function openProject(projectId) {
    const project = Data.getProject(projectId);
    if (!project) { UI.toast('Projeto não encontrado.', 'error'); return; }

    currentProjectId = projectId;
    sessionStorage.setItem('obrasynfc_active_project', projectId);

    const badge = document.getElementById('currentProjectName');
    if (badge) badge.textContent = project.name;

    const modelsSection = document.getElementById('modelsSection');
    if (modelsSection) modelsSection.style.display = 'block';

    renderProjects();
    refreshModelsList();
    refreshDashboard();
    showViewerCanvas();

    console.log(`[App] Projeto: ${project.name}`);
    UI.toast(`Projeto "${project.name}" aberto.`, 'info');
  }

  function handleDeleteProject(projectId) {
    const project = Data.getProject(projectId);
    if (!project) return;
    if (projectId === currentProjectId) clearActiveProject();
    Data.deleteProject(projectId);
    renderProjects();
    UI.toast(`Projeto "${project.name}" excluído.`, 'info');
  }

  function clearActiveProject() {
    currentProjectId = null;
    allElements = [];
    sessionStorage.removeItem('obrasynfc_active_project');

    const badge = document.getElementById('currentProjectName');
    if (badge) badge.textContent = 'Nenhum projeto';

    const ms = document.getElementById('modelsSection');
    if (ms) ms.style.display = 'none';

    showWelcomeScreen();
    UI.renderModelsList([], {});
    UI.renderProperties(null, null);
    UI.updateDashboard({ total:0, byStatus:{'Não iniciado':0,'Em execução':0,'Concluído':0}, percentages:{} });
  }

  // ────────────────────────────────────────────────────────────
  // UPLOAD E CARREGAMENTO DE IFC
  // ────────────────────────────────────────────────────────────

  async function handleIFCUpload(files) {
    if (!currentProjectId) return;
    pendingUploads += files.length;
    UI.showProgress(`Carregando ${files.length} arquivo(s)...`);
    showViewerCanvas();

    for (const file of files) {
      await loadSingleIFC(file);
    }

    pendingUploads = Math.max(0, pendingUploads - files.length);
    if (!pendingUploads) UI.hideProgress();
    refreshModelsList();
    refreshDashboard();
    setTimeout(() => Viewer.fitCameraToScene(), 400);
  }

  async function loadSingleIFC(file) {
    const modelKey  = `mdl_${Date.now()}_${Math.random().toString(36).substr(2,5)}`;
    const modelName = file.name.replace(/\.ifc$/i, '');

    // Mostra modelo carregando na lista
    const saved = Data.getModelsForProject(currentProjectId);
    UI.renderModelsList([...saved, { modelKey, modelName, elementCount: 0 }], makeModelCallbacks());
    UI.setModelLoadStatus(modelKey, 'loading');

    console.log(`[App] Carregando: ${file.name}`);

    try {
      const buffer = await readFileAsArrayBuffer(file);
      const result = await Viewer.loadIFC(buffer, modelKey, modelName, currentProjectId);

      if (!result || result.elementCount === undefined) throw new Error('Retorno inesperado do parser IFC.');

      Data.registerModel(currentProjectId, modelKey, modelName, file.name);
      Data.updateModelElementCount(modelKey, result.elementCount || 0);
      allElements = Viewer.getAllElements(currentProjectId);
      applyPersistedStatusColors();

      UI.setModelLoadStatus(modelKey, 'loaded', result.elementCount || 0);
      UI.toast(`"${modelName}" — ${result.elementCount ?? 0} elementos.`, 'success');

    } catch (err) {
      console.error(`[App] Erro "${file.name}":`, err);
      UI.setModelLoadStatus(modelKey, 'error');
      UI.toast(`Erro: "${file.name}" — ${err.message}`, 'error');
    }
  }

  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload  = e  => resolve(e.target.result);
      r.onerror = () => reject(new Error('Falha na leitura do arquivo.'));
      r.readAsArrayBuffer(file);
    });
  }

  // ────────────────────────────────────────────────────────────
  // MODELOS
  // ────────────────────────────────────────────────────────────

  function makeModelCallbacks() {
    return {
      onToggleVisibility: key => { Viewer.toggleModelVisibility(key); refreshModelsList(); },
      onRemove: key => handleRemoveModel(key)
    };
  }

  function refreshModelsList() {
    if (!currentProjectId) return;
    const models = Data.getModelsForProject(currentProjectId);
    UI.renderModelsList(models, makeModelCallbacks());
    const info = Viewer.getLoadedModelsInfo();
    Object.entries(info).forEach(([k, v]) => UI.setModelVisibilityState(k, v.visible));
  }

  function handleRemoveModel(modelKey) {
    const model = Data.getAllModels()[modelKey];
    const name  = model?.modelName || modelKey;
    Viewer.removeModel(modelKey);
    Data.removeModel(modelKey);
    allElements = Viewer.getAllElements(currentProjectId);
    if (Viewer.selectedModelKey === modelKey) UI.renderProperties(null, null);
    refreshModelsList();
    refreshDashboard();
    UI.toast(`Modelo "${name}" removido.`, 'info');
  }

  // ────────────────────────────────────────────────────────────
  // SELEÇÃO DE ELEMENTOS
  // ────────────────────────────────────────────────────────────

  function onElementSelected(selection) {
    if (!selection) { UI.renderProperties(null, null); return; }

    const { expressID, modelKey, globalId, name, type } = selection;
    const props  = Viewer.getElementProperties(expressID, modelKey);
    const entry  = Data.getStatus(globalId, modelKey);
    const status = entry ? entry.status : 'Não iniciado';

    UI.renderProperties(props || { globalId, name, type, modelKey }, status);
    console.log(`[App] Selecionado: ${globalId} (${type}) — ${status}`);
  }

  // ────────────────────────────────────────────────────────────
  // STATUS DE OBRA
  // ────────────────────────────────────────────────────────────

  function handleStatusChange(newStatus) {
    const expressID = Viewer.selectedExpressID;
    const modelKey  = Viewer.selectedModelKey;

    if (!expressID || !modelKey) {
      UI.toast('Selecione um elemento no modelo 3D.', 'warning');
      return;
    }

    const props    = Viewer.getElementProperties(expressID, modelKey);
    const globalId = props?.globalId;
    if (!globalId) { UI.toast('GlobalId não encontrado.', 'error'); return; }

    Data.setStatus(globalId, modelKey, newStatus, {
      tipo: props.type, nome: props.name, modelo: props.modelName
    });

    Viewer.setElementColor(expressID, modelKey, Data.STATUS_COLORS[newStatus]);

    // Atualiza UI local
    document.querySelectorAll('.status-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.status === newStatus);
    });
    const badge = document.querySelector('.prop-header .status-badge');
    if (badge) {
      const cls = newStatus==='Concluído' ? 'done' : newStatus==='Em execução' ? 'progress' : 'none';
      badge.className = `status-badge status-badge-${cls}`;
      badge.textContent = newStatus;
    }

    refreshDashboard();

    const t = newStatus==='Concluído' ? 'success' : newStatus==='Em execução' ? 'warning' : 'info';
    UI.toast(`Status: "${newStatus}"`, t);
  }

  function applyPersistedStatusColors() {
    if (!currentProjectId) return;
    Viewer.applyStatusColors(Data.getStatusForProject(currentProjectId), Data.STATUS_COLORS);
  }

  // ────────────────────────────────────────────────────────────
  // DASHBOARD
  // ────────────────────────────────────────────────────────────

  function refreshDashboard() {
    const statusMap = currentProjectId ? Data.getStatusForProject(currentProjectId) : {};
    const stats     = Data.aggregateDashboard(allElements, statusMap);
    UI.updateDashboard(stats);
    UI.renderElementSummary(stats);
  }

  // ────────────────────────────────────────────────────────────
  // TABELA
  // ────────────────────────────────────────────────────────────

  function openElementTable() {
    const statusMap = currentProjectId ? Data.getStatusForProject(currentProjectId) : {};
    const types = [...new Set(allElements.map(e => e.type).filter(Boolean))].sort();
    UI.renderTable(allElements, statusMap, types);
    UI.showModal('tableModal');
  }

  function renderFilteredTable() {
    const search = (document.getElementById('tableSearch')?.value       || '').toLowerCase();
    const type   = (document.getElementById('tableTypeFilter')?.value   || '');
    const status = (document.getElementById('tableStatusFilter')?.value || '');
    const statusMap = currentProjectId ? Data.getStatusForProject(currentProjectId) : {};

    const filtered = allElements.filter(el => {
      if (type && el.type !== type) return false;
      if (status) {
        const st = statusMap[`${el.modelKey}::${el.globalId}`]?.status || 'Não iniciado';
        if (st !== status) return false;
      }
      if (search) {
        const h = [el.globalId, el.name, el.type, el.modelName].join(' ').toLowerCase();
        if (!h.includes(search)) return false;
      }
      return true;
    });

    const types = [...new Set(allElements.map(e => e.type).filter(Boolean))].sort();
    UI.renderTable(filtered, statusMap, types);
  }

  // ────────────────────────────────────────────────────────────
  // EXPORT JSON
  // ────────────────────────────────────────────────────────────

  function handleExportJSON() {
    if (!allElements.length) { UI.toast('Nenhum elemento para exportar.', 'warning'); return; }

    const statusMap = currentProjectId ? Data.getStatusForProject(currentProjectId) : {};
    const exported  = Data.exportToJSON(allElements, statusMap);
    const project   = Data.getProject(currentProjectId);
    const name      = (project?.name || 'export').replace(/[^\w-]/g, '_');
    const fileName  = `obrasynfc_${name}_${Date.now()}.json`;

    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);

    UI.toast(`Exportado: ${exported.length} elementos.`, 'success');
  }

  // ────────────────────────────────────────────────────────────
  // TELAS
  // ────────────────────────────────────────────────────────────

  function showViewerCanvas() {
    document.getElementById('welcomeScreen')?.classList.add('hidden');
    const c = document.getElementById('ifcCanvas');
    if (c) c.style.display = 'block';
    const h = document.getElementById('viewerHud');
    if (h) h.style.display = 'flex';
  }

  function showWelcomeScreen() {
    document.getElementById('welcomeScreen')?.classList.remove('hidden');
    const c = document.getElementById('ifcCanvas');
    if (c) c.style.display = 'none';
    const h = document.getElementById('viewerHud');
    if (h) h.style.display = 'none';
  }

  // ── API pública ─────────────────────────────────────────────
  return {
    init,
    get currentProjectId() { return currentProjectId; },
    get allElements()      { return allElements;       },
    refreshDashboard,
    exportJSON: handleExportJSON
  };

})();

// Bootstrap
document.addEventListener('DOMContentLoaded', () => {
  App.init().catch(err => console.error('[ObraSyncFC] Erro fatal:', err));
});
