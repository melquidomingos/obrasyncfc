/* ============================================================
   viewer.js — Gerenciamento da Cena 3D e Carregamento IFC
   ObraSyncFC — Módulo de Visualização

   Dependências:
   - Three.js (global: THREE)
   - Three.js OrbitControls (global: THREE.OrbitControls)
   - web-ifc (global: WebIFC)
   ============================================================ */

'use strict';

/**
 * Módulo Viewer — responsável por:
 * - Inicializar a cena Three.js
 * - Carregar e federar múltiplos arquivos IFC via web-ifc
 * - Renderizar geometrias IFC como malhas Three.js
 * - Raycasting para seleção de elementos
 * - Destaque visual de elementos selecionados
 * - Alteração de cor por status de obra
 * - Leitura de propriedades IFC (GlobalId, Nome, Tipo)
 */
const Viewer = (() => {

  // ── Estado privado ──────────────────────────────────────────
  let scene, camera, renderer, controls;
  let raycaster, mouse;
  let ifcApi = null;
  let gridHelper = null;
  let gridVisible = true;
  let isReady = false;

  /**
   * Mapa de modelos carregados.
   * modelKey → {
   *   modelID,         // ID do modelo no web-ifc
   *   group,           // THREE.Group com todas as malhas
   *   expressIDToMeshes, // Map<expressID, Mesh[]>
   *   expressIDToGlobalId, // Map<expressID, string>
   *   expressIDToName,    // Map<expressID, string>
   *   expressIDToType,    // Map<expressID, string>
   *   modelName,
   *   projectId,
   *   visible
   * }
   */
  const loadedModels = new Map();

  /** Lista plana de todas as malhas selecionáveis (para raycasting) */
  let selectableMeshes = [];

  /** Elemento atualmente selecionado */
  let selectedExpressID = null;
  let selectedModelKey  = null;
  let selectedMeshes    = [];

  /**
   * Guarda os materiais originais das malhas antes da seleção
   * WeakMap garante garbage collection automático
   */
  const originalMaterials = new WeakMap();

  /** Callback chamado ao selecionar um elemento */
  let onElementSelectedCallback = null;

  // ── Material de seleção ─────────────────────────────────────
  const SELECTION_COLOR = 0xf59e0b; // âmbar
  const selectionMaterial = new THREE.MeshLambertMaterial({
    color: SELECTION_COLOR,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  // ────────────────────────────────────────────────────────────
  // INICIALIZAÇÃO
  // ────────────────────────────────────────────────────────────

  /**
   * Inicializa a cena Three.js e o motor web-ifc.
   * Deve ser chamado uma vez ao iniciar a aplicação.
   *
   * @param {string} canvasId - ID do elemento <canvas>
   * @returns {Promise<boolean>}
   */
  async function init(canvasId) {
    const canvas = document.getElementById(canvasId);
    const container = canvas.parentElement;

    // ── Cena
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070b13);
    scene.fog = new THREE.Fog(0x070b13, 300, 800);

    // ── Câmera
    camera = new THREE.PerspectiveCamera(
      55,
      container.clientWidth / container.clientHeight,
      0.01,
      5000
    );
    camera.position.set(30, 20, 30);
    camera.lookAt(0, 0, 0);

    // ── Renderer
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true
    });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;

    // ── Iluminação
    setupLighting();

    // ── Controles de órbita
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping  = true;
    controls.dampingFactor  = 0.06;
    controls.screenSpacePanning = true;
    controls.minDistance    = 0.5;
    controls.maxDistance    = 2000;
    controls.maxPolarAngle  = Math.PI * 0.85;

    // ── Auxiliares de cena
    gridHelper = new THREE.GridHelper(300, 60, 0x1a2540, 0x111827);
    scene.add(gridHelper);

    const axesHelper = new THREE.AxesHelper(3);
    scene.add(axesHelper);

    // ── Raycaster
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    // ── Eventos
    canvas.addEventListener('click', onCanvasClick);
    window.addEventListener('resize', () => handleResize(container));

    // Observa mudanças de tamanho do container (layout dinâmico)
    const resizeObs = new ResizeObserver(() => handleResize(container));
    resizeObs.observe(container);

    // ── Loop de animação
    animate();

    // ── Inicializar web-ifc (carrega WASM)
    console.log('[Viewer] Inicializando web-ifc...');

    ifcApi = new WebIFC.IfcAPI();
    // Define o caminho do WASM (unpkg serve automaticamente)
    ifcApi.SetWasmPath('https://unpkg.com/web-ifc@0.0.46/');
    await ifcApi.Init();

    isReady = true;
    console.log('[Viewer] web-ifc pronto!');

    // Mostra canvas
    canvas.classList.add('ready');

    return true;
  }

  // ── Iluminação ───────────────────────────────────────────────
  function setupLighting() {
    // Luz ambiente suave
    const ambient = new THREE.AmbientLight(0xd0ddf5, 0.55);
    scene.add(ambient);

    // Luz direcional principal (simula sol)
    const dirLight = new THREE.DirectionalLight(0xfff0dd, 0.9);
    dirLight.position.set(80, 120, 60);
    scene.add(dirLight);

    // Luz de preenchimento (fill) oposta
    const fillLight = new THREE.DirectionalLight(0x8899cc, 0.35);
    fillLight.position.set(-60, -40, -80);
    scene.add(fillLight);

    // Luz de ponto fraca no centro
    const pointLight = new THREE.PointLight(0xffffff, 0.15, 400);
    pointLight.position.set(0, 50, 0);
    scene.add(pointLight);
  }

  // ── Loop de renderização ─────────────────────────────────────
  function animate() {
    requestAnimationFrame(animate);
    controls.update(); // necessário para amortecimento
    renderer.render(scene, camera);
  }

  // ── Redimensionamento ────────────────────────────────────────
  function handleResize(container) {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  // ────────────────────────────────────────────────────────────
  // CARREGAMENTO IFC
  // ────────────────────────────────────────────────────────────

  /**
   * Carrega um arquivo IFC e adiciona sua geometria à cena.
   *
   * @param {ArrayBuffer} buffer - Conteúdo binário do arquivo IFC
   * @param {string} modelKey - Chave única do modelo
   * @param {string} modelName - Nome amigável
   * @param {string} projectId - ID do projeto pai
   * @returns {Promise<{modelKey, elementCount}>}
   */
  async function loadIFC(buffer, modelKey, modelName, projectId) {
    if (!isReady) throw new Error('web-ifc não foi inicializado');

    console.log(`[Viewer] Carregando: ${modelName}`);

    const data = new Uint8Array(buffer);

    // Abre o modelo no parser web-ifc
    const modelID = ifcApi.OpenModel(data, {
      COORDINATE_TO_ORIGIN: true, // Normaliza coordenadas para a origem
      USE_FAST_BOOLS:       false  // Mais preciso
    });

    // Grupo Three.js que conterá todas as malhas deste modelo
    const group = new THREE.Group();
    group.name = modelKey;

    // Mapas de dados do modelo
    const expressIDToMeshes   = new Map();
    const expressIDToGlobalId = new Map();
    const expressIDToName     = new Map();
    const expressIDToType     = new Map();

    // ── Extrai e cria malhas para todas as geometrias ──────────
    streamGeometries(modelID, modelKey, modelName, group, expressIDToMeshes);

    // ── Extrai metadados (GlobalId, Nome, Tipo) ────────────────
    extractElementMetadata(modelID, expressIDToGlobalId, expressIDToName, expressIDToType);

    // Adiciona o grupo à cena
    scene.add(group);

    // Registra modelo no mapa interno
    loadedModels.set(modelKey, {
      modelID,
      group,
      expressIDToMeshes,
      expressIDToGlobalId,
      expressIDToName,
      expressIDToType,
      modelName,
      projectId,
      visible: true
    });

    // Atualiza lista de malhas selecionáveis
    rebuildSelectableMeshes();

    // Ajusta câmera para ver tudo
    fitCameraToScene();

    const elementCount = expressIDToMeshes.size;
    console.log(`[Viewer] ${modelName} carregado: ${elementCount} elementos com geometria`);

    return { modelKey, elementCount };
  }

  /**
   * Itera todas as malhas do modelo IFC e cria geometrias Three.js.
   * Usa StreamAllMeshes (síncrono) do web-ifc.
   * @private
   */
  function streamGeometries(modelID, modelKey, modelName, group, expressIDToMeshes) {
    ifcApi.StreamAllMeshes(modelID, (ifcMesh) => {
      const expressID    = ifcMesh.expressID;
      const placements   = ifcMesh.geometries;
      const meshList     = [];

      for (let i = 0; i < placements.size(); i++) {
        const placed = placements.get(i);

        try {
          // Obtém dados brutos de geometria
          const geom   = ifcApi.GetGeometry(modelID, placed.geometryExpressID);
          const verts   = ifcApi.GetVertexArray(geom.GetVertexData(),  geom.GetVertexDataSize());
          const indices = ifcApi.GetIndexArray( geom.GetIndexData(),   geom.GetIndexDataSize());

          // Libera memória WASM imediatamente
          geom.delete();

          if (!verts || verts.length === 0 || !indices || indices.length === 0) continue;

          // Converte verts interleaved (x,y,z,nx,ny,nz) em arrays separados
          const numVerts    = verts.length / 6;
          const positions   = new Float32Array(numVerts * 3);
          const normals     = new Float32Array(numVerts * 3);

          for (let v = 0; v < numVerts; v++) {
            const src = v * 6;
            const dst = v * 3;
            positions[dst]     = verts[src];
            positions[dst + 1] = verts[src + 1];
            positions[dst + 2] = verts[src + 2];
            normals[dst]       = verts[src + 3];
            normals[dst + 1]   = verts[src + 4];
            normals[dst + 2]   = verts[src + 5];
          }

          // Cria BufferGeometry Three.js
          const bufGeom = new THREE.BufferGeometry();
          bufGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
          bufGeom.setAttribute('normal',   new THREE.BufferAttribute(normals,   3));
          bufGeom.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));

          // Cor vinda do IFC (RGBA)
          const c   = placed.color;
          const mat = new THREE.MeshLambertMaterial({
            color:       new THREE.Color(c.x, c.y, c.z),
            opacity:     c.w,
            transparent: c.w < 0.99,
            side:        THREE.DoubleSide,
            depthWrite:  c.w >= 0.99
          });

          // Cria malha e aplica transformação matricial (column-major, igual ao Three.js)
          const mesh = new THREE.Mesh(bufGeom, mat);
          const mtx  = new THREE.Matrix4();
          mtx.fromArray(placed.flatTransformation);
          mesh.applyMatrix4(mtx);
          mesh.matrixAutoUpdate = false;

          // Guarda referências para raycasting e seleção
          mesh.userData.expressID  = expressID;
          mesh.userData.modelKey   = modelKey;
          mesh.userData.modelName  = modelName;

          group.add(mesh);
          meshList.push(mesh);

        } catch (geoErr) {
          // Geometrias inválidas são ignoradas silenciosamente
        }
      }

      if (meshList.length > 0) {
        expressIDToMeshes.set(expressID, meshList);
      }
    });
  }

  /**
   * Extrai metadados (GlobalId, Nome, Tipo) dos elementos IFC.
   * Itera pelos tipos IFC mais comuns em projetos AEC.
   * @private
   */
  function extractElementMetadata(modelID, expressIDToGlobalId, expressIDToName, expressIDToType) {
    // Lista de tipos IFC que queremos indexar
    // Pode ser expandida conforme necessário
    const ELEMENT_TYPES = [
      WebIFC.IFCWALL,
      WebIFC.IFCWALLSTANDARDCASE,
      WebIFC.IFCSLAB,
      WebIFC.IFCBEAM,
      WebIFC.IFCCOLUMN,
      WebIFC.IFCWINDOW,
      WebIFC.IFCDOOR,
      WebIFC.IFCSTAIR,
      WebIFC.IFCSTAIRELEMENT,
      WebIFC.IFCROOF,
      WebIFC.IFCFURNISHINGELEMENT,
      WebIFC.IFCPLATE,
      WebIFC.IFCMEMBER,
      WebIFC.IFCPILE,
      WebIFC.IFCFOOTING,
      WebIFC.IFCSANITARYTERMINAL,
      WebIFC.IFCFLOWSEGMENT,
      WebIFC.IFCBUILDINGELEMENTPROXY,
      WebIFC.IFCRAILING,
      WebIFC.IFCCOVERING
    ];

    for (const ifcType of ELEMENT_TYPES) {
      try {
        const ids      = ifcApi.GetLineIDsWithType(modelID, ifcType);
        const typeName = resolveTypeName(ifcType);

        for (let i = 0; i < ids.size(); i++) {
          const expressID = ids.get(i);
          try {
            const line = ifcApi.GetLine(modelID, expressID, false);

            // GlobalId — chave primária de identificação IFC
            const globalId = line.GlobalId
              ? (line.GlobalId.value  || `GID_${expressID}`)
              : `GID_${expressID}`;

            // Nome do elemento
            const name = line.Name
              ? (line.Name.value || 'Sem nome')
              : 'Sem nome';

            expressIDToGlobalId.set(expressID, globalId);
            expressIDToName.set(expressID,  name);
            expressIDToType.set(expressID,  typeName);

          } catch (_) { /* linha corrompida, ignora */ }
        }
      } catch (_) { /* tipo não presente neste modelo */ }
    }
  }

  /**
   * Resolve o nome de string de um tipo numérico IFC.
   * Percorre as constantes do WebIFC para encontrar o nome.
   * Usa um cache para performance.
   * @private
   */
  const _typeNameCache = {};
  function resolveTypeName(numericType) {
    if (_typeNameCache[numericType]) return _typeNameCache[numericType];

    for (const key in WebIFC) {
      if (WebIFC[key] === numericType && key.startsWith('IFC')) {
        _typeNameCache[numericType] = key;
        return key;
      }
    }

    const fallback = `IFC_TYPE_${numericType}`;
    _typeNameCache[numericType] = fallback;
    return fallback;
  }

  // ────────────────────────────────────────────────────────────
  // SELEÇÃO DE ELEMENTOS
  // ────────────────────────────────────────────────────────────

  /**
   * Handler de clique no canvas — executa raycasting.
   * @private
   */
  function onCanvasClick(event) {
    const canvas = event.target;
    const rect   = canvas.getBoundingClientRect();

    // Normaliza coordenadas do mouse para NDC [-1, 1]
    mouse.x =  ((event.clientX - rect.left) / rect.width)  * 2 - 1;
    mouse.y = -((event.clientY - rect.top)  / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Intersecta apenas malhas visíveis e selecionáveis
    const hits = raycaster.intersectObjects(selectableMeshes, false);

    if (hits.length > 0) {
      const { expressID, modelKey } = hits[0].object.userData;
      selectElement(expressID, modelKey);
    } else {
      clearSelection();
      if (onElementSelectedCallback) {
        onElementSelectedCallback(null, null);
      }
    }
  }

  /**
   * Seleciona um elemento pelo expressID e modelKey.
   * Aplica destaque visual às malhas associadas.
   */
  function selectElement(expressID, modelKey) {
    clearSelection(); // limpa seleção anterior

    selectedExpressID = expressID;
    selectedModelKey  = modelKey;

    const model = loadedModels.get(modelKey);
    if (!model) return;

    const meshes = model.expressIDToMeshes.get(expressID);
    if (!meshes || meshes.length === 0) return;

    // Aplica material de seleção, guardando o original
    meshes.forEach(mesh => {
      if (!originalMaterials.has(mesh)) {
        originalMaterials.set(mesh, mesh.material);
      }
      mesh.material = selectionMaterial;
    });

    selectedMeshes = meshes;

    // Notifica o app
    if (onElementSelectedCallback) {
      onElementSelectedCallback(expressID, modelKey);
    }
  }

  /**
   * Remove o destaque visual do elemento selecionado.
   */
  function clearSelection() {
    selectedMeshes.forEach(mesh => {
      const orig = originalMaterials.get(mesh);
      if (orig) mesh.material = orig;
    });

    selectedMeshes    = [];
    selectedExpressID = null;
    selectedModelKey  = null;
  }

  /**
   * Reconstrói a lista plana de malhas selecionáveis.
   * Chamado quando modelos são adicionados/removidos/ocultados.
   * @private
   */
  function rebuildSelectableMeshes() {
    selectableMeshes = [];

    loadedModels.forEach((model) => {
      if (!model.visible) return;
      model.group.traverse((obj) => {
        if (obj.isMesh) selectableMeshes.push(obj);
      });
    });
  }

  // ────────────────────────────────────────────────────────────
  // GESTÃO DE MODELOS
  // ────────────────────────────────────────────────────────────

  /**
   * Alterna a visibilidade de um modelo.
   * @param {string} modelKey
   * @returns {boolean} Novo estado de visibilidade
   */
  function toggleModelVisibility(modelKey) {
    const model = loadedModels.get(modelKey);
    if (!model) return false;

    model.visible     = !model.visible;
    model.group.visible = model.visible;

    // Se o elemento selecionado pertence a este modelo, limpa a seleção
    if (!model.visible && selectedModelKey === modelKey) {
      clearSelection();
    }

    rebuildSelectableMeshes();
    return model.visible;
  }

  /**
   * Remove um modelo da cena e libera recursos.
   * @param {string} modelKey
   */
  function removeModel(modelKey) {
    const model = loadedModels.get(modelKey);
    if (!model) return;

    // Limpa seleção se necessário
    if (selectedModelKey === modelKey) clearSelection();

    // Remove do grafo da cena
    scene.remove(model.group);

    // Libera memória das geometrias e materiais Three.js
    model.group.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(m => m.dispose());
      }
    });

    // Fecha modelo no parser web-ifc (libera memória WASM)
    try { ifcApi.CloseModel(model.modelID); } catch (_) {}

    loadedModels.delete(modelKey);
    rebuildSelectableMeshes();
    console.log(`[Viewer] Modelo removido: ${modelKey}`);
  }

  // ────────────────────────────────────────────────────────────
  // PROPRIEDADES DOS ELEMENTOS
  // ────────────────────────────────────────────────────────────

  /**
   * Retorna as propriedades básicas de um elemento.
   *
   * @param {number} expressID
   * @param {string} modelKey
   * @returns {Object|null}
   */
  function getElementProperties(expressID, modelKey) {
    const model = loadedModels.get(modelKey);
    if (!model) return null;

    const globalId    = model.expressIDToGlobalId.get(expressID) || `EXP_${expressID}`;
    const name        = model.expressIDToName.get(expressID)     || 'Sem nome';
    const type        = model.expressIDToType.get(expressID)     || 'Desconhecido';

    // Tenta ler propriedades extras direto do parser (Description, ObjectType)
    let description = '';
    let objectType  = '';
    let material    = '';

    try {
      const line = ifcApi.GetLine(model.modelID, expressID, false);
      if (line.Description && line.Description.value) {
        description = line.Description.value;
      }
      if (line.ObjectType && line.ObjectType.value) {
        objectType = line.ObjectType.value;
      }
    } catch (_) {}

    return {
      expressID,
      globalId,
      name,
      type,
      description,
      objectType,
      material,
      modelKey,
      modelName: model.modelName,
      projectId: model.projectId
    };
  }

  // ────────────────────────────────────────────────────────────
  // DADOS PARA TABELA E DASHBOARD
  // ────────────────────────────────────────────────────────────

  /**
   * Retorna lista de todos os elementos com geometria
   * de todos os modelos (ou de um projeto específico).
   *
   * @param {string|null} projectId - Filtra por projeto se fornecido
   * @returns {Array<{expressID, globalId, name, type, modelKey, modelName}>}
   */
  function getAllElements(projectId = null) {
    const elements = [];

    loadedModels.forEach((model, modelKey) => {
      if (projectId && model.projectId !== projectId) return;

      model.expressIDToMeshes.forEach((meshes, expressID) => {
        elements.push({
          expressID,
          globalId:  model.expressIDToGlobalId.get(expressID) || `EXP_${expressID}`,
          name:      model.expressIDToName.get(expressID)     || 'Sem nome',
          type:      model.expressIDToType.get(expressID)     || 'Desconhecido',
          modelKey,
          modelName: model.modelName
        });
      });
    });

    return elements;
  }

  // ────────────────────────────────────────────────────────────
  // CORES DE STATUS
  // ────────────────────────────────────────────────────────────

  /**
   * Altera a cor de todas as malhas de um elemento conforme status.
   *
   * @param {number} expressID
   * @param {string} modelKey
   * @param {string} hexColor - Ex: '#10b981'
   */
  function setElementColor(expressID, modelKey, hexColor) {
    const model = loadedModels.get(modelKey);
    if (!model) return;

    const meshes = model.expressIDToMeshes.get(expressID);
    if (!meshes) return;

    const color = new THREE.Color(hexColor);

    meshes.forEach(mesh => {
      // Se a malha está selecionada, guarda apenas no mapa de originais
      const isSelected = selectedMeshes.includes(mesh);

      // Clona material para não alterar outras malhas que o compartilham
      const newMat = mesh.material.clone();
      newMat.color       = color.clone();
      newMat.opacity     = 0.82;
      newMat.transparent = true;

      if (!isSelected) {
        mesh.material = newMat;
      }
      // Atualiza sempre o material original (restaurado ao desselecionar)
      originalMaterials.set(mesh, newMat);
    });
  }

  /**
   * Aplica todas as cores de status salvas a todos os elementos carregados.
   * Chamado após carregar um novo modelo para restaurar estado visual.
   *
   * @param {Object} statusMap - Mapa de status { key: { globalId, modelKey, status } }
   * @param {Object} colorMap  - Mapa status → hex { 'Concluído': '#10b981', ... }
   */
  function applyStatusColors(statusMap, colorMap) {
    Object.values(statusMap).forEach(entry => {
      const { globalId, modelKey, status } = entry;
      const color = colorMap[status];
      if (!color) return;

      const model = loadedModels.get(modelKey);
      if (!model) return;

      // Busca expressID pelo globalId
      let targetExpressID = null;
      model.expressIDToGlobalId.forEach((gId, exId) => {
        if (gId === globalId) targetExpressID = exId;
      });

      if (targetExpressID !== null) {
        setElementColor(targetExpressID, modelKey, color);
      }
    });
  }

  // ────────────────────────────────────────────────────────────
  // CÂMERA
  // ────────────────────────────────────────────────────────────

  /**
   * Ajusta a câmera para enquadrar toda a geometria visível.
   */
  function fitCameraToScene() {
    const box = new THREE.Box3();

    scene.traverse((obj) => {
      if (obj.isMesh && obj.visible) {
        box.expandByObject(obj);
      }
    });

    if (box.isEmpty()) return;

    const center = box.getCenter(new THREE.Vector3());
    const size   = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);

    // Posiciona câmera a uma distância proporcional ao tamanho
    const dist = maxDim * 1.2;
    camera.position.set(
      center.x + dist * 0.8,
      center.y + dist * 0.5,
      center.z + dist * 0.8
    );

    camera.lookAt(center);
    controls.target.copy(center);
    controls.update();
  }

  /**
   * Alterna visibilidade da grade.
   */
  function toggleGrid() {
    gridVisible = !gridVisible;
    if (gridHelper) gridHelper.visible = gridVisible;
    return gridVisible;
  }

  // ────────────────────────────────────────────────────────────
  // INFORMAÇÕES DOS MODELOS CARREGADOS
  // ────────────────────────────────────────────────────────────

  /**
   * Retorna metadados dos modelos carregados na cena.
   * @returns {Object} { modelKey: { modelName, visible, elementCount } }
   */
  function getLoadedModelsInfo() {
    const result = {};
    loadedModels.forEach((model, key) => {
      result[key] = {
        modelName:    model.modelName,
        visible:      model.visible,
        elementCount: model.expressIDToMeshes.size,
        projectId:    model.projectId
      };
    });
    return result;
  }

  // ────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ────────────────────────────────────────────────────────────
  return {
    init,
    loadIFC,
    toggleModelVisibility,
    removeModel,
    getElementProperties,
    getAllElements,
    setElementColor,
    applyStatusColors,
    clearSelection,
    fitCameraToScene,
    toggleGrid,
    getLoadedModelsInfo,

    /** Define o callback chamado ao selecionar/desselecionar elemento */
    setOnElementSelected(cb) { onElementSelectedCallback = cb; },

    /** ExpressID do elemento atualmente selecionado */
    get selectedExpressID() { return selectedExpressID; },
    /** ModelKey do elemento atualmente selecionado */
    get selectedModelKey()  { return selectedModelKey;  },
    /** Se o visualizador está pronto */
    get isReady() { return isReady; }
  };

})();
