/* ============================================================
   data.js — Gerenciamento de Dados e Persistência (localStorage)
   ObraSyncFC — Módulo de Dados
   ============================================================ */

'use strict';

/**
 * Módulo de dados responsável por:
 * - CRUD de projetos
 * - Registro de metadados de modelos IFC
 * - Persistência de status de obra por GlobalId
 * - Agregação para dashboard
 * - Exportação JSON
 */
const Data = (() => {

  // ── Chaves do localStorage ──────────────────────────────────
  const KEYS = {
    PROJECTS: 'obrasynfc_v1_projects',
    MODELS:   'obrasynfc_v1_models',
    STATUS:   'obrasynfc_v1_status'
  };

  // ── Cores dos status para uso no Three.js ─────────────────
  const STATUS_COLORS = {
    'Não iniciado': '#4b6088',   // azul-acinzentado (neutro)
    'Em execução':  '#f97316',   // laranja
    'Concluído':    '#10b981'    // verde esmeralda
  };

  const STATUS_LIST = ['Não iniciado', 'Em execução', 'Concluído'];

  // ────────────────────────────────────────────────────────────
  // HELPERS DE STORAGE
  // ────────────────────────────────────────────────────────────

  /**
   * Carrega um objeto do localStorage.
   * Retorna {} em caso de erro ou chave inexistente.
   */
  function load(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      console.warn(`[Data] Erro ao carregar "${key}":`, e);
      return {};
    }
  }

  /**
   * Persiste um objeto no localStorage.
   */
  function save(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn(`[Data] Erro ao salvar "${key}":`, e);
    }
  }

  // ────────────────────────────────────────────────────────────
  // PROJETOS
  // ────────────────────────────────────────────────────────────

  /** Retorna todos os projetos como objeto { id: projeto } */
  function getProjects() {
    return load(KEYS.PROJECTS);
  }

  /**
   * Cria um novo projeto.
   * @param {string} name - Nome do projeto
   * @param {string} description - Descrição opcional
   * @returns {Object} Projeto criado
   */
  function createProject(name, description = '') {
    const projects = getProjects();
    const id = `proj_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

    projects[id] = {
      id,
      name: name.trim(),
      description: description.trim(),
      createdAt: new Date().toISOString(),
      models: []
    };

    save(KEYS.PROJECTS, projects);
    console.log(`[Data] Projeto criado: ${name} (${id})`);
    return projects[id];
  }

  /**
   * Exclui um projeto e todos seus dados associados.
   * @param {string} projectId
   */
  function deleteProject(projectId) {
    const projects = getProjects();
    if (!projects[projectId]) return;

    const projectName = projects[projectId].name;
    delete projects[projectId];
    save(KEYS.PROJECTS, projects);

    // Remove modelos do projeto
    const models = load(KEYS.MODELS);
    Object.keys(models).forEach(key => {
      if (models[key].projectId === projectId) delete models[key];
    });
    save(KEYS.MODELS, models);

    console.log(`[Data] Projeto excluído: ${projectName} (${projectId})`);
  }

  /**
   * Retorna um projeto por ID.
   * @param {string} projectId
   * @returns {Object|null}
   */
  function getProject(projectId) {
    const projects = getProjects();
    return projects[projectId] || null;
  }

  // ────────────────────────────────────────────────────────────
  // MODELOS IFC (metadados — o arquivo binário NÃO é persistido)
  // ────────────────────────────────────────────────────────────

  /** Retorna todos os metadados de modelos */
  function getAllModels() {
    return load(KEYS.MODELS);
  }

  /**
   * Registra metadados de um modelo IFC carregado.
   * @param {string} projectId
   * @param {string} modelKey - Chave única gerada pelo app
   * @param {string} modelName - Nome amigável
   * @param {string} fileName - Nome original do arquivo
   * @returns {Object} Metadados do modelo
   */
  function registerModel(projectId, modelKey, modelName, fileName) {
    const models = load(KEYS.MODELS);

    models[modelKey] = {
      modelKey,
      projectId,
      modelName,
      fileName,
      elementCount: 0,
      uploadedAt: new Date().toISOString()
    };

    save(KEYS.MODELS, models);

    // Adiciona referência no projeto
    const projects = getProjects();
    if (projects[projectId]) {
      if (!Array.isArray(projects[projectId].models)) {
        projects[projectId].models = [];
      }
      if (!projects[projectId].models.includes(modelKey)) {
        projects[projectId].models.push(modelKey);
      }
      save(KEYS.PROJECTS, projects);
    }

    console.log(`[Data] Modelo registrado: ${modelName} (${modelKey})`);
    return models[modelKey];
  }

  /**
   * Atualiza a contagem de elementos de um modelo.
   * @param {string} modelKey
   * @param {number} count
   */
  function updateModelElementCount(modelKey, count) {
    const models = load(KEYS.MODELS);
    if (models[modelKey]) {
      models[modelKey].elementCount = count;
      save(KEYS.MODELS, models);
    }
  }

  /**
   * Remove um modelo e seus dados associados.
   * @param {string} modelKey
   */
  function removeModel(modelKey) {
    const models = load(KEYS.MODELS);
    const model = models[modelKey];
    if (!model) return;

    // Remove referência do projeto
    const projects = getProjects();
    const proj = projects[model.projectId];
    if (proj && Array.isArray(proj.models)) {
      proj.models = proj.models.filter(k => k !== modelKey);
      save(KEYS.PROJECTS, projects);
    }

    delete models[modelKey];
    save(KEYS.MODELS, models);
    console.log(`[Data] Modelo removido: ${modelKey}`);
  }

  /**
   * Retorna todos os modelos de um projeto.
   * @param {string} projectId
   * @returns {Array} Lista de metadados de modelos
   */
  function getModelsForProject(projectId) {
    const models = load(KEYS.MODELS);
    return Object.values(models).filter(m => m.projectId === projectId);
  }

  // ────────────────────────────────────────────────────────────
  // STATUS DE OBRA
  // ────────────────────────────────────────────────────────────

  /**
   * Retorna todo o mapa de status.
   * Chave: `${modelKey}::${globalId}`
   * @returns {Object}
   */
  function getStatusMap() {
    return load(KEYS.STATUS);
  }

  /**
   * Atribui um status a um elemento.
   * Usa GlobalId como chave para garantir persistência entre sessões.
   *
   * @param {string} globalId - GlobalId do elemento IFC
   * @param {string} modelKey - Chave do modelo
   * @param {string} status - 'Não iniciado' | 'Em execução' | 'Concluído'
   * @param {Object} elementMeta - Dados extras do elemento (tipo, nome, etc.)
   * @returns {Object} Status salvo
   */
  function setStatus(globalId, modelKey, status, elementMeta = {}) {
    if (!STATUS_LIST.includes(status)) {
      console.warn(`[Data] Status inválido: ${status}`);
      return null;
    }

    const statusMap = getStatusMap();
    const key = buildStatusKey(globalId, modelKey);

    statusMap[key] = {
      globalId,
      modelKey,
      status,
      updatedAt: new Date().toISOString(),
      ...elementMeta
    };

    save(KEYS.STATUS, statusMap);
    console.log(`[Data] Status atualizado: ${globalId} → ${status}`);
    return statusMap[key];
  }

  /**
   * Retorna o status de um elemento específico.
   * @param {string} globalId
   * @param {string} modelKey
   * @returns {Object|null}
   */
  function getStatus(globalId, modelKey) {
    const statusMap = getStatusMap();
    const key = buildStatusKey(globalId, modelKey);
    return statusMap[key] || null;
  }

  /**
   * Retorna todos os status de um projeto.
   * @param {string} projectId
   * @returns {Object} Subset do mapa de status
   */
  function getStatusForProject(projectId) {
    const models = getModelsForProject(projectId);
    const modelKeys = new Set(models.map(m => m.modelKey));
    const statusMap = getStatusMap();

    const result = {};
    Object.entries(statusMap).forEach(([key, val]) => {
      if (modelKeys.has(val.modelKey)) {
        result[key] = val;
      }
    });
    return result;
  }

  /**
   * Monta a chave de status no formato padrão.
   * @private
   */
  function buildStatusKey(globalId, modelKey) {
    return `${modelKey}::${globalId}`;
  }

  // ────────────────────────────────────────────────────────────
  // DASHBOARD / AGREGAÇÃO
  // ────────────────────────────────────────────────────────────

  /**
   * Agrega estatísticas para o dashboard.
   *
   * @param {Array} elements - Lista de elementos do viewer
   * @param {Object} statusMap - Mapa de status atual
   * @returns {Object} Estatísticas agregadas
   *
   * Formato retornado:
   * {
   *   total: number,
   *   byStatus: { 'Não iniciado': N, 'Em execução': N, 'Concluído': N },
   *   byType:   { 'IfcWall': N, ... },
   *   byModel:  { 'modelName': N, ... },
   *   percentages: { 'Não iniciado': %, ... }
   * }
   */
  function aggregateDashboard(elements, statusMap) {
    const stats = {
      total: elements.length,
      byStatus: {
        'Não iniciado': 0,
        'Em execução':  0,
        'Concluído':    0
      },
      byType:  {},
      byModel: {}
    };

    elements.forEach(el => {
      // Determina status atual do elemento
      const key = buildStatusKey(el.globalId, el.modelKey);
      const statusEntry = statusMap[key];
      const status = statusEntry ? statusEntry.status : 'Não iniciado';

      // Acumula por status
      if (stats.byStatus[status] !== undefined) {
        stats.byStatus[status]++;
      } else {
        stats.byStatus['Não iniciado']++;
      }

      // Acumula por tipo
      const type = el.type || 'Desconhecido';
      stats.byType[type] = (stats.byType[type] || 0) + 1;

      // Acumula por modelo
      const modelName = el.modelName || 'Sem modelo';
      stats.byModel[modelName] = (stats.byModel[modelName] || 0) + 1;
    });

    // Calcula porcentagens
    stats.percentages = {};
    Object.entries(stats.byStatus).forEach(([status, count]) => {
      stats.percentages[status] = stats.total > 0
        ? Math.round((count / stats.total) * 100)
        : 0;
    });

    return stats;
  }

  /**
   * Exporta todos os elementos + status no formato JSON para o dashboard.
   *
   * Formato por elemento:
   * {
   *   globalId, tipo, nome, modelo, status, atualizadoEm
   * }
   *
   * @param {Array} elements
   * @param {Object} statusMap
   * @returns {Array}
   */
  function exportToJSON(elements, statusMap) {
    return elements.map(el => {
      const key = buildStatusKey(el.globalId, el.modelKey);
      const statusEntry = statusMap[key];

      return {
        globalId:     el.globalId,
        tipo:         el.type,
        nome:         el.name,
        modelo:       el.modelName,
        status:       statusEntry ? statusEntry.status : 'Não iniciado',
        atualizadoEm: statusEntry ? statusEntry.updatedAt : null
      };
    });
  }

  // ────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ────────────────────────────────────────────────────────────
  return {
    // Projetos
    getProjects,
    createProject,
    deleteProject,
    getProject,

    // Modelos
    getAllModels,
    registerModel,
    updateModelElementCount,
    removeModel,
    getModelsForProject,

    // Status
    getStatusMap,
    setStatus,
    getStatus,
    getStatusForProject,

    // Dashboard
    aggregateDashboard,
    exportToJSON,

    // Constantes
    STATUS_COLORS,
    STATUS_LIST
  };

})();
