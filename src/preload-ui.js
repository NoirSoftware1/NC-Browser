/**
 * Browser NC — Preload para la Interfaz Principal (Chrome UI)
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ncBrowser', {
  // Perfiles NC (Multi-Navegador con Cookies, Grupos, Subgrupos y Pestañas Independientes)
  switchProfile: (profileId) => ipcRenderer.invoke('nc:switch-profile', profileId),
  createProfile: (opts) => ipcRenderer.invoke('nc:create-profile', opts),
  updateProfile: (payload) => ipcRenderer.invoke('nc:update-profile', payload),
  deleteProfile: (profileId) => ipcRenderer.invoke('nc:delete-profile', profileId),
  clearProfileData: (profileId) => ipcRenderer.invoke('nc:clear-profile-data', profileId),
  toggleProfileRail: () => ipcRenderer.invoke('nc:toggle-profile-rail'),

  // Acciones de pestañas, grupos, subgrupos y favoritos
  createTab: (opts) => ipcRenderer.invoke('nc:create-tab', opts),
  switchTab: (tabId) => ipcRenderer.invoke('nc:switch-tab', tabId),
  closeTab: (tabId) => ipcRenderer.invoke('nc:close-tab', tabId),
  hibernateTab: (tabId) => ipcRenderer.invoke('nc:hibernate-tab', tabId),
  hibernateOtherTabs: () => ipcRenderer.invoke('nc:hibernate-other-tabs'),
  moveTabToGroup: (tabId, groupId, subgroupId) => ipcRenderer.invoke('nc:move-tab-group', { tabId, groupId, subgroupId }),
  showTabContextMenu: (tabId, selectedIds = []) => ipcRenderer.invoke('nc:show-tab-context-menu', tabId, selectedIds),
  
  // Grupos, Subgrupos (ej. Lunes a Domingo) y Favoritos (Bookmarks)
  createGroup: (groupData) => ipcRenderer.invoke('nc:create-group', groupData),
  updateGroup: (payload) => ipcRenderer.invoke('nc:update-group', payload),
  hibernateGroup: (groupId, subgroupId) => ipcRenderer.invoke('nc:hibernate-group', { groupId, subgroupId }),
  bookmarkAllInGroup: (groupId, subgroupId) => ipcRenderer.invoke('nc:bookmark-all-in-group', { groupId, subgroupId }),
  switchGroup: (groupId) => ipcRenderer.invoke('nc:switch-group', groupId),
  deleteGroup: (groupId) => ipcRenderer.invoke('nc:delete-group', groupId),
  createSubgroup: (groupId, name) => ipcRenderer.invoke('nc:create-subgroup', { groupId, name }),
  createWeekdaysSubgroups: (groupId) => ipcRenderer.invoke('nc:create-weekdays-subgroups', groupId),
  deleteSubgroup: (groupId, subgroupId) => ipcRenderer.invoke('nc:delete-subgroup', { groupId, subgroupId }),
  toggleBookmark: (payload) => ipcRenderer.invoke('nc:toggle-bookmark', payload || {}),
  updateBookmark: (payload) => ipcRenderer.invoke('nc:update-bookmark', payload),
  removeBookmark: (idOrUrl) => ipcRenderer.invoke('nc:remove-bookmark', idOrUrl),
  createBookmarkFolder: (payload) => ipcRenderer.invoke('nc:create-bookmark-folder', payload),
  deleteBookmarkFolder: (payload) => ipcRenderer.invoke('nc:delete-bookmark-folder', payload),
  bulkMoveBookmarks: (payload) => ipcRenderer.invoke('nc:bulk-move-bookmarks', payload),
  bulkDeleteBookmarks: (payload) => ipcRenderer.invoke('nc:bulk-delete-bookmarks', payload),
  importBookmarksMassive: (payload) => ipcRenderer.invoke('nc:import-bookmarks-massive', payload || {}),
  exportBookmarks: (format, opts) => ipcRenderer.invoke('nc:export-bookmarks', format, opts || {}),
  setExternalDownloaderUrl: (url) => ipcRenderer.invoke('nc:set-external-downloader-url', url),
  bridgeGalleryJob: (payload) => ipcRenderer.invoke('nc:bridge-gallery-job', payload || {}),

  // Navegación
  navigate: (input) => ipcRenderer.invoke('nc:navigate', input),
  goBack: () => ipcRenderer.invoke('nc:go-back'),
  goForward: () => ipcRenderer.invoke('nc:go-forward'),
  reload: () => ipcRenderer.invoke('nc:reload'),

  // Modo Lectura (Libro), Capturas de Pantalla y Gestor / Descargador Universal de Videos
  toggleReaderMode: () => ipcRenderer.invoke('nc:toggle-reader-mode'),
  takeScreenshot: (mode) => ipcRenderer.invoke('nc:take-screenshot', mode),
  downloadCurrentVideo: (format) => ipcRenderer.invoke('nc:download-current-video', format),
  getDownloads: () => ipcRenderer.invoke('nc:get-downloads'),
  chooseDownloadsFolder: () => ipcRenderer.invoke('nc:choose-downloads-dir'),
  openDownloadsFolder: () => ipcRenderer.invoke('nc:open-downloads-dir'),
  setAskWhereToSave: (ask) => ipcRenderer.invoke('nc:set-ask-where-to-save', ask),
  setDownloadQuality: (q) => ipcRenderer.invoke('nc:set-download-quality', q),
  downloadStreamUrl: (payload) => ipcRenderer.invoke('nc:download-stream-url', payload),
  downloadDirectUrl: (payload) => ipcRenderer.invoke('nc:download-direct-url', payload),
  removeIncompleteVideo: (key) => ipcRenderer.invoke('nc:remove-incomplete-video', key),
  setSmartVideoResume: (enabled) => ipcRenderer.invoke('nc:set-smart-video-resume', enabled),
  toggleRecentDownloadsPopover: () => ipcRenderer.invoke('nc:toggle-recent-downloads-popover'),
  recentPopoverAction: (act) => ipcRenderer.invoke('nc:recent-popover-action', act),
  dedupeTabs: (groupId) => ipcRenderer.invoke('nc:dedupe-tabs', groupId),
  sortGroupTabs: (payload) => ipcRenderer.invoke('nc:sort-group-tabs', payload),
  bulkTabsAction: (payload) => ipcRenderer.invoke('nc:bulk-tabs-action', payload),

  // Modo Enfoque, NC Glance & Reproductor Integrado NC
  toggleZenMode: () => ipcRenderer.invoke('nc:toggle-zen-mode'),
  openZenGlance: (url) => ipcRenderer.invoke('nc:open-zen-glance', url),
  glanceAction: (act) => ipcRenderer.invoke('nc:glance-action', act),
  onGlanceMeta: (callback) => {
    const listener = (_e, meta) => callback(meta);
    ipcRenderer.on('nc:glance-meta', listener);
    return () => ipcRenderer.removeListener('nc:glance-meta', listener);
  },
  openMediaPlayer: (payload) => ipcRenderer.invoke('nc:open-media-player', payload),
  getPlayerPlaylist: () => ipcRenderer.invoke('nc:get-player-playlist'),
  playerWindowControl: (cmd) => ipcRenderer.invoke('nc:player-window-control', cmd),
  onPlayerLoadMedia: (callback) => {
    const listener = (_e, media) => callback(media);
    ipcRenderer.on('nc:player-load-media', listener);
    return () => ipcRenderer.removeListener('nc:player-load-media', listener);
  },
  openDownloadedFile: (id) => ipcRenderer.invoke('nc:open-download-file', id),
  showDownloadInFolder: (id) => ipcRenderer.invoke('nc:show-download-in-folder', id),
  pauseDownload: (id) => ipcRenderer.invoke('nc:pause-download', id),
  resumeOrRetryDownload: (id) => ipcRenderer.invoke('nc:resume-download', id),
  removeDownloadRecord: (id) => ipcRenderer.invoke('nc:remove-download', id),
  clearFinishedDownloads: () => ipcRenderer.invoke('nc:clear-downloads'),
  onDownloadsUpdate: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nc:downloads-updated', listener);
    return () => ipcRenderer.removeListener('nc:downloads-updated', listener);
  },

  // Herramientas de Programador & Bot / Automation
  toggleDevTools: () => ipcRenderer.invoke('nc:toggle-devtools'),
  runAutomationScript: (payload) => ipcRenderer.invoke('nc:run-bot-action', payload),
  getAutomationStatus: () => ipcRenderer.invoke('nc:get-bot-status'),

  // Perfiles de Escudos, Controles Granulares, Incógnito, Anti-Rastreo y Rendimiento
  toggleShields: () => ipcRenderer.invoke('nc:toggle-shields'),
  toggleLibreWolf: () => ipcRenderer.invoke('nc:toggle-librewolf'),
  updatePrivacyAndPerfConfig: (cfg) => ipcRenderer.invoke('nc:update-privacy-perf', cfg),
  getBlockedLog: () => ipcRenderer.invoke('nc:get-blocked-log'),
  purgeAllDataNow: () => ipcRenderer.invoke('nc:purge-data'),
  setMaxLoadedTabs: (max) => ipcRenderer.invoke('nc:set-max-loaded-tabs', max),

  // Historial inteligente con caducidad programable
  getHistory: () => ipcRenderer.invoke('nc:get-history'),
  clearHistory: () => ipcRenderer.invoke('nc:clear-history'),
  setHistoryRetention: (policy) => ipcRenderer.invoke('nc:set-history-retention', policy),

  // Control de visibilidad del WebContentsView y posición del Dock
  setWebViewOverlayOpen: (isOpen) => ipcRenderer.invoke('nc:set-overlay-open', isOpen),
  setSidePanelWidth: (width) => ipcRenderer.invoke('nc:set-sidepanel-width', width),

  // Actualizaciones fáciles vía GitHub Releases
  checkUpdates: () => ipcRenderer.invoke('nc:check-updates'),
  openUpdateDownload: (url) => ipcRenderer.invoke('nc:open-update-download', url),
  onUpdateAvailable: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('nc:update-available', listener);
    return () => ipcRenderer.removeListener('nc:update-available', listener);
  },
  setLayoutConfig: (cfg) => ipcRenderer.invoke('nc:set-layout-config', cfg),

  // IA / LLM (Autodetección de LM Studio, Ollama, etc.)
  getAIConfig: () => ipcRenderer.invoke('nc:get-ai-config'),
  saveAIConfig: (cfg) => ipcRenderer.invoke('nc:save-ai-config', cfg),
  detectLocalLLMs: () => ipcRenderer.invoke('nc:detect-local-llms'),
  askAI: (payload) => ipcRenderer.invoke('nc:ask-ai', payload),
  onAIProgress: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('nc:ai-progress', listener);
    return () => ipcRenderer.removeListener('nc:ai-progress', listener);
  },
  extractActivePageContext: () => ipcRenderer.invoke('nc:get-page-context'),

  // Descargador de Mangas/Manhwas e Imágenes + Monitor RAM, Notas por Grupo, Traductor, Split View, DoH, Limpiar Caché, Modo Oscuro Forzado, Modo Cine
  downloadAllImages: () => ipcRenderer.invoke('nc:download-all-images'),
  downloadManga: () => ipcRenderer.invoke('nc:download-manga'),
  getTabsRam: () => ipcRenderer.invoke('nc:get-tabs-ram'),
  saveGroupNote: (payload) => ipcRenderer.invoke('nc:save-group-note', payload),
  translateActivePage: () => ipcRenderer.invoke('nc:translate-active-page'),
  toggleSplitView: () => ipcRenderer.invoke('nc:toggle-split-view'),
  setDohProvider: (provider) => ipcRenderer.invoke('nc:set-doh-provider', provider),
  clearCacheNow: () => ipcRenderer.invoke('nc:clear-cache-now'),
  toggleForceDark: () => ipcRenderer.invoke('nc:toggle-force-dark'),
  toggleCinemaMode: () => ipcRenderer.invoke('nc:toggle-cinema-mode'),

  // PiP, Silenciador, Buscar en Página, Importar Marcadores y Backup Portátil
  togglePiP: () => ipcRenderer.invoke('nc:toggle-pip'),
  toggleTabMute: (tabId) => ipcRenderer.invoke('nc:toggle-tab-mute', tabId),
  findInPage: (payload) => ipcRenderer.invoke('nc:find-in-page', payload),
  stopFindInPage: () => ipcRenderer.invoke('nc:stop-find-in-page'),
  onFindResult: (callback) => {
    const listener = (_event, res) => callback(res);
    ipcRenderer.on('nc:find-result', listener);
    return () => ipcRenderer.removeListener('nc:find-result', listener);
  },
  importBookmarksHtml: () => ipcRenderer.invoke('nc:import-bookmarks-html'),
  exportBackup: () => ipcRenderer.invoke('nc:export-backup'),
  importBackup: () => ipcRenderer.invoke('nc:import-backup'),

  // Estado inicial y suscripción a eventos
  getState: () => ipcRenderer.invoke('nc:get-state'),
  onStateUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('nc:state-updated', listener);
    return () => ipcRenderer.removeListener('nc:state-updated', listener);
  },
  onShortcut: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('nc:shortcut', listener);
    return () => ipcRenderer.removeListener('nc:shortcut', listener);
  }
});
