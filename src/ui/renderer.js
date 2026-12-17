/**
 * Browser NC — Renderer UI Controller
 * Controla:
 *  - Acoplamiento de Pestañas y Grupos (Arriba, Abajo, Izquierda, Derecha) + Minimizado
 *  - Opción para ocultar los demás grupos y ver solo el grupo activo
 *  - Favicons e insignias inteligentes (YT, GH, RD, TW, etc.) en todas las vistas
 *  - Modo Detallado con miniatura de lo último visto (configurable en Performance)
 *  - Centro de Control Unificado: 6 Perfiles de Protección, Control Individual de Escudos + Log en vivo
 *  - Modo Incógnito Fantasma + Modo Anti-Rastreo (Falsificador de tamaño de interfaz 1920x1080)
 *  - Historial con auto-reinicio configurable (Sesión, 1 Mes, 1 Año, 5 Años, Nunca)
 *  - Escáner Automático de IA Local (LM Studio, Ollama, Jan, LocalAI)
 */

let currentState = {
  shieldsEnabled: true,
  libreWolfMode: false,
  incognitoMode: false,
  protectionProfile: 'standard',
  shieldRules: {
    blockAds: true,
    blockTrackers: true,
    stripUrlParams: true,
    canvasFarbling: true,
    spoofViewport: false,
    blockWebRTC: true
  },
  hideOtherGroupsInBar: false,
  enableTabPreviews: false,
  historyRetention: '1m',
  maxLoadedTabs: 4,
  totalAdsBlocked: 0,
  activeGroupId: 'grp-main',
  activeTabId: null,
  tabDockPosition: 'top',
  tabBarMinimized: false,
  tabBarHidden: false,
  groups: [],
  tabs: [],
  liveCount: 1,
  hibernatedCount: 0,
  estimatedRamSavedMB: 0
};

let hubFilterGroupId = 'ALL';
let hubSearchQuery = '';
let isHubOpen = false;
let isMasterMenuOpen = false;
let isAiPanelOpen = false;
let isBotPanelOpen = false;
let isDownloadsPanelOpen = false;
let chatHistory = [];

// Referencias DOM
const groupsStrip = document.getElementById('groups-strip');
const tabsStrip = document.getElementById('tabs-strip');
const btnNewGroup = document.getElementById('btn-new-group');
const btnNewTab = document.getElementById('btn-new-tab');
const btnToggleProfileRail = document.getElementById('btn-toggle-profile-rail');
const btnToggleTabbarMin = document.getElementById('btn-toggle-tabbar-min');
const btnRamBadge = document.getElementById('btn-ram-badge');
const ramStatusText = document.getElementById('ram-status-text');
const btnOpenHub = document.getElementById('btn-open-hub');

// Botón Maestro Desplegable y sus Pestañas Internas
const btnMasterMenu = document.getElementById('btn-master-menu');
const shieldsMiniBadge = document.getElementById('shields-mini-badge');
const masterDropdownBackdrop = document.getElementById('master-dropdown-backdrop');
const menuBtnMinimizeTabs = document.getElementById('menu-btn-minimize-tabs');
const menuBtnToggleProfiles = document.getElementById('menu-btn-toggle-profiles');
const menuProfilesStatus = document.getElementById('menu-profiles-status');
const menuMinStatus = document.getElementById('menu-min-status');

// Controles de Escudos, Perfiles, Ámbito por Sitio vs General, Rendimiento e Historial
const btnScopeGlobal = document.getElementById('btn-scope-global');
const btnScopeSite = document.getElementById('btn-scope-site');
const siteScopeLabel = document.getElementById('site-scope-label');
const btnResetSiteOverride = document.getElementById('btn-reset-site-override');
const selectProtectionProfile = document.getElementById('select-protection-profile');
const chkIncognitoMode = document.getElementById('chk-incognito-mode');
const chkSpoofViewport = document.getElementById('chk-spoof-viewport');
const chkRuleAds = document.getElementById('chk-rule-ads');
const chkRulePopups = document.getElementById('chk-rule-popups');
const chkRuleTrackers = document.getElementById('chk-rule-trackers');
const chkRuleUtm = document.getElementById('chk-rule-utm');
const chkRuleFarbling = document.getElementById('chk-rule-farbling');
const chkRuleWebrtc = document.getElementById('chk-rule-webrtc');
const blockedLogBox = document.getElementById('blocked-log-box');

let shieldEditScope = 'global'; // 'global' | 'site'

function getActiveTabHost() {
  const activeTab = currentState.tabs.find((t) => t.id === currentState.activeTabId);
  if (!activeTab || !activeTab.url || !activeTab.url.startsWith('http')) return '';
  try {
    return new URL(activeTab.url).hostname.toLowerCase().replace(/^www\./, '');
  } catch (e) {
    return '';
  }
}
const chkHideOtherGroups = document.getElementById('chk-hide-other-groups');
const chkEnablePreviews = document.getElementById('chk-enable-previews');
const hubChkPreviews = document.getElementById('hub-chk-previews');
const selectHistoryRetention = document.getElementById('select-history-retention');
const btnClearHistory = document.getElementById('btn-clear-history');
const historyListBox = document.getElementById('history-list-box');

const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const omniboxForm = document.getElementById('omnibox-form');
const omniboxInput = document.getElementById('omnibox-input');
const omniboxSecurityIcon = document.getElementById('omnibox-security-icon');
const omniboxProfileTag = document.getElementById('omnibox-profile-tag');
const omniboxTabStatus = document.getElementById('omnibox-tab-status');
const omniboxFavBadge = document.getElementById('omnibox-fav-badge');
const btnBookmarkStar = document.getElementById('btn-bookmark-star');
const masterDlBadge = document.getElementById('master-dl-badge');
const menuBtnFavQuick = document.getElementById('menu-btn-fav-quick');
const menuFavIcon = document.getElementById('menu-fav-icon');
const btnAddCurrentBookmark = document.getElementById('btn-add-current-bookmark');
const bmSaveGroupSelect = document.getElementById('bm-save-group-select');
const bmSaveSubgroupSelect = document.getElementById('bm-save-subgroup-select');
const bmFilterGroup = document.getElementById('bm-filter-group');
const bmFilterSubgroup = document.getElementById('bm-filter-subgroup');
const btnExportBmHtml = document.getElementById('btn-export-bm-html');
const btnExportBmJson = document.getElementById('btn-export-bm-json');
const bookmarksSearchInput = document.getElementById('bookmarks-search-input');
const bookmarksListBox = document.getElementById('bookmarks-list-box');
const btnMenuOpenDlTab = document.getElementById('btn-menu-open-dl-tab');
const btnMenuChooseDlDir = document.getElementById('btn-menu-choose-dl-dir');
const btnMenuOpenDlDir = document.getElementById('btn-menu-open-dl-dir');
const btnMenuExpandDlPanel = document.getElementById('btn-menu-expand-dl-panel');
const menuDlFolderPath = document.getElementById('menu-dl-folder-path');
const menuDownloadsList = document.getElementById('menu-downloads-list');

// Estado de paginación (máximo 9 sitios visibles por página en cada grupo), buscador interno por grupo y subgrupo activo
const groupHubState = {}; // groupId -> { page: 0, search: '', subgroupId: 'ALL' }
const HUB_PAGE_SIZE = 9;

const shieldsCountEl = document.getElementById('shields-count');
const btnPurgeNow = document.getElementById('btn-purge-now');
const purgeStatusIcon = document.getElementById('purge-status-icon');
const btnDevTools = document.getElementById('btn-devtools');
const btnToggleBot = document.getElementById('btn-toggle-bot');
const btnToggleAi = document.getElementById('btn-toggle-ai');

// Panel Dev & Bot Studio
const botSidepanel = document.getElementById('bot-sidepanel');
const btnCloseBot = document.getElementById('btn-close-bot');
const btnBotScrapeAll = document.getElementById('btn-bot-scrape-all');
const btnBotCookies = document.getElementById('btn-bot-cookies');
const btnBotCopyPy = document.getElementById('btn-bot-copy-py');
const botJsInput = document.getElementById('bot-js-input');
const btnRunBotJs = document.getElementById('btn-run-bot-js');
const botOutputPre = document.getElementById('bot-output-pre');

// Modal Centro de Pestañas (Hub)
const tabCommandModal = document.getElementById('tab-command-modal');
const hubSearchInput = document.getElementById('hub-search-input');
const hubStatLive = document.getElementById('hub-stat-live');
const hubStatHibernated = document.getElementById('hub-stat-hibernated');
const hubStatSaved = document.getElementById('hub-stat-saved');
const btnHibernateAllInactive = document.getElementById('btn-hibernate-all-inactive');
const btnCloseHub = document.getElementById('btn-close-hub');
const hubGroupFilters = document.getElementById('hub-group-filters');
const formCreateGroup = document.getElementById('form-create-group');
const hubGroupsGrid = document.getElementById('hub-groups-grid');

// Panel IA NC
const aiSidepanel = document.getElementById('ai-sidepanel');
const btnDetectLlms = document.getElementById('btn-detect-llms');
const aiDetectedBanner = document.getElementById('ai-detected-banner');
const aiProviderSubtitle = document.getElementById('ai-provider-subtitle');
const btnAiSettings = document.getElementById('btn-ai-settings');
const btnCloseAi = document.getElementById('btn-close-ai');
const aiSettingsDrawer = document.getElementById('ai-settings-drawer');
const aiEndpointInput = document.getElementById('ai-endpoint-input');
const aiModelInput = document.getElementById('ai-model-input');
const aiKeyInput = document.getElementById('ai-key-input');
const ramLimitInput = document.getElementById('ram-limit-input');
const btnSaveAiConfig = document.getElementById('btn-save-ai-config');
const chkPageContext = document.getElementById('chk-page-context');
const chkTabsContext = document.getElementById('chk-tabs-context');
const aiChatLog = document.getElementById('ai-chat-log');
const aiChatForm = document.getElementById('ai-chat-form');
const aiChatInput = document.getElementById('ai-chat-input');

// ============================================================================
// GENERADOR DE ICONOS E INSIGNIAS INTELIGENTES DE SITIO (YT, GH, DD, WP, etc.)
// ============================================================================

function getSiteBadgeHtml(tab) {
  const url = (tab.url || '').toLowerCase();
  // Si el sitio nos dio favicon real y válido, lo mostramos junto con fallback automático
  if (tab.favicon && tab.favicon.startsWith('http')) {
    return `<img src="${escapeHtml(tab.favicon)}" class="tab-site-favicon" onerror="this.style.display='none'" />`;
  }
  if (url.includes('youtube.com') || url.includes('youtu.be')) {
    return `<span class="tab-site-badge" style="background:#ef4444;">▶YT</span>`;
  }
  if (url.includes('github.com')) {
    return `<span class="tab-site-badge" style="background:#334155;">GH</span>`;
  }
  if (url.includes('brave.com')) {
    return `<span class="tab-site-badge" style="background:#ff5500;">🦁</span>`;
  }
  if (url.includes('duckduckgo.com')) {
    return `<span class="tab-site-badge" style="background:#de5833;">🦆</span>`;
  }
  if (url.includes('wikipedia.org')) {
    return `<span class="tab-site-badge" style="background:#475569;">W</span>`;
  }
  if (url.includes('reddit.com')) {
    return `<span class="tab-site-badge" style="background:#ff4500;">RD</span>`;
  }
  if (url.includes('twitch.tv')) {
    return `<span class="tab-site-badge" style="background:#9146ff;">TW</span>`;
  }
  if (url.includes('localhost') || url.includes('127.0.0.1')) {
    return `<span class="tab-site-badge" style="background:#10b981;">DEV</span>`;
  }
  try {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    const initials = host.slice(0, 2).toUpperCase();
    return `<span class="tab-site-badge">${escapeHtml(initials)}</span>`;
  } catch (e) {
    return `<span class="tab-site-badge">🌐</span>`;
  }
}

// ============================================================================
// 1. RENDERIZADO DE LA INTERFAZ PRINCIPAL Y POSICIÓN DEL DOCK
// ============================================================================

function renderAll(state) {
  currentState = state;

  applyDockAndPerfClasses();
  renderProfileRail();
  renderGroupsStrip();
  renderActiveGroupTabs();
  renderNavbarAndShields();

  if (isHubOpen) {
    renderTabCommandHub();
  }
  if (isMasterMenuOpen) {
    refreshMasterMenuData();
  }
}

function applyDockAndPerfClasses() {
  const dock = currentState.tabDockPosition || 'top';
  document.body.classList.remove('dock-top', 'dock-bottom', 'dock-left', 'dock-right');
  document.body.classList.add(`dock-${dock}`);

  const isHidden = Boolean(currentState.tabBarHidden);
  const isMin = Boolean(currentState.tabBarMinimized);

  document.body.classList.toggle('tabbar-hidden', isHidden);
  document.body.classList.toggle('tabbar-minimized', !isHidden && isMin);

  if (isHidden) {
    menuMinStatus.textContent = 'Oculta';
  } else if (isMin) {
    menuMinStatus.textContent = 'Compacta';
  } else {
    menuMinStatus.textContent = 'Visible';
  }

  if (btnToggleTabbarMin) {
    btnToggleTabbarMin.classList.toggle('is-collapsed', isHidden);
    btnToggleTabbarMin.classList.toggle('active', !isHidden && isMin);
    btnToggleTabbarMin.title = isHidden
      ? 'Pestañas ocultas (clic para expandir)'
      : isMin
        ? 'Pestañas compactas (clic para ocultar totalmente)'
        : 'Pestañas expandidas (clic para compactar)';
  }

  const railCollapsed = Boolean(currentState.profileRailCollapsed);
  document.body.classList.toggle('zen-compact-active', Boolean(currentState.zenCompactMode));
  document.body.classList.toggle('profile-rail-collapsed', railCollapsed);

  if (btnToggleProfileRail) {
    btnToggleProfileRail.classList.toggle('is-collapsed', railCollapsed);
    btnToggleProfileRail.title = railCollapsed
      ? 'Mostrar barra de Perfiles NC (espacios)'
      : 'Ocultar barra de Perfiles NC (espacios)';
  }
  if (menuProfilesStatus) {
    menuProfilesStatus.textContent = railCollapsed ? 'Oculta' : 'Visible';
  }

  document.querySelectorAll('.dock-pos-btn[data-dock]').forEach((btn) => {
    if (btn.getAttribute('data-dock') === dock) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Sincronizar controles del menú con el ámbito elegido (General vs Solo este sitio)
  const activeHost = getActiveTabHost();
  const hasSiteOverride = Boolean(activeHost && currentState.siteOverrides && currentState.siteOverrides[activeHost]);

  // Si el sitio actual ya tiene una configuración específica guardada y abrimos el menú, mostramos esa por defecto
  if (btnScopeSite && btnScopeGlobal) {
    btnScopeSite.textContent = activeHost ? `📍 ${activeHost}` : '📍 Sitio actual';
    btnScopeSite.disabled = !activeHost;
    btnScopeGlobal.classList.toggle('active', shieldEditScope === 'global');
    btnScopeSite.classList.toggle('active', shieldEditScope === 'site');
  }

  if (siteScopeLabel && btnResetSiteOverride) {
    if (hasSiteOverride) {
      siteScopeLabel.innerHTML = `📍 <strong style="color:#34d399;">${escapeHtml(activeHost)}</strong> usa ajuste propio`;
      btnResetSiteOverride.classList.remove('hidden');
    } else if (shieldEditScope === 'site' && activeHost) {
      siteScopeLabel.innerHTML = `📍 Editando <strong style="color:#38bdf8;">${escapeHtml(activeHost)}</strong> (aún usa General)`;
      btnResetSiteOverride.classList.add('hidden');
    } else {
      siteScopeLabel.textContent = '🌐 Usando configuración general en este sitio';
      btnResetSiteOverride.classList.add('hidden');
    }
  }

  const displayedProfile =
    shieldEditScope === 'site' && activeHost
      ? (hasSiteOverride ? currentState.siteOverrides[activeHost].protectionProfile : (currentState.activeEffectiveShields?.protectionProfile || currentState.protectionProfile))
      : (currentState.protectionProfile || 'standard');

  const displayedRules =
    shieldEditScope === 'site' && activeHost
      ? (hasSiteOverride ? currentState.siteOverrides[activeHost].shieldRules : (currentState.activeEffectiveShields?.shieldRules || currentState.shieldRules))
      : (currentState.shieldRules || {});

  selectProtectionProfile.value = displayedProfile || 'standard';
  chkIncognitoMode.checked = Boolean(currentState.incognitoMode);
  chkSpoofViewport.checked = Boolean(displayedRules?.spoofViewport);
  chkRuleAds.checked = Boolean(displayedRules?.blockAds);
  if (chkRulePopups) chkRulePopups.checked = displayedRules?.blockPopups !== false;
  chkRuleTrackers.checked = Boolean(displayedRules?.blockTrackers);
  chkRuleUtm.checked = Boolean(displayedRules?.stripUrlParams);
  chkRuleFarbling.checked = Boolean(displayedRules?.canvasFarbling);
  chkRuleWebrtc.checked = Boolean(displayedRules?.blockWebRTC);
  chkHideOtherGroups.checked = Boolean(currentState.hideOtherGroupsInBar);
  chkEnablePreviews.checked = Boolean(currentState.enableTabPreviews);
  if (hubChkPreviews) hubChkPreviews.checked = Boolean(currentState.enableTabPreviews);
  selectHistoryRetention.value = currentState.historyRetention || '1m';
  ramLimitInput.value = currentState.maxLoadedTabs || 4;
}

function renderGroupsStrip() {
  groupsStrip.innerHTML = '';

  // Si el usuario activó "Ocultar demás grupos en la barra", solo mostramos el grupo actual
  const visibleGroups = currentState.hideOtherGroupsInBar
    ? currentState.groups.filter((g) => g.id === currentState.activeGroupId)
    : currentState.groups;

  for (const grp of visibleGroups) {
    const count = currentState.tabs.filter((t) => t.groupId === grp.id).length;
    const chip = document.createElement('button');
    const isSelected = isHubOpen ? hubFilterGroupId === grp.id : grp.id === currentState.activeGroupId;
    chip.className = 'group-chip' + (isSelected ? ' active' : '');
    chip.style.setProperty('--group-color', grp.color || '#ff5500');
    chip.title = `Grupo: ${grp.name} (${count} pestañas)${currentState.hideOtherGroupsInBar ? ' — Clic en Grupos & Buscar para cambiar' : ''}`;
    chip.innerHTML = `
      <span class="group-dot"></span>
      <span>${escapeHtml(grp.icon || '📁')}</span>
      <span class="group-name-text">${escapeHtml(grp.name)}</span>
      <span class="group-count">${count}</span>
    `;
    chip.addEventListener('click', () => {
      if (isHubOpen) {
        hubFilterGroupId = hubFilterGroupId === grp.id ? 'ALL' : grp.id;
        renderGroupsStrip();
        renderTabCommandHub();
      } else if (currentState.hideOtherGroupsInBar || isSelected) {
        // Hacer clic en el grupo actual (o si los demás están ocultos) abre el Centro de Grupos & Buscar
        openTabHub(true);
      } else {
        window.ncBrowser.switchGroup(grp.id);
      }
    });
    groupsStrip.appendChild(chip);
  }
}

let selectedTabIds = new Set();
let lastSelectedTabId = null;
let _lastScrolledActiveTabId = null;
let collapsedSubgroups = new Set();

const DEFAULT_SUB_COLORS = ['#f472b6', '#a78bfa', '#38bdf8', '#34d399', '#fb923c', '#facc15', '#60a5fa'];
function getSubgroupColor(sub, idx = 0) {
  if (sub && sub.color) return sub.color;
  const low = String((sub && sub.name) || '').toLowerCase().trim();
  if (low.includes('lunes')) return '#38bdf8';
  if (low.includes('martes')) return '#fb923c';
  if (low.includes('miércoles') || low.includes('miercoles')) return '#34d399';
  if (low.includes('jueves')) return '#facc15';
  if (low.includes('viernes')) return '#60a5fa';
  if (low.includes('sábado') || low.includes('sabado')) return '#f472b6';
  if (low.includes('domingo')) return '#a78bfa';
  return DEFAULT_SUB_COLORS[idx % DEFAULT_SUB_COLORS.length];
}

function renderActiveGroupTabs() {
  tabsStrip.innerHTML = '';
  const activeGroup = currentState.groups.find((g) => g.id === currentState.activeGroupId);
  const subgroups = (activeGroup && Array.isArray(activeGroup.subgroups)) ? activeGroup.subgroups : [];
  const validSubIds = new Set(subgroups.map((s) => s.id));

  const rawGroupTabs = currentState.tabs.filter((t) => t.groupId === currentState.activeGroupId);

  // Orden visual: primero pestañas sin subgrupo, luego cada división (ej. sabado, domingo) con sus pestañas en orden
  const ungroupedTabs = rawGroupTabs.filter((t) => !t.subgroupId || !validSubIds.has(t.subgroupId));
  const orderedTabsForSelection = [...ungroupedTabs];
  for (const sub of subgroups) {
    const sTabs = rawGroupTabs.filter((t) => t.subgroupId === sub.id);
    orderedTabsForSelection.push(...sTabs);
  }

  let activeTabEl = null;

  const appendTabElement = (tab, subColor = '') => {
    const isAct = tab.id === currentState.activeTabId;
    const isMulti = selectedTabIds.has(tab.id);
    const tabEl = document.createElement('div');
    tabEl.className =
      'nc-tab' +
      (isAct ? ' active' : '') +
      (tab.hibernated ? ' hibernated' : '') +
      (isMulti ? ' multi-selected' : '') +
      (subColor ? ' in-subgroup' : '');
    if (subColor) {
      tabEl.style.setProperty('--sub-color', subColor);
    }
    tabEl.title = `${tab.title}\n${tab.url}\nEstado: ${tab.hibernated ? 'Hibernada (0 MB RAM)' : 'Cargada en RAM'}`;

    const siteIconHtml = getSiteBadgeHtml(tab);
    const cornerSleep = tab.hibernated
      ? `<span class="tab-sleep-corner" title="Hibernada en 0 MB de RAM">❄️</span>`
      : '';

    const audioBadge = (tab.audible || tab.muted)
      ? `<button class="tab-mute-btn" title="${tab.muted ? 'Activar sonido' : 'Silenciar pestaña'}" style="background:transparent;border:none;cursor:pointer;font-size:11px;padding:0 2px;">${tab.muted ? '🔇' : '🔊'}</button>`
      : '';

    tabEl.innerHTML = `
      <span class="tab-icon-wrap">
        ${siteIconHtml}
        ${cornerSleep}
      </span>
      <span class="tab-title">${escapeHtml(tab.title || 'Nueva Pestaña')}</span>
      ${audioBadge}
      <button class="tab-close-btn" title="Cerrar pestaña">✕</button>
    `;

    if (isAct) activeTabEl = tabEl;

    tabEl.addEventListener('click', async (e) => {
      if (e.target.closest('.tab-close-btn')) return;

      if (e.shiftKey && lastSelectedTabId) {
        e.preventDefault();
        const anchorIdx = orderedTabsForSelection.findIndex((t) => t.id === lastSelectedTabId);
        const targetIdx = orderedTabsForSelection.findIndex((t) => t.id === tab.id);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          if (!e.ctrlKey && !e.metaKey) selectedTabIds.clear();
          for (let i = start; i <= end; i++) {
            selectedTabIds.add(orderedTabsForSelection[i].id);
          }
          renderActiveGroupTabs();
          return;
        }
      }

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (selectedTabIds.has(tab.id)) selectedTabIds.delete(tab.id);
        else selectedTabIds.add(tab.id);
        lastSelectedTabId = tab.id;
        renderActiveGroupTabs();
        return;
      }

      selectedTabIds.clear();
      lastSelectedTabId = tab.id;
      if (isHubOpen) await closeTabHub();
      if (isMasterMenuOpen) await closeMasterMenu();
      await window.ncBrowser.switchTab(tab.id);
    });

    // Clic derecho sobre cualquier pestaña: Menú contextual (soporta selección múltiple con Shift y mover a Subgrupo)
    tabEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const selList = selectedTabIds.size > 1 && selectedTabIds.has(tab.id)
        ? Array.from(selectedTabIds)
        : [];
      window.ncBrowser.showTabContextMenu(tab.id, selList);
      if (selList.length > 1) {
        selectedTabIds.clear();
      }
    });

    tabEl.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        window.ncBrowser.hibernateTab(tab.id);
      }
    });

    const muteBtn = tabEl.querySelector('.tab-mute-btn');
    if (muteBtn) {
      muteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.ncBrowser.toggleTabMute(tab.id);
      });
    }

    const closeBtn = tabEl.querySelector('.tab-close-btn');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.ncBrowser.closeTab(tab.id);
    });

    tabsStrip.appendChild(tabEl);
  };

  // 1. Renderizar pestañas sueltas arriba
  for (const tab of ungroupedTabs) {
    appendTabElement(tab, '');
  }

  // 2. Renderizar cada división / subgrupo (ej. sabado, domingo) con su encabezado y barra lateral de color
  subgroups.forEach((sub, sIdx) => {
    const subColor = getSubgroupColor(sub, sIdx);
    const subTabs = rawGroupTabs.filter((t) => t.subgroupId === sub.id);
    const isCollapsed = collapsedSubgroups.has(sub.id);

    const divHeader = document.createElement('div');
    divHeader.className = 'nc-sub-divider';
    divHeader.style.setProperty('--sub-color', subColor);
    divHeader.title = `División "${sub.name}" (${subTabs.length} pestañas)\nClic para ${isCollapsed ? 'mostrar' : 'ocultar'} · Clic en + para abrir pestaña aquí`;
    divHeader.innerHTML = `
      <span class="sub-div-title">${escapeHtml(sub.name)}${isCollapsed ? ` (${subTabs.length})` : ''}</span>
      <span class="sub-div-actions">
        <button class="sub-div-btn btn-sub-add" title="Nueva pestaña en ${escapeHtml(sub.name)}">＋</button>
        <button class="sub-div-btn btn-sub-del" title="Quitar división ${escapeHtml(sub.name)}">✕</button>
      </span>
    `;

    divHeader.addEventListener('click', (e) => {
      if (e.target.closest('.sub-div-btn')) return;
      if (collapsedSubgroups.has(sub.id)) collapsedSubgroups.delete(sub.id);
      else collapsedSubgroups.add(sub.id);
      renderActiveGroupTabs();
    });

    divHeader.querySelector('.btn-sub-add').addEventListener('click', async (e) => {
      e.stopPropagation();
      const lastInSub = subTabs.length > 0 ? subTabs[subTabs.length - 1].id : null;
      await window.ncBrowser.createTab({
        groupId: currentState.activeGroupId,
        subgroupId: sub.id,
        switchTo: true,
        afterTabId: lastInSub
      });
    });

    divHeader.querySelector('.btn-sub-del').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`⚠️ Confirmación 1/2: ¿Eliminar el subgrupo "${sub.name}"?`)) return;
      if (!confirm(`⚠️ Confirmación 2/2: Se guardará una copia en la Papelera reversible. ¿Continuar?`)) return;
      saveToPcTrash('subgroup', `Subgrupo: ${sub.name}`, '📂', (currentState.tabs || []).filter((t) => t.groupId === currentState.activeGroupId && t.subgroupId === sub.id));
      await window.ncBrowser.deleteSubgroup(currentState.activeGroupId, sub.id);
    });

    tabsStrip.appendChild(divHeader);

    if (!isCollapsed) {
      for (const tab of subTabs) {
        appendTabElement(tab, subColor);
      }
    }
  });

  if (activeTabEl && _lastScrolledActiveTabId !== currentState.activeTabId) {
    _lastScrolledActiveTabId = currentState.activeTabId;
    setTimeout(() => {
      try {
        activeTabEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      } catch (e) {}
    }, 30);
  }

  ramStatusText.textContent = `${currentState.liveCount} RAM · ${currentState.hibernatedCount} ❄️`;
}

function renderNavbarAndShields() {
  const activeTab = currentState.tabs.find((t) => t.id === currentState.activeTabId);
  if (activeTab && document.activeElement !== omniboxInput) {
    omniboxInput.value = activeTab.url || '';
  }

  if (activeTab) {
    if (activeTab.hibernated) {
      omniboxTabStatus.textContent = '❄️ 0 MB';
      omniboxTabStatus.style.background = 'rgba(56, 189, 248, 0.18)';
      omniboxTabStatus.style.color = '#7dd3fc';
    } else {
      omniboxTabStatus.textContent = '⚡ EN RAM';
      omniboxTabStatus.style.background = 'rgba(16, 185, 129, 0.16)';
      omniboxTabStatus.style.color = '#34d399';
    }

    // Mostrar en el enlace si el sitio actual está en Favoritos (Bookmarks)
    const isBookmarked =
      Array.isArray(currentState.bookmarks) &&
      currentState.bookmarks.some((b) => b.url === activeTab.url);

    if (omniboxFavBadge) {
      omniboxFavBadge.classList.toggle('hidden', !isBookmarked);
    }
    if (btnBookmarkStar) {
      btnBookmarkStar.textContent = isBookmarked ? '⭐' : '☆';
      btnBookmarkStar.style.color = isBookmarked ? '#fbbf24' : '';
      btnBookmarkStar.title = isBookmarked
        ? 'Sitio en Favoritos (Clic para quitar)'
        : 'Añadir este sitio a Favoritos';
    }
    if (menuFavIcon) {
      const svgStar = menuFavIcon.querySelector('polygon');
      if (svgStar) {
        svgStar.setAttribute('fill', isBookmarked ? 'currentColor' : 'none');
      }
    }
  }

  const profileNames = {
    none: '🔓 SIN ESCUDO',
    minimal: '🟢 MÍNIMA',
    standard: '🦁 ESTÁNDAR',
    medium: '🛡️ MEDIA',
    high: '🐺 ALTA (LW)',
    extreme: '☢️ EXTREMA',
    fortress: '🏰 FORTALEZA'
  };
  const eff = currentState.activeEffectiveShields;
  const effectiveProf = eff ? eff.protectionProfile : currentState.protectionProfile;
  const sitePin = eff && eff.isSiteSpecific ? '📍 ' : '';
  const pLabel = currentState.incognitoMode
    ? '🕵️ INCÓGNITO'
    : sitePin + (profileNames[effectiveProf] || '🦁 ESTÁNDAR');
  omniboxProfileTag.textContent = pLabel;
  omniboxSecurityIcon.textContent = currentState.incognitoMode ? '🕵️' : (eff && eff.isSiteSpecific ? '📍' : '🔒');

  const totalBlocked = currentState.totalAdsBlocked || 0;
  shieldsCountEl.textContent = totalBlocked;
  shieldsMiniBadge.textContent = totalBlocked;
}

// ============================================================================
// 2. CENTRO DE CONTROL UNIFICADO (PESTAÑAS INTERNAS: ESCUDOS, LAYOUT, HISTORIAL, DEV)
// ============================================================================

async function syncOverlayVisibility() {
  if (isHubOpen) {
    await window.ncBrowser.setWebViewOverlayOpen(true);
    return;
  }
  await window.ncBrowser.setWebViewOverlayOpen(false);
  if (isMasterMenuOpen) {
    await window.ncBrowser.setSidePanelWidth(464);
  } else {
    await window.ncBrowser.setSidePanelWidth(0);
  }
}

// ============================================================================
// PiP, BUSCAR EN PÁGINA (Ctrl+F), IMPORTAR MARCADORES Y BACKUP PORTÁTIL
// ============================================================================
const findBar = document.getElementById('nc-find-bar');
const findInput = document.getElementById('nc-find-input');
const findCount = document.getElementById('nc-find-count');

function openFindBar() {
  if (!findBar) return;
  findBar.classList.remove('hidden');
  findInput.focus();
  findInput.select();
}

function closeFindBar() {
  if (!findBar) return;
  findBar.classList.add('hidden');
  findCount.textContent = '0/0';
  window.ncBrowser.stopFindInPage();
}

if (findInput) {
  findInput.addEventListener('input', () => {
    const q = findInput.value;
    if (!q) {
      findCount.textContent = '0/0';
      window.ncBrowser.stopFindInPage();
      return;
    }
    window.ncBrowser.findInPage({ text: q, forward: true, findNext: false });
  });
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      window.ncBrowser.findInPage({ text: findInput.value, forward: !e.shiftKey, findNext: true });
    } else if (e.key === 'Escape') {
      closeFindBar();
    }
  });
  document.getElementById('nc-find-next')?.addEventListener('click', () => {
    window.ncBrowser.findInPage({ text: findInput.value, forward: true, findNext: true });
  });
  document.getElementById('nc-find-prev')?.addEventListener('click', () => {
    window.ncBrowser.findInPage({ text: findInput.value, forward: false, findNext: true });
  });
  document.getElementById('nc-find-close')?.addEventListener('click', closeFindBar);
  window.ncBrowser.onFindResult((res) => {
    findCount.textContent = `${res.activeMatchOrdinal || 0}/${res.matches || 0}`;
  });
}

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    openFindBar();
  }
});

document.getElementById('btn-pip-quick')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.togglePiP();
  if (!res?.ok) alert(res?.error || 'No se pudo activar PiP en esta página.');
});

document.getElementById('btn-import-bookmarks-quick')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.importBookmarksHtml();
  if (res?.ok) alert(`✅ Se importaron ${res.added} marcadores a Favoritos.`);
});

document.getElementById('btn-export-backup')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.exportBackup();
  if (res?.ok) alert(`✅ Respaldo guardado en:\n${res.filePath}`);
});

document.getElementById('btn-import-backup')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.importBackup();
  if (res?.ok) alert(`✅ Respaldo restaurado: ${res.tabsCount} pestañas y ${res.bookmarksCount} favoritos.`);
});

document.getElementById('btn-split-view')?.addEventListener('click', () => window.ncBrowser.toggleSplitView());
document.getElementById('btn-force-dark')?.addEventListener('click', () => window.ncBrowser.toggleForceDark());
document.getElementById('btn-cinema-mode')?.addEventListener('click', () => window.ncBrowser.toggleCinemaMode());
document.getElementById('btn-clear-cache')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.clearCacheNow();
  if (res?.ok) alert('🧹 Caché de Chromium purgada.');
});
document.getElementById('select-doh-provider')?.addEventListener('change', async (e) => {
  await window.ncBrowser.setDohProvider(e.target.value);
});
document.getElementById('btn-translate-es')?.addEventListener('click', () => window.ncBrowser.translateActivePage());
document.getElementById('btn-ram-monitor')?.addEventListener('click', async () => {
  const info = await window.ncBrowser.getTabsRam();
  const lines = (info?.liveList || []).map((t) => `• ${t.title.slice(0, 38)}: ${t.mb} MB`).join('\n');
  alert(`📊 Consumo Total de Browser NC: ${info?.totalMb || 0} MB\n\nPestañas Vivas en RAM:\n${lines || 'Ninguna'}`);
});
document.getElementById('btn-download-images')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.downloadAllImages();
  if (res?.ok) alert(`🖼️ Se descargaron ${res.saved} imágenes en:\n${res.outDir}`);
  else if (!res?.canceled) alert(res?.error || 'No se pudieron descargar las imágenes.');
});
document.getElementById('btn-download-manga')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.downloadManga();
  if (res?.ok) {
    alert('📚 ¡Descarga de Manga/Manhwa iniciada en segundo plano! Puedes ver el progreso en ⬇️ Descargas o iniciar otro manga al mismo tiempo.');
  } else if (!res?.canceled) {
    alert(res?.error || 'No se pudo iniciar la descarga del manga.');
  }
});

const groupNotesTextarea = document.getElementById('group-notes-textarea');
if (groupNotesTextarea) {
  let _noteTimer = null;
  groupNotesTextarea.addEventListener('input', () => {
    if (_noteTimer) clearTimeout(_noteTimer);
    _noteTimer = setTimeout(() => {
      window.ncBrowser.saveGroupNote({
        groupId: currentState.activeGroupId,
        text: groupNotesTextarea.value
      });
    }, 300);
  });
}

// ============================================================================
// TEMAS VISUALES DE BROWSER NC (Oscuro, Claro, Rosa Neón, Océano, Matrix, Aurora)
// ============================================================================
function applyUiTheme(themeName) {
  const theme = themeName || 'dark';
  if (theme === 'dark') {
    document.body.removeAttribute('data-theme');
  } else {
    document.body.setAttribute('data-theme', theme);
  }
  try { localStorage.setItem('nc_ui_theme', theme); } catch (e) {}
  document.querySelectorAll('.theme-choice-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-theme-val') === theme);
  });
}

try {
  applyUiTheme(localStorage.getItem('nc_ui_theme') || 'dark');
} catch (e) {}

document.querySelectorAll('.theme-choice-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyUiTheme(btn.getAttribute('data-theme-val'));
  });
});

async function openMasterMenu() {
  isMasterMenuOpen = true;
  // Si el sitio actual tiene una configuración específica guardada, abrimos el selector en modo "Solo este sitio" automáticamente
  const activeHost = getActiveTabHost();
  if (activeHost && currentState.siteOverrides && currentState.siteOverrides[activeHost]) {
    shieldEditScope = 'site';
  }
  applyDockAndPerfClasses();
  masterDropdownBackdrop.classList.remove('hidden');
  btnMasterMenu.classList.add('active');
  await syncOverlayVisibility();
  await refreshMasterMenuData();
}

async function closeMasterMenu() {
  isMasterMenuOpen = false;
  masterDropdownBackdrop.classList.add('hidden');
  btnMasterMenu.classList.remove('active');
  await syncOverlayVisibility();
}

async function refreshMasterMenuData() {
  // 1. Cargar log de elementos bloqueados en vivo
  const blocked = await window.ncBrowser.getBlockedLog();
  if (Array.isArray(blocked) && blocked.length > 0) {
    blockedLogBox.innerHTML = blocked
      .slice(0, 25)
      .map(
        (b) => `
        <div class="blocked-log-item">
          <span style="color:${b.category === 'Anuncio' ? '#ff9e66' : '#38bdf8'}; font-weight:700;">[${escapeHtml(b.category)}]</span>
          <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(b.url)}">${escapeHtml(b.host)}</span>
          <small style="color:#64748b;">${escapeHtml(b.time)}</small>
        </div>`
      )
      .join('');
  } else {
    blockedLogBox.innerHTML = `<small style="color:#94a3b8;">Aún no se han bloqueado elementos en esta sesión.</small>`;
  }

  // 2. Cargar Historial si estamos viendo el menú
  const histData = await window.ncBrowser.getHistory();
  if (histData && Array.isArray(histData.items) && histData.items.length > 0) {
    historyListBox.innerHTML = histData.items
      .slice(0, 40)
      .map((h) => {
        const dateStr = new Date(h.timestamp).toLocaleString();
        return `
          <div class="history-item" data-url="${escapeHtml(h.url)}" title="${escapeHtml(h.url)}\nVisitado: ${escapeHtml(dateStr)}">
            <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600;">${escapeHtml(h.title)}</span>
            <small style="color:#64748b;">${escapeHtml(new Date(h.timestamp).toLocaleTimeString())}</small>
          </div>
        `;
      })
      .join('');

    historyListBox.querySelectorAll('.history-item').forEach((el) => {
      el.addEventListener('click', async () => {
        const url = el.getAttribute('data-url');
        await closeMasterMenu();
        await window.ncBrowser.navigate(url);
      });
    });
  } else {
    historyListBox.innerHTML = `<small style="color:#94a3b8;">Historial limpio (o Modo Incógnito / Sesión activo).</small>`;
  }

  // 3. Renderizar lista de Favoritos (Bookmarks) en el menú
  renderBookmarksInMenu();

  // 4. Actualizar Descargas dentro del menú
  if (window.ncBrowser.getDownloads) {
    const dlData = await window.ncBrowser.getDownloads();
    renderDownloadsUI(dlData);
  }
}

// Estado local del Explorador Jerárquico de Favoritos Multinivel (PC)
let bmTreeMode = true;
let bmCurrentFolder = '';
const bmExpandedFolders = new Set();
let bmBulkSelectionMode = false;
const bmSelectedIds = new Set();
let bmAutoExpandedOnce = false;

function getUiBmFolderPath(b) {
  const norm = (s) =>
    String(s || '')
      .replace(/\\/g, '/')
      .replace(/›/g, '/')
      .split('/')
      .map((x) => x.trim())
      .filter(Boolean)
      .join('/');
  if (b && b.folderPath && String(b.folderPath).trim()) return norm(b.folderPath);
  if (b && b.groupId && b.groupId !== 'grp-main' && b.groupId !== 'default') {
    const grp = (currentState.groups || []).find((g) => g.id === b.groupId);
    const gName = b.groupName || (grp ? grp.name : '');
    const subObj = grp && Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === b.subgroupId) : null;
    const sName = b.subgroupName || (subObj ? subObj.name : '');
    if (gName && gName !== 'General') return norm(sName ? `${gName}/${sName}` : gName);
  }
  return '';
}

function collectAllBmFolderPaths() {
  const set = new Set();
  (currentState.bookmarkFolders || []).forEach((f) => {
    let acc = '';
    String(f.path || '')
      .split('/')
      .filter(Boolean)
      .forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        set.add(acc);
      });
  });
  (currentState.bookmarks || []).forEach((b) => {
    const p = getUiBmFolderPath(b);
    if (p) {
      let acc = '';
      p.split('/').filter(Boolean).forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        set.add(acc);
      });
    }
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

function syncBookmarkGroupSelectors() {
  const allPaths = collectAllBmFolderPaths();
  const dl = document.getElementById('bm-folders-datalist');
  if (dl) {
    dl.innerHTML = allPaths.map((p) => `<option value="${escapeHtml(p)}"></option>`).join('');
  }
  const saveInput = document.getElementById('bm-save-folder-input');
  if (saveInput && document.activeElement !== saveInput) {
    saveInput.value = bmCurrentFolder;
  }
}

function renderBookmarksInMenu() {
  if (!bookmarksListBox) return;
  syncBookmarkGroupSelectors();

  const list = Array.isArray(currentState.bookmarks) ? currentState.bookmarks : [];
  const allPaths = collectAllBmFolderPaths();
  if (!bmAutoExpandedOnce && allPaths.length > 0) {
    bmAutoExpandedOnce = true;
    allPaths.filter((p) => !p.includes('/')).slice(0, 8).forEach((p) => bmExpandedFolders.add(p));
  }

  const headerCount = document.getElementById('bm-tree-header-count');
  if (headerCount) headerCount.textContent = `⭐ Favoritos (${list.length})`;

  const bulkBar = document.getElementById('bm-bulk-bar');
  const bulkCountEl = document.getElementById('bm-bulk-count');
  const btnToggleBulk = document.getElementById('btn-bm-toggle-bulk');
  const btnViewMode = document.getElementById('btn-bm-view-mode');
  if (bulkBar) {
    bulkBar.classList.toggle('hidden', !bmBulkSelectionMode);
    bulkBar.style.display = bmBulkSelectionMode ? 'flex' : 'none';
  }
  if (bulkCountEl) bulkCountEl.textContent = `☑️ ${bmSelectedIds.size} sel.`;
  if (btnToggleBulk) btnToggleBulk.style.borderColor = bmBulkSelectionMode ? '#38bdf8' : '';
  if (btnViewMode) btnViewMode.textContent = bmTreeMode ? '🌳 Árbol' : '📂 Carpetas';

  const bcBar = document.getElementById('bm-breadcrumbs-bar');
  if (bcBar) {
    const parts = bmCurrentFolder ? bmCurrentFolder.split('/') : [];
    let acc = '';
    const crumbs = [
      `<span data-bm-crumb="" style="cursor:pointer; font-weight:${!bmCurrentFolder ? '800' : '500'}; color:${!bmCurrentFolder ? '#38bdf8' : '#cbd5e1'};">🏠 Raíz (${list.length})</span>`
    ];
    parts.forEach((seg) => {
      acc = acc ? `${acc}/${seg}` : seg;
      const isCur = acc === bmCurrentFolder;
      crumbs.push(`<span style="color:#64748b;">›</span>`);
      crumbs.push(
        `<span data-bm-crumb="${escapeHtml(acc)}" style="cursor:pointer; font-weight:${isCur ? '800' : '500'}; color:${isCur ? '#38bdf8' : '#e2e8f0'};">📂 ${escapeHtml(seg)}</span>`
      );
    });
    bcBar.innerHTML = crumbs.join(' ');
    bcBar.querySelectorAll('[data-bm-crumb]').forEach((el) => {
      el.addEventListener('click', () => {
        bmCurrentFolder = el.getAttribute('data-bm-crumb') || '';
        const saveInp = document.getElementById('bm-save-folder-input');
        if (saveInp) saveInp.value = bmCurrentFolder;
        renderBookmarksInMenu();
      });
    });
  }

  const q = (bookmarksSearchInput ? bookmarksSearchInput.value : '').trim().toLowerCase();
  const recCounts = new Map();
  const byFolder = new Map();
  list.forEach((b) => {
    const p = getUiBmFolderPath(b);
    if (!byFolder.has(p)) byFolder.set(p, []);
    byFolder.get(p).push(b);
    if (p) {
      let acc = '';
      p.split('/').forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        recCounts.set(acc, (recCounts.get(acc) || 0) + 1);
      });
    }
  });

  const htmlRows = [];
  const renderItemCard = (b, depth, showFullPathBadge) => {
    const p = getUiBmFolderPath(b);
    const checked = bmSelectedIds.has(b.id);
    const indentPx = Math.min(depth * 14, 90);
    return `
      <div class="history-item" style="margin-left:${indentPx}px; display:flex; align-items:center; gap:6px; padding:6px 8px; border-color:${checked ? '#38bdf8' : 'rgba(255,255,255,0.06)'}; background:${checked ? 'rgba(56,189,248,0.14)' : ''};">
        ${bmBulkSelectionMode ? `<input type="checkbox" data-bm-chk="${escapeHtml(b.id)}" ${checked ? 'checked' : ''} style="accent-color:#38bdf8; cursor:pointer;" />` : ''}
        <div data-bm-open="${escapeHtml(b.url)}" data-bm-row-id="${escapeHtml(b.id)}" style="flex:1; overflow:hidden; cursor:pointer;" title="${escapeHtml(b.url)}">
          <div style="font-weight:700; color:#fde68a; font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">⭐ ${escapeHtml(b.title)}</div>
          <div style="font-size:10px; color:#94a3b8; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(b.url)}</div>
          ${showFullPathBadge && p ? `<div style="font-size:9.5px; color:#38bdf8; margin-top:1px;">📂 ${escapeHtml(p.replace(/\//g, ' › '))}</div>` : ''}
        </div>
        <button class="btn-mini" data-bm-open-newtab="${escapeHtml(b.url)}" title="Abrir en pestaña nueva" style="color:#38bdf8;">➕</button>
        <button class="btn-mini" data-bm-move-one="${escapeHtml(b.id)}" data-bm-curpath="${escapeHtml(p)}" title="Mover a otra carpeta / subcarpeta">📂</button>
        <button class="btn-mini" data-bm-del="${escapeHtml(b.id)}" title="Quitar de Favoritos" style="color:#fda4af;">✕</button>
      </div>
    `;
  };

  const renderFolderCard = (fPath, depth, isExpanded) => {
    const name = fPath.includes('/') ? fPath.slice(fPath.lastIndexOf('/') + 1) : fPath;
    const count = recCounts.get(fPath) || 0;
    const indentPx = Math.min(depth * 14, 84);
    const arrow = bmTreeMode ? (isExpanded ? '▾ 📂' : '▸ 📁') : '📁';
    return `
      <div style="margin-left:${indentPx}px; display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 8px; margin-bottom:4px; border-radius:7px; background:rgba(56,189,248,0.09); border:1px solid ${bmCurrentFolder === fPath ? '#38bdf8' : 'rgba(56,189,248,0.24)'}; cursor:pointer;" data-bm-folder-row="${escapeHtml(fPath)}">
        <div style="display:flex; align-items:center; gap:6px; overflow:hidden; flex:1;">
          <span style="font-size:12px;">${arrow}</span>
          <strong style="font-size:11.5px; color:#e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(name)}</strong>
          <span style="font-size:10.5px; color:#38bdf8;">(${count})</span>
        </div>
        <div style="display:flex; gap:3px;">
          <button class="btn-mini" data-bm-sub-create="${escapeHtml(fPath)}" title="Crear subcarpeta dentro de ${escapeHtml(name)}" style="font-size:10px; padding:1px 5px;">+Sub</button>
          ${bmBulkSelectionMode ? `<button class="btn-mini" data-bm-sel-branch="${escapeHtml(fPath)}" title="Seleccionar toda esta carpeta y subcarpetas" style="font-size:10px; padding:1px 5px;">☑️ Rama</button>` : `<button class="btn-mini" data-bm-del-folder="${escapeHtml(fPath)}" title="Quitar carpeta" style="font-size:10px; padding:1px 5px; color:#94a3b8;">✕</button>`}
        </div>
      </div>
    `;
  };

  if (q) {
    const matches = list.filter((b) => {
      const p = getUiBmFolderPath(b).toLowerCase();
      return (b.title && b.title.toLowerCase().includes(q)) || (b.url && b.url.toLowerCase().includes(q)) || p.includes(q);
    });
    matches.slice(0, 350).forEach((b) => htmlRows.push(renderItemCard(b, 0, true)));
  } else if (bmTreeMode) {
    const childrenByParent = new Map();
    allPaths.forEach((fp) => {
      const parent = fp.includes('/') ? fp.slice(0, fp.lastIndexOf('/')) : '';
      if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
      childrenByParent.get(parent).push(fp);
    });
    const walk = (parentPath, depth) => {
      const subs = childrenByParent.get(parentPath) || [];
      subs.forEach((fp) => {
        const exp = bmExpandedFolders.has(fp);
        htmlRows.push(renderFolderCard(fp, depth, exp));
        if (exp) {
          walk(fp, depth + 1);
          (byFolder.get(fp) || []).slice(0, 250).forEach((b) => htmlRows.push(renderItemCard(b, depth + 1, false)));
        }
      });
    };
    walk(bmCurrentFolder, 0);
    (byFolder.get(bmCurrentFolder) || []).slice(0, 350).forEach((b) => htmlRows.push(renderItemCard(b, 0, false)));
  } else {
    const directSubs = allPaths.filter((fp) => (fp.includes('/') ? fp.slice(0, fp.lastIndexOf('/')) : '') === bmCurrentFolder);
    directSubs.forEach((fp) => htmlRows.push(renderFolderCard(fp, 0, false)));
    (byFolder.get(bmCurrentFolder) || []).slice(0, 400).forEach((b) => htmlRows.push(renderItemCard(b, 0, false)));
  }

  if (htmlRows.length === 0) {
    bookmarksListBox.innerHTML = `<small style="color:#94a3b8;">Esta ubicación está vacía. Usa <strong>+📁 Carpeta</strong> para crear jerarquías (ej. <code>telefono/yt/gracioso</code> o <code>X/fotos raras/p</code>) o <strong>📥 Importar</strong> para cargar favoritos masivamente.</small>`;
    return;
  }

  bookmarksListBox.innerHTML = htmlRows.join('');

  bookmarksListBox.querySelectorAll('[data-bm-folder-row]').forEach((rowEl) => {
    rowEl.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      const fp = rowEl.getAttribute('data-bm-folder-row');
      if (bmTreeMode) {
        if (bmExpandedFolders.has(fp)) bmExpandedFolders.delete(fp);
        else bmExpandedFolders.add(fp);
      }
      bmCurrentFolder = fp;
      const saveInp = document.getElementById('bm-save-folder-input');
      if (saveInp) saveInp.value = fp;
      renderBookmarksInMenu();
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-sub-create]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const parent = btn.getAttribute('data-bm-sub-create') || '';
      const sub = prompt(`Nueva subcarpeta dentro de "${parent}":\n(Puedes anidar varias con '/', ej: fotos raras/p)`);
      if (sub && sub.trim()) {
        const res = await window.ncBrowser.createBookmarkFolder({ pathOrName: sub.trim(), parentPath: parent });
        if (res && res.path) {
          let acc = '';
          res.path.split('/').forEach((seg) => {
            acc = acc ? `${acc}/${seg}` : seg;
            bmExpandedFolders.add(acc);
          });
        }
        renderBookmarksInMenu();
      }
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-sel-branch]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const branch = btn.getAttribute('data-bm-sel-branch') || '';
      const ids = list
        .filter((b) => {
          const p = getUiBmFolderPath(b);
          return p === branch || p.startsWith(branch + '/');
        })
        .map((b) => b.id);
      const allIn = ids.length > 0 && ids.every((id) => bmSelectedIds.has(id));
      ids.forEach((id) => (allIn ? bmSelectedIds.delete(id) : bmSelectedIds.add(id)));
      renderBookmarksInMenu();
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-del-folder]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const fp = btn.getAttribute('data-bm-del-folder');
      if (confirm(`¿Quitar la carpeta "${fp}"? (Tus favoritos dentro subirán intactos al nivel superior)`)) {
        await window.ncBrowser.deleteBookmarkFolder({ folderPath: fp, deleteItems: false });
        if (bmCurrentFolder === fp) bmCurrentFolder = '';
        renderBookmarksInMenu();
      }
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-chk]').forEach((chk) => {
    chk.addEventListener('change', (ev) => {
      const id = chk.getAttribute('data-bm-chk');
      if (ev.target.checked) bmSelectedIds.add(id);
      else bmSelectedIds.delete(id);
      renderBookmarksInMenu();
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-open]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (bmBulkSelectionMode) {
        const id = el.getAttribute('data-bm-row-id');
        if (bmSelectedIds.has(id)) bmSelectedIds.delete(id);
        else bmSelectedIds.add(id);
        renderBookmarksInMenu();
        return;
      }
      const url = el.getAttribute('data-bm-open');
      await closeMasterMenu();
      await window.ncBrowser.navigate(url);
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-open-newtab]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const url = btn.getAttribute('data-bm-open-newtab');
      if (!url) return;
      await closeMasterMenu();
      await window.ncBrowser.createTab(url);
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-move-one]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const id = btn.getAttribute('data-bm-move-one');
      const cur = btn.getAttribute('data-bm-curpath') || '';
      const next = prompt('Mover favorito a ruta de carpeta (vacío = Raíz, ej: telefono/yt/gracioso):', cur);
      if (next !== null) {
        await window.ncBrowser.updateBookmark({ id, folderPath: next });
        renderBookmarksInMenu();
      }
    });
  });

  bookmarksListBox.querySelectorAll('[data-bm-del]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-bm-del');
      await window.ncBrowser.removeBookmark(id);
      bmSelectedIds.delete(id);
      renderBookmarksInMenu();
    });
  });
}

function switchMasterMenuTab(target) {
  document.querySelectorAll('.menu-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-menutab') === target);
  });
  const liveDlBanner = document.getElementById('menu-dl-live-banner');
  if (liveDlBanner) {
    liveDlBanner.classList.toggle('hidden', target === 'tab-downloads');
  }
  const panes = {
    'tab-shields': 'menutab-shields',
    'tab-bookmarks': 'menutab-bookmarks',
    'tab-downloads': 'menutab-downloads',
    'tab-layout': 'menutab-layout',
    'tab-history': 'menutab-history',
    'tab-dev': 'menutab-dev'
  };
  Object.entries(panes).forEach(([tabKey, domId]) => {
    const el = document.getElementById(domId);
    if (el) el.classList.toggle('hidden', tabKey !== target);
  });
  refreshMasterMenuData();
}

// Cambio de pestañas internas dentro del menú maestro
document.querySelectorAll('.menu-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchMasterMenuTab(btn.getAttribute('data-menutab'));
  });
});

if (btnMenuOpenDlTab) {
  btnMenuOpenDlTab.addEventListener('click', () => switchMasterMenuTab('tab-downloads'));
}
if (bookmarksSearchInput) {
  bookmarksSearchInput.addEventListener('input', renderBookmarksInMenu);
}
function openQuickBookmarkPopover() {
  const existingPop = document.getElementById('nc-bm-quick-popover');
  if (existingPop) {
    existingPop.remove();
    return;
  }
  const activeTab = (currentState.tabs || []).find((t) => t.id === currentState.activeTabId);
  if (!activeTab || !activeTab.url || activeTab.url.startsWith('browser-nc://')) return;

  const list = Array.isArray(currentState.bookmarks) ? currentState.bookmarks : [];
  const existingBm = list.find((b) => b.url === activeTab.url);
  const lastFolder = localStorage.getItem('nc_last_bm_folder') || '';
  const initialFolder = existingBm ? getUiBmFolderPath(existingBm) : (bmCurrentFolder || lastFolder);
  const allPaths = collectAllBmFolderPaths();

  const pop = document.createElement('div');
  pop.id = 'nc-bm-quick-popover';
  pop.style.cssText = 'position:fixed; top:56px; right:16px; width:310px; z-index:99999; background:#0f172a; border:1px solid rgba(56,189,248,0.45); border-radius:12px; padding:12px; box-shadow:0 16px 40px rgba(0,0,0,0.65); color:#e2e8f0; font-family:inherit;';
  pop.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
      <strong style="font-size:13px; color:#fde68a;">⭐ ${existingBm ? 'Editar favorito' : 'Guardar favorito'}</strong>
      <button id="nc-bm-q-close" class="btn-mini" style="color:#94a3b8;">✕</button>
    </div>
    <div style="font-size:11px; color:#94a3b8; margin-bottom:8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(activeTab.title || activeTab.url)}</div>
    <label style="display:block; font-size:11px; color:#cbd5e1; margin-bottom:4px;">Carpeta / subcarpeta (ej: PC/Random/Risa):</label>
    <input id="nc-bm-q-folder" list="bm-folders-datalist" value="${escapeHtml(initialFolder)}" placeholder="Vacío = Raíz" style="width:100%; box-sizing:border-box; padding:6px 8px; border-radius:7px; border:1px solid rgba(148,163,184,0.3); background:#1e293b; color:#f8fafc; font-size:12px; margin-bottom:8px;" />
    ${allPaths.length ? `<div style="display:flex; flex-wrap:wrap; gap:4px; max-height:76px; overflow:auto; margin-bottom:10px;">
      <button type="button" data-q-pick="" class="btn-mini" style="font-size:10px;">🏠 Raíz</button>
      ${allPaths.slice(0, 18).map((p) => `<button type="button" data-q-pick="${escapeHtml(p)}" class="btn-mini" style="font-size:10px;">📂 ${escapeHtml(p)}</button>`).join('')}
    </div>` : ''}
    <div style="display:flex; gap:6px; justify-content:flex-end;">
      ${existingBm ? `<button id="nc-bm-q-remove" class="btn-mini" style="color:#fda4af; border-color:rgba(253,164,175,0.4);">🗑️ Quitar</button>` : ''}
      <button id="nc-bm-q-save" class="btn-mini" style="background:#0ea5e9; color:#0b1120; font-weight:700; border:none; padding:5px 12px;">💾 Guardar</button>
    </div>
  `;
  document.body.appendChild(pop);

  const folderInput = pop.querySelector('#nc-bm-q-folder');
  pop.querySelector('#nc-bm-q-close')?.addEventListener('click', () => pop.remove());
  pop.querySelectorAll('[data-q-pick]').forEach((b) => {
    b.addEventListener('click', () => {
      if (folderInput) folderInput.value = b.getAttribute('data-q-pick') || '';
    });
  });
  pop.querySelector('#nc-bm-q-remove')?.addEventListener('click', async () => {
    if (existingBm) await window.ncBrowser.removeBookmark(existingBm.id);
    pop.remove();
    renderBookmarksInMenu();
  });
  pop.querySelector('#nc-bm-q-save')?.addEventListener('click', async () => {
    const chosen = (folderInput ? folderInput.value : '').trim();
    localStorage.setItem('nc_last_bm_folder', chosen);
    bmCurrentFolder = chosen;
    await window.ncBrowser.toggleBookmark({ folderPath: chosen, forceUpdate: true });
    if (chosen) {
      let acc = '';
      chosen.split('/').map((s) => s.trim()).filter(Boolean).forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        bmExpandedFolders.add(acc);
      });
    }
    pop.remove();
    renderBookmarksInMenu();
  });
}

if (btnBookmarkStar) {
  btnBookmarkStar.addEventListener('click', async () => {
    openQuickBookmarkPopover();
  });
}
if (menuBtnFavQuick) {
  menuBtnFavQuick.addEventListener('click', async () => {
    await window.ncBrowser.toggleBookmark({});
    renderBookmarksInMenu();
  });
}
if (btnAddCurrentBookmark) {
  btnAddCurrentBookmark.addEventListener('click', async () => {
    const saveInp = document.getElementById('bm-save-folder-input');
    const folderPath = saveInp ? saveInp.value.trim() : bmCurrentFolder;
    await window.ncBrowser.toggleBookmark({ folderPath, forceUpdate: true });
    if (folderPath) {
      let acc = '';
      folderPath.split('/').map((s) => s.trim()).filter(Boolean).forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        bmExpandedFolders.add(acc);
      });
    }
    renderBookmarksInMenu();
  });
}

document.getElementById('btn-bm-new-folder')?.addEventListener('click', async () => {
  const hint = bmCurrentFolder ? `Dentro de "${bmCurrentFolder}" (o ruta multinivel con '/'):` : 'Nombre o ruta multinivel (ej: telefono/yt/gracioso o X/fotos raras/p):';
  const raw = prompt(hint);
  if (raw && raw.trim()) {
    const res = await window.ncBrowser.createBookmarkFolder({ pathOrName: raw.trim(), parentPath: bmCurrentFolder });
    if (res && res.path) {
      let acc = '';
      res.path.split('/').forEach((seg) => {
        acc = acc ? `${acc}/${seg}` : seg;
        bmExpandedFolders.add(acc);
      });
      bmCurrentFolder = res.path;
    }
    renderBookmarksInMenu();
  }
});

document.getElementById('btn-bm-view-mode')?.addEventListener('click', () => {
  bmTreeMode = !bmTreeMode;
  renderBookmarksInMenu();
});

document.getElementById('btn-bm-toggle-bulk')?.addEventListener('click', () => {
  bmBulkSelectionMode = !bmBulkSelectionMode;
  if (!bmBulkSelectionMode) bmSelectedIds.clear();
  renderBookmarksInMenu();
});

document.getElementById('btn-bm-select-visible')?.addEventListener('click', () => {
  const q = (bookmarksSearchInput ? bookmarksSearchInput.value : '').trim().toLowerCase();
  const list = Array.isArray(currentState.bookmarks) ? currentState.bookmarks : [];
  const scopeIds = list
    .filter((b) => {
      const p = getUiBmFolderPath(b);
      const passFolder = !bmCurrentFolder || p === bmCurrentFolder || p.startsWith(bmCurrentFolder + '/');
      const passQuery = !q || (b.title && b.title.toLowerCase().includes(q)) || (b.url && b.url.toLowerCase().includes(q)) || p.toLowerCase().includes(q);
      return passFolder && passQuery;
    })
    .map((b) => b.id);
  const allSel = scopeIds.length > 0 && scopeIds.every((id) => bmSelectedIds.has(id));
  scopeIds.forEach((id) => (allSel ? bmSelectedIds.delete(id) : bmSelectedIds.add(id)));
  renderBookmarksInMenu();
});

document.getElementById('btn-bm-bulk-move-apply')?.addEventListener('click', async () => {
  if (bmSelectedIds.size === 0) return;
  const targetInp = document.getElementById('bm-bulk-move-target');
  const dest = targetInp ? targetInp.value.trim() : '';
  await window.ncBrowser.bulkMoveBookmarks({ ids: Array.from(bmSelectedIds), targetFolderPath: dest });
  bmSelectedIds.clear();
  bmBulkSelectionMode = false;
  renderBookmarksInMenu();
});

document.getElementById('btn-bm-bulk-export')?.addEventListener('click', async () => {
  if (bmSelectedIds.size === 0) return;
  await window.ncBrowser.exportBookmarks('html', { onlyIds: Array.from(bmSelectedIds) });
});

document.getElementById('btn-bm-bulk-delete')?.addEventListener('click', async () => {
  if (bmSelectedIds.size === 0) return;
  if (confirm(`¿Eliminar los ${bmSelectedIds.size} favoritos seleccionados?`)) {
    await window.ncBrowser.bulkDeleteBookmarks({ ids: Array.from(bmSelectedIds) });
    bmSelectedIds.clear();
    renderBookmarksInMenu();
  }
});

document.getElementById('btn-bm-import-massive')?.addEventListener('click', async () => {
  const dest = prompt('Carpeta contenedora destino (deja vacío para importar en la Raíz respetando las subcarpetas del archivo, o escribe ej: telefono):', bmCurrentFolder);
  if (dest === null) return;
  const res = await window.ncBrowser.importBookmarksMassive({ targetBaseFolder: dest.trim() });
  if (res && res.ok) {
    alert(`✅ ${res.added} favoritos nuevos importados con su estructura de carpetas.`);
    renderBookmarksInMenu();
  }
});

// Eventos del Puente Estructurado de Galerías -> Descargador Externo
const showBridgeStatus = (txt) => {
  const msgEl = document.getElementById('bridge-status-msg');
  if (!msgEl) return;
  msgEl.textContent = txt;
  msgEl.classList.remove('hidden');
  setTimeout(() => msgEl.classList.add('hidden'), 6500);
};

document.getElementById('btn-bridge-cfg-toggle')?.addEventListener('click', () => {
  const row = document.getElementById('bridge-cfg-row');
  const inp = document.getElementById('input-bridge-endpoint');
  if (!row) return;
  const willShow = row.classList.contains('hidden');
  row.classList.toggle('hidden', !willShow);
  row.style.display = willShow ? 'flex' : 'none';
  if (willShow && inp) inp.value = currentState.externalDownloaderEndpoint || 'http://127.0.0.1:8765';
});

document.getElementById('btn-bridge-save-endpoint')?.addEventListener('click', async () => {
  const inp = document.getElementById('input-bridge-endpoint');
  if (!inp) return;
  const res = await window.ncBrowser.setExternalDownloaderUrl(inp.value);
  if (res?.ok) showBridgeStatus(`✅ Destino guardado: ${res.endpoint}`);
});

document.getElementById('btn-bridge-send-ext')?.addEventListener('click', async () => {
  showBridgeStatus('⏳ Extrayendo estructura de galería/medio...');
  const res = await window.ncBrowser.bridgeGalleryJob({ mode: 'send' });
  showBridgeStatus(res?.message || 'Listo');
});

document.getElementById('btn-bridge-save-queue')?.addEventListener('click', async () => {
  showBridgeStatus('⏳ Guardando manifiesto .ncdl.json + .txt...');
  const res = await window.ncBrowser.bridgeGalleryJob({ mode: 'manifest' });
  showBridgeStatus(res?.message || 'Cola guardada');
});

document.getElementById('btn-bridge-dl-local')?.addEventListener('click', async () => {
  showBridgeStatus('⏳ Iniciando descarga directa de galería...');
  const res = await window.ncBrowser.bridgeGalleryJob({ mode: 'local_download' });
  showBridgeStatus(res?.message || 'Descarga iniciada');
});

if (btnExportBmHtml) {
  btnExportBmHtml.addEventListener('click', async () => {
    await window.ncBrowser.exportBookmarks('html', { folderPrefixFilter: bmCurrentFolder });
  });
}
if (btnExportBmJson) {
  btnExportBmJson.addEventListener('click', async () => {
    await window.ncBrowser.exportBookmarks('json', { folderPrefixFilter: bmCurrentFolder });
  });
}

btnMasterMenu.addEventListener('click', () => {
  if (isMasterMenuOpen) closeMasterMenu();
  else openMasterMenu();
});

masterDropdownBackdrop.addEventListener('click', (e) => {
  if (e.target === masterDropdownBackdrop) {
    closeMasterMenu();
  }
});

// Eventos de Ámbito (General vs Sitio Actual), Perfiles de Protección, Reglas Granulares, Incógnito y Anti-Rastreo
if (btnScopeGlobal && btnScopeSite) {
  btnScopeGlobal.addEventListener('click', () => {
    shieldEditScope = 'global';
    applyDockAndPerfClasses();
  });
  btnScopeSite.addEventListener('click', () => {
    if (!getActiveTabHost()) return;
    shieldEditScope = 'site';
    applyDockAndPerfClasses();
  });
}

if (btnResetSiteOverride) {
  btnResetSiteOverride.addEventListener('click', async () => {
    const host = getActiveTabHost();
    if (!host) return;
    shieldEditScope = 'global';
    await window.ncBrowser.updatePrivacyAndPerfConfig({
      siteHost: host,
      clearSiteOverride: true
    });
  });
}

selectProtectionProfile.addEventListener('change', async (e) => {
  const host = shieldEditScope === 'site' ? getActiveTabHost() : '';
  await window.ncBrowser.updatePrivacyAndPerfConfig({
    siteHost: host || undefined,
    protectionProfile: e.target.value
  });
});

chkIncognitoMode.addEventListener('change', async (e) => {
  await window.ncBrowser.updatePrivacyAndPerfConfig({
    incognitoMode: e.target.checked
  });
});

function sendUpdatedShieldRules() {
  const host = shieldEditScope === 'site' ? getActiveTabHost() : '';
  window.ncBrowser.updatePrivacyAndPerfConfig({
    siteHost: host || undefined,
    shieldRules: {
      blockAds: chkRuleAds.checked,
      blockPopups: chkRulePopups ? chkRulePopups.checked : true,
      blockTrackers: chkRuleTrackers.checked,
      stripUrlParams: chkRuleUtm.checked,
      canvasFarbling: chkRuleFarbling.checked,
      spoofViewport: chkSpoofViewport.checked,
      blockWebRTC: chkRuleWebrtc.checked
    }
  });
}

[chkSpoofViewport, chkRuleAds, chkRulePopups, chkRuleTrackers, chkRuleUtm, chkRuleFarbling, chkRuleWebrtc].filter(Boolean).forEach((el) => {
  el.addEventListener('change', sendUpdatedShieldRules);
});

chkHideOtherGroups.addEventListener('change', async (e) => {
  await window.ncBrowser.setLayoutConfig({
    hideOtherGroupsInBar: e.target.checked
  });
});

chkEnablePreviews.addEventListener('change', async (e) => {
  await window.ncBrowser.setLayoutConfig({
    enableTabPreviews: e.target.checked
  });
});

if (hubChkPreviews) {
  hubChkPreviews.addEventListener('change', async (e) => {
    await window.ncBrowser.setLayoutConfig({
      enableTabPreviews: e.target.checked
    });
  });
}

ramLimitInput.addEventListener('change', async (e) => {
  await window.ncBrowser.setMaxLoadedTabs(Number(e.target.value) || 4);
});

selectHistoryRetention.addEventListener('change', async (e) => {
  await window.ncBrowser.setHistoryRetention(e.target.value);
  await refreshMasterMenuData();
});

btnClearHistory.addEventListener('click', async () => {
  await window.ncBrowser.clearHistory();
  await refreshMasterMenuData();
});

// Botones de posición de pestañas y grupos (Arriba, Abajo, Izquierda, Derecha)
document.querySelectorAll('.dock-pos-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const pos = btn.getAttribute('data-dock');
    await window.ncBrowser.setLayoutConfig({
      tabDockPosition: pos,
      tabBarMinimized: false,
      tabBarHidden: false
    });
    await closeMasterMenu();
  });
});

async function toggleMinimizeTabBar() {
  const dock = currentState.tabDockPosition || 'top';
  const isVertical = dock === 'left' || dock === 'right';
  const isHidden = Boolean(currentState.tabBarHidden);
  const isMin = Boolean(currentState.tabBarMinimized);

  if (isVertical) {
    // Ciclo de 3 estados en barra lateral: Expandida -> Compacta (solo iconos) -> Oculta (0px) -> Expandida
    if (!isMin && !isHidden) {
      await window.ncBrowser.setLayoutConfig({ tabBarMinimized: true, tabBarHidden: false });
    } else if (isMin && !isHidden) {
      await window.ncBrowser.setLayoutConfig({ tabBarMinimized: false, tabBarHidden: true });
    } else {
      await window.ncBrowser.setLayoutConfig({ tabBarMinimized: false, tabBarHidden: false });
    }
  } else {
    const nextHidden = !(isHidden || isMin);
    await window.ncBrowser.setLayoutConfig({ tabBarMinimized: nextHidden, tabBarHidden: nextHidden });
  }
}

btnToggleTabbarMin.addEventListener('click', toggleMinimizeTabBar);
menuBtnMinimizeTabs.addEventListener('click', async () => {
  await toggleMinimizeTabBar();
  await closeMasterMenu();
});

if (btnToggleProfileRail) {
  btnToggleProfileRail.addEventListener('click', async () => {
    await window.ncBrowser.toggleProfileRail();
  });
}

if (menuBtnToggleProfiles) {
  menuBtnToggleProfiles.addEventListener('click', async () => {
    await window.ncBrowser.toggleProfileRail();
    await closeMasterMenu();
  });
}

// ============================================================================
// 3. CENTRO DE PESTAÑAS AGRUPADAS Y BUSCADOR INSTANTÁNEO (Ctrl+K)
// ============================================================================

async function openTabHub(focusSearch = true) {
  if (isMasterMenuOpen) {
    isMasterMenuOpen = false;
    masterDropdownBackdrop.classList.add('hidden');
    btnMasterMenu.classList.remove('active');
  }
  // Ubicar automáticamente la página donde está la pestaña activa (ej. 201/980)
  const actGrpId = currentState.activeGroupId;
  if (actGrpId) {
    const grpTabs = currentState.tabs.filter((t) => t.groupId === actGrpId);
    const actIdx = grpTabs.findIndex((t) => t.id === currentState.activeTabId);
    if (actIdx >= 0) {
      if (!groupHubState[actGrpId]) {
        groupHubState[actGrpId] = { page: 0, search: '', subgroupId: 'ALL' };
      }
      groupHubState[actGrpId].page = Math.floor(actIdx / HUB_PAGE_SIZE);
    }
  }
  isHubOpen = true;
  tabCommandModal.classList.remove('hidden');
  await syncOverlayVisibility();
  renderGroupsStrip();
  renderTabCommandHub();
  if (focusSearch) {
    setTimeout(() => hubSearchInput.focus(), 40);
  }
}

async function closeTabHub() {
  isHubOpen = false;
  tabCommandModal.classList.add('hidden');
  await syncOverlayVisibility();
  renderGroupsStrip();
}

let hubSelectedTabIds = new Set();
let hubPageSizeDynamic = 9;

function extractYoutubeThumbUrl(rawUrl) {
  try {
    if (!rawUrl || (!rawUrl.includes('youtube.com') && !rawUrl.includes('youtu.be'))) return '';
    const u = new URL(rawUrl);
    const id =
      u.searchParams.get('v') ||
      (u.pathname.startsWith('/shorts/') ? u.pathname.split('/')[2] : '') ||
      (u.hostname === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : '');
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : '';
  } catch (e) {
    return '';
  }
}

function countDuplicateTabs() {
  const seen = new Set();
  let dups = 0;
  for (const t of (currentState.tabs || [])) {
    const k = `${t.groupId}::${String(t.url || '').trim().replace(/\/$/, '')}`;
    if (seen.has(k)) dups++;
    else seen.add(k);
  }
  return dups;
}

function syncHubBulkBar() {
  const bar = document.getElementById('hub-bulk-bar');
  const cntEl = document.getElementById('hub-bulk-count');
  const selGrp = document.getElementById('hub-bulk-move-group');
  if (!bar) return;
  if (hubSelectedTabIds.size === 0) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  if (cntEl) cntEl.textContent = `☑️ ${hubSelectedTabIds.size} pestañas seleccionadas`;
  if (selGrp) {
    const curVal = selGrp.value;
    selGrp.innerHTML = (currentState.groups || [])
      .map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === curVal ? 'selected' : ''}>${escapeHtml(g.icon || '📁')} ${escapeHtml(g.name)}</option>`)
      .join('');
  }
}

document.getElementById('btn-hub-dedupe')?.addEventListener('click', async () => {
  const res = await window.ncBrowser.dedupeTabs(hubFilterGroupId);
  if (res && res.removed > 0) {
    renderTabCommandHub();
  }
});

document.getElementById('btn-hub-density')?.addEventListener('click', (e) => {
  hubPageSizeDynamic = hubPageSizeDynamic === 9 ? 18 : 9;
  e.currentTarget.textContent = `⊞ Vista ${hubPageSizeDynamic}`;
  renderTabCommandHub();
});

document.getElementById('btn-hub-bulk-cancel')?.addEventListener('click', () => {
  hubSelectedTabIds.clear();
  syncHubBulkBar();
  renderTabCommandHub();
});

document.getElementById('btn-hub-bulk-sleep')?.addEventListener('click', async () => {
  await window.ncBrowser.bulkTabsAction({ tabIds: Array.from(hubSelectedTabIds), action: 'hibernate' });
  hubSelectedTabIds.clear();
  syncHubBulkBar();
});

document.getElementById('btn-hub-bulk-close')?.addEventListener('click', async () => {
  await window.ncBrowser.bulkTabsAction({ tabIds: Array.from(hubSelectedTabIds), action: 'close' });
  hubSelectedTabIds.clear();
  syncHubBulkBar();
});

document.getElementById('btn-hub-bulk-move')?.addEventListener('click', async () => {
  const targetGroupId = document.getElementById('hub-bulk-move-group')?.value || currentState.activeGroupId;
  await window.ncBrowser.bulkTabsAction({ tabIds: Array.from(hubSelectedTabIds), action: 'move', targetGroupId });
  hubSelectedTabIds.clear();
  syncHubBulkBar();
});

function renderTabCommandHub() {
  hubStatLive.textContent = currentState.liveCount;
  hubStatHibernated.textContent = currentState.hibernatedCount;
  hubStatSaved.textContent = `~${currentState.estimatedRamSavedMB} MB`;
  const dupBadge = document.getElementById('hub-dup-badge');
  if (dupBadge) dupBadge.textContent = countDuplicateTabs();
  syncHubBulkBar();

  hubGroupFilters.innerHTML = '';
  const allBtn = document.createElement('button');
  allBtn.className = 'group-chip' + (hubFilterGroupId === 'ALL' ? ' active' : '');
  allBtn.textContent = `🌐 Todos (${currentState.tabs.length})`;
  allBtn.addEventListener('click', () => {
    hubFilterGroupId = 'ALL';
    renderGroupsStrip();
    renderTabCommandHub();
  });
  hubGroupFilters.appendChild(allBtn);

  for (const grp of currentState.groups) {
    const count = currentState.tabs.filter((t) => t.groupId === grp.id).length;
    const btn = document.createElement('button');
    btn.className = 'group-chip' + (hubFilterGroupId === grp.id ? ' active' : '');
    btn.style.setProperty('--group-color', grp.color);
    btn.innerHTML = `<span>${escapeHtml(grp.icon)} ${escapeHtml(grp.name)} (${count})</span>`;
    btn.addEventListener('click', () => {
      hubFilterGroupId = grp.id;
      renderGroupsStrip();
      renderTabCommandHub();
    });
    hubGroupFilters.appendChild(btn);
  }

  hubGroupsGrid.innerHTML = '';
  hubGroupsGrid.classList.toggle('single-focus-mode', hubFilterGroupId !== 'ALL');
  const query = hubSearchQuery.trim().toLowerCase();

  const groupsToShow =
    hubFilterGroupId === 'ALL'
      ? currentState.groups
      : currentState.groups.filter((g) => g.id === hubFilterGroupId);

  const pageSize = hubFilterGroupId !== 'ALL' ? Math.max(18, hubPageSizeDynamic) : hubPageSizeDynamic;

  for (const grp of groupsToShow) {
    if (!groupHubState[grp.id]) {
      groupHubState[grp.id] = { page: 0, search: '', subgroupId: 'ALL', moreOpen: false };
    }
    const gState = groupHubState[grp.id];
    const subgroups = Array.isArray(grp.subgroups) ? grp.subgroups : [];

    if (gState.subgroupId !== 'ALL' && gState.subgroupId !== 'NONE' && !subgroups.some((s) => s.id === gState.subgroupId)) {
      gState.subgroupId = 'ALL';
    }

    const localQuery = (gState.search || '').trim().toLowerCase();

    const allGroupTabs = currentState.tabs.filter((t) => {
      if (t.groupId !== grp.id) return false;
      if (!query) return true;
      return (
        (t.title && t.title.toLowerCase().includes(query)) ||
        (t.url && t.url.toLowerCase().includes(query)) ||
        (grp.name && grp.name.toLowerCase().includes(query))
      );
    });

    if (query && allGroupTabs.length === 0) continue;

    const matchingTabs = allGroupTabs.filter((t) => {
      if (gState.subgroupId === 'NONE' && t.subgroupId) return false;
      if (gState.subgroupId !== 'ALL' && gState.subgroupId !== 'NONE' && t.subgroupId !== gState.subgroupId) {
        return false;
      }
      if (!localQuery) return true;
      return (
        (t.title && t.title.toLowerCase().includes(localQuery)) ||
        (t.url && t.url.toLowerCase().includes(localQuery))
      );
    });

    const totalPages = Math.max(1, Math.ceil(matchingTabs.length / pageSize));
    if (gState.page >= totalPages) gState.page = totalPages - 1;
    if (gState.page < 0) gState.page = 0;

    const startIdx = gState.page * pageSize;
    const pagedTabs = matchingTabs.slice(startIdx, startIdx + pageSize);

    const col = document.createElement('div');
    col.className = 'hub-group-column';
    col.style.setProperty('--group-color', grp.color || '#ff5500');

    const subChipsHtml = [
      `<button class="sub-chip ${gState.subgroupId === 'ALL' ? 'active' : ''}" data-sub-select="ALL">Todos (${allGroupTabs.length})</button>`,
      ...subgroups.map((s) => {
        const cnt = allGroupTabs.filter((t) => t.subgroupId === s.id).length;
        return `<span class="sub-chip-wrap ${gState.subgroupId === s.id ? 'active' : ''}">
          <button class="sub-chip-btn" data-sub-select="${escapeHtml(s.id)}">🏷️ ${escapeHtml(s.name)} (${cnt})</button>
          <button class="sub-chip-del" data-sub-del="${escapeHtml(s.id)}" title="Borrar división">✕</button>
        </span>`;
      })
    ].join('');

    const header = document.createElement('div');
    header.className = 'hub-group-header';
    header.innerHTML = `
      <div class="hub-col-top-row">
        <div class="hub-group-title">
          <span style="font-size:17px;">${escapeHtml(grp.icon || '📁')}</span>
          <span>${escapeHtml(grp.name)}</span>
          <span class="group-count" style="font-size:11px; padding:2px 8px;">${matchingTabs.length}</span>
        </div>
        <div class="hub-col-actions">
          <button class="btn-mini btn-add-tab-grp" style="border-color:rgba(56,189,248,0.4);color:#bae6fd;font-weight:700;" title="Nueva pestaña en ${escapeHtml(grp.name)}">＋ Nueva</button>
          <button class="btn-mini btn-sleep-all-grp" title="Dormir todas las pestañas de este grupo a 0 MB">❄️ 0 MB</button>
          <button class="btn-mini btn-activate-grp" title="Ver en pantalla ancha solo este grupo">${hubFilterGroupId === grp.id ? '◫ Todos' : '⛶ Expandir'}</button>
          <button class="btn-mini btn-more-grp" title="Más herramientas del grupo">⋯</button>

          <div class="hub-more-menu ${gState.moreOpen ? '' : 'hidden'}">
            <button class="hub-more-item btn-edit-grp">✏️ Editar nombre y color</button>
            <button class="hub-more-item btn-sort-domain-grp">🌐 Ordenar por dominio</button>
            <button class="hub-more-item btn-select-page-grp">☑️ Seleccionar esta página</button>
            <button class="hub-more-item btn-bm-all-grp">⭐ Guardar todo en Favoritos</button>
            <button class="hub-more-item btn-weekdays-grp">📅 Crear Lunes a Domingo</button>
            ${currentState.groups.length > 1 ? '<button class="hub-more-item btn-del-grp" style="color:#fda4af;">🗑️ Eliminar este grupo</button>' : ''}
          </div>
        </div>
      </div>

      <div class="hub-group-editor ${gState.editing ? '' : 'hidden'}" style="display:${gState.editing ? 'flex' : 'none'}; align-items:center; gap:6px; background:rgba(15,23,42,0.85); padding:6px 8px; border-radius:8px; border:1px solid rgba(56,189,248,0.35);">
        <input type="text" class="edit-grp-icon" value="${escapeHtml(grp.icon || '📁')}" style="width:36px; text-align:center; background:#0b0c10; border:1px solid rgba(255,255,255,0.16); color:#fff; border-radius:5px; padding:4px;" />
        <input type="text" class="edit-grp-name" value="${escapeHtml(grp.name)}" style="flex:1; background:#0b0c10; border:1px solid rgba(255,255,255,0.16); color:#fff; border-radius:5px; padding:4px 8px; font-size:12px;" />
        <input type="color" class="edit-grp-color" value="${escapeHtml(grp.color || '#ff5500')}" style="width:34px; height:26px; border:none; background:transparent; cursor:pointer;" />
        <button class="btn-mini btn-save-grp-edit" style="border-color:#10b981;color:#34d399;">💾 Guardar</button>
      </div>

      <div class="hub-subgroups-bar">
        <div class="hub-subgroups-chips">${subChipsHtml}</div>
        <div class="hub-subgroup-Creator">
          <input type="text" class="hub-sub-input" placeholder="+ División..." style="width:105px;" />
          <button class="btn-mini btn-add-sub" title="Crear división">＋</button>
        </div>
      </div>

      <div class="hub-group-toolbar">
        <input type="text" class="hub-local-search" placeholder="🔍 Filtrar en ${escapeHtml(grp.name)}..." value="${escapeHtml(gState.search)}" />
        <div class="hub-pager">
          <button class="btn-mini btn-page-prev" ${gState.page <= 0 ? 'disabled' : ''}>◀</button>
          <span class="hub-page-info">${matchingTabs.length > 0 ? `${startIdx + 1}-${Math.min(startIdx + pageSize, matchingTabs.length)} / ${matchingTabs.length}` : '0'}</span>
          <button class="btn-mini btn-page-next" ${gState.page >= totalPages - 1 ? 'disabled' : ''}>▶</button>
        </div>
      </div>
    `;

    header.querySelector('.btn-more-grp').addEventListener('click', (e) => {
      e.stopPropagation();
      gState.moreOpen = !gState.moreOpen;
      renderTabCommandHub();
    });

    header.querySelector('.btn-edit-grp').addEventListener('click', () => {
      gState.moreOpen = false;
      gState.editing = !gState.editing;
      renderTabCommandHub();
    });

    header.querySelector('.btn-sort-domain-grp').addEventListener('click', async () => {
      gState.moreOpen = false;
      await window.ncBrowser.sortGroupTabs({ groupId: grp.id, by: 'domain' });
    });

    header.querySelector('.btn-select-page-grp').addEventListener('click', () => {
      gState.moreOpen = false;
      pagedTabs.forEach((pt) => hubSelectedTabIds.add(pt.id));
      renderTabCommandHub();
    });

    const saveEditBtn = header.querySelector('.btn-save-grp-edit');
    if (saveEditBtn) {
      saveEditBtn.addEventListener('click', async () => {
        const newIcon = header.querySelector('.edit-grp-icon').value.trim() || '📁';
        const newName = header.querySelector('.edit-grp-name').value.trim() || grp.name;
        const newColor = header.querySelector('.edit-grp-color').value || grp.color;
        gState.editing = false;
        await window.ncBrowser.updateGroup({
          groupId: grp.id,
          name: newName,
          color: newColor,
          icon: newIcon
        });
      });
    }

    header.querySelector('.btn-sleep-all-grp').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const targetSub = gState.subgroupId !== 'ALL' && gState.subgroupId !== 'NONE' ? gState.subgroupId : '';
      await window.ncBrowser.hibernateGroup(grp.id, targetSub);
      btn.textContent = '✅ Listo';
      setTimeout(() => { btn.textContent = '❄️ 0 MB'; }, 1000);
    });

    header.querySelector('.btn-bm-all-grp').addEventListener('click', async () => {
      gState.moreOpen = false;
      const targetSub = gState.subgroupId !== 'ALL' && gState.subgroupId !== 'NONE' ? gState.subgroupId : '';
      await window.ncBrowser.bookmarkAllInGroup(grp.id, targetSub);
      renderTabCommandHub();
    });

    header.querySelector('.btn-weekdays-grp').addEventListener('click', async () => {
      gState.moreOpen = false;
      await window.ncBrowser.createWeekdaysSubgroups(grp.id);
    });

    header.querySelector('.btn-activate-grp').addEventListener('click', () => {
      hubFilterGroupId = hubFilterGroupId === grp.id ? 'ALL' : grp.id;
      renderGroupsStrip();
      renderTabCommandHub();
    });

    header.querySelector('.btn-add-tab-grp').addEventListener('click', async () => {
      const targetSub = gState.subgroupId !== 'ALL' && gState.subgroupId !== 'NONE' ? gState.subgroupId : '';
      await window.ncBrowser.createTab({ groupId: grp.id, subgroupId: targetSub, switchTo: false });
    });

    const delBtn = header.querySelector('.btn-del-grp');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        gState.moreOpen = false;
        const grpTabs = (currentState.tabs || []).filter((t) => t.groupId === grp.id);
        if (!confirm(`⚠️ Confirmación 1/2: ¿Eliminar el grupo "${grp.name}" (${grpTabs.length} pestañas)?`)) return;
        if (!confirm(`⚠️ Confirmación 2/2: Se guardará en la Papelera reversible (${getPcTrashRetentionLabel()}). ¿Confirmar borrado?`)) return;
        saveToPcTrash('group', `Grupo: ${grp.name}`, grp.icon || '🚀', grpTabs, grp.name);
        await window.ncBrowser.deleteGroup(grp.id);
      });
    }

    header.querySelectorAll('[data-sub-select]').forEach((b) => {
      b.addEventListener('click', () => {
        gState.subgroupId = b.getAttribute('data-sub-select');
        gState.page = 0;
        renderTabCommandHub();
      });
    });

    header.querySelectorAll('[data-sub-del]').forEach((b) => {
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const subId = b.getAttribute('data-sub-del');
        const subTabs = (currentState.tabs || []).filter((t) => t.groupId === grp.id && t.subgroupId === subId);
        if (!confirm(`⚠️ Confirmación 1/2: ¿Eliminar este subgrupo (${subTabs.length} pestañas)?`)) return;
        if (!confirm(`⚠️ Confirmación 2/2: Se guardará en la Papelera reversible. ¿Confirmar?`)) return;
        saveToPcTrash('subgroup', `Subgrupo de ${grp.name}`, '📂', subTabs, grp.name);
        await window.ncBrowser.deleteSubgroup(grp.id, subId);
      });
    });

    const subInput = header.querySelector('.hub-sub-input');
    const addSubBtn = header.querySelector('.btn-add-sub');
    const createSubNow = async () => {
      const val = (subInput.value || '').trim();
      if (!val) return;
      subInput.value = '';
      await window.ncBrowser.createSubgroup(grp.id, val);
    };
    addSubBtn.addEventListener('click', createSubNow);
    subInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        createSubNow();
      }
    });

    const localSearchEl = header.querySelector('.hub-local-search');
    localSearchEl.addEventListener('input', (e) => {
      gState.search = e.target.value;
      gState.page = 0;
      const pos = e.target.selectionStart;
      renderTabCommandHub();
      const reopened = hubGroupsGrid.querySelector(`[data-grp-search="${grp.id}"]`);
      if (reopened) {
        reopened.focus();
        try { reopened.setSelectionRange(pos, pos); } catch (err) {}
      }
    });
    localSearchEl.setAttribute('data-grp-search', grp.id);

    header.querySelector('.btn-page-prev').addEventListener('click', () => {
      if (gState.page > 0) {
        gState.page--;
        renderTabCommandHub();
      }
    });
    header.querySelector('.btn-page-next').addEventListener('click', () => {
      if (gState.page < totalPages - 1) {
        gState.page++;
        renderTabCommandHub();
      }
    });

    col.appendChild(header);

    const cardsGrid = document.createElement('div');
    cardsGrid.className = 'hub-cards-grid-9';

    for (const tab of pagedTabs) {
      const isBulkSel = hubSelectedTabIds.has(tab.id);
      const card = document.createElement('div');
      card.className =
        'hub-tab-card' +
        (tab.id === currentState.activeTabId ? ' is-active' : '') +
        (isBulkSel ? ' is-bulk-selected' : '');

      const isBookmarked =
        Array.isArray(currentState.bookmarks) &&
        currentState.bookmarks.some((b) => b.url === tab.url);

      const ramBadge = tab.hibernated
        ? `<span class="ram-tag hibernated">❄️ 0 MB</span>`
        : `<span class="ram-tag live">⚡ RAM</span>`;

      const groupOptions = currentState.groups
        .map((g) => `<option value="${g.id}" ${g.id === tab.groupId ? 'selected' : ''}>📁 ${escapeHtml(g.name)}</option>`)
        .join('');

      const subgroupOptions = [
        `<option value="">Sin división</option>`,
        ...subgroups.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === (tab.subgroupId || '') ? 'selected' : ''}>🏷️ ${escapeHtml(s.name)}</option>`)
      ].join('');

      let cleanDomain = 'Nueva Pestaña';
      try {
        if (tab.url && tab.url.startsWith('http')) {
          cleanDomain = new URL(tab.url).hostname.replace(/^www\./, '');
        }
      } catch (e) {}

      let previewHtml = '';
      if (currentState.enableTabPreviews) {
        const ytThumb = extractYoutubeThumbUrl(tab.url);
        const coverSrc = tab.previewDataUrl || ytThumb;
        if (coverSrc) {
          previewHtml = `<div class="hub-card-banner"><img src="${escapeHtml(coverSrc)}" class="cover-img" loading="lazy" alt="" /></div>`;
        } else {
          previewHtml = `
            <div class="hub-card-banner">
              <div class="hub-card-fallback-cover">
                <div style="transform:scale(1.35);">${getSiteBadgeHtml(tab)}</div>
                <span class="hub-card-fallback-domain">${escapeHtml(cleanDomain)}</span>
              </div>
            </div>
          `;
        }
      }

      card.innerHTML = `
        ${previewHtml}
        <div class="hub-card-top">
          <button class="hub-card-check" title="Seleccionar para acción en lote">✓</button>
          ${getSiteBadgeHtml(tab)}
          <div class="hub-card-title">${isBookmarked ? '⭐ ' : ''}${escapeHtml(tab.title || 'Sin título')}</div>
          ${ramBadge}
        </div>
        <div class="hub-card-url" title="${escapeHtml(tab.url)}">${escapeHtml(tab.url)}</div>
        <div class="hub-card-footer">
          <div style="display:flex; gap:4px; flex:1; overflow:hidden;">
            <select class="group-select-dropdown" title="Cambiar de grupo" style="max-width:108px;">
              ${groupOptions}
            </select>
            ${
              subgroups.length > 0
                ? `<select class="subgroup-select-dropdown" title="Asignar a división" style="max-width:112px;">
                     ${subgroupOptions}
                   </select>`
                : ''
            }
          </div>
          <div style="display:flex; gap:4px;">
            <button class="btn-mini btn-fav-tab-card" title="Favorito">${isBookmarked ? '⭐' : '☆'}</button>
            ${!tab.hibernated ? '<button class="btn-mini btn-sleep-tab" title="Dormir a 0 MB">❄️</button>' : ''}
            <button class="btn-mini btn-close-tab-card" title="Cerrar pestaña">✕</button>
          </div>
        </div>
      `;

      card.querySelector('.hub-card-check').addEventListener('click', (e) => {
        e.stopPropagation();
        if (hubSelectedTabIds.has(tab.id)) hubSelectedTabIds.delete(tab.id);
        else hubSelectedTabIds.add(tab.id);
        renderTabCommandHub();
      });

      card.addEventListener('click', async (e) => {
        if (
          e.target.closest('select') ||
          e.target.closest('.hub-card-check') ||
          e.target.closest('.btn-fav-tab-card') ||
          e.target.closest('.btn-sleep-tab') ||
          e.target.closest('.btn-close-tab-card')
        ) {
          return;
        }
        await window.ncBrowser.switchTab(tab.id);
        await closeTabHub();
      });

      card.querySelector('.group-select-dropdown').addEventListener('change', async (e) => {
        e.stopPropagation();
        await window.ncBrowser.moveTabToGroup(tab.id, e.target.value, '');
      });

      const subSelectEl = card.querySelector('.subgroup-select-dropdown');
      if (subSelectEl) {
        subSelectEl.addEventListener('change', async (e) => {
          e.stopPropagation();
          await window.ncBrowser.moveTabToGroup(tab.id, grp.id, e.target.value);
        });
      }

      card.querySelector('.btn-fav-tab-card').addEventListener('click', async (e) => {
        e.stopPropagation();
        await window.ncBrowser.toggleBookmark({
          title: tab.title,
          url: tab.url,
          favicon: tab.favicon,
          groupId: tab.groupId,
          subgroupId: tab.subgroupId || ''
        });
      });

      const sleepBtn = card.querySelector('.btn-sleep-tab');
      if (sleepBtn) {
        sleepBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await window.ncBrowser.hibernateTab(tab.id);
        });
      }

      card.querySelector('.btn-close-tab-card').addEventListener('click', async (e) => {
        e.stopPropagation();
        hubSelectedTabIds.delete(tab.id);
        await window.ncBrowser.closeTab(tab.id);
      });

      cardsGrid.appendChild(card);
    }

    col.appendChild(cardsGrid);
    hubGroupsGrid.appendChild(col);
  }
}

// ============================================================================
// 4. EVENTOS DE NAVEGACIÓN Y ACCIONES GENERALES
// ============================================================================

omniboxForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = omniboxInput.value.trim();
  if (val) {
    if (isHubOpen) await closeTabHub();
    if (isMasterMenuOpen) await closeMasterMenu();
    await window.ncBrowser.navigate(val);
    omniboxInput.blur();
  }
});

omniboxInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const val = omniboxInput.value.trim();
    if (val) {
      if (isHubOpen) await closeTabHub();
      if (isMasterMenuOpen) await closeMasterMenu();
      await window.ncBrowser.navigate(val);
      omniboxInput.blur();
    }
  }
});

omniboxInput.addEventListener('focus', () => {
  omniboxInput.select();
});

btnBack.addEventListener('click', () => window.ncBrowser.goBack());
btnForward.addEventListener('click', () => window.ncBrowser.goForward());
btnReload.addEventListener('click', () => window.ncBrowser.reload());

btnNewTab.addEventListener('click', async () => {
  if (isHubOpen) await closeTabHub();
  if (isMasterMenuOpen) await closeMasterMenu();
  const actTab = currentState.tabs.find((t) => t.id === currentState.activeTabId);
  await window.ncBrowser.createTab({
    groupId: currentState.activeGroupId,
    subgroupId: actTab ? (actTab.subgroupId || '') : '',
    switchTo: true,
    afterTabId: actTab ? actTab.id : null
  });
});

const btnNewSubgroupBar = document.getElementById('btn-new-subgroup-bar');
const inlineSubCreator = document.getElementById('inline-sub-creator');
const inlineSubInput = document.getElementById('inline-sub-input');
const inlineSubWeekdays = document.getElementById('inline-sub-weekdays');

if (btnNewSubgroupBar && inlineSubCreator && inlineSubInput) {
  btnNewSubgroupBar.addEventListener('click', () => {
    inlineSubCreator.classList.toggle('hidden');
    if (!inlineSubCreator.classList.contains('hidden')) {
      inlineSubInput.focus();
    }
  });

  inlineSubInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const raw = inlineSubInput.value.trim();
      if (!raw) return;
      inlineSubInput.value = '';
      inlineSubCreator.classList.add('hidden');
      const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        await window.ncBrowser.createSubgroup(currentState.activeGroupId, p);
      }
    } else if (e.key === 'Escape') {
      inlineSubCreator.classList.add('hidden');
    }
  });

  inlineSubWeekdays?.addEventListener('click', async () => {
    inlineSubCreator.classList.add('hidden');
    await window.ncBrowser.createWeekdaysSubgroups(currentState.activeGroupId);
  });
}

btnNewGroup.addEventListener('click', () => {
  openTabHub(false);
  document.getElementById('new-group-name').focus();
});

btnRamBadge.addEventListener('click', async () => {
  await window.ncBrowser.hibernateOtherTabs();
});

btnOpenHub.addEventListener('click', () => {
  if (isHubOpen) closeTabHub();
  else openTabHub(true);
});

btnCloseHub.addEventListener('click', () => closeTabHub());

btnHibernateAllInactive.addEventListener('click', async () => {
  await window.ncBrowser.hibernateOtherTabs();
});

hubSearchInput.addEventListener('input', (e) => {
  hubSearchQuery = e.target.value;
  renderTabCommandHub();
});

hubSearchInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') {
    await closeTabHub();
  } else if (e.key === 'Enter') {
    const raw = hubSearchQuery.trim();
    if (!raw) return;
    const q = raw.toLowerCase();
    const match = currentState.tabs.find(
      (t) =>
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.url && t.url.toLowerCase().includes(q))
    );
    await closeTabHub();
    if (match) {
      await window.ncBrowser.switchTab(match.id);
    } else {
      await window.ncBrowser.navigate(raw);
    }
  }
});

formCreateGroup.addEventListener('submit', async (e) => {
  e.preventDefault();
  const icon = document.getElementById('new-group-icon').value || '🚀';
  const name = document.getElementById('new-group-name').value.trim();
  const color = document.getElementById('new-group-color').value || '#00f5d4';
  if (!name) return;
  await window.ncBrowser.createGroup({ name, color, icon });
  document.getElementById('new-group-name').value = '';
});

btnPurgeNow.addEventListener('click', async () => {
  const res = await window.ncBrowser.purgeAllDataNow();
  if (res && res.ok) {
    purgeStatusIcon.textContent = '✅ ¡Purgado!';
    setTimeout(() => {
      purgeStatusIcon.textContent = 'Limpiar';
    }, 1400);
  }
});

// ============================================================================
// 5. PANELES LATERALES: NC AI (CON AUTO-DETECTOR LM STUDIO/OLLAMA) & BOT STUDIO
// ============================================================================

async function runAutoDetectLocalLLMs() {
  aiDetectedBanner.classList.remove('hidden');
  aiDetectedBanner.innerHTML = '<span>🔍 Escaneando puertos locales (LM Studio :1234, Ollama :11434, Jan :1337)...</span>';

  const res = await window.ncBrowser.detectLocalLLMs();
  if (res && res.servers && res.servers.length > 0) {
    const srv = res.servers[0];
    const loadedSet = new Set(srv.loadedModels || []);
    const firstModel = (srv.loadedModels && srv.loadedModels[0]) || srv.models[0] || 'local-model';

    // Conectar automáticamente al modelo ya cargado en VRAM (o al primero disponible)
    aiEndpointInput.value = srv.chatUrl;
    aiModelInput.value = firstModel;
    await window.ncBrowser.saveAIConfig({
      endpoint: srv.chatUrl,
      model: firstModel
    });
    aiProviderSubtitle.textContent = `Conectada a ${srv.name} (${firstModel})`;

    const modelButtons = srv.models
      .slice(0, 6)
      .map((m) => {
        const isLoaded = loadedSet.has(m);
        return `<button class="preset-chip btn-pick-detected-model" style="${isLoaded ? 'border-color:#10b981;color:#10b981;' : ''}" data-url="${escapeHtml(srv.chatUrl)}" data-model="${escapeHtml(m)}">${isLoaded ? '🟢' : '⚡'} ${escapeHtml(m)}</button>`;
      })
      .join('');

    aiDetectedBanner.innerHTML = `
      <div>✅ <strong>¡${escapeHtml(srv.name)} detectado! (${loadedSet.size > 0 ? '🟢 En VRAM: ' + escapeHtml(firstModel) : 'Conectado'})</strong></div>
      <div style="display:flex; gap:5px; flex-wrap:wrap;">${modelButtons}</div>
    `;

    aiDetectedBanner.querySelectorAll('.btn-pick-detected-model').forEach((b) => {
      b.addEventListener('click', async () => {
        const u = b.getAttribute('data-url');
        const m = b.getAttribute('data-model');
        aiEndpointInput.value = u;
        aiModelInput.value = m;
        await window.ncBrowser.saveAIConfig({ endpoint: u, model: m });
        aiProviderSubtitle.textContent = `Conectada a ${srv.name} (${m})`;
      });
    });
  } else {
    aiDetectedBanner.innerHTML = `
      <div>⚠️ <strong>No detecté LM Studio (:1234) ni Ollama (:11434) abiertos ahora mismo.</strong></div>
      <small style="color:#cbd5e1;">Abre LM Studio → pestaña "Developer / Local Server" → pulsa "Start Server", o inicia Ollama, y vuelve a pulsar 🔍 Auto-Detectar IA.</small>
    `;
  }
}

btnDetectLlms.addEventListener('click', runAutoDetectLocalLLMs);

async function toggleBotPanel() {
  await closeMasterMenu();
  isBotPanelOpen = !isBotPanelOpen;
  if (isBotPanelOpen) {
    if (isAiPanelOpen) {
      isAiPanelOpen = false;
      aiSidepanel.classList.add('hidden');
    }
    if (isDownloadsPanelOpen && downloadsSidepanel) {
      isDownloadsPanelOpen = false;
      downloadsSidepanel.classList.add('hidden');
    }
    botSidepanel.classList.remove('hidden');
    await window.ncBrowser.setSidePanelWidth(380);
  } else {
    botSidepanel.classList.add('hidden');
    await window.ncBrowser.setSidePanelWidth(0);
  }
}

async function toggleAiPanel() {
  await closeMasterMenu();
  isAiPanelOpen = !isAiPanelOpen;
  if (isAiPanelOpen) {
    if (isBotPanelOpen) {
      isBotPanelOpen = false;
      botSidepanel.classList.add('hidden');
    }
    if (isDownloadsPanelOpen && downloadsSidepanel) {
      isDownloadsPanelOpen = false;
      downloadsSidepanel.classList.add('hidden');
    }
    aiSidepanel.classList.remove('hidden');
    await window.ncBrowser.setSidePanelWidth(380);
    const cfg = await window.ncBrowser.getAIConfig();
    aiEndpointInput.value = cfg.endpoint || '';
    aiModelInput.value = cfg.model || '';
    aiKeyInput.value = cfg.apiKey || '';
    // Intentar autodetectar LM Studio / Ollama silenciosamente al abrir el panel
    runAutoDetectLocalLLMs();
  } else {
    aiSidepanel.classList.add('hidden');
    await window.ncBrowser.setSidePanelWidth(0);
  }
}

// ============================================================================
// 5.5. INTERFAZ MINIMIZADA DE DESCARGAS & CENTRO COMPLETO DE DESCARGAS/ENLACES
// ============================================================================

const btnDownloadsMini = document.getElementById('btn-downloads-mini');
const dlMiniIcon = document.getElementById('dl-mini-icon');
const dlMiniText = document.getElementById('dl-mini-text');
const dlMiniProgressWrap = document.getElementById('dl-mini-progress-wrap');
const dlMiniProgressFill = document.getElementById('dl-mini-progress-fill');

const downloadsSidepanel = document.getElementById('downloads-sidepanel');
const btnCloseDownloads = document.getElementById('btn-close-downloads');
const btnClearFinishedDl = document.getElementById('btn-clear-finished-dl');
const dlCurrentFolderPath = document.getElementById('dl-current-folder-path');
const btnChooseDlDir = document.getElementById('btn-choose-dl-dir');
const btnOpenDlDir = document.getElementById('btn-open-dl-dir');
const btnPanelDlMp4 = document.getElementById('btn-panel-dl-mp4');
const btnPanelDlMp3 = document.getElementById('btn-panel-dl-mp3');
const downloadsListContainer = document.getElementById('downloads-list-container');

['btn-dl-mode-auto', 'btn-panel-dl-mode-auto'].forEach((id) => {
  document.getElementById(id)?.addEventListener('click', () => {
    window.ncBrowser.setAskWhereToSave(false);
  });
});
['btn-dl-mode-ask', 'btn-panel-dl-mode-ask'].forEach((id) => {
  document.getElementById(id)?.addEventListener('click', () => {
    window.ncBrowser.setAskWhereToSave(true);
  });
});

document.getElementById('select-dl-quality')?.addEventListener('change', (e) => {
  window.ncBrowser.setDownloadQuality(e.target.value);
});

['btn-navbar-player', 'menu-btn-open-player', 'btn-dl-open-player', 'btn-panel-open-player'].forEach((id) => {
  document.getElementById(id)?.addEventListener('click', async () => {
    if (isMasterMenuOpen) await closeMasterMenu();
    window.ncBrowser.openMediaPlayer(null);
  });
});

['btn-zen-compact', 'menu-btn-zen-mode'].forEach((id) => {
  document.getElementById(id)?.addEventListener('click', async () => {
    if (isMasterMenuOpen) await closeMasterMenu();
    await window.ncBrowser.toggleZenMode();
  });
});

async function toggleDownloadsPanel() {
  await closeMasterMenu();
  isDownloadsPanelOpen = !isDownloadsPanelOpen;
  if (isDownloadsPanelOpen) {
    if (isAiPanelOpen) {
      isAiPanelOpen = false;
      aiSidepanel.classList.add('hidden');
    }
    if (isBotPanelOpen) {
      isBotPanelOpen = false;
      botSidepanel.classList.add('hidden');
    }
    downloadsSidepanel.classList.remove('hidden');
    await window.ncBrowser.setSidePanelWidth(380);
    const dlData = await window.ncBrowser.getDownloads();
    renderDownloadsUI(dlData);
  } else {
    downloadsSidepanel.classList.add('hidden');
    await window.ncBrowser.setSidePanelWidth(0);
  }
}

let currentDlFilter = 'all'; // 'all' | 'media' | 'files' | 'resume'
let latestDlSnapshot = null;

function isPlayableMediaItem(item) {
  const fmt = String(item?.format || '').toLowerCase();
  const name = String(item?.savePath || item?.title || '').toLowerCase();
  return /^(mp4|webm|mkv|mov|avi|m4v|mp3|m4a|wav|ogg|flac|aac)$/.test(fmt) ||
    /\.(mp4|webm|mkv|mov|avi|m4v|mp3|m4a|wav|ogg|flac|aac)$/.test(name);
}

function getFileTypeIcon(item) {
  const fmt = String(item?.format || '').toLowerCase();
  const name = String(item?.savePath || item?.title || '').toLowerCase();
  if (/^(mp3|m4a|wav|ogg|flac|aac)$/.test(fmt) || /\.(mp3|m4a|wav|ogg|flac|aac)$/.test(name)) return '🎵';
  if (isPlayableMediaItem(item)) return '🎬';
  if (/^(exe|msi|apk|dmg|deb|rpm|appimage)$/.test(fmt) || /\.(exe|msi|apk|dmg|deb|rpm|appimage)$/.test(name)) return '📦';
  if (/^(zip|rar|7z|tar|gz|iso)$/.test(fmt) || /\.(zip|rar|7z|tar|gz|iso)$/.test(name)) return '🗜️';
  if (/^(jpg|jpeg|png|webp|gif|svg|avif)$/.test(fmt) || /\.(jpg|jpeg|png|webp|gif|svg|avif)$/.test(name)) return '🖼️';
  if (/^(pdf|epub|txt|doc|docx)$/.test(fmt) || /\.(pdf|epub|txt|doc|docx)$/.test(name)) return '📄';
  return '📁';
}

function formatClockSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}

document.querySelectorAll('[data-dl-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentDlFilter = btn.getAttribute('data-dl-filter') || 'all';
    document.querySelectorAll('[data-dl-filter]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-dl-filter') === currentDlFilter);
    });
    if (latestDlSnapshot) renderDownloadsUI(latestDlSnapshot);
  });
});

document.getElementById('btn-menu-clear-finished')?.addEventListener('click', () => {
  if (currentDlFilter === 'resume') {
    window.ncBrowser.removeIncompleteVideo('__ALL__');
  } else {
    window.ncBrowser.clearFinishedDownloads();
  }
});

document.getElementById('chk-smart-video-resume')?.addEventListener('change', (e) => {
  window.ncBrowser.setSmartVideoResume(e.target.checked);
});

const triggerDirectUrlBox = async (inputId, format) => {
  const inp = document.getElementById(inputId);
  const val = inp ? inp.value.trim() : '';
  if (!val) return;
  const res = await window.ncBrowser.downloadDirectUrl({ targetUrl: val, format });
  if (res?.ok && inp) {
    inp.value = '';
  } else if (res?.error) {
    alert(res.error);
  }
};

document.getElementById('btn-menu-direct-mp4')?.addEventListener('click', () => triggerDirectUrlBox('menu-direct-dl-input', 'mp4'));
document.getElementById('btn-menu-direct-mp3')?.addEventListener('click', () => triggerDirectUrlBox('menu-direct-dl-input', 'mp3'));
document.getElementById('btn-panel-direct-mp4')?.addEventListener('click', () => triggerDirectUrlBox('panel-direct-dl-input', 'mp4'));
document.getElementById('btn-panel-direct-mp3')?.addEventListener('click', () => triggerDirectUrlBox('panel-direct-dl-input', 'mp3'));
['menu-direct-dl-input', 'panel-direct-dl-input'].forEach((id) => {
  document.getElementById(id)?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') triggerDirectUrlBox(id, 'mp4');
  });
});

function renderDownloadsUI(dlData) {
  if (!dlData) return;
  latestDlSnapshot = dlData;
  const {
    downloadsDir = '',
    askWhereToSaveDownloads = false,
    downloadQuality = 'best',
    smartVideoResume = true,
    detectedStreams = [],
    incompleteVideos = [],
    activeCount = 0,
    overallPercent = 0,
    items = []
  } = dlData;

  if (dlCurrentFolderPath) {
    dlCurrentFolderPath.textContent = downloadsDir;
  }
  if (menuDlFolderPath) {
    menuDlFolderPath.textContent = `📁 ${downloadsDir}`;
    menuDlFolderPath.title = downloadsDir;
  }

  const chkResume = document.getElementById('chk-smart-video-resume');
  if (chkResume) chkResume.checked = Boolean(smartVideoResume);

  const resumeLabel = incompleteVideos.length > 0 ? `⏯️ Seguir (${incompleteVideos.length})` : '⏯️ Seguir viendo';
  const menuResumeChip = document.getElementById('menu-chip-resume-count');
  const panelResumeChip = document.getElementById('panel-chip-resume-count');
  if (menuResumeChip) menuResumeChip.textContent = resumeLabel;
  if (panelResumeChip) panelResumeChip.textContent = resumeLabel;

  const selQual = document.getElementById('select-dl-quality');
  if (selQual && selQual.value !== downloadQuality) {
    selQual.value = downloadQuality;
  }

  // Renderizar Streams Detectados en Vivo (Media Sniffer) tanto en el menú como en el panel lateral
  const renderStreamsBox = (boxEl) => {
    if (!boxEl) return;
    if (!Array.isArray(detectedStreams) || detectedStreams.length === 0) {
      boxEl.classList.add('hidden');
      boxEl.innerHTML = '';
      return;
    }
    boxEl.classList.remove('hidden');
    boxEl.innerHTML = `
      <div style="font-size:10.5px; font-weight:800; color:#6ee7b7; margin-bottom:3px;">
        📡 Streams Detectados en esta Pestaña (${detectedStreams.length})
      </div>
      ${detectedStreams.slice(0, 3).map((s) => `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:5px; background:rgba(0,0,0,0.35); padding:4px 6px; border-radius:6px;">
          <span style="font-size:10px; color:#e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;" title="${escapeHtml(s.url)}">
            <strong>[${escapeHtml((s.type || 'stream').toUpperCase())}]</strong> ${escapeHtml(s.url.slice(0, 50))}...
          </span>
          <button class="dl-btn" data-stream-play="${escapeHtml(s.url)}" style="border-color:#a855f7; color:#e9d5ff;">🎬 Ver</button>
          <button class="dl-btn primary" data-stream-dl="${escapeHtml(s.url)}">⬇️ Bajar</button>
        </div>
      `).join('')}
    `;
    boxEl.querySelectorAll('[data-stream-play]').forEach((b) => {
      b.addEventListener('click', () => {
        window.ncBrowser.openMediaPlayer({ url: b.getAttribute('data-stream-play'), title: 'Stream en Vivo' });
      });
    });
    boxEl.querySelectorAll('[data-stream-dl]').forEach((b) => {
      b.addEventListener('click', () => {
        window.ncBrowser.downloadStreamUrl({ streamUrl: b.getAttribute('data-stream-dl'), format: 'mp4' });
      });
    });
  };

  renderStreamsBox(document.getElementById('menu-detected-streams-box'));
  renderStreamsBox(document.getElementById('panel-detected-streams-box'));

  // Sincronizar botones de Modo de Descarga
  document.getElementById('btn-dl-mode-auto')?.classList.toggle('active', !askWhereToSaveDownloads);
  document.getElementById('btn-dl-mode-ask')?.classList.toggle('active', Boolean(askWhereToSaveDownloads));
  document.getElementById('btn-panel-dl-mode-auto')?.classList.toggle('active', !askWhereToSaveDownloads);
  document.getElementById('btn-panel-dl-mode-ask')?.classList.toggle('active', Boolean(askWhereToSaveDownloads));

  const navbarDlBtn = document.getElementById('btn-recent-downloads');
  const navbarDlDot = document.getElementById('navbar-dl-dot');
  if (navbarDlBtn && navbarDlDot) {
    navbarDlBtn.classList.toggle('has-active-dl', activeCount > 0);
    navbarDlDot.classList.toggle('hidden', items.length === 0);
  }

  if (masterDlBadge) {
    if (activeCount > 0) {
      masterDlBadge.classList.remove('hidden');
      masterDlBadge.textContent = `⬇️ ${overallPercent}%`;
    } else {
      masterDlBadge.classList.add('hidden');
    }
  }

  if (dlMiniIcon && dlMiniText) {
    if (activeCount > 0) {
      dlMiniIcon.textContent = '⬇️';
      dlMiniText.textContent = `Descargando ${activeCount} (${overallPercent}%)`;
      if (dlMiniProgressWrap) dlMiniProgressWrap.classList.remove('hidden');
      if (dlMiniProgressFill) dlMiniProgressFill.style.width = `${overallPercent}%`;
    } else {
      if (dlMiniProgressWrap) dlMiniProgressWrap.classList.add('hidden');
      const failedCount = items.filter((i) => i.status === 'failed').length;
      if (failedCount > 0) {
        dlMiniIcon.textContent = '⚠️';
        dlMiniText.textContent = `Descargas (${items.length} · ${failedCount} falló)`;
      } else {
        dlMiniIcon.textContent = '📥';
        dlMiniText.textContent = `Descargas (${items.length})`;
      }
    }
  }

  const buildResumeCardsHtml = () => {
    if (!Array.isArray(incompleteVideos) || incompleteVideos.length === 0) {
      return `
        <div style="text-align:center; padding:18px 10px; color:#94a3b8; font-size:11.5px;">
          <div style="font-size:22px; margin-bottom:4px;">⏯️</div>
          <div>No tienes videos dejados a medias ahora mismo.</div>
          <small>Si sales de un video en YouTube, Streaming o Anime antes de terminarlo, aparecerá aquí y se reanudará solo al volver.</small>
        </div>
      `;
    }
    return incompleteVideos
      .map((vid) => {
        const pct = vid.duration > 0 ? Math.min(99, Math.max(1, Math.round((vid.time / vid.duration) * 100))) : 0;
        return `
          <div class="dl-card status-resume">
            <div class="dl-card-header">
              <span class="dl-type-icon">⏯️</span>
              <div class="dl-card-title" title="${escapeHtml(vid.title)}">${escapeHtml(vid.title)}</div>
              <span class="dl-badge" style="color:#e9d5ff;background:rgba(168,85,247,0.2);">${formatClockSec(vid.time)} / ${formatClockSec(vid.duration)}</span>
            </div>
            <div class="dl-progress-track" style="height:4px;">
              <div class="dl-progress-fill" style="width:${pct}%; background:linear-gradient(90deg,#a855f7,#ec4899);"></div>
            </div>
            <div class="dl-sub-bar">
              <div class="dl-source-link" data-open-source="${escapeHtml(vid.url)}" title="Abrir y reanudar en ${formatClockSec(vid.time)}">
                🌐 ${escapeHtml(vid.host || vid.url)}
              </div>
              <div class="dl-actions-row">
                <button class="dl-btn primary" data-open-source="${escapeHtml(vid.url)}" style="border-color:#a855f7;color:#f3e8ff;background:rgba(168,85,247,0.22);">▶ Reanudar</button>
                <button class="dl-btn" data-dl-direct-url="${escapeHtml(vid.url)}" title="Descargar este video">⬇️ Bajar</button>
                <button class="dl-btn danger" data-remove-resume="${escapeHtml(vid.key)}" title="Olvidar progreso">✕</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const buildCardsHtml = () => {
    if (currentDlFilter === 'resume') {
      return buildResumeCardsHtml();
    }

    const filteredItems = items.filter((it) => {
      if (currentDlFilter === 'media') return isPlayableMediaItem(it);
      if (currentDlFilter === 'files') return !isPlayableMediaItem(it);
      return true;
    });

    if (filteredItems.length === 0) {
      return `
        <div style="text-align:center; padding:18px 10px; color:#94a3b8; font-size:11.5px;">
          <div style="font-size:22px; margin-bottom:4px;">📥</div>
          <div>No hay elementos en esta categoría.</div>
          <small>Pega un enlace arriba o pulsa <strong>⬇️ NC Video</strong> sobre cualquier reproductor.</small>
        </div>
      `;
    }

    return filteredItems
      .map((item) => {
        const pct = Math.max(0, Math.min(100, Number(item.progress) || 0));
        const isDone = item.status === 'completed';
        const isDownloading = item.status === 'downloading';
        const isMedia = isPlayableMediaItem(item);
        const typeIcon = getFileTypeIcon(item);

        const statusBadge = isDownloading
          ? `⏳ ${pct}%`
          : isDone
          ? `✅ ${escapeHtml(item.speedText && item.speedText !== '¡Completado!' ? item.speedText : 'LISTO')}`
          : item.status === 'paused'
          ? '⏸️ PAUSA'
          : '⚠️ FALLÓ';

        const sourceUrl = item.pageUrl || item.url || '';
        let shortHost = sourceUrl;
        try {
          if (sourceUrl.startsWith('http')) {
            const uo = new URL(sourceUrl);
            shortHost = uo.hostname.replace(/^www\./, '') + (uo.pathname.length > 1 ? uo.pathname.slice(0, 28) : '');
          }
        } catch (e) {}

        return `
          <div class="dl-card status-${escapeHtml(item.status || 'downloading')}">
            <div class="dl-card-header">
              <span class="dl-type-icon">${typeIcon}</span>
              <div class="dl-card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
              <span class="dl-badge">${escapeHtml(item.format || 'ARCHIVO')} · ${statusBadge}</span>
            </div>

            ${
              !isDone
                ? `<div class="dl-progress-track">
                     <div class="dl-progress-fill" style="width:${pct}%"></div>
                   </div>
                   <div class="dl-meta-row">
                     <span>${escapeHtml(item.speedText || '')}</span>
                     <strong>${pct}%</strong>
                   </div>`
                : ''
            }

            <div class="dl-sub-bar">
              ${
                sourceUrl
                  ? `<div class="dl-source-link" data-open-source="${escapeHtml(sourceUrl)}" title="Origen: ${escapeHtml(sourceUrl)}">
                       🔗 ${escapeHtml(shortHost)}
                     </div>`
                  : '<span style="flex:1;"></span>'
              }

              <div class="dl-actions-row">
                ${
                  isDone
                    ? `<button class="dl-btn primary" data-dl-open="${escapeHtml(item.id)}">${isMedia ? '▶ Abrir' : '▶ Ejecutar'}</button>
                       ${isMedia ? `<button class="dl-btn" data-dl-player="${escapeHtml(item.id)}" style="border-color:#a855f7;color:#e9d5ff;" title="Reproducir en NC Player con Boost 300%">🎬 NC Player</button>` : ''}
                       <button class="dl-btn" data-dl-folder="${escapeHtml(item.id)}" title="Mostrar en carpeta">📂</button>`
                    : ''
                }
                ${
                  isDownloading
                    ? `<button class="dl-btn" data-dl-pause="${escapeHtml(item.id)}">⏸️ Pausar</button>`
                    : ''
                }
                ${
                  item.status === 'paused' || item.status === 'failed'
                    ? `<button class="dl-btn retry" data-dl-resume="${escapeHtml(item.id)}">↻ ${item.status === 'paused' ? 'Reanudar' : 'Reintentar'}</button>`
                    : ''
                }
                ${
                  sourceUrl
                    ? `<button class="dl-btn" data-copy-source="${escapeHtml(sourceUrl)}" title="Copiar enlace de origen">📋</button>`
                    : ''
                }
                <button class="dl-btn danger" data-dl-remove="${escapeHtml(item.id)}" title="Quitar de la lista">✕</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const bindDownloadActions = (rootEl) => {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-dl-open]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.openDownloadedFile(b.getAttribute('data-dl-open')));
    });
    rootEl.querySelectorAll('[data-dl-player]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.openMediaPlayer({ downloadId: b.getAttribute('data-dl-player') }));
    });
    rootEl.querySelectorAll('[data-dl-folder]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.showDownloadInFolder(b.getAttribute('data-dl-folder')));
    });
    rootEl.querySelectorAll('[data-dl-pause]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.pauseDownload(b.getAttribute('data-dl-pause')));
    });
    rootEl.querySelectorAll('[data-dl-resume]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.resumeOrRetryDownload(b.getAttribute('data-dl-resume')));
    });
    rootEl.querySelectorAll('[data-dl-remove]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.removeDownloadRecord(b.getAttribute('data-dl-remove')));
    });
    rootEl.querySelectorAll('[data-remove-resume]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.removeIncompleteVideo(b.getAttribute('data-remove-resume')));
    });
    rootEl.querySelectorAll('[data-dl-direct-url]').forEach((b) => {
      b.addEventListener('click', () => window.ncBrowser.downloadDirectUrl({ targetUrl: b.getAttribute('data-dl-direct-url'), format: 'mp4' }));
    });
    rootEl.querySelectorAll('[data-open-source]').forEach((el) => {
      el.addEventListener('click', async () => {
        const url = el.getAttribute('data-open-source');
        if (url) {
          await closeMasterMenu();
          window.ncBrowser.navigate(url);
        }
      });
    });
    rootEl.querySelectorAll('[data-copy-source]').forEach((b) => {
      b.addEventListener('click', async () => {
        const url = b.getAttribute('data-copy-source');
        if (url) {
          try { await navigator.clipboard.writeText(url); } catch (e) {}
          b.textContent = '✅';
          setTimeout(() => { b.textContent = '📋'; }, 1200);
        }
      });
    });
  };

  const html = buildCardsHtml();
  if (downloadsListContainer) {
    downloadsListContainer.innerHTML = html;
    bindDownloadActions(downloadsListContainer);
  }
  if (menuDownloadsList) {
    menuDownloadsList.innerHTML = html;
    bindDownloadActions(menuDownloadsList);
  }
}

if (btnDownloadsMini) {
  btnDownloadsMini.addEventListener('click', toggleDownloadsPanel);
}
if (btnMenuExpandDlPanel) {
  btnMenuExpandDlPanel.addEventListener('click', toggleDownloadsPanel);
}
if (btnMenuChooseDlDir) {
  btnMenuChooseDlDir.addEventListener('click', async () => {
    const res = await window.ncBrowser.chooseDownloadsFolder();
    if (res && res.downloadsDir) {
      if (dlCurrentFolderPath) dlCurrentFolderPath.textContent = res.downloadsDir;
      if (menuDlFolderPath) menuDlFolderPath.textContent = res.downloadsDir;
    }
  });
}
if (btnMenuOpenDlDir) {
  btnMenuOpenDlDir.addEventListener('click', () => window.ncBrowser.openDownloadsFolder());
}
if (btnCloseDownloads) {
  btnCloseDownloads.addEventListener('click', toggleDownloadsPanel);
}
if (btnClearFinishedDl) {
  btnClearFinishedDl.addEventListener('click', () => window.ncBrowser.clearFinishedDownloads());
}
if (btnChooseDlDir) {
  btnChooseDlDir.addEventListener('click', async () => {
    const res = await window.ncBrowser.chooseDownloadsFolder();
    if (res && res.downloadsDir && dlCurrentFolderPath) {
      dlCurrentFolderPath.textContent = res.downloadsDir;
    }
  });
}
if (btnOpenDlDir) {
  btnOpenDlDir.addEventListener('click', () => window.ncBrowser.openDownloadsFolder());
}
if (btnPanelDlMp4) {
  btnPanelDlMp4.addEventListener('click', () => window.ncBrowser.downloadCurrentVideo('mp4'));
}
if (btnPanelDlMp3) {
  btnPanelDlMp3.addEventListener('click', () => window.ncBrowser.downloadCurrentVideo('mp3'));
}

if (window.ncBrowser.onDownloadsUpdate) {
  window.ncBrowser.onDownloadsUpdate((dlData) => {
    renderDownloadsUI(dlData);
  });
}

btnDevTools.addEventListener('click', async () => {
  await closeMasterMenu();
  window.ncBrowser.toggleDevTools();
});

// Botones de Modo Libro, Descargador de Video y Capturas de Pantalla (en la Omnibox y en el Menú Maestro)
const btnQuickReader = document.getElementById('btn-quick-reader');
const btnQuickVideoDl = document.getElementById('btn-quick-video-dl');
const btnQuickScreenshot = document.getElementById('btn-quick-screenshot');
const menuBtnReader = document.getElementById('menu-btn-reader');
const menuBtnDlMp4 = document.getElementById('menu-btn-dl-mp4');
const menuBtnDlMp3 = document.getElementById('menu-btn-dl-mp3');
const menuBtnShotVis = document.getElementById('menu-btn-shot-vis');
const menuBtnShotFull = document.getElementById('menu-btn-shot-full');

if (btnQuickReader) {
  btnQuickReader.addEventListener('click', () => window.ncBrowser.toggleReaderMode());
}
if (menuBtnReader) {
  menuBtnReader.addEventListener('click', async () => {
    await closeMasterMenu();
    window.ncBrowser.toggleReaderMode();
  });
}

if (btnQuickVideoDl) {
  btnQuickVideoDl.addEventListener('click', async () => {
    btnQuickVideoDl.textContent = '⏳';
    await window.ncBrowser.downloadCurrentVideo('mp4');
    setTimeout(() => { btnQuickVideoDl.textContent = '⬇️'; }, 2500);
  });
}
if (menuBtnDlMp4) {
  menuBtnDlMp4.addEventListener('click', async () => {
    await closeMasterMenu();
    window.ncBrowser.downloadCurrentVideo('mp4');
  });
}
if (menuBtnDlMp3) {
  menuBtnDlMp3.addEventListener('click', async () => {
    await closeMasterMenu();
    window.ncBrowser.downloadCurrentVideo('mp3');
  });
}

if (btnQuickScreenshot) {
  btnQuickScreenshot.addEventListener('click', async () => {
    btnQuickScreenshot.textContent = '✨';
    await window.ncBrowser.takeScreenshot('visible');
    setTimeout(() => { btnQuickScreenshot.textContent = '📸'; }, 1200);
  });
}
if (menuBtnShotVis) {
  menuBtnShotVis.addEventListener('click', async () => {
    await closeMasterMenu();
    window.ncBrowser.takeScreenshot('visible');
  });
}
if (menuBtnShotFull) {
  menuBtnShotFull.addEventListener('click', async () => {
    await closeMasterMenu();
    window.ncBrowser.takeScreenshot('fullpage');
  });
}

btnToggleBot.addEventListener('click', toggleBotPanel);
btnCloseBot.addEventListener('click', toggleBotPanel);

btnRunBotJs.addEventListener('click', async () => {
  const code = botJsInput.value.trim();
  if (!code) return;
  botOutputPre.textContent = '⏳ Ejecutando en el DOM activo...';
  const res = await window.ncBrowser.runAutomationScript({
    action: 'eval',
    code
  });
  botOutputPre.textContent = JSON.stringify(res, null, 2);
});

btnBotScrapeAll.addEventListener('click', async () => {
  botOutputPre.textContent = '⏳ Mapeando inputs, botones y links de la página...';
  const res = await window.ncBrowser.runAutomationScript({
    action: 'scrape'
  });
  botOutputPre.textContent = JSON.stringify(res, null, 2);
});

btnBotCookies.addEventListener('click', async () => {
  botOutputPre.textContent = '⏳ Extrayendo cookies de sesión...';
  const res = await window.ncBrowser.runAutomationScript({
    action: 'cookies'
  });
  botOutputPre.textContent = JSON.stringify(res, null, 2);
});

btnBotCopyPy.addEventListener('click', async () => {
  const pyTemplate = `# Controlar Browser NC como Bot desde Python (sin abrir otro Chrome y sin bloqueos)
import requests

BOT_API = "http://127.0.0.1:9333"

# 1. Ver estado de pestañas y grupos
print(requests.get(f"{BOT_API}/bot/status").json())

# 2. Navegar en la pestaña actual
requests.post(f"{BOT_API}/bot/navigate", json={"url": "https://news.ycombinator.com"})

# 3. Extraer datos o ejecutar JS directo en tu sesión logueada
res = requests.post(f"{BOT_API}/bot/eval", json={
    "code": "return Array.from(document.querySelectorAll('.titleline > a')).slice(0, 5).map(a => ({title: a.innerText, url: a.href}));"
}).json()
print("Datos extraídos:", res)

# O conectarse por Playwright/Selenium CDP directo en: http://127.0.0.1:9222`;
  try {
    await navigator.clipboard.writeText(pyTemplate);
    botOutputPre.textContent = '✅ ¡Plantilla Python copiada al portapapeles!\n\n' + pyTemplate;
  } catch (e) {
    botOutputPre.textContent = pyTemplate;
  }
});

btnToggleAi.addEventListener('click', toggleAiPanel);
btnCloseAi.addEventListener('click', toggleAiPanel);

btnAiSettings.addEventListener('click', () => {
  aiSettingsDrawer.classList.toggle('hidden');
});

document.querySelectorAll('.preset-chip[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.getAttribute('data-preset');
    if (preset === 'lmstudio') {
      aiEndpointInput.value = 'http://127.0.0.1:1234/v1/chat/completions';
      aiModelInput.value = 'local-model';
    } else if (preset === 'ollama') {
      aiEndpointInput.value = 'http://127.0.0.1:11434/v1/chat/completions';
      aiModelInput.value = 'llama3.2';
    }
  });
});

btnSaveAiConfig.addEventListener('click', async () => {
  await window.ncBrowser.saveAIConfig({
    endpoint: aiEndpointInput.value.trim(),
    model: aiModelInput.value.trim(),
    apiKey: aiKeyInput.value.trim()
  });
  aiSettingsDrawer.classList.add('hidden');
});

document.querySelectorAll('.quick-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const prompt = chip.getAttribute('data-prompt');
    if (prompt.includes('pestañas')) {
      chkTabsContext.checked = true;
    }
    sendMessageToAi(prompt);
  });
});

aiChatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = aiChatInput.value.trim();
  if (!text) return;
  aiChatInput.value = '';
  sendMessageToAi(text);
});

aiChatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    aiChatForm.requestSubmit();
  }
});

let activeThinkingBubble = null;

if (window.ncBrowser.onAIProgress) {
  window.ncBrowser.onAIProgress((statusText) => {
    if (activeThinkingBubble && statusText) {
      activeThinkingBubble.textContent = statusText;
      aiChatLog.scrollTop = aiChatLog.scrollHeight;
    }
  });
}

async function sendMessageToAi(userText) {
  appendChatBubble('user', userText);
  chatHistory.push({ role: 'user', content: userText });

  const thinkingEl = appendChatBubble('assistant', 'Pensando y ejecutando... ✨');
  activeThinkingBubble = thinkingEl;
  const chkAgentMode = document.getElementById('chk-agent-mode');

  try {
    const res = await window.ncBrowser.askAI({
      messages: chatHistory.slice(-10),
      includePageContext: chkPageContext.checked,
      includeAllTabsContext: chkTabsContext.checked,
      agentMode: chkAgentMode ? chkAgentMode.checked : true
    });

    if (res && res.ok) {
      const stepsPrefix =
        Array.isArray(res.executedSteps) && res.executedSteps.length > 0
          ? `⚡ [Acción en Navegador: ${res.executedSteps.join(' · ')}]\n\n`
          : '';
      thinkingEl.textContent = stepsPrefix + (res.reply || '¡Listo, mi Señor!');
      chatHistory.push({ role: 'assistant', content: res.reply });
    } else {
      thinkingEl.textContent = res?.error || 'Error al contactar con el motor IA.';
    }
  } catch (err) {
    thinkingEl.textContent = '⚠️ Error al ejecutar la petición: ' + (err.message || String(err));
  } finally {
    if (activeThinkingBubble === thinkingEl) {
      activeThinkingBubble = null;
    }
    aiChatLog.scrollTop = aiChatLog.scrollHeight;
  }
}

function appendChatBubble(role, text) {
  const div = document.createElement('div');
  div.className = `ai-msg ${role}`;
  div.textContent = text;
  aiChatLog.appendChild(div);
  aiChatLog.scrollTop = aiChatLog.scrollHeight;
  return div;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================================================
// 6. INICIALIZACIÓN Y ATAJOS DE TECLADO
// ============================================================================

window.ncBrowser.onStateUpdate((newState) => {
  renderAll(newState);
});

document.getElementById('btn-recent-downloads')?.addEventListener('click', () => {
  window.ncBrowser.toggleRecentDownloadsPopover();
});

window.ncBrowser.onShortcut((action) => {
  if (action === 'toggle-command-center' || action === 'toggle-tab-hub') {
    if (isHubOpen) closeTabHub();
    else openTabHub(true);
  } else if (action === 'toggle-ai-panel') {
    toggleAiPanel();
  } else if (action === 'open-downloads-full') {
    toggleDownloadsPanel();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (isMasterMenuOpen) closeMasterMenu();
    if (isHubOpen) closeTabHub();
  }
});

(async () => {
  const initialState = await window.ncBrowser.getState();
  renderAll(initialState);
  if (window.ncBrowser.getDownloads) {
    const dlData = await window.ncBrowser.getDownloads();
    renderDownloadsUI(dlData);
  }
})();


// ============================================================================
// PERFILES NC — RAIL LATERAL Y MODAL DE CREACIÓN / EDICIÓN
// ============================================================================
(function initZenProfilesUI() {
  const railList = document.getElementById('profile-rail-list');
  const btnAdd = document.getElementById('btn-add-profile');
  const backdrop = document.getElementById('profile-modal-backdrop');
  const btnClose = document.getElementById('btn-close-profile-modal');
  const btnCancel = document.getElementById('btn-pm-cancel');
  const form = document.getElementById('form-profile-modal');
  const modalTitle = document.getElementById('profile-modal-title');
  const inpId = document.getElementById('pm-id');
  const inpName = document.getElementById('pm-name');
  const inpIcon = document.getElementById('pm-icon');
  const inpColor = document.getElementById('pm-color');
  const chkIsolated = document.getElementById('pm-isolated');
  const chkClone = document.getElementById('pm-clone-groups');
  const cloneWrap = document.getElementById('pm-clone-wrap');
  const editExtra = document.getElementById('pm-edit-extra');
  const btnClearData = document.getElementById('btn-pm-clear-data');
  const btnDelete = document.getElementById('btn-pm-delete');
  const emojiBar = document.getElementById('pm-emoji-bar');

  let isProfileModalOpen = false;

  async function openProfileModal(profile = null) {
    if (!backdrop) return;
    isProfileModalOpen = true;
    await window.ncBrowser.setWebViewOverlayOpen(true);

    if (profile) {
      modalTitle.textContent = `⚙️ Editar Perfil: ${profile.name}`;
      inpId.value = profile.id;
      inpName.value = profile.name || '';
      inpIcon.value = profile.icon || '🌐';
      inpColor.value = profile.color || '#38bdf8';
      chkIsolated.checked = Boolean(profile.isolatedCookies);
      if (cloneWrap) cloneWrap.classList.add('hidden');
      if (editExtra) editExtra.classList.remove('hidden');
      if (btnDelete) {
        const canDelete = (currentState?.profiles?.length || 1) > 1;
        btnDelete.disabled = !canDelete;
        btnDelete.style.opacity = canDelete ? '1' : '0.4';
      }
    } else {
      modalTitle.textContent = '✨ Nuevo Perfil NC';
      inpId.value = '';
      inpName.value = '';
      inpIcon.value = '🚀';
      const palette = ['#38bdf8', '#a855f7', '#10b981', '#f43f5e', '#f59e0b', '#ec4899', '#6366f1'];
      inpColor.value = palette[(currentState?.profiles?.length || 0) % palette.length];
      chkIsolated.checked = true;
      if (chkClone) chkClone.checked = false;
      if (cloneWrap) cloneWrap.classList.remove('hidden');
      if (editExtra) editExtra.classList.add('hidden');
    }

    backdrop.classList.remove('hidden');
    setTimeout(() => inpName && inpName.focus(), 30);
  }

  async function closeProfileModal() {
    if (!backdrop || !isProfileModalOpen) return;
    isProfileModalOpen = false;
    backdrop.classList.add('hidden');
    await window.ncBrowser.setWebViewOverlayOpen(false);
  }

  window.renderProfileRail = function renderProfileRail() {
    if (!railList || !currentState) return;
    const profiles = Array.isArray(currentState.profiles) ? currentState.profiles : [];
    const activeId = currentState.activeProfileId;

    railList.innerHTML = '';
    profiles.forEach((p, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'profile-rail-item' + (p.id === activeId ? ' active' : '');
      btn.style.setProperty('--prof-color', p.color || '#38bdf8');
      const modeText = p.isolatedCookies ? 'Cookies aisladas (independiente)' : 'Sesión principal compartida';
      const shortcutHint = idx < 9 ? ` · Ctrl+Alt+${idx + 1}` : '';
      btn.title = `${p.name} (${p.tabCount || 0} pestañas · ${p.groupCount || 1} grupos)\n${modeText}${shortcutHint}\nClic derecho para editar`;
      btn.innerHTML = `
        <span>${p.icon || '🌐'}</span>
        ${p.isolatedCookies ? '<span class="profile-rail-lock" title="Cookies aisladas">🔒</span>' : ''}
        <span class="profile-rail-badge">${p.tabCount || 0}</span>
      `;
      btn.addEventListener('click', () => {
        if (p.id !== activeId) {
          window.ncBrowser.switchProfile(p.id);
        }
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openProfileModal(p);
      });
      railList.appendChild(btn);
    });
  };

  if (btnAdd) btnAdd.addEventListener('click', () => openProfileModal(null));
  if (btnClose) btnClose.addEventListener('click', closeProfileModal);
  if (btnCancel) btnCancel.addEventListener('click', closeProfileModal);
  if (backdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeProfileModal();
    });
  }

  if (emojiBar) {
    emojiBar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-emoji]');
      if (btn && inpIcon) inpIcon.value = btn.dataset.emoji;
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = inpId.value.trim();
      const payload = {
        name: inpName.value.trim() || 'Perfil',
        icon: inpIcon.value.trim() || '🌐',
        color: inpColor.value || '#38bdf8',
        isolatedCookies: Boolean(chkIsolated.checked)
      };
      if (id) {
        await window.ncBrowser.updateProfile({ id, ...payload });
      } else {
        await window.ncBrowser.createProfile({
          ...payload,
          cloneGroupsFromActive: Boolean(chkClone && chkClone.checked),
          switchNow: true
        });
      }
      await closeProfileModal();
    });
  }

  if (btnClearData) {
    btnClearData.addEventListener('click', async () => {
      const id = inpId.value.trim();
      if (!id) return;
      if (confirm('¿Limpiar todas las cookies, sesiones y caché de este perfil?')) {
        await window.ncBrowser.clearProfileData(id);
      }
    });
  }

  if (btnDelete) {
    btnDelete.addEventListener('click', async () => {
      const id = inpId.value.trim();
      if (!id) return;
      if (confirm('¿Eliminar este perfil junto con sus grupos, pestañas y cookies aisladas?')) {
        await window.ncBrowser.deleteProfile(id);
        await closeProfileModal();
      }
    });
  }
})();

// =========================================================================
// PAPELERA REVERSIBLE EN PC (0 DÍAS A SIN LÍMITE, POR DEFECTO 360 DÍAS)
// =========================================================================
function getPcTrashRetentionDays() {
  const raw = localStorage.getItem('nc_pc_trash_retention_days');
  if (raw === null) return 360;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) ? 360 : n;
}

function getPcTrashRetentionLabel() {
  const d = getPcTrashRetentionDays();
  if (d === 0) return '0 días (desactivada)';
  if (d < 0) return 'Sin límite';
  return `${d} días`;
}

function loadPcTrashList() {
  try {
    const days = getPcTrashRetentionDays();
    if (days === 0) return [];
    const arr = JSON.parse(localStorage.getItem('nc_pc_trash_bin') || '[]');
    if (!Array.isArray(arr)) return [];
    if (days < 0) return arr;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const pruned = arr.filter((x) => (x.deletedAt || 0) >= cutoff);
    if (pruned.length !== arr.length) {
      localStorage.setItem('nc_pc_trash_bin', JSON.stringify(pruned));
    }
    return pruned;
  } catch (e) {
    return [];
  }
}

function saveToPcTrash(kind, title, icon, tabs, groupName = '') {
  const days = getPcTrashRetentionDays();
  if (days === 0) return;
  const list = loadPcTrashList();
  const cleanTabs = (tabs || []).map((t) => ({ title: t.title || 'Pestaña', url: t.url || '' })).filter((t) => t.url);
  list.unshift({
    id: 'tr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    kind,
    title,
    icon: icon || '🗑️',
    groupName: groupName || title,
    tabs: cleanTabs,
    deletedAt: Date.now()
  });
  localStorage.setItem('nc_pc_trash_bin', JSON.stringify(list.slice(0, 250)));
  refreshPcTrashUiBadge();
}

function refreshPcTrashUiBadge() {
  const btn = document.getElementById('nc-pc-open-trash-btn');
  if (btn) {
    const n = loadPcTrashList().length;
    btn.textContent = `♻️ Abrir Papelera (${n}) — Retención: ${getPcTrashRetentionLabel()}`;
  }
}

function openPcTrashModal() {
  const existing = document.getElementById('nc-pc-trash-modal');
  if (existing) existing.remove();
  const list = loadPcTrashList();
  const retDays = getPcTrashRetentionDays();

  const overlay = document.createElement('div');
  overlay.id = 'nc-pc-trash-modal';
  overlay.style.cssText = 'position:fixed; inset:0; z-index:999999; background:rgba(2,6,23,0.78); display:flex; align-items:center; justify-content:center;';
  overlay.innerHTML = `
    <div style="width:460px; max-width:92vw; max-height:82vh; overflow:auto; background:#0f172a; border:1px solid rgba(56,189,248,0.45); border-radius:14px; padding:16px; color:#e2e8f0; box-shadow:0 20px 50px rgba(0,0,0,0.7);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong style="font-size:15px; color:#38bdf8;">♻️ Papelera Reversible (${list.length})</strong>
        <button id="nc-tr-close" class="btn-mini">✕</button>
      </div>
      <div style="margin-bottom:12px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span style="font-size:11.5px; color:#94a3b8;">Conservar elementos:</span>
        <select id="nc-tr-ret" style="background:#1e293b; color:#f8fafc; border:1px solid #334155; border-radius:6px; padding:4px 8px; font-size:11.5px;">
          <option value="0" ${retDays === 0 ? 'selected' : ''}>0 días (Desactivada)</option>
          <option value="30" ${retDays === 30 ? 'selected' : ''}>30 días</option>
          <option value="90" ${retDays === 90 ? 'selected' : ''}>90 días</option>
          <option value="360" ${retDays === 360 ? 'selected' : ''}>360 días (Por defecto)</option>
          <option value="-1" ${retDays < 0 ? 'selected' : ''}>Sin límite</option>
        </select>
        ${list.length ? `<button id="nc-tr-empty" class="btn-mini" style="margin-left:auto; color:#fda4af;">🗑️ Vaciar</button>` : ''}
      </div>
      <div id="nc-tr-items" style="display:flex; flex-direction:column; gap:8px;">
        ${list.length === 0 ? `<div style="font-size:12px; color:#94a3b8; padding:16px 0; text-align:center;">La papelera está vacía.</div>` : list.map((it) => `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:#1e293b; padding:8px 10px; border-radius:8px;">
            <div style="overflow:hidden; flex:1;">
              <div style="font-size:12px; font-weight:700; color:#f8fafc; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.icon)} ${escapeHtml(it.title)}</div>
              <div style="font-size:10.5px; color:#94a3b8;">${(it.tabs || []).length} pestaña(s)</div>
            </div>
            <button class="btn-mini" data-tr-restore="${escapeHtml(it.id)}" style="background:#0ea5e9; color:#0b1120; font-weight:700; border:none;">♻️ Restaurar</button>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector('#nc-tr-close')?.addEventListener('click', () => overlay.remove());
  overlay.querySelector('#nc-tr-ret')?.addEventListener('change', (ev) => {
    localStorage.setItem('nc_pc_trash_retention_days', ev.target.value);
    loadPcTrashList();
    refreshPcTrashUiBadge();
    openPcTrashModal();
  });
  overlay.querySelector('#nc-tr-empty')?.addEventListener('click', () => {
    if (confirm('¿Vaciar toda la papelera definitivamente?')) {
      localStorage.setItem('nc_pc_trash_bin', '[]');
      refreshPcTrashUiBadge();
      openPcTrashModal();
    }
  });
  overlay.querySelectorAll('[data-tr-restore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-tr-restore');
      const cur = loadPcTrashList();
      const entry = cur.find((x) => x.id === id);
      if (!entry) return;
      if (entry.kind === 'group' && window.ncBrowser.createGroup) {
        await window.ncBrowser.createGroup({ name: entry.groupName || entry.title, icon: entry.icon || '🚀' });
      }
      for (const t of (entry.tabs || [])) {
        if (t.url) await window.ncBrowser.createTab(t.url);
      }
      const rem = cur.filter((x) => x.id !== id);
      localStorage.setItem('nc_pc_trash_bin', JSON.stringify(rem));
      refreshPcTrashUiBadge();
      openPcTrashModal();
    });
  });
}

(function mountPcTrashButtonInViewTab() {
  const host = document.getElementById('tab-view') || document.getElementById('tab-tools');
  if (!host || document.getElementById('nc-pc-open-trash-btn')) return;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'margin-top:10px; padding-top:8px; border-top:1px solid rgba(148,163,184,0.2);';
  const btn = document.createElement('button');
  btn.id = 'nc-pc-open-trash-btn';
  btn.className = 'btn-mini';
  btn.style.cssText = 'width:100%; padding:8px 10px; font-size:12px; font-weight:700; color:#38bdf8; border-color:rgba(56,189,248,0.4);';
  btn.addEventListener('click', openPcTrashModal);
  wrap.appendChild(btn);
  host.appendChild(wrap);
  refreshPcTrashUiBadge();
})();

// ============================================================================
// ACTUALIZADOR FÁCIL VÍA GITHUB RELEASES (v1.1.0)
// ============================================================================
(function initEasyUpdaterUi() {
  const statusEl = document.getElementById('update-status-text');
  const btnCheck = document.getElementById('btn-check-updates');
  const btnInstall = document.getElementById('btn-install-update');
  const masterBtn = document.getElementById('btn-master-menu');
  let pendingDownloadUrl = '';

  function applyUpdateResult(info) {
    if (!statusEl || !btnInstall) return;
    if (!info || !info.ok) {
      statusEl.textContent = `Versión v${info?.currentVersion || '1.1.0'} · No se pudo comprobar ahora`;
      return;
    }
    if (info.hasUpdate) {
      pendingDownloadUrl = info.downloadUrl || info.releaseUrl || '';
      statusEl.innerHTML = `<strong style="color:#6ee7b7;">¡Nueva versión v${info.latestVersion} disponible!</strong> (actual: v${info.currentVersion})`;
      btnInstall.classList.remove('hidden');
      btnInstall.innerHTML = `<span>⬆️ Descargar v${info.latestVersion}${info.assetName ? ' (' + info.assetName + ')' : ''}</span>`;
      if (masterBtn) masterBtn.style.boxShadow = '0 0 0 2px #10b981';
    } else {
      pendingDownloadUrl = '';
      statusEl.textContent = `✅ Estás al día (v${info.currentVersion})`;
      btnInstall.classList.add('hidden');
      if (masterBtn) masterBtn.style.boxShadow = '';
    }
  }

  if (btnCheck && window.ncBrowser?.checkUpdates) {
    btnCheck.addEventListener('click', async () => {
      if (statusEl) statusEl.textContent = 'Buscando actualizaciones...';
      btnCheck.disabled = true;
      try {
        const info = await window.ncBrowser.checkUpdates();
        applyUpdateResult(info);
      } finally {
        btnCheck.disabled = false;
      }
    });
  }

  if (btnInstall && window.ncBrowser?.openUpdateDownload) {
    btnInstall.addEventListener('click', async () => {
      await window.ncBrowser.openUpdateDownload(pendingDownloadUrl);
    });
  }

  if (window.ncBrowser?.onUpdateAvailable) {
    window.ncBrowser.onUpdateAvailable((info) => {
      applyUpdateResult(info);
    });
  }
})();
