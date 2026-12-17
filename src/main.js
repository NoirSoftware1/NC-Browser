/**
 * Browser NC — Main Process (Windows & Linux)
 * Creado por: noir.1.
 * Arquitectura Híbrida:
 *  - Escudos NC (@cliqz/adblocker-electron + Anti-Tracking + HTTPS Upgrade + Farbling)
 *  - Modo Efímero Endurecido (Hardened Privacy, WebRTC Protection, Zero-Telemetry, Auto-Purge)
 *  - Motor Zero-RAM de Pestañas Agrupadas (destrucción real de WebContentsView al hibernar/cambiar de grupo)
 *  - Conector Nativo para IA Local (LM Studio / Ollama) o API Externa (NC AI)
 */

const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, globalShortcut, clipboard, shell, dialog, net } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const { ElectronBlocker, Request, fromElectronDetails } = require('@cliqz/adblocker-electron');
const fetch = require('cross-fetch');

// Endurecimiento + Puerto CDP Nativo (9222) y Modo Bot Anti-Detección para Programadores
app.commandLine.appendSwitch('remote-debugging-port', '9222');
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
app.commandLine.appendSwitch('ignore-certificate-errors-spki-list');
app.commandLine.appendSwitch('disable-features', 'PrivacySandboxSettings4,InterestFeedContentSuggestions,AutofillServerCommunication,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('enable-features', 'ReducedReferrerGranularity');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.browsernc.app');
}

// Rutas ligeras de persistencia JSON (apenas unos kilobytes en disco)
const USER_DATA_DIR = app.getPath('userData');
const CRASH_LOG_FILE = path.join(USER_DATA_DIR, 'nc-crash.log');

function appendCrashLog(tag, detail) {
  try {
    const line = `[${new Date().toISOString()}] [${tag}] ${typeof detail === 'string' ? detail : JSON.stringify(detail)}\n`;
    fs.appendFileSync(CRASH_LOG_FILE, line, 'utf8');
    console.error(line.trim());
  } catch (e) {}
}

process.on('uncaughtException', (err) => {
  appendCrashLog('UNCAUGHT_EXCEPTION', err && (err.stack || err.message) ? (err.stack || err.message) : String(err));
});

process.on('unhandledRejection', (reason) => {
  appendCrashLog('UNHANDLED_REJECTION', reason && (reason.stack || reason.message) ? (reason.stack || reason.message) : String(reason));
});

app.on('child-process-gone', (_event, details) => {
  appendCrashLog('CHILD_PROCESS_GONE', details);
});

app.on('render-process-gone', (_event, webContents, details) => {
  let url = '';
  try { url = webContents && !webContents.isDestroyed() ? webContents.getURL() : ''; } catch (e) {}
  appendCrashLog('RENDER_PROCESS_GONE', { ...details, url });
});

const SESSION_FILE = path.join(USER_DATA_DIR, 'nc-tabs-session.json');
const AI_CONFIG_FILE = path.join(USER_DATA_DIR, 'nc-ai-config.json');
const HISTORY_FILE = path.join(USER_DATA_DIR, 'nc-history.json');
const DOWNLOADS_FILE = path.join(USER_DATA_DIR, 'nc-downloads.json');
const VIDEO_RESUME_FILE = path.join(USER_DATA_DIR, 'nc-video-resume.json');

// Parámetros de diseño UI (barra de navegación + barra de pestañas acoplable)
const NAVBAR_HEIGHT = 44;
const HORIZ_TABBAR_HEIGHT = 42;
const VERT_SIDEBAR_WIDTH = 230;
const PROFILE_RAIL_WIDTH = 48;
const VERT_SIDEBAR_MINI_WIDTH = 46;

let mainWindow = null;
let blocker = null;

// Mapa de vistas activas en RAM: tabId -> WebContentsView
// Las pestañas hibernadas NO existen en este mapa (0 MB de RAM consumidos)
const liveViews = new Map();

// Registro en vivo de las últimas peticiones bloqueadas para mostrar en el Inspector de Escudos
const recentBlockedLog = [];

// Historial de navegación persistente con política de auto-reinicio
let browsingHistory = [];

// Gestor de Descargas Persistente (rastrea progreso, carpeta destino, URL de origen y permite pausar/reanudar/reintentar)
let downloadItems = [];
const activeDownloadHandles = new Map(); // id -> { type: 'ytdlp' | 'electron' | 'ffmpeg', proc?, item? }

// Motor Smart Video Resume: guarda minuto exacto de videos dejados incompletos (YouTube, Pornhub, xHamster, XVideos, Anime, etc.)
let videoResumeMap = {}; // key -> { key, url, title, host, time, duration, updatedAt }

// Sniffer de Red Universal: Guarda por cada webContentsId los streams reales (.m3u8, .mpd, .mp4, .webm) que se están reproduciendo
const tabDetectedStreams = new Map(); // webContentsId -> Array<{ url, type, mime, size, referer, userAgent, timestamp }>

// Estado global del navegador
let state = {
  shieldsEnabled: true,
  libreWolfMode: false,
  incognitoMode: false,
  protectionProfile: 'standard', // 'none' | 'minimal' | 'standard' | 'medium' | 'high' | 'extreme'
  shieldRules: {
    blockAds: true,
    blockTrackers: true,
    blockPopups: true, // Bloquea popups/popunders de anuncios (ej. Aliexpress, casinos en jkanime/animeflv)
    stripUrlParams: true,
    canvasFarbling: true,
    spoofViewport: false, // Modo Anti-Rastreable que falsifica el tamaño de la interfaz/ventana
    blockWebRTC: true
  },
  siteOverrides: {}, // hostname -> { protectionProfile, shieldRules: { blockAds, blockTrackers, blockPopups, stripUrlParams, canvasFarbling, spoofViewport, blockWebRTC } }
  hideOtherGroupsInBar: false, // Ocultar los demás grupos en la barra para ver solo el actual
  enableTabPreviews: false,    // Capturar miniatura de lo último visto al hibernar (Performance setting)
  historyRetention: '1m',      // 'session' | '1m' | '1y' | '5y' | 'never'
  smartVideoResume: true,      // Reanudar automáticamente videos dejados a medias en cualquier web
  downloadsDir: app.getPath('downloads'), // Carpeta de descargas personalizable
  lastUsedSaveDir: '',         // Última carpeta usada en el diálogo "Guardar como" (con fallback automático a Descargas si no existe)
  maxLoadedTabs: 4,            // Límite estricto de pestañas vivas en RAM simultáneamente
  totalAdsBlocked: 0,
  totalTrackersBlocked: 0,
  activeGroupId: 'grp-main',
  activeTabId: null,
  activeProfileId: 'prof-default',
  profileRailCollapsed: false,
  profiles: [],
  overlayOpen: false,
  sidePanelWidth: 0,
  tabDockPosition: 'top', // 'top' | 'bottom' | 'left' | 'right'
  tabBarMinimized: false,
  tabBarHidden: false,
  groups: [
    { id: 'grp-main', name: 'General', color: '#ff5500', icon: '⚡', subgroups: [] },
    { id: 'grp-work', name: 'Código & IA', color: '#00b4d8', icon: '💻', subgroups: [] },
    { id: 'grp-gaming', name: 'Juegos & Ocio', color: '#9d4edd', icon: '🎮', subgroups: [] }
  ],
  bookmarks: [], // Array<{ id, title, url, favicon, groupId, subgroupId, folderPath, createdAt }>
  bookmarkFolders: [], // Array<{ path, name, parentPath, icon, createdAt }>
  externalDownloaderEndpoint: 'http://127.0.0.1:8765',
  tabs: []
};

// Configuración por defecto para IA (LM Studio / Ollama / OpenAI compatible)
let aiConfig = {
  endpoint: 'http://127.0.0.1:1234/v1/chat/completions', // Por defecto LM Studio local (o 11434 para Ollama)
  apiKey: 'lm-studio',
  model: 'local-model',
  systemPrompt: 'Eres NC AI, el asistente inteligente integrado en Browser NC. Responde siempre en español de forma clara, concisa y útil.'
};

// ============================================================================
// 1. PERSISTENCIA ULTRALIGERA (SOLO METADATOS Y ENLACES EXACTOS)
// ============================================================================

function loadPersistedData() {
  try {
    if (fs.existsSync(AI_CONFIG_FILE)) {
      const rawAI = JSON.parse(fs.readFileSync(AI_CONFIG_FILE, 'utf8'));
      aiConfig = { ...aiConfig, ...rawAI };
    }
  } catch (e) {}

  try {
    let rawSessionStr = '';
    if (fs.existsSync(SESSION_FILE)) {
      rawSessionStr = fs.readFileSync(SESSION_FILE, 'utf8');
    } else if (fs.existsSync(SESSION_FILE + '.bak')) {
      rawSessionStr = fs.readFileSync(SESSION_FILE + '.bak', 'utf8');
    }
    if (rawSessionStr) {
      let saved;
      try {
        saved = JSON.parse(rawSessionStr);
      } catch (parseErr) {
        if (fs.existsSync(SESSION_FILE + '.bak')) {
          saved = JSON.parse(fs.readFileSync(SESSION_FILE + '.bak', 'utf8'));
        } else {
          throw parseErr;
        }
      }
      if (Array.isArray(saved.groups) && saved.groups.length > 0) {
        state.groups = saved.groups.map((g) => ({
          ...g,
          subgroups: Array.isArray(g.subgroups) ? g.subgroups : []
        }));
      }
      if (Array.isArray(saved.bookmarks)) {
        state.bookmarks = saved.bookmarks;
      }
      if (Array.isArray(saved.bookmarkFolders)) {
        state.bookmarkFolders = saved.bookmarkFolders;
      }
      if (typeof saved.externalDownloaderEndpoint === 'string' && saved.externalDownloaderEndpoint.trim()) {
        state.externalDownloaderEndpoint = saved.externalDownloaderEndpoint.trim();
      }
      if (typeof saved.shieldsEnabled === 'boolean') state.shieldsEnabled = saved.shieldsEnabled;
      if (typeof saved.libreWolfMode === 'boolean') state.libreWolfMode = saved.libreWolfMode;
      if (typeof saved.maxLoadedTabs === 'number') state.maxLoadedTabs = saved.maxLoadedTabs;
      if (typeof saved.totalAdsBlocked === 'number') state.totalAdsBlocked = saved.totalAdsBlocked;
      if (typeof saved.activeGroupId === 'string') state.activeGroupId = saved.activeGroupId;
      if (typeof saved.tabDockPosition === 'string') state.tabDockPosition = saved.tabDockPosition;
      if (typeof saved.tabBarMinimized === 'boolean') state.tabBarMinimized = saved.tabBarMinimized;
      if (typeof saved.tabBarHidden === 'boolean') state.tabBarHidden = saved.tabBarHidden;
      if (typeof saved.protectionProfile === 'string') state.protectionProfile = saved.protectionProfile;
      if (saved.shieldRules && typeof saved.shieldRules === 'object') {
        state.shieldRules = { ...state.shieldRules, ...saved.shieldRules };
      }
      if (saved.siteOverrides && typeof saved.siteOverrides === 'object') {
        state.siteOverrides = saved.siteOverrides;
      }
      if (typeof saved.hideOtherGroupsInBar === 'boolean') state.hideOtherGroupsInBar = saved.hideOtherGroupsInBar;
      if (typeof saved.enableTabPreviews === 'boolean') state.enableTabPreviews = saved.enableTabPreviews;
      if (typeof saved.historyRetention === 'string') state.historyRetention = saved.historyRetention;
      if (typeof saved.smartVideoResume === 'boolean') state.smartVideoResume = saved.smartVideoResume;
      if (typeof saved.downloadsDir === 'string' && saved.downloadsDir.trim()) state.downloadsDir = saved.downloadsDir;
      if (typeof saved.lastUsedSaveDir === 'string') state.lastUsedSaveDir = saved.lastUsedSaveDir;
      if (typeof saved.askWhereToSaveDownloads === 'boolean') state.askWhereToSaveDownloads = saved.askWhereToSaveDownloads;
      if (saved.groupNotes && typeof saved.groupNotes === 'object') state.groupNotes = saved.groupNotes;
      if (typeof saved.profileRailCollapsed === 'boolean') state.profileRailCollapsed = saved.profileRailCollapsed;

      if (Array.isArray(saved.profiles) && saved.profiles.length > 0) {
        state.profiles = saved.profiles.map((p) => ({
          id: p.id || ('prof-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
          name: p.name || 'Perfil',
          icon: p.icon || '🌐',
          color: p.color || '#ff5500',
          isolatedCookies: Boolean(p.isolatedCookies),
          activeGroupId: p.activeGroupId || 'grp-main',
          activeTabId: p.activeTabId || null,
          groups: Array.isArray(p.groups) && p.groups.length > 0
            ? p.groups.map((g) => ({ ...g, subgroups: Array.isArray(g.subgroups) ? g.subgroups : [] }))
            : [{ id: 'grp-main', name: 'General', color: p.color || '#ff5500', icon: '⚡', subgroups: [] }],
          bookmarks: Array.isArray(p.bookmarks) ? p.bookmarks : [],
          bookmarkFolders: Array.isArray(p.bookmarkFolders) ? p.bookmarkFolders : [],
          groupNotes: p.groupNotes && typeof p.groupNotes === 'object' ? p.groupNotes : {},
          tabs: Array.isArray(p.tabs) ? p.tabs.map((t) => ({
            id: t.id,
            groupId: t.groupId || 'grp-main',
            subgroupId: t.subgroupId || '',
            title: t.title || 'Pestaña guardada',
            url: t.url || 'https://search.brave.com',
            favicon: t.favicon || '',
            previewDataUrl: t.previewDataUrl || '',
            scrollY: t.scrollY || 0,
            hibernated: true,
            blockedCount: 0,
            lastAccessed: t.lastAccessed || Date.now()
          })) : []
        }));
        const activeProf = state.profiles.find((p) => p.id === saved.activeProfileId) || state.profiles[0];
        state.activeProfileId = activeProf.id;
        state.groups = activeProf.groups;
        state.bookmarks = activeProf.bookmarks;
        state.bookmarkFolders = activeProf.bookmarkFolders;
        state.groupNotes = activeProf.groupNotes;
        state.tabs = activeProf.tabs;
        if (state.tabs.length > 0) {
          const restoredActive = state.tabs.find((t) => t.id === activeProf.activeTabId) || state.tabs[0];
          state.activeTabId = restoredActive.id;
          state.activeGroupId = restoredActive.groupId;
        } else {
          state.activeGroupId = state.groups[0].id;
          state.activeTabId = null;
        }
      } else if (Array.isArray(saved.tabs) && saved.tabs.length > 0) {
        // Todas las pestañas restauradas inician HIBERNADAS (0 RAM) salvo la activa, sin perder ni una sola
        state.tabs = saved.tabs.map((t) => ({
          id: t.id,
          groupId: t.groupId || state.groups[0].id,
          subgroupId: t.subgroupId || '',
          title: t.title || 'Pestaña guardada',
          url: t.url || 'https://search.brave.com',
          favicon: t.favicon || '',
          previewDataUrl: t.previewDataUrl || '',
          scrollY: t.scrollY || 0,
          hibernated: true,
          blockedCount: 0,
          lastAccessed: t.lastAccessed || Date.now()
        }));
        const restoredActive = state.tabs.find((t) => t.id === saved.activeTabId) || state.tabs[0];
        state.activeTabId = restoredActive.id;
        state.activeGroupId = restoredActive.groupId;
      }
    }
  } catch (e) {
    console.error('[Browser NC] Error cargando sesión previa:', e.message);
  }

  // Cargar y depurar el historial según la política de retención elegida (1 mes, 1 año, 5 años, nunca)
  loadAndPruneHistory();
  loadDownloadsHistory();
  loadVideoResumeData();

  // Si no había pestañas guardadas, creamos un set inicial de demostración
  if (state.tabs.length === 0) {
    const now = Date.now();
    state.tabs = [
      {
        id: 'tab-' + (now - 300),
        groupId: 'grp-main',
        title: 'Brave Search — Búsqueda Privada',
        url: 'https://search.brave.com',
        favicon: 'https://brave.com/static-assets/images/brave-favicon.png',
        scrollY: 0,
        hibernated: false,
        blockedCount: 0,
        lastAccessed: now
      },
      {
        id: 'tab-' + (now - 200),
        groupId: 'grp-work',
        title: 'DuckDuckGo — Privacidad Simplificada',
        url: 'https://duckduckgo.com',
        favicon: 'https://duckduckgo.com/favicon.ico',
        scrollY: 0,
        hibernated: true, // En otro grupo: hibernada (0 MB RAM)
        blockedCount: 0,
        lastAccessed: now - 5000
      },
      {
        id: 'tab-' + (now - 100),
        groupId: 'grp-gaming',
        title: 'Wikipedia — Enciclopedia Libre',
        url: 'https://es.wikipedia.org',
        favicon: 'https://es.wikipedia.org/favicon.ico',
        scrollY: 0,
        hibernated: true, // En otro grupo: hibernada (0 MB RAM)
        blockedCount: 0,
        lastAccessed: now - 10000
      }
    ];
    state.activeGroupId = 'grp-main';
    state.activeTabId = state.tabs[0].id;
  }

  // Asegurar que exista al menos el perfil Principal (migración transparente de sesiones previas)
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) {
    state.activeProfileId = 'prof-default';
    state.profiles = [
      {
        id: 'prof-default',
        name: 'Principal',
        icon: '⚡',
        color: '#ff5500',
        isolatedCookies: false,
        activeGroupId: state.activeGroupId,
        activeTabId: state.activeTabId,
        groups: state.groups,
        bookmarks: state.bookmarks,
        bookmarkFolders: state.bookmarkFolders || [],
        groupNotes: state.groupNotes || {},
        tabs: state.tabs
      }
    ];
  }
}

let _saveSessionTimer = null;
function saveSessionToDisk(immediate = false) {
  if (state.incognitoMode) return;
  try {
    // Auto-hibernar pestañas inactivas por más de 10 minutos
    const now = Date.now();
    const idleLimitMs = (state.autoHibernateMinutes || 10) * 60 * 1000;
    for (const [liveId] of Array.from(liveViews.entries())) {
      if (liveId === state.activeTabId) continue;
      const t = state.tabs.find((x) => x.id === liveId);
      if (t && !t.audible && now - (t.lastAccessed || now) > idleLimitMs) {
        hibernateTabById(liveId).catch(() => {});
      }
    }
  } catch (e) {} // En modo Incógnito real no escribimos sesión en disco
  const writeNow = () => {
    try {
      // Sincronizar URL y título de cualquier vista activa antes de escribir a disco
      for (const [liveId, view] of liveViews.entries()) {
        const t = state.tabs.find((x) => x.id === liveId);
        if (t && view && view.webContents && !view.webContents.isDestroyed()) {
          const curU = view.webContents.getURL();
          if (curU && !curU.startsWith('about:blank') && !curU.startsWith('chrome-error://') && !curU.startsWith('data:')) {
            t.url = curU;
          }
          const curT = view.webContents.getTitle();
          if (curT) t.title = curT;
        }
      }

      syncActiveProfileSnapshot();
      const cleanTabs = (arr) => (Array.isArray(arr) ? arr : []).map((t) => ({
        id: t.id,
        groupId: t.groupId,
        subgroupId: t.subgroupId || '',
        title: t.title,
        url: t.url,
        favicon: t.favicon,
        previewDataUrl: state.enableTabPreviews ? (t.previewDataUrl || '') : '',
        scrollY: t.scrollY || 0,
        lastAccessed: t.lastAccessed
      }));

      const cleanPayload = {
        shieldsEnabled: state.shieldsEnabled,
        libreWolfMode: state.libreWolfMode,
        protectionProfile: state.protectionProfile,
        shieldRules: state.shieldRules,
        siteOverrides: state.siteOverrides,
        hideOtherGroupsInBar: state.hideOtherGroupsInBar,
        enableTabPreviews: state.enableTabPreviews,
        historyRetention: state.historyRetention,
        smartVideoResume: state.smartVideoResume !== false,
        downloadsDir: state.downloadsDir,
        lastUsedSaveDir: state.lastUsedSaveDir || '',
        askWhereToSaveDownloads: Boolean(state.askWhereToSaveDownloads),
        maxLoadedTabs: state.maxLoadedTabs,
        totalAdsBlocked: state.totalAdsBlocked,
        activeProfileId: state.activeProfileId,
        profileRailCollapsed: Boolean(state.profileRailCollapsed),
        activeGroupId: state.activeGroupId,
        activeTabId: state.activeTabId,
        tabDockPosition: state.tabDockPosition,
        tabBarMinimized: state.tabBarMinimized,
        tabBarHidden: Boolean(state.tabBarHidden),
        groups: state.groups,
        bookmarks: state.bookmarks,
        bookmarkFolders: state.bookmarkFolders || [],
        externalDownloaderEndpoint: state.externalDownloaderEndpoint || 'http://127.0.0.1:8765',
        groupNotes: state.groupNotes || {},
        tabs: cleanTabs(state.tabs),
        profiles: (state.profiles || []).map((p) => ({
          id: p.id,
          name: p.name,
          icon: p.icon,
          color: p.color,
          isolatedCookies: Boolean(p.isolatedCookies),
          activeGroupId: p.activeGroupId,
          activeTabId: p.activeTabId,
          groups: p.groups || [],
          bookmarks: p.bookmarks || [],
          bookmarkFolders: p.bookmarkFolders || [],
          groupNotes: p.groupNotes || {},
          tabs: cleanTabs(p.tabs)
        }))
      };
      const json = JSON.stringify(cleanPayload);
      const tmpFile = SESSION_FILE + '.tmp';
      const bakFile = SESSION_FILE + '.bak';
      if (immediate) {
        fs.writeFileSync(tmpFile, json, 'utf8');
        if (fs.existsSync(SESSION_FILE)) {
          try { fs.copyFileSync(SESSION_FILE, bakFile); } catch (e) {}
        }
        fs.renameSync(tmpFile, SESSION_FILE);
      } else {
        fs.promises.writeFile(tmpFile, json, 'utf8')
          .then(async () => {
            if (fs.existsSync(SESSION_FILE)) {
              try { await fs.promises.copyFile(SESSION_FILE, bakFile); } catch (e) {}
            }
            await fs.promises.rename(tmpFile, SESSION_FILE);
          })
          .catch(() => {});
      }
    } catch (e) {}
  };

  if (immediate) {
    if (_saveSessionTimer) { clearTimeout(_saveSessionTimer); _saveSessionTimer = null; }
    writeNow();
    return;
  }
  if (_saveSessionTimer) clearTimeout(_saveSessionTimer);
  _saveSessionTimer = setTimeout(() => {
    _saveSessionTimer = null;
    writeNow();
  }, 400);
}

function getRetentionMaxAgeMs(policy) {
  const DAY = 24 * 60 * 60 * 1000;
  switch (policy) {
    case 'session': return 0;
    case '1m': return 30 * DAY;
    case '1y': return 365 * DAY;
    case '5y': return 5 * 365 * DAY;
    case 'never': return Infinity;
    default: return 30 * DAY;
  }
}

function loadAndPruneHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
      if (Array.isArray(raw)) {
        browsingHistory = raw;
      }
    }
  } catch (e) {
    browsingHistory = [];
  }
  pruneHistoryNow();
}

function pruneHistoryNow() {
  const maxAge = getRetentionMaxAgeMs(state.historyRetention);
  if (maxAge === 0) {
    browsingHistory = [];
  } else if (maxAge !== Infinity) {
    const cutoff = Date.now() - maxAge;
    browsingHistory = browsingHistory.filter((item) => (item.timestamp || 0) >= cutoff);
  }
  if (browsingHistory.length > 1500) {
    browsingHistory = browsingHistory.slice(0, 1500);
  }
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(browsingHistory, null, 2), 'utf8');
  } catch (e) {}
}

function recordHistoryEntry(tab) {
  if (state.incognitoMode || state.libreWolfMode || state.historyRetention === 'session') return;
  if (!tab || !tab.url || tab.url.startsWith('about:')) return;
  // Evitar duplicar exactamente la misma URL consecutiva
  if (browsingHistory.length > 0 && browsingHistory[0].url === tab.url) {
    browsingHistory[0].title = tab.title || tab.url;
    browsingHistory[0].timestamp = Date.now();
    return;
  }
  browsingHistory.unshift({
    id: 'h-' + Date.now() + '-' + Math.floor(Math.random() * 999),
    title: tab.title || tab.url,
    url: tab.url,
    favicon: tab.favicon || '',
    timestamp: Date.now()
  });
  pruneHistoryNow();
}

function loadDownloadsHistory() {
  try {
    if (fs.existsSync(DOWNLOADS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DOWNLOADS_FILE, 'utf8'));
      if (Array.isArray(raw)) {
        downloadItems = raw.map((d) => {
          const fixedStatus = d.status === 'downloading' ? 'paused' : d.status;
          let cleanSpeed = d.speedText || '';
          if (fixedStatus === 'completed' && (!cleanSpeed || cleanSpeed.includes('Completado'))) {
            try {
              if (d.savePath && fs.existsSync(d.savePath)) {
                const sz = fs.statSync(d.savePath).size;
                cleanSpeed = sz >= 1048576 ? `${(sz / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(sz / 1024))} KB`;
              } else {
                cleanSpeed = 'Listo';
              }
            } catch (e) {
              cleanSpeed = 'Listo';
            }
          }
          return {
            ...d,
            status: fixedStatus,
            speedText: cleanSpeed
          };
        });
      }
    }
  } catch (e) {
    downloadItems = [];
  }
}

function saveDownloadsHistory() {
  try {
    const clean = downloadItems.slice(0, 200);
    fs.writeFileSync(DOWNLOADS_FILE, JSON.stringify(clean, null, 2), 'utf8');
  } catch (e) {}
}

function broadcastDownloads() {
  const payload = buildDownloadsPayload();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('nc:downloads-updated', payload);
  }
  if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
    recentDownloadsWindow.webContents.send('nc:downloads-updated', payload);
  }
}

// ============================================================================
// 2. ESCUDOS NC & ENDURECIMIENTO DE PRIVACIDAD
// ============================================================================

// Listas separadas de Anuncios y Rastreadores (con soporte para anuncios de YouTube y redes de ad-serving)
const AD_DOMAINS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'adnxs.com', 'criteo.com', 'taboola.com', 'outbrain.com',
  'amazon-adsystem.com', 'moatads.com', 'rubiconproject.com',
  'pubmatic.com', 'openx.net', 'smartadserver.com', 'adsrvr.org',
  'advertising.com', 'adform.net', 'teads.tv', 'popads.net', 'popcash.net',
  'propellerads.com', 'youtube.com/api/stats/ads', 'youtube.com/pagead/',
  'youtube.com/ptracking', 's.youtube.com/api/stats/qoe?adformat',
  // Redes específicas de Hitomi.la, es.3hentai.net, nhentai.net, manga y sitios adultos
  'exoclick.com', 'exosrv.com', 'magsrv.com', 'pemsrv.com', 'realsrv.com',
  'lasrv.com', 'aucdn.net', 'dynsrvtyu.com', 'tsyndicate.com', 'sacdnssedge.com',
  'ndmimg.com', 'onclasrv.com', 'onclickads.net', 'onclicka.com', 'onclckmn.com',
  'acscdn.com', 'aso1.net', 'hilltopads.net', 'hilltopads.com',
  'juicyads.com', 'trafficjunky.net', 'trafficjunky.com', 'trafficstars.com',
  'trafficfactory.biz', 'twinrdsyn.com', 'twinrdengine.com', 'adspyglass.com',
  'spklw.com', 'bmcdn6.com', 'spotscenered.info', 'agacelebir.com', 'cheerkiosk.com',
  'adtng.com', 'htlbid.com', 'xlirdr.com', 'xlviirdr.com', 'doppiocdn.com',
  'doppiocdn.org', 'doppiocdn.net', 'bcvcdn.com', 'strpst.com', 'mnaspm.com',
  'wmctjd.com', 'rmhfrtnd.com', 'nutaku.net', 'erogames.com', 'hooligapps.com',
  'jerkmate.com', 'faphouse.com', 'plugrush.com', 'clickadu.com', 'clickadu.net', 'clickaine.com',
  'adcash.com', 'adsterra.com', 'adsterratools.com', 'highperformanceformat.com',
  'effectivegatecpm.com', 'profitablecpmrate.com', 'topcreativeformat.com',
  'ero-advertising.com', 'galaksion.com', 'evadav.com', 'rollerads.com', 'mondiad.com',
  '/afu.php', '/ads.js', '/popunder', '/adprovider', '/adsbyexoclick', '/hitomi-ad'
];

const PURE_AD_GATEWAY_REGEX = /(\/afu\.php\b|clickadu\.|clickaine\.|exoclick\.|exosrv\.|magsrv\.|pemsrv\.|realsrv\.|lasrv\.|tsyndicate\.|popads\.|popcash\.|propellerads\.|adsterra\.|adsterratools\.|onclickads\.|onclasrv\.|onclicka\.|onclckmn\.|hilltopads\.|twinrdsyn\.|adspyglass\.|spklw\.|trafficstars\.|plugrush\.|highperformanceformat\.|effectivegatecpm\.|profitablecpmrate\.)/i;

// Cortafuegos contra tormentas de reintentos infinitos de anuncios (evita subir 30-40/seg y congelar IPC)
const _blockedBurstTracker = new Map(); // key -> { count, firstTs }
let _blockedBroadcastTimer = null;

function scheduleBlockedCounterBroadcast() {
  if (_blockedBroadcastTimer) return;
  _blockedBroadcastTimer = setTimeout(() => {
    _blockedBroadcastTimer = null;
    broadcastState();
  }, 1200);
}

const TRACKER_DOMAINS = [
  'scorecardresearch.com', 'facebook.net/en_US/fbevents.js', 'google-analytics.com',
  'hotjar.com', 'clarity.ms', 'quantserve.com', 'mc.yandex.ru',
  'tiktok.com/i18n/pixel', 'bat.bing.com', 'connect.facebook.net/signals',
  'analytics.twitter.com', 'stats.g.doubleclick.net', 'sentry.io/api/'
];

function recordBlockedItem(category, url, resourceType, webContentsId) {
  state.totalAdsBlocked++;
  if (category === 'Rastreador') state.totalTrackersBlocked++;
  const tab = getTabByWebContentsId(webContentsId);
  if (tab) tab.blockedCount = (tab.blockedCount || 0) + 1;

  let host = '';
  try {
    host = new URL(url).hostname;
  } catch (e) {
    host = url.slice(0, 50);
  }

  recentBlockedLog.unshift({
    id: Date.now() + '-' + Math.floor(Math.random() * 999),
    category,
    host,
    url: url.slice(0, 140),
    type: resourceType || 'other',
    time: new Date().toLocaleTimeString()
  });
  if (recentBlockedLog.length > 80) {
    recentBlockedLog.pop();
  }
  scheduleBlockedCounterBroadcast();
}

// Conjunto de sesiones donde ya instalamos el filtro nativo (para no duplicar handlers)
const configuredSessions = new WeakSet();

// Caché local en disco para el motor completo de +110,000 reglas (EasyList + EasyPrivacy + uBlock Origin + Annoyances)
const ADBLOCK_ENGINE_CACHE = path.join(USER_DATA_DIR, 'nc-full-adblock-engine.bin');

async function initFullAdblockEngine() {
  if (blocker) return blocker;
  try {
    if (fs.existsSync(ADBLOCK_ENGINE_CACHE)) {
      const rawBuf = fs.readFileSync(ADBLOCK_ENGINE_CACHE);
      blocker = ElectronBlocker.deserialize(new Uint8Array(rawBuf));
      console.log('[NC Shields] Motor completo EasyList + uBlock cargado desde caché local instantáneamente.');
      return blocker;
    }
  } catch (e) {}

  try {
    // Descargar y compilar las listas completas (EasyList, EasyPrivacy, uBlock Filters, Peter Lowe, Fanboy Annoyances)
    const nativeFetch = (url, opts) => (net && typeof net.fetch === 'function' ? net.fetch(url, opts) : fetch(url, opts));
    blocker = await ElectronBlocker.fromPrebuiltFull(nativeFetch);
    try {
      const serialized = blocker.serialize();
      fs.writeFileSync(ADBLOCK_ENGINE_CACHE, Buffer.from(serialized));
    } catch (e) {}
    console.log('[NC Shields] Motor completo EasyList + EasyPrivacy + uBlock descargado y activado.');
  } catch (err) {
    console.warn('[NC Shields] Usando motor local extendido:', err.message);
  }
  return blocker;
}

async function setupPrivacyShields(targetSession) {
  if (!targetSession || configuredSessions.has(targetSession)) return;
  configuredSessions.add(targetSession);

  // Cargar el motor de +110,000 reglas en segundo plano sin bloquear el arranque
  initFullAdblockEngine();

  // 1. Interceptor de red profesional: combina el motor completo de +110,000 reglas (EasyList/uBlock/EasyPrivacy)
  // con nuestros controles individuales por escudo y por sitio web, sin inyectar el preload defectuoso de @cliqz.
  targetSession.webRequest.onBeforeRequest((details, callback) => {
    const tab = getTabByWebContentsId(details.webContentsId);
    const eff = getEffectiveShieldConfig(tab ? tab.url : details.referrer || details.url);

    if (!eff.shieldsEnabled || eff.protectionProfile === 'none') {
      return callback({ cancel: false });
    }

    const urlLower = details.url.toLowerCase();
    if (urlLower.startsWith('http://127.0.0.1') || urlLower.startsWith('http://localhost')) {
      return callback({ cancel: false });
    }

    // Bloquear pasarelas puras de popunder/redirección forzada (como adv.clickadu.net/afu.php) INCLUSO en mainFrame
    if (details.resourceType === 'mainFrame') {
      if (eff.shieldRules.blockPopups !== false && PURE_AD_GATEWAY_REGEX.test(urlLower)) {
        recordBlockedItem('Pasarela Ad Bloqueada', details.url, 'mainFrame', details.webContentsId);
        // Si es una pestaña recién abierta por un enlace oculto sin historial previo, cerrarla sola
        if (tab) {
          const v = liveViews.get(tab.id);
          const canBack = v && v.webContents && !v.webContents.isDestroyed() && (
            v.webContents.navigationHistory ? v.webContents.navigationHistory.canGoBack() : v.webContents.canGoBack()
          );
          if (!canBack && state.tabs.length > 1) {
            setTimeout(() => {
              const idx = state.tabs.findIndex((t) => t.id === tab.id);
              if (idx !== -1) {
                hibernateTabById(tab.id).then(() => {
                  state.tabs.splice(idx, 1);
                  if (state.activeTabId === tab.id && state.tabs[0]) {
                    switchToTab(state.tabs[Math.max(0, idx - 1)].id);
                  } else {
                    broadcastState();
                  }
                });
              }
            }, 30);
          }
        }
        return callback({ cancel: true });
      }
      return callback({ cancel: false });
    }

    // Helper para responder con stub inerte si un script de anuncio entra en bucle infinito de reintentos (evita 30-40 req/s)
    const blockOrStubRunaway = (categoryLabel) => {
      const now = Date.now();
      let reqH = '';
      try { reqH = new URL(details.url).hostname; } catch (e) { reqH = urlLower.slice(0, 40); }
      const burstKey = `${details.webContentsId || 0}:${reqH}`;
      let entry = _blockedBurstTracker.get(burstKey);
      if (!entry || now - entry.firstTs > 4000) {
        entry = { count: 1, firstTs: now };
        _blockedBurstTracker.set(burstKey, entry);
        if (_blockedBurstTracker.size > 400) _blockedBurstTracker.clear();
      } else {
        entry.count++;
      }

      if (entry.count <= 3) {
        recordBlockedItem(categoryLabel, details.url, details.resourceType, details.webContentsId);
      }
      // En Electron 34 (Chromium 132), devolver redirectURL con 'data:' en onBeforeRequest
      // provoca un crash fatal nativo en URLLoader al reproducir YouTube (xhr/ping/fetch).
      // Cancelar directamente sin saturar recordBlockedItem rompe el bucle sin crashear.
      return callback({ cancel: true });
    };

    // En perfil Fortaleza Zero-Trust bloqueamos ping, cspReport y telemetría silenciosa
    if (eff.protectionProfile === 'fortress' && (details.resourceType === 'ping' || details.resourceType === 'cspReport')) {
      return blockOrStubRunaway('Fortaleza (Ping/Beacon)');
    }

    // A0) Modo Estricto Anti-Dominios-Rotativos en Hitomi.la, es.3hentai.net y nhentai:
    // bloquea al instante cualquier script/iframe/banner de dominios rotativos de anuncios dejando intactos sus CDNs de imágenes y Cloudflare
    if (eff.shieldRules.blockAds) {
      const pageH = extractSiteHost(tab ? tab.url : details.referrer || '');
      if (pageH && (/hitomi\.la|3hentai\.|nhentai\./i.test(pageH))) {
        const reqH = extractSiteHost(details.url);
        const isAllowedAsset =
          !reqH ||
          reqH === pageH ||
          reqH.endsWith('.' + pageH) ||
          /gold-usergeneratedcontent\.net|hitomi\.la|3hentai|nhentai|cloudflare|hcaptcha\.com|recaptcha|googleapis\.com|gstatic\.com|jsdelivr\.net|unpkg\.com|bootstrapcdn|fontawesome/i.test(reqH);
        const isFirstPartyAdScript = /\/(ads|ad|pop|popunder|hitomi-ad)\.js(\?|$)/i.test(urlLower);
        if (!isAllowedAsset || isFirstPartyAdScript) {
          return blockOrStubRunaway('Anuncio Rotativo');
        }
      }
    }

    // A) Evaluar primero contra las listas específicas de Anuncios y Rastreadores según los interruptores efectivos (Global o del Sitio)
    if (eff.shieldRules.blockAds && (PURE_AD_GATEWAY_REGEX.test(urlLower) || AD_DOMAINS.some((d) => urlLower.includes(d)))) {
      return blockOrStubRunaway('Anuncio');
    }
    if (eff.shieldRules.blockTrackers && TRACKER_DOMAINS.some((d) => urlLower.includes(d))) {
      return blockOrStubRunaway('Rastreador');
    }

    // B) Evaluar contra el Motor Completo de +110,000 reglas (EasyList + EasyPrivacy + uBlock Origin)
    if (blocker && (eff.shieldRules.blockAds || eff.shieldRules.blockTrackers)) {
      try {
        const req = fromElectronDetails(details);
        const { match, redirect } = blocker.match(req);
        if (redirect) {
          return blockOrStubRunaway('Scriptlet/Stub');
        }
        if (match) {
          const isTracker =
            urlLower.includes('analytics') ||
            urlLower.includes('telemetry') ||
            urlLower.includes('pixel') ||
            urlLower.includes('tracker') ||
            urlLower.includes('collect');
          if (isTracker && !eff.shieldRules.blockTrackers) {
            return callback({ cancel: false });
          }
          if (!isTracker && !eff.shieldRules.blockAds) {
            return callback({ cancel: false });
          }
          return blockOrStubRunaway(isTracker ? 'Rastreador' : 'Anuncio');
        }
      } catch (e) {}
    }

    callback({ cancel: false });
  });

  // 2. Cabeceras de Privacidad (GPC + DNT + Referer Trimming por sitio/global y modo Fortaleza Zero-Trust)
  targetSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    const tab = getTabByWebContentsId(details.webContentsId);
    const eff = getEffectiveShieldConfig(tab ? tab.url : details.referrer || details.url);

    if (eff.shieldsEnabled && eff.protectionProfile !== 'none') {
      headers['Sec-GPC'] = '1';
      headers['DNT'] = '1';
    }
    const isStrict = state.libreWolfMode || ['medium', 'high', 'extreme', 'fortress'].includes(eff.protectionProfile);
    if (eff.protectionProfile === 'fortress') {
      delete headers['X-Client-Data'];
    }
    if (isStrict && headers['Referer']) {
      try {
        const refOrigin = new URL(headers['Referer']).origin;
        const reqOrigin = new URL(details.url).origin;
        if (refOrigin !== reqOrigin) {
          if (eff.protectionProfile === 'fortress') {
            delete headers['Referer'];
          } else {
            headers['Referer'] = refOrigin + '/';
          }
        }
      } catch (e) {
        delete headers['Referer'];
      }
    }
    callback({ requestHeaders: headers });
  });

  // 2.5. SNIFFER UNIVERSAL DE MEDIOS (HLS .m3u8, DASH .mpd, MP4, WebM en cualquier web)
  // Captura en vivo los enlaces reales de reproducción de cualquier sitio (XHamster, XVideos, Luxury, Anime, Twitch, etc.)
  // sin requerir cuenta ni depender de extractores externos si la página ya está reproduciendo el video.
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    try {
      const wcId = details.webContentsId;
      if (wcId && details.url && details.url.startsWith('http')) {
        const uLower = details.url.toLowerCase();
        const resHeaders = details.responseHeaders || {};
        const ctKey = Object.keys(resHeaders).find((k) => k.toLowerCase() === 'content-type');
        const clKey = Object.keys(resHeaders).find((k) => k.toLowerCase() === 'content-length');
        const mime = ctKey && resHeaders[ctKey] ? String(resHeaders[ctKey][0] || '').toLowerCase() : '';
        const contentLen = clKey && resHeaders[clKey] ? parseInt(resHeaders[clKey][0], 10) || 0 : 0;

        // Ignorar segmentos sueltos diminutos (.ts, .m4s, range chunks de YouTube videoplayback)
        const isSegment =
          /\.(ts|m4s|vtt|srt)(\?|$)/i.test(uLower) ||
          uLower.includes('googlevideo.com/videoplayback') ||
          uLower.includes('/frag(') ||
          uLower.includes('segment-');

        if (!isSegment) {
          const isHls =
            uLower.includes('.m3u8') ||
            mime.includes('application/vnd.apple.mpegurl') ||
            mime.includes('application/x-mpegurl') ||
            mime.includes('audio/mpegurl');
          const isDash = uLower.includes('.mpd') || mime.includes('application/dash+xml');
          const isDirectVideo =
            /\.(mp4|webm|mkv|mov)(\?|$)/i.test(uLower) ||
            ((mime.startsWith('video/mp4') || mime.startsWith('video/webm')) && (contentLen === 0 || contentLen > 350000));

          if (isHls || isDash || isDirectVideo) {
            let list = tabDetectedStreams.get(wcId);
            if (!list) {
              list = [];
              tabDetectedStreams.set(wcId, list);
            }
            // Priorizar playlists maestras (master.m3u8 / index.m3u8) o videos grandes
            const isMaster = uLower.includes('master') || uLower.includes('playlist') || uLower.includes('multi');
            const streamType = isHls ? 'hls' : isDash ? 'dash' : 'direct';

            // Evitar duplicar exactamente la misma URL
            if (!list.some((s) => s.url === details.url)) {
              const entry = {
                url: details.url,
                type: streamType,
                mime,
                size: contentLen,
                isMaster,
                referer: details.referrer || '',
                timestamp: Date.now()
              };
              if (isMaster) {
                list.unshift(entry);
              } else {
                list.push(entry);
              }
              if (list.length > 15) list.pop();
            }
          }
        }
      }
    } catch (e) {}
    callback({ cancel: false });
  });

  // 3. Bloqueo de permisos según el perfil efectivo (permitiendo SIEMPRE pantalla completa de videos)
  targetSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'fullscreen' || permission === 'mediaKeySystem') {
      return callback(true);
    }
    const pageUrl = webContents && !webContents.isDestroyed() ? webContents.getURL() : '';
    const eff = getEffectiveShieldConfig(pageUrl);
    if (!eff.shieldsEnabled || eff.protectionProfile === 'none') return callback(true);
    const blockedAlways = ['notifications', 'geolocation', 'midi', 'midiSysex', 'pointerLock', 'idle-detection', 'sensors', 'hid', 'serial', 'usb'];
    if (state.libreWolfMode || ['high', 'extreme', 'fortress'].includes(eff.protectionProfile)) {
      return callback(false);
    }
    if (eff.shieldsEnabled && blockedAlways.includes(permission)) {
      return callback(false);
    }
    callback(true);
  });

  // 4. Interceptar cualquier descarga nativa de Chromium (imágenes, instaladores, ZIP, streams directos MP4)
  // con detección de archivos duplicados (Sobrescribir vs Descargar aún así con (1), (2)...) y guardado de enlace en metadatos
  targetSession.on('will-download', (event, item, webContents) => {
    try {
      const targetDir = getSafeConfiguredDownloadsDir();
      const origFileName = item.getFilename() || `archivo_${Date.now()}`;
      const sourceUrl = item.getURL() || '';
      const pageUrl = (webContents && !webContents.isDestroyed() ? webContents.getURL() : '') || sourceUrl;
      const originHost = extractSiteHost(pageUrl) || extractSiteHost(sourceUrl);

      const resolved = resolveDownloadTargetFile(targetDir, origFileName, { askUser: true, originHost });
      if (resolved.canceled) {
        item.cancel();
        return;
      }
      const fileName = resolved.fileName;
      const savePath = resolved.savePath;
      item.setSavePath(savePath);

      const dlId = 'dl-' + Date.now() + '-' + Math.floor(Math.random() * 1000);

      const record = {
        id: dlId,
        title: fileName,
        url: sourceUrl,
        pageUrl,
        format: path.extname(fileName).replace('.', '').toUpperCase() || 'ARCHIVO',
        savePath,
        targetDir: path.dirname(savePath),
        progress: 0,
        receivedBytes: 0,
        totalBytes: item.getTotalBytes() || 0,
        speedText: 'Descargando...',
        status: 'downloading', // 'downloading' | 'paused' | 'completed' | 'failed'
        error: '',
        engine: 'chromium',
        timestamp: Date.now()
      };

      downloadItems.unshift(record);
      activeDownloadHandles.set(dlId, { type: 'electron', item });
      saveDownloadsHistory();
      broadcastDownloads();
      openRecentDownloadsPopover(true);

      let lastByteTime = Date.now();
      let lastByteCount = 0;
      let smoothedSpeedBps = 0;

      item.on('updated', (_e, stateStr) => {
        const now = Date.now();
        record.receivedBytes = item.getReceivedBytes();
        record.totalBytes = item.getTotalBytes() || record.totalBytes;
        const dtSec = (now - lastByteTime) / 1000;
        if (dtSec >= 0.35) {
          const instBps = Math.max(0, (record.receivedBytes - lastByteCount) / dtSec);
          smoothedSpeedBps = smoothedSpeedBps > 0 ? (smoothedSpeedBps * 0.6 + instBps * 0.4) : instBps;
          lastByteTime = now;
          lastByteCount = record.receivedBytes;
        }
        if (record.totalBytes > 0) {
          record.progress = Math.min(99, Math.round((record.receivedBytes / record.totalBytes) * 100));
        }
        if (stateStr === 'interrupted') {
          record.status = 'paused';
          record.speedText = 'Interrumpida (Reanudable)';
        } else if (item.isPaused()) {
          record.status = 'paused';
          record.speedText = 'En pausa';
        } else {
          record.status = 'downloading';
          const mbRecv = (record.receivedBytes / 1048576).toFixed(1);
          const mbTot = record.totalBytes > 0 ? ` / ${(record.totalBytes / 1048576).toFixed(1)} MB` : ' MB';
          const spdStr = smoothedSpeedBps >= 1048576
            ? `${(smoothedSpeedBps / 1048576).toFixed(1)} MB/s · `
            : smoothedSpeedBps >= 1024
            ? `${Math.round(smoothedSpeedBps / 1024)} KB/s · `
            : '';
          record.speedText = `${spdStr}${mbRecv}${mbTot}`;
        }
        broadcastDownloads();
      });

      item.once('done', (_e, stateStr) => {
        activeDownloadHandles.delete(dlId);
        if (stateStr === 'completed') {
          record.status = 'completed';
          record.progress = 100;
          try {
            if (fs.existsSync(savePath)) {
              record.totalBytes = fs.statSync(savePath).size;
              record.receivedBytes = record.totalBytes;
            }
          } catch (e) {}
          const finalMb = record.totalBytes >= 1048576
            ? `${(record.totalBytes / 1048576).toFixed(1)} MB`
            : record.totalBytes > 0
            ? `${Math.max(1, Math.round(record.totalBytes / 1024))} KB`
            : 'Listo';
          record.speedText = finalMb;
          writeDownloadOriginMetadata(savePath, { sourceUrl, pageUrl, title: fileName });
          openRecentDownloadsPopover(true);
        } else {
          record.status = 'failed';
          record.error = `Descarga ${stateStr}`;
          record.speedText = 'Falló (Clic en Reintentar)';
        }
        saveDownloadsHistory();
        broadcastDownloads();
      });
    } catch (e) {}
  });
}

function getNextNumberedFilename(targetDir, desiredFilename) {
  const ext = path.extname(desiredFilename);
  const rawBase = path.basename(desiredFilename, ext).replace(/\s*\(\d+\)$/, '');
  let counter = 1;
  while (fs.existsSync(path.join(targetDir, `${rawBase} (${counter})${ext}`))) {
    counter++;
  }
  return `${rawBase} (${counter})${ext}`;
}

let _forceNextDownloadSaveAs = false;

function getSafeConfiguredDownloadsDir() {
  const systemDownloads = app.getPath('downloads');
  const configured = (state.downloadsDir || '').trim();
  if (configured && fs.existsSync(configured)) {
    return configured;
  }
  try { fs.mkdirSync(systemDownloads, { recursive: true }); } catch (e) {}
  return systemDownloads;
}

function getPreferredSaveAsDirectory(fallbackDir) {
  const lastDir = (state.lastUsedSaveDir || '').trim();
  if (lastDir && fs.existsSync(lastDir)) {
    return lastDir;
  }
  if (fallbackDir && fs.existsSync(fallbackDir)) {
    return fallbackDir;
  }
  return getSafeConfiguredDownloadsDir();
}

function buildSaveDialogFilters(extLower) {
  const map = {
    jpg: { name: 'JPEG Image', extensions: ['jpg', 'jpeg', 'jfif'] },
    jpeg: { name: 'JPEG Image', extensions: ['jpeg', 'jpg', 'jfif'] },
    jfif: { name: 'JPEG Image', extensions: ['jfif', 'jpg', 'jpeg'] },
    png: { name: 'PNG Image', extensions: ['png'] },
    webp: { name: 'WebP Image', extensions: ['webp'] },
    gif: { name: 'GIF Image', extensions: ['gif'] },
    mp4: { name: 'MP4 Video', extensions: ['mp4'] },
    webm: { name: 'WebM Video', extensions: ['webm'] },
    mp3: { name: 'MP3 Audio', extensions: ['mp3'] },
    m4a: { name: 'M4A Audio', extensions: ['m4a'] },
    exe: { name: 'Aplicación (.exe)', extensions: ['exe'] },
    msi: { name: 'Instalador Windows (.msi)', extensions: ['msi'] },
    apk: { name: 'Paquete Android (.apk)', extensions: ['apk'] },
    zip: { name: 'Archivo ZIP', extensions: ['zip'] },
    rar: { name: 'Archivo RAR', extensions: ['rar'] },
    pdf: { name: 'Documento PDF', extensions: ['pdf'] }
  };
  if (!extLower) return [{ name: 'Todos los archivos', extensions: ['*'] }];
  const specific = map[extLower] || { name: `${extLower.toUpperCase()} File`, extensions: [extLower] };
  return [specific, { name: 'Todos los archivos', extensions: ['*'] }];
}

function resolveDownloadTargetFile(targetDir, desiredFilename, { askUser = true, forceSaveAs = false, originHost = '' } = {}) {
  const safeAutoDir = (targetDir && fs.existsSync(targetDir)) ? targetDir : getSafeConfiguredDownloadsDir();
  const useSaveAsExplorer = Boolean(state.askWhereToSaveDownloads || forceSaveAs || _forceNextDownloadSaveAs);
  _forceNextDownloadSaveAs = false;

  // OPCIÓN 1: Explorador nativo ("<dominio> desea guardar") recordando siempre la última ruta válida
  if (useSaveAsExplorer && mainWindow && !mainWindow.isDestroyed()) {
    const startDir = getPreferredSaveAsDirectory(safeAutoDir);
    const ext = path.extname(desiredFilename).replace('.', '').toLowerCase();
    const dialogTitle = originHost ? `${originHost} desea guardar` : 'Guardar archivo — Browser NC';

    const chosenPath = dialog.showSaveDialogSync(mainWindow, {
      title: dialogTitle,
      defaultPath: path.join(startDir, desiredFilename),
      buttonLabel: 'Guardar',
      filters: buildSaveDialogFilters(ext)
    });

    if (!chosenPath) {
      return { canceled: true, fileName: desiredFilename, savePath: path.join(startDir, desiredFilename), overwritten: false };
    }

    const chosenDir = path.dirname(chosenPath);
    const chosenName = path.basename(chosenPath);
    // Recordar esta carpeta como la última ruta usada para próximas descargas
    if (chosenDir && fs.existsSync(chosenDir)) {
      state.lastUsedSaveDir = chosenDir;
      saveSessionToDisk();
    }

    if (!fs.existsSync(chosenPath)) {
      return { canceled: false, fileName: chosenName, savePath: chosenPath, overwritten: true };
    }

    // En el diálogo nativo de Windows/Linux, el Explorador ya le preguntó "¿Desea reemplazarlo?",
    // así que respetamos su confirmación sin mostrar una segunda alerta redundante
    try { fs.unlinkSync(chosenPath); } catch (e) {}
    return { canceled: false, fileName: chosenName, savePath: chosenPath, overwritten: true };
  }

  // OPCIÓN 2: Descarga directa a la carpeta configurada (si no existe en disco cae automático a Descargas)
  const directPath = path.join(safeAutoDir, desiredFilename);
  if (!fs.existsSync(directPath)) {
    return { canceled: false, fileName: desiredFilename, savePath: directPath, overwritten: false };
  }

  const numberedName = getNextNumberedFilename(safeAutoDir, desiredFilename);
  const numberedPath = path.join(safeAutoDir, numberedName);

  if (!askUser || !mainWindow || mainWindow.isDestroyed()) {
    return { canceled: false, fileName: numberedName, savePath: numberedPath, overwritten: false };
  }

  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'question',
    buttons: [
      `Descargar aún así como "${numberedName}"`,
      'Sobrescribir el archivo anterior',
      'Cancelar'
    ],
    defaultId: 0,
    cancelId: 2,
    title: 'Archivo existente — Browser NC',
    message: `El archivo "${desiredFilename}" ya existe en la carpeta de descargas.`,
    detail: `¿Quieres conservar ambos guardándolo como "${numberedName}" o sobrescribir el archivo anterior?`
  });

  if (choice === 2) {
    return { canceled: true, fileName: desiredFilename, savePath: directPath, overwritten: false };
  }
  if (choice === 1) {
    try { fs.unlinkSync(directPath); } catch (e) {}
    return { canceled: false, fileName: desiredFilename, savePath: directPath, overwritten: true };
  }
  return { canceled: false, fileName: numberedName, savePath: numberedPath, overwritten: false };
}

function writeDownloadOriginMetadata(filePath, { sourceUrl = '', pageUrl = '', title = '' } = {}) {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    if (process.platform === 'win32') {
      // 1. Escribir flujo NTFS oficial Zone.Identifier con ReferrerUrl y HostUrl
      const zoneContent = [
        '[ZoneTransfer]',
        'ZoneId=3',
        `ReferrerUrl=${pageUrl || sourceUrl}`,
        `HostUrl=${sourceUrl || pageUrl}`
      ].join('\r\n') + '\r\n';
      fs.writeFileSync(`${filePath}:Zone.Identifier`, zoneContent, 'utf8');

      // 2. Escribir flujo NTFS BrowserNC.Metadata con JSON completo
      const metaJson = JSON.stringify({
        title: title || path.basename(filePath),
        sourceUrl: sourceUrl || pageUrl,
        pageUrl: pageUrl || sourceUrl,
        downloadedAt: new Date().toISOString()
      }, null, 2);
      fs.writeFileSync(`${filePath}:BrowserNC.Metadata`, metaJson, 'utf8');
    } else if (process.platform === 'linux') {
      // En Linux: guardar estándar Freedesktop xattr (user.xdg.origin.url y user.xdg.referrer.url)
      try {
        spawn('setfattr', ['-n', 'user.xdg.origin.url', '-v', sourceUrl || pageUrl, filePath]);
        spawn('setfattr', ['-n', 'user.xdg.referrer.url', '-v', pageUrl || sourceUrl, filePath]);
      } catch (e) {}
    }
  } catch (e) {}
}

// Parámetros de rastreo que Browser NC elimina de las URLs automáticamente
const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'dclid', 'msclkid', 'mc_eid', 'yclid', '_hsenc', '_hsmi', 'igshid'
];

function cleanTrackingUrl(rawUrl) {
  if (!state.shieldRules.stripUrlParams || state.protectionProfile === 'none') return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    let changed = false;
    for (const param of TRACKING_PARAMS) {
      if (parsed.searchParams.has(param)) {
        parsed.searchParams.delete(param);
        changed = true;
      }
    }
    return changed ? parsed.toString() : rawUrl;
  } catch (e) {
    return rawUrl;
  }
}

// Dominios conocidos de Popups / Popunders / Redirecciones de Clic (AliExpress afiliados, casinos, ad-exchanges en jkanime/animeflv/pelis/adult)
const POPUP_AD_PATTERNS = [
  'aliexpress.com', 'best.aliexpress.com', 's.click.aliexpress.com', 'alitems.com',
  '1xbet', 'bet365', 'caliente.mx', 'codere', 'bwin', 'stake.com', 'mostbet',
  'exoclick.com', 'exosrv.com', 'magsrv.com', 'pemsrv.com', 'realsrv.com', 'lasrv.com',
  'syndication.exoclick.com', 'tsyndicate.com', 'sacdnssedge.com', 'popads.net',
  'popcash.net', 'propellerads.com', 'adsterra.com', 'adsterratools.com', 'hilltopads.net', 'hilltopads.com',
  'juicyads.com', 'trafficjunky.com', 'trafficjunky.net', 'trafficstars.com', 'plugrush.com',
  'clickadu.com', 'clickadu.net', 'clickaine.com', '/afu.php', 'onclicka.com', 'onclckmn.com', 'acscdn.com',
  'twinrdsyn.com', 'adspyglass.com', 'spklw.com', 'spotscenered.info', 'agacelebir.com',
  'xlirdr.com', 'xlviirdr.com', 'doppiocdn.com', 'strpst.com', 'mnaspm.com', 'nutaku.net',
  'highperformanceformat.com', 'effectivegatecpm.com', 'profitablecpmrate.com',
  'adcash.com', 'bidvertiser.com', 'revcontent.com', 'mgid.com',
  'outbrain.com', 'taboola.com', 'zedo.com', 'adtng.com',
  'histats.com', 'chaturbate.com', 'stripchat.com', 'jerkmate.com',
  'livejasmin.com', 'bongacams.com', 'camsoda.com', 'myfreecams.com',
  'onclickads.net', 'onclasrv.com', 'aftrk.com', 'voluum', 'bemob'
];

function extractSiteHost(rawUrl) {
  try {
    if (!rawUrl || !rawUrl.startsWith('http')) return '';
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch (e) {
    return '';
  }
}

function getRulesForProfilePreset(profileName) {
  switch (profileName) {
    case 'none':
      return { blockAds: false, blockTrackers: false, blockPopups: false, stripUrlParams: false, canvasFarbling: false, spoofViewport: false, blockWebRTC: false };
    case 'minimal':
      return { blockAds: true, blockTrackers: false, blockPopups: true, stripUrlParams: true, canvasFarbling: false, spoofViewport: false, blockWebRTC: false };
    case 'standard':
      return { blockAds: true, blockTrackers: true, blockPopups: true, stripUrlParams: true, canvasFarbling: true, spoofViewport: false, blockWebRTC: true };
    case 'medium':
      return { blockAds: true, blockTrackers: true, blockPopups: true, stripUrlParams: true, canvasFarbling: true, spoofViewport: false, blockWebRTC: true };
    case 'high':
      return { blockAds: true, blockTrackers: true, blockPopups: true, stripUrlParams: true, canvasFarbling: true, spoofViewport: true, blockWebRTC: true };
    case 'extreme':
    case 'fortress':
    default:
      return { blockAds: true, blockTrackers: true, blockPopups: true, stripUrlParams: true, canvasFarbling: true, spoofViewport: true, blockWebRTC: true };
  }
}

/**
 * Devuelve la configuración efectiva de escudos para una URL o dominio específico:
 * - Si el usuario guardó una configuración específica para ese sitio en `state.siteOverrides[host]`, se usa esa.
 * - De lo contrario, se usa la configuración general (`state.protectionProfile` y `state.shieldRules`).
 */
function getEffectiveShieldConfig(urlOrHost = '') {
  const host = urlOrHost.includes('://') ? extractSiteHost(urlOrHost) : String(urlOrHost || '').toLowerCase().replace(/^www\./, '');
  const override = host && state.siteOverrides && state.siteOverrides[host] ? state.siteOverrides[host] : null;
  if (override) {
    const prof = override.protectionProfile || state.protectionProfile || 'standard';
    const baseRules = getRulesForProfilePreset(prof);
    const mergedRules = {
      ...baseRules,
      ...(override.shieldRules || {})
    };
    return {
      isSiteSpecific: true,
      host,
      shieldsEnabled: prof !== 'none',
      protectionProfile: prof,
      shieldRules: mergedRules
    };
  }
  return {
    isSiteSpecific: false,
    host,
    shieldsEnabled: Boolean(state.shieldsEnabled && state.protectionProfile !== 'none'),
    protectionProfile: state.protectionProfile || 'standard',
    shieldRules: {
      blockPopups: true,
      ...state.shieldRules
    }
  };
}

function getTabByWebContentsId(wcId) {
  for (const [tabId, view] of liveViews.entries()) {
    if (view.webContents && view.webContents.id === wcId) {
      return state.tabs.find((t) => t.id === tabId);
    }
  }
  return null;
}

// ============================================================================
// 3. GESTOR DE PESTAÑAS AGRUPADAS E HIBERNACIÓN ZERO-RAM
// ============================================================================

function getActiveProfile() {
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) return null;
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function syncActiveProfileSnapshot() {
  const prof = getActiveProfile();
  if (!prof) return;
  prof.activeGroupId = state.activeGroupId;
  prof.activeTabId = state.activeTabId;
  prof.groups = state.groups;
  prof.bookmarks = state.bookmarks;
  prof.bookmarkFolders = state.bookmarkFolders || [];
  prof.groupNotes = state.groupNotes || {};
  prof.tabs = state.tabs;
}

function getSessionForProfile(profile) {
  // En Modo Incógnito real usamos una partición en memoria efímera aislada POR PERFIL
  if (state.incognitoMode) {
    const incId = profile ? profile.id : 'default';
    const ses = session.fromPartition('nc-incognito-' + incId, { cache: false });
    setupPrivacyShields(ses).catch(() => {});
    return ses;
  }
  // Si el perfil tiene Cookies Aisladas activadas, SIEMPRE usa su propia partición persistente independiente
  // (incluso si el perfil de protección está en High/Extreme, para que cada perfil sea 100% independiente)
  if (profile && profile.isolatedCookies) {
    const ses = session.fromPartition('persist:nc-profile-' + profile.id);
    setupPrivacyShields(ses).catch(() => {});
    return ses;
  }
  if (state.libreWolfMode) {
    return session.fromPartition('nc-librewolf-ephemeral', { cache: false });
  }
  return session.defaultSession;
}

function getActiveSession() {
  return getSessionForProfile(getActiveProfile());
}

/**
 * Cambia de Perfil NC hibernando el perfil anterior a 0 MB RAM y restaurando el destino
 */
async function switchProfile(targetProfileId) {
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) return false;
  const target = state.profiles.find((p) => p.id === targetProfileId);
  if (!target) return false;
  if (target.id === state.activeProfileId) return true;

  // 1. Sincronizar URL/título de vistas vivas del perfil actual y guardar su snapshot
  for (const [liveId, view] of liveViews.entries()) {
    const t = state.tabs.find((x) => x.id === liveId);
    if (t && view && view.webContents && !view.webContents.isDestroyed()) {
      const curU = view.webContents.getURL();
      if (curU && !curU.startsWith('about:blank') && !curU.startsWith('chrome-error://') && !curU.startsWith('data:')) {
        t.url = curU;
      }
      const curT = view.webContents.getTitle();
      if (curT) t.title = curT;
    }
  }
  syncActiveProfileSnapshot();

  // 2. Hibernación Cero-RAM total del perfil saliente
  state.splitTabId = null;
  const liveIds = Array.from(liveViews.keys());
  for (const id of liveIds) {
    try { await hibernateTabById(id); } catch (e) {}
  }

  // 3. Cargar el perfil destino en state
  state.activeProfileId = target.id;
  state.groups = Array.isArray(target.groups) && target.groups.length > 0
    ? target.groups
    : [{ id: 'grp-main', name: 'General', color: target.color || '#ff5500', icon: '⚡', subgroups: [] }];
  state.bookmarks = Array.isArray(target.bookmarks) ? target.bookmarks : [];
  state.bookmarkFolders = Array.isArray(target.bookmarkFolders) ? target.bookmarkFolders : [];
  state.groupNotes = target.groupNotes && typeof target.groupNotes === 'object' ? target.groupNotes : {};
  state.tabs = Array.isArray(target.tabs) ? target.tabs : [];
  state.activeGroupId = target.activeGroupId || state.groups[0].id;
  state.activeTabId = target.activeTabId || null;

  // Preparar la sesión (aislada o compartida) del perfil destino
  const ses = getSessionForProfile(target);
  await setupPrivacyShields(ses);

  // 4. Despertar la pestaña activa del perfil destino (o crear una si está vacío)
  if (state.tabs.length === 0) {
    await createNewTab({ groupId: state.activeGroupId, url: 'https://search.brave.com', switchTo: true });
  } else {
    const nextTab = state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0];
    state.activeTabId = nextTab.id;
    state.activeGroupId = nextTab.groupId || state.groups[0].id;
    await switchToTab(nextTab.id);
  }

  saveSessionToDisk();
  broadcastState();
  return true;
}

/**
 * Despierta o crea el WebContentsView de una pestaña específica y aplica el límite de RAM
 */
async function ensureTabAwake(tab) {
  if (liveViews.has(tab.id)) {
    tab.hibernated = false;
    tab.lastAccessed = Date.now();
    return liveViews.get(tab.id);
  }

  // Antes de instanciar una nueva vista, verificamos cuántas pestañas están vivas en RAM
  await enforceRamBudget(tab.id);

  const eff = getEffectiveShieldConfig(tab.url);
  const activeSes = getActiveSession();
  const additionalArgs = [`--nc-profile=${eff.protectionProfile || 'standard'}`];
  if (state.libreWolfMode) additionalArgs.push('--nc-librewolf-mode');
  if (!eff.shieldsEnabled || !eff.shieldRules.blockAds || eff.protectionProfile === 'none') {
    additionalArgs.push('--nc-adblock-off');
  }
  if (eff.shieldRules.blockPopups === false || !eff.shieldsEnabled) {
    additionalArgs.push('--nc-popups-allowed');
  }
  if (!eff.shieldRules.canvasFarbling) additionalArgs.push('--nc-farbling-off');
  if (eff.shieldRules.spoofViewport || eff.protectionProfile === 'extreme' || eff.protectionProfile === 'fortress') {
    additionalArgs.push('--nc-spoof-viewport');
  }

  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload-web.js'),
      session: activeSes,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
      disableBlinkFeatures: (state.libreWolfMode || eff.protectionProfile === 'extreme') ? 'WebGL2,WebGPU' : '',
      additionalArguments: additionalArgs
    }
  });

  // Protección WebRTC IP Leak en modo estricto
  try {
    view.webContents.setWebRTCIPHandlingPolicy(
      (state.libreWolfMode || eff.shieldRules.blockWebRTC) ? 'disable_non_proxied_udp' : 'default_public_interface_only'
    );
  } catch (e) {}

  // Interceptar popups (`window.open` / `target="_blank"`) y bloquear automáticamente Popunders/AliExpress/Casinos (como en jkanime/animeflv)
  view.webContents.setWindowOpenHandler((details) => {
    const popupUrl = details.url || '';
    if (!popupUrl || (!popupUrl.startsWith('http://') && !popupUrl.startsWith('https://'))) {
      return { action: 'deny' };
    }

    const currentPageUrl = view.webContents.getURL() || tab.url || '';
    const curEff = getEffectiveShieldConfig(currentPageUrl);
    const lowerPopup = popupUrl.toLowerCase();

    if (curEff.shieldsEnabled && curEff.shieldRules.blockPopups !== false) {
      // 1. Verificar contra lista de Popups/Afiliados invasivos (best.aliexpress.com, casinos, exoclick, etc.)
      const isKnownPopupAd = POPUP_AD_PATTERNS.some((p) => lowerPopup.includes(p)) || AD_DOMAINS.some((d) => lowerPopup.includes(d));
      if (isKnownPopupAd) {
        recordBlockedItem('Popup Bloqueado', popupUrl, 'popup', view.webContents.id);
        return { action: 'deny' };
      }

      // 2. Verificar contra el motor EasyList/uBlock Origin como popup/subdocument
      if (blocker) {
        try {
          const req = Request.fromRawDetails({
            url: popupUrl,
            sourceUrl: currentPageUrl,
            type: 'sub_frame'
          });
          const { match } = blocker.match(req);
          if (match) {
            recordBlockedItem('Popup Bloqueado', popupUrl, 'popup', view.webContents.id);
            return { action: 'deny' };
          }
        } catch (e) {}
      }

      // 3. En perfiles Medio, Alto, Extremo o en sitios de streaming con popunders al clic (jkanime, animeflv, etc.):
      // si el popup va a un dominio completamente distinto sin que sea login OAuth legítimo, lo bloqueamos
      const sourceHost = extractSiteHost(currentPageUrl);
      const targetHost = extractSiteHost(popupUrl);
      const isOAuthLegit = /accounts\.google\.com|github\.com\/login|discord\.com\/oauth2|facebook\.com\/v\d|appleid\.apple\.com|microsoftonline\.com/i.test(popupUrl);
      const isStreamingPopupSite = /hitomi\.la|3hentai|nhentai|imhentai|hentaifox|e-hentai|jkanime|animeflv|tioanime|monoschinos|hentaila|veranime|zonatmo|lectortmo|visortmo|cuevana|pelisplus|gnula|repelis|pornhub|xhamster|xvideos|xnxx|spankbang/i.test(sourceHost);

      if (!isOAuthLegit && sourceHost && targetHost && sourceHost !== targetHost && !targetHost.endsWith('.' + sourceHost)) {
        if (isStreamingPopupSite || ['medium', 'high', 'extreme', 'fortress'].includes(curEff.protectionProfile)) {
          recordBlockedItem('Popup Redirección', popupUrl, 'popup', view.webContents.id);
          return { action: 'deny' };
        }
      }
    }

    const isBgDisposition = details.disposition === 'background-tab';
    createNewTab({
      url: popupUrl,
      groupId: tab.groupId,
      subgroupId: tab.subgroupId || '',
      switchTo: !isBgDisposition,
      afterTabId: tab.id
    });
    return { action: 'deny' };
  });

  // Eventos de actualización de título, URL e ícono (y bloqueo de redirecciones secuestradas en la misma pestaña)
  view.webContents.on('will-navigate', (_e, url) => {
    const currentPageUrl = view.webContents.getURL() || tab.url || '';
    const curEff = getEffectiveShieldConfig(currentPageUrl);

    // En modo Fortaleza Zero-Trust: forzar HTTPS-Only automáticamente (salvo localhost / IPs locales)
    if (curEff.shieldsEnabled && curEff.protectionProfile === 'fortress' && url.startsWith('http://')) {
      const targetH = extractSiteHost(url);
      if (targetH && targetH !== 'localhost' && !/^(127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(targetH)) {
        _e.preventDefault();
        view.webContents.loadURL('https://' + url.slice('http://'.length)).catch(() => {});
        return;
      }
    }

    if (curEff.shieldsEnabled && (url.startsWith('http://') || url.startsWith('https://'))) {
      const lowerNav = url.toLowerCase();
      const sourceHost = extractSiteHost(currentPageUrl);
      const targetHost = extractSiteHost(url);
      // Si estabas en otro sitio (ej. jkanime) y un script intenta redirigir tu pestaña a best.aliexpress.com o un ad-server
      if (
        curEff.shieldRules.blockPopups !== false &&
        sourceHost &&
        targetHost &&
        sourceHost !== targetHost &&
        POPUP_AD_PATTERNS.some((p) => lowerNav.includes(p))
      ) {
        _e.preventDefault();
        recordBlockedItem('Redirección Bloqueada', url, 'mainFrame', view.webContents.id);
        return;
      }

      if (curEff.shieldRules.stripUrlParams) {
        const cleaned = cleanTrackingUrl(url);
        if (cleaned !== url) {
          _e.preventDefault();
          view.webContents.loadURL(cleaned).catch(() => {});
        }
      }
    }
  });

  view.webContents.on('page-title-updated', (_e, title) => {
    tab.title = title || tab.url;
    saveSessionToDisk();
    broadcastState();
  });

  view.webContents.on('page-favicon-updated', (_e, favicons) => {
    if (favicons && favicons.length > 0) {
      tab.favicon = favicons[0];
      saveSessionToDisk();
      broadcastState();
    }
  });

  const updateUrl = (_e, url, isMainFrame = true) => {
    if (isMainFrame === false) return;
    if (
      url &&
      !url.startsWith('data:') &&
      !url.startsWith('about:blank') &&
      !url.startsWith('chrome-error://') &&
      !url.startsWith('javascript:')
    ) {
      if (tab.url !== url) {
        // Al cambiar de video o de página, limpiamos los streams viejos detectados en esta pestaña
        // para que el sniffer siempre apunte al video nuevo que se está reproduciendo ahora mismo
        tabDetectedStreams.delete(view.webContents.id);
      }
      tab.url = url;
      saveSessionToDisk();
      broadcastState();
    }
  };

  view.webContents.on('did-navigate', updateUrl);
  view.webContents.on('did-navigate-in-page', updateUrl);

  view.webContents.on('media-started-playing', () => {
    tab.audible = true;
    broadcastState();
  });
  view.webContents.on('media-paused', () => {
    tab.audible = false;
    broadcastState();
  });

  // Pantalla Completa HTML5 Real al 100% (oculta por completo la barra superior y los iconos laterales de Browser NC)
  view.webContents.on('enter-html-full-screen', () => {
    state.isHtmlFullscreen = true;
    if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
      recentDownloadsWindow.hide();
    }
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFullScreen()) {
      mainWindow.__ncAutoEnteredFs = true;
      mainWindow.setFullScreen(true);
    }
    updateActiveViewLayout();
  });

  view.webContents.on('leave-html-full-screen', () => {
    state.isHtmlFullscreen = false;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.__ncAutoEnteredFs) {
      mainWindow.__ncAutoEnteredFs = false;
      mainWindow.setFullScreen(false);
    }
    updateActiveViewLayout();
  });

  view.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && mainWindow && !mainWindow.isDestroyed()) {
      event.preventDefault();
      const nextFs = !mainWindow.isFullScreen();
      if (!nextFs) state.isHtmlFullscreen = false;
      mainWindow.setFullScreen(nextFs);
      updateActiveViewLayout();
    }
  });
  view.webContents.on('found-in-page', (_e, result) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nc:find-result', {
        activeMatchOrdinal: result.activeMatchOrdinal || 0,
        matches: result.matches || 0
      });
    }
  });

  // Menú Contextual completo con Clic Derecho dentro de cualquier página web (soporta enlaces, imágenes y selecciones arrastradas)
  view.webContents.on('context-menu', async (_e, params) => {
    const menuTemplate = [];

    // Detectar si dentro del área seleccionada con el ratón hay algún enlace <a href> o imagen <img>
    let selInfo = { linkUrl: '', linkText: '', imgUrl: '' };
    try {
      selInfo = await Promise.race([
        view.webContents.executeJavaScript(`
          (() => {
            const sel = window.getSelection();
            let linkUrl = '', linkText = '', imgUrl = '';
            if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
              const range = sel.getRangeAt(0);
              const frag = range.cloneContents();
              const a = frag.querySelector('a[href]') || (range.commonAncestorContainer.closest ? range.commonAncestorContainer.closest('a[href]') : null) || (range.commonAncestorContainer.parentElement ? range.commonAncestorContainer.parentElement.closest('a[href]') : null);
              if (a && a.href) { linkUrl = a.href; linkText = (a.innerText || '').trim(); }
              const im = frag.querySelector('img') || (range.commonAncestorContainer.querySelector ? range.commonAncestorContainer.querySelector('img') : null);
              if (im) { imgUrl = im.getAttribute('data-src') || im.getAttribute('data-original') || im.currentSrc || im.src || ''; }
            }
            return { linkUrl, linkText, imgUrl };
          })();
        `),
        new Promise((r) => setTimeout(() => r({ linkUrl: '', linkText: '', imgUrl: '' }), 70))
      ]);
    } catch (e) {}

    const rawSelText = (params.selectionText || '').trim();
    const selLooksLikeUrl = /^https?:\/\/\S+$/i.test(rawSelText) ? rawSelText : '';
    const effectiveLinkUrl = params.linkURL || selInfo.linkUrl || selLooksLikeUrl;
    const effectiveLinkText = params.linkText || selInfo.linkText || rawSelText;
    const effectiveImgUrl = (params.mediaType === 'image' && params.srcURL) ? params.srcURL : selInfo.imgUrl;

    // 1. Opciones si dio clic derecho sobre un Enlace o seleccionó un Enlace
    if (effectiveLinkUrl) {
      menuTemplate.push(
        {
          label: '👁️ NC Glance — Vistazo Rápido Flotante (Alt+Clic)',
          click: () => openZenGlanceWindow(effectiveLinkUrl, tab.id)
        },
        {
          label: '➕ Abrir en otra pestaña (quedarse aquí)',
          click: () => createNewTab({
            url: effectiveLinkUrl,
            groupId: tab.groupId,
            subgroupId: tab.subgroupId || '',
            switchTo: false,
            afterTabId: tab.id
          })
        },
        {
          label: '⚡ Abrir en otra pestaña e ir a ella',
          click: () => createNewTab({
            url: effectiveLinkUrl,
            groupId: tab.groupId,
            subgroupId: tab.subgroupId || '',
            switchTo: true,
            afterTabId: tab.id
          })
        },
        {
          label: '🔗 Copiar dirección del enlace',
          click: () => clipboard.writeText(effectiveLinkUrl)
        },
        ...(effectiveLinkText
          ? [{
              label: '📝 Copiar texto del enlace',
              click: () => clipboard.writeText(effectiveLinkText)
            }]
          : []),
        {
          label: '⬇️ Descargar archivo del enlace',
          click: () => view.webContents.downloadURL(effectiveLinkUrl)
        },
        {
          label: '📂 Guardar enlace como... (elegir carpeta y nombre)',
          click: () => {
            _forceNextDownloadSaveAs = true;
            view.webContents.downloadURL(effectiveLinkUrl);
          }
        },
        { type: 'separator' }
      );
    }

    // 2. Opciones si dio clic derecho sobre una Imagen o seleccionó una Imagen
    if (effectiveImgUrl) {
      menuTemplate.push(
        {
          label: '🖼️ Descargar imagen (rápido)',
          click: () => view.webContents.downloadURL(effectiveImgUrl)
        },
        {
          label: '📂 Guardar imagen como... (elegir carpeta y nombre)',
          click: () => {
            _forceNextDownloadSaveAs = true;
            view.webContents.downloadURL(effectiveImgUrl);
          }
        },
        {
          label: '🔍 Abrir imagen en otra pestaña',
          click: () => createNewTab({
            url: effectiveImgUrl,
            groupId: tab.groupId,
            subgroupId: tab.subgroupId || '',
            switchTo: false,
            afterTabId: tab.id
          })
        },
        ...(params.mediaType === 'image'
          ? [{
              label: '📋 Copiar imagen al portapapeles',
              click: () => view.webContents.copyImageAt(params.x, params.y)
            }]
          : []),
        {
          label: '🔗 Copiar dirección de la imagen',
          click: () => clipboard.writeText(effectiveImgUrl)
        },
        { type: 'separator' }
      );
    }

    // 3. Opciones si dio clic derecho sobre un Video o Audio (o en sitios de video como YouTube)
    const currentUrl = view.webContents.getURL() || tab.url || '';
    const isVideoSite =
      params.mediaType === 'video' ||
      params.mediaType === 'audio' ||
      currentUrl.includes('youtube.com/watch') ||
      currentUrl.includes('youtube.com/shorts') ||
      currentUrl.includes('twitch.tv') ||
      currentUrl.includes('tiktok.com') ||
      currentUrl.includes('x.com') ||
      currentUrl.includes('twitter.com');

    if (isVideoSite) {
      menuTemplate.push(
        {
          label: '⬇️ Descargar este Video en MP4',
          click: () => startSmartVideoDownload({ pageUrl: currentUrl, videoSrc: params.srcURL || '', title: tab.title, format: 'mp4', sender: view.webContents })
        },
        {
          label: '🎵 Descargar solo Audio en MP3',
          click: () => startSmartVideoDownload({ pageUrl: currentUrl, videoSrc: params.srcURL || '', title: tab.title, format: 'mp3', sender: view.webContents })
        },
        { type: 'separator' }
      );
    }

    // 4. Opciones de texto seleccionado o edición
    if (params.selectionText) {
      menuTemplate.push(
        { label: '📋 Copiar texto seleccionado', role: 'copy' },
        {
          label: `🔍 Buscar "${params.selectionText.slice(0, 25)}" en otra pestaña`,
          click: () => createNewTab({
            url: params.selectionText,
            groupId: tab.groupId,
            subgroupId: tab.subgroupId || '',
            switchTo: true,
            afterTabId: tab.id
          })
        },
        { type: 'separator' }
      );
    }

    if (params.isEditable) {
      menuTemplate.push(
        { label: '✂️ Cortar', role: 'cut' },
        { label: '📋 Copiar', role: 'copy' },
        { label: '📥 Pegar', role: 'paste' },
        { label: 'Seleccionar todo', role: 'selectAll' },
        { type: 'separator' }
      );
    }

    // 5. Acciones generales de navegación, Modo Lectura, Capturas e Inspector
    menuTemplate.push(
      {
        label: '📖 Activar / Salir Modo Lectura (Libro)',
        click: () => view.webContents.send('nc:toggle-reader-mode')
      },
      {
        label: '📸 Capturar pantalla visible',
        click: () => captureBrowserScreenshot('visible')
      },
      {
        label: '📜 Capturar página completa (Full Page)',
        click: () => captureBrowserScreenshot('fullpage')
      },
      { type: 'separator' },
      {
        label: '← Atrás',
        enabled: view.webContents.canGoBack(),
        click: () => view.webContents.goBack()
      },
      {
        label: '↻ Recargar página',
        click: () => view.webContents.reload()
      },
      { type: 'separator' },
      {
        label: '🛠️ Inspeccionar elemento (DevTools)',
        click: () => view.webContents.inspectElement(params.x, params.y)
      }
    );

    const ctxMenu = Menu.buildFromTemplate(menuTemplate);
    ctxMenu.popup({ window: mainWindow });
  });

  // Inyectar reglas cosméticas específicas del dominio (EasyList + uBlock Origin + Fanboy Annoyances)
  // tan pronto como el DOM está listo (seguro, sin pantallas en blanco)
  view.webContents.on('dom-ready', async () => {
    const currentUrl = view.webContents.getURL();
    const curEff = getEffectiveShieldConfig(currentUrl || tab.url);
    if (!curEff.shieldsEnabled || !curEff.shieldRules.blockAds || curEff.protectionProfile === 'none') return;
    if (!blocker) return;
    try {
      if (!currentUrl || !currentUrl.startsWith('http')) return;
      const parsedUrl = new URL(currentUrl);
      const hostname = parsedUrl.hostname;
      const parts = hostname.split('.');
      const domain = parts.length >= 2 ? parts.slice(-2).join('.') : hostname;

      const { active, styles } = blocker.getCosmeticsFilters({
        url: currentUrl,
        hostname,
        domain,
        getBaseRules: true,
        getInjectionRules: true,
        getExtendedRules: false,
        getRulesFromHostname: true,
        getRulesFromDOM: false
      });

      if (active && styles && styles.length > 0) {
        await view.webContents.insertCSS(styles, { cssOrigin: 'user' });
      }
    } catch (e) {}
  });

  view.webContents.on('did-finish-load', async () => {
    // Registrar visita en el historial inteligente (respeta caducidad e incógnito)
    recordHistoryEntry(tab);

    // Si la pestaña venía de estar hibernada y tenía posición de scroll guardada, la restauramos suavemente
    if (tab.scrollY && tab.scrollY > 0) {
      try {
        await view.webContents.executeJavaScript(`window.scrollTo({ top: ${Number(tab.scrollY) || 0}, behavior: 'instant' });`);
      } catch (e) {}
    }

    // Si las capturas detalladas están activadas en Rendimiento, tomamos una miniatura ultraligera al terminar de cargar
    if (state.enableTabPreviews) {
      try {
        const img = await view.webContents.capturePage();
        const resized = img.resize({ width: 320 });
        tab.previewDataUrl = 'data:image/jpeg;base64,' + resized.toJPEG(58).toString('base64');
      } catch (e) {}
    }
    broadcastState();
  });

  liveViews.set(tab.id, view);
  tab.hibernated = false;
  tab.lastAccessed = Date.now();

  // Cargar el enlace exacto guardado
  view.webContents.loadURL(tab.url || 'https://search.brave.com').catch(() => {});

  return view;
}

/**
 * Hiberna una pestaña: guarda su URL exacta y su posición de scroll,
 * la desconecta de la ventana y destruye el proceso Chromium para liberar el 100% de su RAM.
 */
async function hibernateTabById(tabId) {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return;

  const view = liveViews.get(tabId);
  if (view) {
    try {
      if (view.webContents && !view.webContents.isDestroyed()) {
        const currentUrl = view.webContents.getURL();
        if (currentUrl && !currentUrl.startsWith('about:blank')) {
          tab.url = currentUrl;
        }
        const currentTitle = view.webContents.getTitle();
        if (currentTitle) {
          tab.title = currentTitle;
        }
        // Capturar miniatura solo si la vista ya terminó de cargar (evita colgar el compositor GPU en ráfagas)
        if (state.enableTabPreviews && !view.webContents.isLoading()) {
          try {
            const img = await Promise.race([
              view.webContents.capturePage(),
              new Promise((r) => setTimeout(() => r(null), 90))
            ]);
            if (img && !img.isEmpty()) {
              const resized = img.resize({ width: 320 });
              tab.previewDataUrl = 'data:image/jpeg;base64,' + resized.toJPEG(58).toString('base64');
            }
          } catch (e) {}
        }

        // Capturar el scroll exacto solo si ya terminó de cargar
        if (!view.webContents.isLoading()) {
          try {
            const scrollY = await Promise.race([
              view.webContents.executeJavaScript('window.scrollY || 0'),
              new Promise((resolve) => setTimeout(() => resolve(0), 80))
            ]);
            tab.scrollY = Number(scrollY) || 0;
          } catch (e) {}
        }
      }
    } catch (e) {}

    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.contentView.removeChildView(view);
      }
    } catch (e) {}

    try {
      if (view.webContents && !view.webContents.isDestroyed()) {
        view.webContents.close();
      }
    } catch (e) {}

    liveViews.delete(tabId);
  }

  tab.hibernated = true;
  saveSessionToDisk();
}

/**
 * Garantiza que nunca haya más de `state.maxLoadedTabs` pestañas en RAM,
 * y que las pestañas de otros grupos que no estén activas se hibernen prioritariamente.
 */
async function enforceRamBudget(protectedTabId) {
  // Primero hibernar cualquier pestaña viva que pertenezca a OTRO grupo distinto al activo
  for (const [tabId] of Array.from(liveViews.entries())) {
    if (tabId === protectedTabId || tabId === state.activeTabId) continue;
    const t = state.tabs.find((x) => x.id === tabId);
    if (t && t.groupId !== state.activeGroupId) {
      await hibernateTabById(tabId);
    }
  }

  // Si aún superamos maxLoadedTabs dentro del mismo grupo, hibernamos las menos usadas (LRU)
  let safety = 0;
  const maxIter = liveViews.size + 5;
  while (liveViews.size >= state.maxLoadedTabs && safety < maxIter) {
    safety += 1;
    let oldestTabId = null;
    let oldestTime = Infinity;

    for (const [tabId] of liveViews.entries()) {
      if (tabId === protectedTabId || tabId === state.activeTabId) continue;
      const t = state.tabs.find((x) => x.id === tabId);
      const accessed = t ? t.lastAccessed || 0 : 0;
      if (accessed < oldestTime) {
        oldestTime = accessed;
        oldestTabId = tabId;
      }
    }

    if (oldestTabId) {
      await hibernateTabById(oldestTabId);
    } else {
      break;
    }
  }
}

/**
 * Cambia a una pestaña (incluso si estaba en otro grupo, cambia automáticamente al grupo de esa pestaña y la despierta)
 */
let _switchQueue = Promise.resolve();
function switchToTab(tabId) {
  _switchQueue = _switchQueue
    .then(() => _switchToTabInternal(tabId))
    .catch(() => {});
  return _switchQueue;
}

async function _switchToTabInternal(tabId) {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return;

  const groupChanged = tab.groupId !== state.activeGroupId;
  state.activeGroupId = tab.groupId;
  state.activeTabId = tab.id;
  tab.lastAccessed = Date.now();

  // Si cambiamos de grupo, hibernamos automáticamente las pestañas del grupo anterior para no gastar RAM
  if (groupChanged) {
    for (const [liveId] of Array.from(liveViews.entries())) {
      const liveTab = state.tabs.find((t) => t.id === liveId);
      if (liveTab && liveTab.groupId !== state.activeGroupId && liveId !== tab.id) {
        await hibernateTabById(liveId);
      }
    }
  }

  await ensureTabAwake(tab);

  // Auto-hibernar pestañas excedentes (LRU) para evitar congelamientos al abrir muchas ventanas/pestañas
  const maxLive = Math.max(1, Number(state.maxLoadedTabs) || 3);
  if (liveViews.size > maxLive) {
    const candidates = Array.from(liveViews.keys())
      .filter((id) => id !== tab.id)
      .map((id) => state.tabs.find((t) => t.id === id))
      .filter(Boolean)
      .sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0));

    while (liveViews.size > maxLive && candidates.length > 0) {
      const oldest = candidates.shift();
      await hibernateTabById(oldest.id);
    }
  }

  updateActiveViewLayout();
  saveSessionToDisk();
  broadcastState();
}

/**
 * Ajusta las coordenadas del WebContentsView activo dentro de la ventana principal
 */
function updateActiveViewLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  // Quitar todas las vistas hijas primero
  for (const [, view] of liveViews.entries()) {
    try {
      mainWindow.contentView.removeChildView(view);
    } catch (e) {}
  }

  // Si el usuario abrió el Centro de Pestañas / Menú Desplegable (Overlay), ocultamos temporalmente la vista nativa
  // para que el menú o modal HTML se vea sin superposición
  if (state.overlayOpen) {
    return;
  }

  const activeView = liveViews.get(state.activeTabId);
  if (!activeView) return;

  const bounds = mainWindow.getContentBounds();

  // MODO PANTALLA COMPLETA REAL (YouTube / HTML5 Video o F11): cubrir el 100% absoluto del monitor (0, 0) sin barras ni iconos visibles
  if (state.isHtmlFullscreen || mainWindow.isFullScreen()) {
    mainWindow.contentView.addChildView(activeView);
    activeView.setBounds({
      x: 0,
      y: 0,
      width: Math.max(100, bounds.width),
      height: Math.max(100, bounds.height)
    });
    return;
  }

  const dock = state.tabDockPosition || 'top';
  const isZen = Boolean(state.zenCompactMode);
  const minimized = Boolean(state.tabBarMinimized || isZen);
  const hidden = Boolean(state.tabBarHidden || isZen);
  const rightToolPanelWidth = state.sidePanelWidth || 0;
  const railW = (isZen || state.profileRailCollapsed) ? 0 : PROFILE_RAIL_WIDTH;

  let x = railW;
  let y = NAVBAR_HEIGHT; // La barra de direcciones y navegación principal siempre está arriba (44px)
  let width = bounds.width - railW - rightToolPanelWidth;
  let height = bounds.height - NAVBAR_HEIGHT;

  if (isZen) {
    // Modo Enfoque Compacto: lienzo limpio con margen respirable de 8px
    const pad = 8;
    x = pad;
    y = NAVBAR_HEIGHT + 4;
    width = bounds.width - rightToolPanelWidth - pad * 2;
    height = bounds.height - y - pad;
  } else if (dock === 'top') {
    const tabH = (minimized || hidden) ? 0 : HORIZ_TABBAR_HEIGHT;
    y = NAVBAR_HEIGHT + tabH;
    height = bounds.height - y;
  } else if (dock === 'bottom') {
    const tabH = (minimized || hidden) ? 0 : HORIZ_TABBAR_HEIGHT;
    y = NAVBAR_HEIGHT;
    height = bounds.height - NAVBAR_HEIGHT - tabH;
  } else if (dock === 'left') {
    const sideW = hidden ? 0 : (minimized ? VERT_SIDEBAR_MINI_WIDTH : VERT_SIDEBAR_WIDTH);
    x = railW + sideW;
    width = bounds.width - railW - sideW - rightToolPanelWidth;
  } else if (dock === 'right') {
    const sideW = hidden ? 0 : (minimized ? VERT_SIDEBAR_MINI_WIDTH : VERT_SIDEBAR_WIDTH);
    x = railW;
    width = bounds.width - railW - Math.max(sideW, rightToolPanelWidth);
  }

  mainWindow.contentView.addChildView(activeView);
  const splitView = state.splitTabId && state.splitTabId !== state.activeTabId
    ? liveViews.get(state.splitTabId)
    : null;

  if (splitView) {
    const halfW = Math.max(180, Math.floor(width / 2));
    activeView.setBounds({
      x: Math.max(0, Math.round(x)),
      y: Math.max(0, Math.round(y)),
      width: halfW,
      height: Math.max(100, Math.round(height))
    });
    mainWindow.contentView.addChildView(splitView);
    splitView.setBounds({
      x: Math.max(0, Math.round(x + halfW)),
      y: Math.max(0, Math.round(y)),
      width: Math.max(180, Math.round(width - halfW)),
      height: Math.max(100, Math.round(height))
    });
  } else {
    activeView.setBounds({
      x: Math.max(0, Math.round(x)),
      y: Math.max(0, Math.round(y)),
      width: Math.max(180, Math.round(width)),
      height: Math.max(100, Math.round(height))
    });
  }
}

let _tabCreateQueue = Promise.resolve();
function createNewTab(opts = {}) {
  const run = _tabCreateQueue.then(async () => {
    const res = await _createNewTabInternal(opts);
    // Pequeño respiro para que Chromium procese UI/GPU antes de abrir la siguiente en espera
    await new Promise((r) => setTimeout(r, 90));
    return res;
  }).catch(() => null);
  _tabCreateQueue = run;
  return run;
}

const { pathToFileURL } = require('url');
const NEWTAB_URL = pathToFileURL(path.join(__dirname, 'ui', 'newtab.html')).href;

async function _createNewTabInternal({ url = NEWTAB_URL, groupId = null, subgroupId = '', switchTo = true, afterTabId = null } = {}) {
  const targetGroupId = groupId || state.activeGroupId || state.groups[0].id;
  const newTab = {
    id: 'tab-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    groupId: targetGroupId,
    subgroupId: subgroupId || '',
    title: 'Nueva Pestaña',
    url: resolveInputToUrl(url),
    favicon: '',
    scrollY: 0,
    hibernated: true,
    blockedCount: 0,
    lastAccessed: Date.now()
  };

  // Insertar siempre justo al lado de la pestaña origen / activa (ej. si estás en la 240 y abres 20 pestañas,
  // cada nueva entra en la 241 justo a tu lado y empuja las anteriores hacia la 260)
  const anchorId = afterTabId || (targetGroupId === state.activeGroupId ? state.activeTabId : null);
  const anchorIdx = anchorId ? state.tabs.findIndex((t) => t.id === anchorId) : -1;
  if (anchorIdx !== -1) {
    state.tabs.splice(anchorIdx + 1, 0, newTab);
  } else {
    state.tabs.push(newTab);
  }

  if (switchTo) {
    await switchToTab(newTab.id);
  } else {
    saveSessionToDisk();
    broadcastState();
  }
  return newTab;
}

function resolveInputToUrl(input) {
  let raw = (input || '').trim();
  if (!raw) return NEWTAB_URL;

  // Atajos directos de 1 palabra para los sitios más usados
  const QUICK_SITES = {
    youtube: 'https://www.youtube.com',
    yt: 'https://www.youtube.com',
    github: 'https://github.com',
    gh: 'https://github.com',
    google: 'https://www.google.com',
    gmail: 'https://mail.google.com',
    reddit: 'https://www.reddit.com',
    twitch: 'https://www.twitch.tv',
    twitter: 'https://x.com',
    x: 'https://x.com',
    discord: 'https://discord.com/app',
    chatgpt: 'https://chatgpt.com',
    wikipedia: 'https://es.wikipedia.org'
  };
  if (QUICK_SITES[raw.toLowerCase()]) {
    return QUICK_SITES[raw.toLowerCase()];
  }

  // Si el usuario tiene espacios, es claramente una búsqueda (a menos que sea una URL con protocolo explícito)
  if (!raw.includes(' ')) {
    // 1. Si ya empieza con http://, https:// o file://
    if (/^(https?|file):\/\//i.test(raw)) return raw;

    // 2. Si empieza con "//" (protocol-relative)
    if (raw.startsWith('//')) return 'https:' + raw;

    // 3. Si es localhost o dirección IPv4 con o sin puerto/ruta (ej. localhost:3000/api, 127.0.0.1:8080)
    if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*|\?.*|#.*)?$/i.test(raw)) {
      return 'http://' + raw;
    }

    // 4. Si parece cualquier dominio o subdominio con o sin www, puerto, ruta, query o hash
    // Ejemplos válidos: youtube.com, www.github.com/user/repo, sub.dominio.co.uk:8443/login?a=1#top
    if (/^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(:\d+)?(\/.*|\?.*|#.*)?$/i.test(raw)) {
      return 'https://' + raw;
    }
  }

  // 5. En cualquier otro caso, usamos el buscador privado activo (Brave Search o DuckDuckGo)
  const searchBase = state.libreWolfMode
    ? 'https://duckduckgo.com/?q='
    : 'https://search.brave.com/search?q=';
  return searchBase + encodeURIComponent(raw);
}

// ============================================================================
// 4. DIFUSIÓN DE ESTADO Y MÉTRICAS DE RAM REALES
// ============================================================================

let _broadcastTimer = null;
function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (_broadcastTimer) return;
  _broadcastTimer = setTimeout(() => {
    _broadcastTimer = null;
    _broadcastStateNow();
  }, 40);
}

function _broadcastStateNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const activeView = liveViews.get(state.activeTabId);
  let canGoBack = false;
  let canGoForward = false;
  if (activeView && activeView.webContents && !activeView.webContents.isDestroyed()) {
    canGoBack = activeView.webContents.navigationHistory
      ? activeView.webContents.navigationHistory.canGoBack()
      : activeView.webContents.canGoBack();
    canGoForward = activeView.webContents.navigationHistory
      ? activeView.webContents.navigationHistory.canGoForward()
      : activeView.webContents.canGoForward();
  }

  const hibernatedCount = state.tabs.filter((t) => t.hibernated || !liveViews.has(t.id)).length;
  const liveCount = liveViews.size;
  // Cada pestaña Chromium ahorrada equivale a ~110 MB de RAM liberados
  const estimatedRamSavedMB = hibernatedCount * 115;

  const activeTabObj = state.tabs.find((t) => t.id === state.activeTabId);
  const activeEffectiveShields = getEffectiveShieldConfig(activeTabObj ? activeTabObj.url : '');

  syncActiveProfileSnapshot();
  const profilesSummary = (state.profiles || []).map((p) => ({
    id: p.id,
    name: p.name,
    icon: p.icon,
    color: p.color,
    isolatedCookies: Boolean(p.isolatedCookies),
    tabCount: p.id === state.activeProfileId ? state.tabs.length : (Array.isArray(p.tabs) ? p.tabs.length : 0),
    groupCount: p.id === state.activeProfileId ? state.groups.length : (Array.isArray(p.groups) ? p.groups.length : 0)
  }));

  const payload = {
    ...state,
    profiles: profilesSummary,
    activeProfileId: state.activeProfileId,
    profileRailCollapsed: Boolean(state.profileRailCollapsed),
    activeEffectiveShields,
    tabs: state.tabs.map((t) => ({
      ...t,
      hibernated: !liveViews.has(t.id)
    })),
    canGoBack,
    canGoForward,
    liveCount,
    hibernatedCount,
    estimatedRamSavedMB
  };

  mainWindow.webContents.send('nc:state-updated', payload);
}

// ============================================================================
// 5. VENTANA PRINCIPAL E IPC HANDLERS
// ============================================================================

async function createMainWindow() {
  loadPersistedData();

  await setupPrivacyShields(session.defaultSession);
  const lwSession = session.fromPartition('nc-librewolf-ephemeral', { cache: false });
  await setupPrivacyShields(lwSession);
  await setupPrivacyShields(getActiveSession());

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0c10',
    title: 'Browser NC — Privacidad Extrema + Zero-RAM Groups',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'browser-nc-v2.ico' : 'browser-nc.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'ui', 'index.html'));

  mainWindow.on('resize', () => {
    updateActiveViewLayout();
  });
  mainWindow.on('enter-full-screen', () => {
    updateActiveViewLayout();
  });
  mainWindow.on('leave-full-screen', () => {
    state.isHtmlFullscreen = false;
    mainWindow.__ncAutoEnteredFs = false;
    updateActiveViewLayout();
  });

  mainWindow.webContents.on('did-finish-load', async () => {
    // Despertar únicamente la pestaña activa al iniciar; todas las demás quedan hibernadas (0 RAM)
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0];
    if (activeTab) {
      await switchToTab(activeTab.id);
    }
    broadcastState();
  });

  mainWindow.on('closed', async () => {
    // Si estamos en modo LibreWolf, purgamos cookies, caché y almacenamiento al cerrar la ventana
    if (state.libreWolfMode) {
      try {
        await lwSession.clearStorageData();
        await lwSession.clearCache();
      } catch (e) {}
    }
    mainWindow = null;
  });
}

// --- IPC Handlers ---

ipcMain.handle('nc:get-state', () => {
  const hibernatedCount = state.tabs.filter((t) => !liveViews.has(t.id)).length;
  const activeTabObj = state.tabs.find((t) => t.id === state.activeTabId);
  const activeEffectiveShields = getEffectiveShieldConfig(activeTabObj ? activeTabObj.url : '');
  return {
    ...state,
    activeEffectiveShields,
    tabs: state.tabs.map((t) => ({ ...t, hibernated: !liveViews.has(t.id) })),
    liveCount: liveViews.size,
    hibernatedCount,
    estimatedRamSavedMB: hibernatedCount * 115
  };
});

ipcMain.handle('nc:create-tab', async (_e, opts) => {
  return await createNewTab(opts || {});
});

ipcMain.handle('nc:switch-tab', async (_e, tabId) => {
  await switchToTab(tabId);
  return true;
});

ipcMain.handle('nc:close-tab', async (_e, tabId) => {
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return false;

  const closingTab = state.tabs[idx];
  await hibernateTabById(tabId);
  state.tabs.splice(idx, 1);

  // Si nos quedamos sin pestañas en todo el navegador, creamos una nueva
  if (state.tabs.length === 0) {
    await createNewTab({ groupId: state.activeGroupId, switchTo: true });
    return true;
  }

  // Si cerramos la pestaña activa, buscamos otra del mismo grupo o de cualquier grupo
  if (state.activeTabId === tabId) {
    const sameGroupTabs = state.tabs.filter((t) => t.groupId === closingTab.groupId);
    const nextTab = sameGroupTabs.length > 0 ? sameGroupTabs[sameGroupTabs.length - 1] : state.tabs[0];
    await switchToTab(nextTab.id);
  } else {
    saveSessionToDisk();
    broadcastState();
  }
  return true;
});

ipcMain.handle('nc:hibernate-tab', async (_e, tabId) => {
  if (tabId === state.activeTabId) {
    // Incluso si es la activa, podemos hibernarla si el usuario elige otra o dejarla lista
  }
  await hibernateTabById(tabId);
  updateActiveViewLayout();
  broadcastState();
  return true;
});

ipcMain.handle('nc:hibernate-other-tabs', async () => {
  for (const [tabId] of Array.from(liveViews.entries())) {
    if (tabId !== state.activeTabId) {
      await hibernateTabById(tabId);
    }
  }
  broadcastState();
  return true;
});

ipcMain.handle('nc:move-tab-group', async (_e, { tabId, groupId, subgroupId }) => {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return false;
  if (typeof groupId === 'string' && groupId) {
    if (tab.groupId !== groupId && typeof subgroupId === 'undefined') {
      tab.subgroupId = '';
    }
    tab.groupId = groupId;
  }
  if (typeof subgroupId === 'string') {
    tab.subgroupId = subgroupId;
  }
  // Si fue movida a un grupo que no es el activo, la hibernamos al instante para ahorrar RAM
  if (tab.groupId !== state.activeGroupId && tab.id !== state.activeTabId) {
    await hibernateTabById(tab.id);
  }
  saveSessionToDisk();
  broadcastState();
  return true;
});

ipcMain.handle('nc:create-group', async (_e, { name, color, icon, switchTo = false }) => {
  const id = 'grp-' + Date.now();
  const newGroup = {
    id,
    name: (name || 'Nuevo Grupo').trim(),
    color: color || '#00f5d4',
    icon: icon || '📁',
    subgroups: []
  };
  state.groups.push(newGroup);
  // Crear una pestaña inicial en este grupo (solo cambiamos a él si switchTo es true; desde el Hub se queda en el Hub)
  await createNewTab({ groupId: id, switchTo: Boolean(switchTo) });
  return newGroup;
});

ipcMain.handle('nc:update-group', (_e, { groupId, name, color, icon }) => {
  const grp = state.groups.find((g) => g.id === groupId);
  if (!grp) return { ok: false };
  if (typeof name === 'string' && name.trim()) grp.name = name.trim();
  if (typeof color === 'string' && color.trim()) grp.color = color.trim();
  if (typeof icon === 'string' && icon.trim()) grp.icon = icon.trim();

  // Sincronizar también el nombre del grupo en los favoritos asociados
  if (Array.isArray(state.bookmarks)) {
    state.bookmarks.forEach((b) => {
      if (b.groupId === groupId) {
        b.groupName = grp.name;
      }
    });
  }
  saveSessionToDisk();
  broadcastState();
  return { ok: true, group: grp };
});

ipcMain.handle('nc:hibernate-group', async (_e, { groupId, subgroupId }) => {
  const groupTabs = state.tabs.filter((t) => {
    if (t.groupId !== groupId) return false;
    if (subgroupId && subgroupId !== 'ALL' && subgroupId !== 'NONE' && t.subgroupId !== subgroupId) return false;
    return true;
  });
  let count = 0;
  for (const t of groupTabs) {
    if (liveViews.has(t.id)) {
      await hibernateTabById(t.id);
      count++;
    }
  }
  updateActiveViewLayout();
  saveSessionToDisk();
  broadcastState();
  return { ok: true, hibernatedCount: count };
});

ipcMain.handle('nc:bookmark-all-in-group', (_e, { groupId, subgroupId }) => {
  const grp = state.groups.find((g) => g.id === groupId);
  if (!grp) return { ok: false };
  if (!Array.isArray(state.bookmarks)) state.bookmarks = [];

  const subObj = Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === subgroupId) : null;
  const targetTabs = state.tabs.filter((t) => {
    if (t.groupId !== groupId) return false;
    if (subgroupId && subgroupId !== 'ALL' && subgroupId !== 'NONE' && t.subgroupId !== subgroupId) return false;
    return t.url && !t.url.startsWith('about:');
  });

  let addedCount = 0;
  for (const t of targetTabs) {
    const tSubObj = Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === t.subgroupId) : subObj;
    const existing = state.bookmarks.find((b) => b.url === t.url);
    if (existing) {
      existing.groupId = grp.id;
      existing.groupName = grp.name;
      existing.subgroupId = t.subgroupId || (subObj ? subObj.id : '');
      existing.subgroupName = tSubObj ? tSubObj.name : (existing.subgroupName || '');
    } else {
      state.bookmarks.unshift({
        id: 'bm-' + Date.now() + '-' + Math.floor(Math.random() * 99999),
        title: t.title || t.url,
        url: t.url,
        favicon: t.favicon || '',
        groupId: grp.id,
        groupName: grp.name,
        subgroupId: t.subgroupId || (subObj ? subObj.id : ''),
        subgroupName: tSubObj ? tSubObj.name : '',
        createdAt: Date.now()
      });
      addedCount++;
    }
  }
  saveSessionToDisk();
  broadcastState();
  return { ok: true, addedCount, totalGroupTabs: targetTabs.length };
});

const SUBGROUP_PALETTE = ['#f472b6', '#a78bfa', '#38bdf8', '#34d399', '#fb923c', '#facc15', '#60a5fa'];
function getDefaultSubgroupColor(name = '', index = 0) {
  const low = String(name || '').toLowerCase().trim();
  if (low.includes('lunes')) return '#38bdf8';
  if (low.includes('martes')) return '#fb923c';
  if (low.includes('miércoles') || low.includes('miercoles')) return '#34d399';
  if (low.includes('jueves')) return '#facc15';
  if (low.includes('viernes')) return '#60a5fa';
  if (low.includes('sábado') || low.includes('sabado')) return '#f472b6';
  if (low.includes('domingo')) return '#a78bfa';
  return SUBGROUP_PALETTE[index % SUBGROUP_PALETTE.length];
}

ipcMain.handle('nc:create-subgroup', (_e, { groupId, name, color }) => {
  const grp = state.groups.find((g) => g.id === (groupId || state.activeGroupId));
  if (!grp) return { ok: false };
  if (!Array.isArray(grp.subgroups)) grp.subgroups = [];
  const subName = (name || '').trim();
  if (!subName) return { ok: false };
  const sub = {
    id: 'sub-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    name: subName,
    color: color || getDefaultSubgroupColor(subName, grp.subgroups.length)
  };
  grp.subgroups.push(sub);
  saveSessionToDisk();
  broadcastState();
  return { ok: true, subgroup: sub };
});

ipcMain.handle('nc:create-weekdays-subgroups', (_e, groupId) => {
  const grp = state.groups.find((g) => g.id === (groupId || state.activeGroupId));
  if (!grp) return { ok: false };
  if (!Array.isArray(grp.subgroups)) grp.subgroups = [];
  const days = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sabado', 'domingo'];
  days.forEach((d, i) => {
    const exists = grp.subgroups.some((s) => s.name.toLowerCase() === d.toLowerCase());
    if (!exists) {
      grp.subgroups.push({
        id: 'sub-day-' + Date.now() + '-' + i,
        name: d,
        color: getDefaultSubgroupColor(d, i)
      });
    }
  });
  saveSessionToDisk();
  broadcastState();
  return { ok: true, subgroups: grp.subgroups };
});

ipcMain.handle('nc:delete-subgroup', (_e, { groupId, subgroupId }) => {
  const grp = state.groups.find((g) => g.id === groupId);
  if (!grp || !Array.isArray(grp.subgroups)) return { ok: false };
  grp.subgroups = grp.subgroups.filter((s) => s.id !== subgroupId);
  state.tabs.forEach((t) => {
    if (t.groupId === groupId && t.subgroupId === subgroupId) {
      t.subgroupId = '';
    }
  });
  saveSessionToDisk();
  broadcastState();
  return { ok: true };
});

// --- Favoritos / Bookmarks Multinivel (Árbol ilimitado de carpetas + Acciones Masivas + Puente Galerías) ---
function normalizeBmFolderPath(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\\/g, '/')
    .replace(/›/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

function getEffectiveBmFolderPath(bm) {
  if (bm && typeof bm.folderPath === 'string' && bm.folderPath.trim()) {
    return normalizeBmFolderPath(bm.folderPath);
  }
  if (bm && bm.groupId && bm.groupId !== 'grp-main' && bm.groupId !== 'default') {
    const grp = state.groups.find((g) => g.id === bm.groupId);
    const gName = bm.groupName || (grp ? grp.name : '');
    const subObj = grp && Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === bm.subgroupId) : null;
    const sName = bm.subgroupName || (subObj ? subObj.name : '');
    if (gName && gName !== 'General') {
      return normalizeBmFolderPath(sName ? `${gName}/${sName}` : gName);
    }
  }
  return '';
}

function ensureBookmarkFolderAncestors(fullPath, icon = '📁') {
  const clean = normalizeBmFolderPath(fullPath);
  if (!clean) return '';
  if (!Array.isArray(state.bookmarkFolders)) state.bookmarkFolders = [];
  const parts = clean.split('/');
  let acc = '';
  parts.forEach((seg, idx) => {
    const parentPath = acc;
    acc = acc ? `${acc}/${seg}` : seg;
    if (!state.bookmarkFolders.some((f) => f.path === acc)) {
      state.bookmarkFolders.push({
        path: acc,
        name: seg,
        parentPath,
        icon: idx === parts.length - 1 ? icon : '📁',
        createdAt: Date.now()
      });
    }
  });
  return clean;
}

ipcMain.handle('nc:create-bookmark-folder', (_e, { pathOrName = '', parentPath = '', icon = '📁' } = {}) => {
  const combined = parentPath ? `${parentPath}/${pathOrName}` : pathOrName;
  const created = ensureBookmarkFolderAncestors(combined, icon);
  if (!created) return { ok: false };
  saveSessionToDisk();
  broadcastState();
  return { ok: true, path: created, bookmarkFolders: state.bookmarkFolders };
});

ipcMain.handle('nc:delete-bookmark-folder', (_e, { folderPath = '', deleteItems = false } = {}) => {
  const clean = normalizeBmFolderPath(folderPath);
  if (!clean) return { ok: false };
  const parent = clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '';
  if (Array.isArray(state.bookmarkFolders)) {
    state.bookmarkFolders = state.bookmarkFolders.filter((f) => f.path !== clean && !f.path.startsWith(clean + '/'));
  }
  if (Array.isArray(state.bookmarks)) {
    if (deleteItems) {
      state.bookmarks = state.bookmarks.filter((b) => {
        const p = getEffectiveBmFolderPath(b);
        return p !== clean && !p.startsWith(clean + '/');
      });
    } else {
      state.bookmarks.forEach((b) => {
        const p = getEffectiveBmFolderPath(b);
        if (p === clean || p.startsWith(clean + '/')) {
          const suffix = p.slice(clean.length).replace(/^\/+/, '');
          b.folderPath = normalizeBmFolderPath(parent ? `${parent}/${suffix}` : suffix);
        }
      });
    }
  }
  saveSessionToDisk();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('nc:bulk-move-bookmarks', (_e, { ids = [], targetFolderPath = '' } = {}) => {
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, moved: 0 };
  const cleanTarget = ensureBookmarkFolderAncestors(targetFolderPath);
  const idSet = new Set(ids);
  let moved = 0;
  if (Array.isArray(state.bookmarks)) {
    state.bookmarks.forEach((b) => {
      if (idSet.has(b.id)) {
        b.folderPath = cleanTarget;
        moved++;
      }
    });
  }
  saveSessionToDisk();
  broadcastState();
  return { ok: true, moved };
});

ipcMain.handle('nc:bulk-delete-bookmarks', (_e, { ids = [] } = {}) => {
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, deleted: 0 };
  const idSet = new Set(ids);
  const before = Array.isArray(state.bookmarks) ? state.bookmarks.length : 0;
  state.bookmarks = (state.bookmarks || []).filter((b) => !idSet.has(b.id));
  saveSessionToDisk();
  broadcastState();
  return { ok: true, deleted: before - state.bookmarks.length };
});

ipcMain.handle('nc:toggle-bookmark', (_e, payload = {}) => {
  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  const rawUrl = (payload.url || (activeTab ? activeTab.url : '') || '').trim();
  if (!rawUrl || rawUrl.startsWith('about:')) return { ok: false };

  const title = (payload.title || (activeTab ? activeTab.title : '') || rawUrl).trim();
  const favicon = payload.favicon || (activeTab ? activeTab.favicon : '') || '';
  const groupId = payload.groupId || (activeTab ? activeTab.groupId : state.activeGroupId);
  const subgroupId = typeof payload.subgroupId === 'string' ? payload.subgroupId : (activeTab ? activeTab.subgroupId || '' : '');
  const hasExplicitFolder = typeof payload.folderPath === 'string';
  const folderPath = hasExplicitFolder ? ensureBookmarkFolderAncestors(payload.folderPath) : '';

  const grp = state.groups.find((g) => g.id === groupId);
  const subObj = grp && Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === subgroupId) : null;
  const groupName = payload.groupName || (grp ? grp.name : 'General');
  const subgroupName = payload.subgroupName || (subObj ? subObj.name : '');

  if (!Array.isArray(state.bookmarks)) state.bookmarks = [];
  const existingIdx = state.bookmarks.findIndex((b) => b.url === rawUrl);
  let added = false;
  if (existingIdx !== -1 && !payload.forceUpdate) {
    state.bookmarks.splice(existingIdx, 1);
    added = false;
  } else if (existingIdx !== -1 && payload.forceUpdate) {
    state.bookmarks[existingIdx] = {
      ...state.bookmarks[existingIdx],
      title,
      groupId,
      groupName,
      subgroupId,
      subgroupName,
      folderPath: hasExplicitFolder ? folderPath : (state.bookmarks[existingIdx].folderPath || '')
    };
    added = true;
  } else {
    state.bookmarks.unshift({
      id: 'bm-' + Date.now() + '-' + Math.floor(Math.random() * 9999),
      title,
      url: rawUrl,
      favicon,
      groupId,
      groupName,
      subgroupId,
      subgroupName,
      folderPath,
      createdAt: Date.now()
    });
    added = true;
  }
  saveSessionToDisk();
  broadcastState();
  return { ok: true, added, bookmarks: state.bookmarks };
});

ipcMain.handle('nc:update-bookmark', (_e, { id, groupId, groupName, subgroupId, subgroupName, folderPath, title, url }) => {
  if (!Array.isArray(state.bookmarks)) state.bookmarks = [];
  const bm = state.bookmarks.find((b) => b.id === id);
  if (!bm) return { ok: false };
  if (typeof title === 'string' && title.trim()) bm.title = title.trim();
  if (typeof url === 'string' && url.trim()) bm.url = url.trim();
  if (typeof folderPath === 'string') {
    bm.folderPath = ensureBookmarkFolderAncestors(folderPath);
  }
  if (typeof groupId === 'string') {
    bm.groupId = groupId;
    const grp = state.groups.find((g) => g.id === groupId);
    if (grp) bm.groupName = grp.name;
  }
  if (typeof groupName === 'string' && groupName.trim()) bm.groupName = groupName.trim();
  if (typeof subgroupId === 'string') {
    bm.subgroupId = subgroupId;
    const grp = state.groups.find((g) => g.id === bm.groupId);
    const sub = grp && Array.isArray(grp.subgroups) ? grp.subgroups.find((s) => s.id === subgroupId) : null;
    bm.subgroupName = sub ? sub.name : '';
  }
  if (typeof subgroupName === 'string') bm.subgroupName = subgroupName.trim();
  saveSessionToDisk();
  broadcastState();
  return { ok: true, bookmark: bm };
});

ipcMain.handle('nc:remove-bookmark', (_e, idOrUrl) => {
  if (!Array.isArray(state.bookmarks)) state.bookmarks = [];
  state.bookmarks = state.bookmarks.filter((b) => b.id !== idOrUrl && b.url !== idOrUrl);
  saveSessionToDisk();
  broadcastState();
  return { ok: true, bookmarks: state.bookmarks };
});

ipcMain.handle('nc:download-all-images', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  const view = liveViews.get(state.activeTabId);
  if (!tab || !view || !view.webContents || view.webContents.isDestroyed()) {
    return { ok: false, error: 'No hay pestaña activa.' };
  }
  const pageUrl = view.webContents.getURL() || tab.url;
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Elige dónde guardar todas las imágenes de esta pestaña',
    defaultPath: state.downloadsDir || app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };
  const folderName = (tab.title || 'Imagenes').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 50);
  const outDir = path.join(filePaths[0], folderName);
  fs.mkdirSync(outDir, { recursive: true });

  const imgs = await view.webContents.executeJavaScript(`
    (() => {
      const out = [];
      for (const im of document.querySelectorAll('img')) {
        const u = im.getAttribute('data-src') || im.getAttribute('data-original') || im.currentSrc || im.src;
        if (u && /^https?:\\/\\//i.test(u) && !out.includes(u)) out.push(u);
      }
      return out;
    })();
  `);

  let saved = 0;
  for (let i = 0; i < imgs.length; i++) {
    try {
      const resp = await view.webContents.session.fetch(imgs[i], { headers: { Referer: pageUrl } });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > 1500) {
          const ext = (imgs[i].match(/\.(jpg|jpeg|png|webp|gif)/i) || ['', 'jpg'])[1];
          fs.writeFileSync(path.join(outDir, `${String(i + 1).padStart(3, '0')}.${ext}`), buf);
          saved++;
        }
      }
    } catch (e) {}
  }
  shell.showItemInFolder(outDir);
  return { ok: true, saved, outDir };
});

ipcMain.handle('nc:download-manga', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  const view = liveViews.get(state.activeTabId);
  if (!tab || !view || !view.webContents || view.webContents.isDestroyed()) {
    return { ok: false, error: 'Abre primero la página principal del manga/manhwa.' };
  }

  const pageUrl = view.webContents.getURL() || tab.url;
  const mangaTitle = (tab.title || 'Manga').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);

  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: `Elige dónde guardar "${mangaTitle}"`,
    defaultPath: state.lastMangaDir || state.downloadsDir || app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };

  const baseDir = filePaths[0];
  state.lastMangaDir = baseDir;
  const mangaDir = path.join(baseDir, mangaTitle);
  fs.mkdirSync(mangaDir, { recursive: true });

  const dlId = 'manga-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  const dlEntry = {
    id: dlId,
    title: `📚 ${mangaTitle}`,
    format: 'MANGA',
    url: pageUrl,
    pageUrl,
    savePath: mangaDir,
    targetDir: baseDir,
    status: 'downloading',
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    speedText: 'Analizando capítulos...',
    timestamp: Date.now()
  };
  downloadItems.unshift(dlEntry);
  broadcastDownloads();

  // Ejecutar en segundo plano para permitir múltiples descargas simultáneas
  (async () => {
    try {
      const chapters = await view.webContents.executeJavaScript(`
        (() => {
          const links = Array.from(document.querySelectorAll('a[href]'));
          const seen = new Set();
          const out = [];
          const curHost = location.hostname;
          for (const a of links) {
            const h = a.href;
            if (!h || seen.has(h) || !h.startsWith('http')) continue;
            try { if (new URL(h).hostname !== curHost) continue; } catch(e) { continue; }
            const txt = (a.innerText || '').trim();
            const isCapUrl = /\\/leer\\/|\\/capitulo|\\/chapter|\\/cap-|\\/c\\d+|\\/\\d+(\\.\\d+)?\\/?$/i.test(h);
            const isCapText = /cap[ií]tulo|chapter|ep\\.?\\s*\\d+|\\bcap\\s*\\d+/i.test(txt);
            if ((isCapUrl || isCapText) && h !== location.href) {
              seen.add(h);
              out.push({ url: h, title: txt || ('Cap_' + (out.length + 1)) });
            }
          }
          return out.reverse();
        })();
      `);

      if (!Array.isArray(chapters) || chapters.length === 0) {
        dlEntry.status = 'failed';
        dlEntry.speedText = 'No se detectaron capítulos en esta página';
        broadcastDownloads();
        return;
      }

      const workerWin = new BrowserWindow({
        show: false,
        webPreferences: {
          partition: state.libreWolfMode ? 'nc-librewolf-ephemeral' : undefined,
          nodeIntegration: false,
          contextIsolation: true
        }
      });

      for (let i = 0; i < chapters.length; i++) {
        if (dlEntry.status === 'cancelled') break;
        const cap = chapters[i];
        const safeCap = cap.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40) || `Cap_${String(i + 1).padStart(3, '0')}`;
        const capDir = path.join(mangaDir, `${String(i + 1).padStart(3, '0')}_${safeCap}`);
        fs.mkdirSync(capDir, { recursive: true });

        dlEntry.speedText = `Cap ${i + 1}/${chapters.length}: ${safeCap}`;
        dlEntry.progress = Math.round(((i) / chapters.length) * 100);
        broadcastDownloads();

        try {
          let imgs = [];
          // 1. Estrategia rápida vía session.fetch (usa las cookies reales sin abrir otra ventana)
          try {
            const pageResp = await view.webContents.session.fetch(cap.url, { headers: { Referer: pageUrl } });
            if (pageResp.ok) {
              const html = await pageResp.text();
              const imgMatches = html.match(/https?:\/\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?/gi) || [];
              imgs = Array.from(new Set(imgMatches)).filter((u) => !/logo|avatar|banner|ads|icon|favicon/i.test(u));
            }
          } catch (e) {}

          // 2. Fallback con workerWin si fetch no obtuvo imágenes
          if (imgs.length === 0) {
            await workerWin.loadURL(cap.url);
            for (let attempt = 0; attempt < 8; attempt++) {
              await new Promise((r) => setTimeout(r, 700));
              imgs = await workerWin.webContents.executeJavaScript(`
                (() => {
                  const sels = ['#lcPages img', 'main.lc-pages img', "a[id^='page'] > img", '.chapter-images img', 'img.w-full', 'img[data-src]', 'img'];
                  const out = [];
                  for (const s of sels) {
                    const els = Array.from(document.querySelectorAll(s));
                    for (const im of els) {
                      const u = im.getAttribute('data-src') || im.getAttribute('data-original') || im.getAttribute('data-lazy') || im.getAttribute('data-lazy-src') || im.src;
                      if (u && /^https?:\\/\\//i.test(u) && !/logo|avatar|banner|ads|icon/i.test(u) && !out.includes(u)) {
                        out.push(u.trim());
                      }
                    }
                    if (out.length > 0 && s !== 'img') break;
                  }
                  return out;
                })();
              `);
              if (Array.isArray(imgs) && imgs.length > 0) break;
            }
          }

          for (let j = 0; j < imgs.length; j++) {
            try {
              const resp = await view.webContents.session.fetch(imgs[j], { headers: { Referer: cap.url } });
              if (resp.ok) {
                const buf = Buffer.from(await resp.arrayBuffer());
                const ext = (imgs[j].match(/\.(jpg|jpeg|png|webp)/i) || ['', 'jpg'])[1];
                fs.writeFileSync(path.join(capDir, `${String(j + 1).padStart(3, '0')}.${ext}`), buf);
              }
            } catch (e) {}
          }
        } catch (e) {}
      }

      if (!workerWin.isDestroyed()) workerWin.close();
      dlEntry.status = 'completed';
      dlEntry.progress = 100;
      dlEntry.speedText = `Completado (${chapters.length} caps)`;
      broadcastDownloads();
    } catch (err) {
      dlEntry.status = 'failed';
      dlEntry.speedText = err.message;
      broadcastDownloads();
    }
  })();

  return { ok: true, id: dlId };
});

ipcMain.handle('nc:get-tabs-ram', () => {
  const metrics = app.getAppMetrics();
  const totalMb = Math.round(metrics.reduce((acc, m) => acc + ((m.memory && m.memory.workingSetSize) || 0), 0) / 1024);
  const liveList = [];
  for (const [tabId, view] of liveViews.entries()) {
    const t = state.tabs.find((x) => x.id === tabId);
    let pid = 0;
    try { pid = view.webContents.getOSProcessId(); } catch (e) {}
    const m = metrics.find((x) => x.pid === pid);
    const mb = m && m.memory ? Math.round((m.memory.workingSetSize || 0) / 1024) : 0;
    liveList.push({ id: tabId, title: (t && t.title) || 'Pestaña', mb });
  }
  return { totalMb, liveList };
});

ipcMain.handle('nc:save-group-note', (_e, { groupId, text }) => {
  if (!state.groupNotes) state.groupNotes = {};
  state.groupNotes[groupId || state.activeGroupId] = String(text || '');
  saveSessionToDisk();
  return true;
});

ipcMain.handle('nc:translate-active-page', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab || !tab.url || !tab.url.startsWith('http')) return false;
  const trUrl = 'https://translate.google.com/translate?sl=auto&tl=es&u=' + encodeURIComponent(tab.url);
  await createNewTab({ url: trUrl, groupId: tab.groupId, switchTo: true });
  return true;
});

ipcMain.handle('nc:toggle-split-view', async () => {
  if (state.splitTabId) {
    state.splitTabId = null;
    updateActiveViewLayout();
    broadcastState();
    return { ok: true, active: false };
  }
  let candidate = state.tabs.find((t) => t.groupId === state.activeGroupId && t.id !== state.activeTabId);
  if (!candidate) {
    candidate = await createNewTab({ url: NEWTAB_URL, groupId: state.activeGroupId, switchTo: false });
  }
  await ensureTabAwake(candidate);
  state.splitTabId = candidate.id;
  updateActiveViewLayout();
  broadcastState();
  return { ok: true, active: true };
});

ipcMain.handle('nc:set-doh-provider', async (_e, provider = 'cloudflare') => {
  try {
    const servers = {
      off: [],
      cloudflare: ['https://cloudflare-dns.com/dns-query'],
      quad9: ['https://dns.quad9.net/dns-query'],
      adguard: ['https://dns.adguard-dns.com/dns-query']
    };
    const list = servers[provider] || [];
    if (list.length > 0) {
      app.configureHostResolver({ enableBuiltInResolver: true, secureDnsMode: 'automatic', secureDnsServers: list });
    } else {
      app.configureHostResolver({ secureDnsMode: 'off' });
    }
    state.dohProvider = provider;
    saveSessionToDisk();
    return { ok: true, provider };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:clear-cache-now', async () => {
  try {
    await session.defaultSession.clearCache();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:toggle-force-dark', async () => {
  const view = liveViews.get(state.activeTabId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) return { ok: false };
  try {
    const active = await view.webContents.executeJavaScript(`
      (() => {
        const id = 'nc-force-dark-style';
        const ex = document.getElementById(id);
        if (ex) { ex.remove(); return false; }
        const st = document.createElement('style');
        st.id = id;
        st.textContent = 'html { filter: invert(0.92) hue-rotate(180deg) !important; background: #111 !important; } img, video, picture, canvas, iframe { filter: invert(1) hue-rotate(180deg) !important; }';
        (document.head || document.documentElement).appendChild(st);
        return true;
      })();
    `);
    return { ok: true, active };
  } catch (e) {
    return { ok: false };
  }
});

ipcMain.handle('nc:toggle-cinema-mode', async () => {
  const view = liveViews.get(state.activeTabId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) return { ok: false };
  try {
    const active = await view.webContents.executeJavaScript(`
      (() => {
        const id = 'nc-cinema-overlay';
        const ex = document.getElementById(id);
        if (ex) { ex.remove(); return false; }
        const div = document.createElement('div');
        div.id = id;
        div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.86);z-index:2147483640;pointer-events:none;';
        document.body.appendChild(div);
        document.querySelectorAll('video').forEach(v => { v.style.position='relative'; v.style.zIndex='2147483645'; });
        return true;
      })();
    `);
    return { ok: true, active };
  } catch (e) {
    return { ok: false };
  }
});

ipcMain.handle('nc:toggle-pip', async () => {
  const view = liveViews.get(state.activeTabId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    return { ok: false, error: 'No hay pestaña activa' };
  }
  try {
    const res = await view.webContents.executeJavaScript(`
      (async () => {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          return { ok: true, active: false };
        }
        const videos = Array.from(document.querySelectorAll('video'));
        const target = videos.find(v => !v.paused && v.readyState >= 2) || videos.find(v => v.readyState >= 2) || videos[0];
        if (!target) return { ok: false, error: 'No se encontró ningún video en esta página' };
        target.disablePictureInPicture = false;
        await target.requestPictureInPicture();
        return { ok: true, active: true };
      })();
    `);
    return res;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:toggle-tab-mute', async (_e, tabId) => {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return false;
  tab.muted = !tab.muted;
  const view = liveViews.get(tabId);
  if (view && view.webContents && !view.webContents.isDestroyed()) {
    view.webContents.setAudioMuted(tab.muted);
  }
  broadcastState();
  return tab.muted;
});

ipcMain.handle('nc:find-in-page', (_e, { text, forward = true, findNext = false } = {}) => {
  const view = liveViews.get(state.activeTabId);
  if (!view || !view.webContents || view.webContents.isDestroyed() || !text) return false;
  view.webContents.findInPage(text, { forward, findNext });
  return true;
});

ipcMain.handle('nc:stop-find-in-page', () => {
  const view = liveViews.get(state.activeTabId);
  if (view && view.webContents && !view.webContents.isDestroyed()) {
    view.webContents.stopFindInPage('clearSelection');
  }
  return true;
});

function parseBookmarksMassiveContent(rawText, targetBaseFolder = '') {
  const cleanBase = normalizeBmFolderPath(targetBaseFolder);
  const combine = (rel) => {
    const cleanRel = normalizeBmFolderPath(rel);
    if (!cleanBase) return cleanRel;
    if (!cleanRel) return cleanBase;
    return `${cleanBase}/${cleanRel}`;
  };

  const trimmed = String(rawText || '').trim();
  const parsed = [];
  const folders = new Set();
  if (cleanBase) folders.add(cleanBase);

  const ignoredRoots = new Set([
    'bookmarks bar', 'barra de marcadores', 'marcadores', 'favoritos browser nc',
    'favoritos de browser nc', 'bookmarks menu', 'menú de marcadores', 'other bookmarks', 'otros marcadores', 'bookmarks'
  ]);

  const decodeEnt = (s) =>
    String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const obj = JSON.parse(trimmed);
    if (!Array.isArray(obj) && Array.isArray(obj.folders)) {
      obj.folders.forEach((f) => {
        const fp = combine(f.path || '');
        if (fp) folders.add(fp);
      });
    }
    const arr = Array.isArray(obj) ? obj : (obj.bookmarks || []);
    for (const o of arr) {
      const u = String(o.url || '').trim();
      if (/^https?:\/\//i.test(u)) {
        const fp = combine(o.folderPath || (o.groupName && o.groupName !== 'General' ? (o.subgroupName ? `${o.groupName}/${o.subgroupName}` : o.groupName) : ''));
        if (fp) folders.add(fp);
        parsed.push({ title: String(o.title || u).trim() || u, url: u, folderPath: fp });
      }
    }
  } else if (/<(?:DL|A)\b/i.test(trimmed)) {
    // Parseador ultrarrápido por pila para HTML Netscape con anidación ilimitada (soporta archivos de +30 MB)
    const stack = [];
    let pendingFolder = null;
    const lines = trimmed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/<H3\b/i.test(line)) {
        const hm = line.match(/<H3[^>]*>([\s\S]*?)<\/H3>/i);
        if (hm) {
          const rawName = decodeEnt(hm[1].replace(/<[^>]+>/g, ''));
          pendingFolder = stack.length === 0 && ignoredRoots.has(rawName.toLowerCase()) ? '' : rawName;
        }
      }
      if (/<DL\b/i.test(line)) {
        stack.push(pendingFolder !== null ? pendingFolder : '');
        pendingFolder = null;
        const curP = combine(stack.filter(Boolean).join('/'));
        if (curP) folders.add(curP);
      }
      if (/<A\s/i.test(line)) {
        const am = line.match(/<A\s+([^>]+)>([\s\S]*?)<\/A>/i);
        if (am) {
          const attrs = am[1];
          const hrefM = attrs.match(/HREF\s*=\s*["'](https?:\/\/[^"']+)["']/i);
          if (hrefM) {
            const fpAttr = attrs.match(/FOLDER_PATH\s*=\s*["']([^"']*)["']/i);
            const stackPath = stack.filter(Boolean).join('/');
            const finalFp = combine(fpAttr && fpAttr[1] ? decodeEnt(fpAttr[1]) : stackPath);
            if (finalFp) folders.add(finalFp);
            const cleanTitle = decodeEnt(am[2].replace(/<[^>]+>/g, '')) || hrefM[1];
            parsed.push({ title: cleanTitle, url: hrefM[1].trim(), folderPath: finalFp });
          }
        }
      }
      if (/<\/DL>/i.test(line)) {
        if (stack.length > 0) stack.pop();
        pendingFolder = null;
      }
    }
  } else {
    // Lista masiva .txt (un enlace por línea)
    const lines = trimmed.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/https?:\/\/[^\s"'<>]+/i);
      if (m) {
        const u = m[0].trim();
        parsed.push({
          title: u.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 70),
          url: u,
          folderPath: cleanBase
        });
      }
    }
  }
  return { parsed, folders: Array.from(folders) };
}

async function runImportBookmarksDialog(targetBaseFolder = '') {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Importación Masiva de Favoritos (HTML con subcarpetas, JSON o lista .TXT)',
      filters: [
        { name: 'Favoritos y Listas (HTML, JSON, TXT)', extensions: ['html', 'htm', 'json', 'txt'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ],
      properties: ['openFile', 'multiSelections']
    });
    if (canceled || !filePaths || filePaths.length === 0) return { ok: false, canceled: true };

    if (!Array.isArray(state.bookmarks)) state.bookmarks = [];
    const existingKeys = new Set(state.bookmarks.map((b) => `${b.url}||${getEffectiveBmFolderPath(b)}`));
    let added = 0;

    for (const fp of filePaths) {
      const raw = fs.readFileSync(fp, 'utf8');
      const { parsed, folders } = parseBookmarksMassiveContent(raw, targetBaseFolder);
      folders.forEach((f) => ensureBookmarkFolderAncestors(f));
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i];
        const key = `${item.url}||${item.folderPath}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          state.bookmarks.push({
            id: 'bm-' + Date.now() + '-' + i + '-' + Math.floor(Math.random() * 10000),
            title: item.title,
            url: item.url,
            groupId: state.activeGroupId || 'grp-main',
            groupName: 'General',
            subgroupId: '',
            subgroupName: '',
            folderPath: item.folderPath,
            createdAt: Date.now()
          });
          added++;
        }
      }
    }
    saveSessionToDisk(true);
    broadcastState();
    return { ok: true, added };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

ipcMain.handle('nc:import-bookmarks-html', async () => runImportBookmarksDialog(''));
ipcMain.handle('nc:import-bookmarks-massive', async (_e, { targetBaseFolder = '' } = {}) => runImportBookmarksDialog(targetBaseFolder));

ipcMain.handle('nc:export-backup', async () => {
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar Respaldo Completo de Browser NC',
      defaultPath: path.join(app.getPath('documents'), `BrowserNC-Backup-${new Date().toISOString().slice(0, 10)}.ncbackup`),
      filters: [{ name: 'Browser NC Backup', extensions: ['ncbackup', 'json'] }]
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    const backup = {
      version: 1,
      exportedAt: Date.now(),
      groups: state.groups,
      tabs: state.tabs,
      bookmarks: state.bookmarks,
      siteOverrides: state.siteOverrides,
      shieldRules: state.shieldRules,
      protectionProfile: state.protectionProfile,
      tabDockPosition: state.tabDockPosition
    };
    fs.writeFileSync(filePath, JSON.stringify(backup, null, 2), 'utf8');
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:import-backup', async () => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Restaurar Respaldo de Browser NC (.ncbackup)',
      filters: [{ name: 'Browser NC Backup', extensions: ['ncbackup', 'json'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };
    const data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    if (Array.isArray(data.groups) && data.groups.length > 0) state.groups = data.groups;
    if (Array.isArray(data.tabs) && data.tabs.length > 0) {
      state.tabs = data.tabs.map((t) => ({ ...t, hibernated: true }));
    }
    if (Array.isArray(data.bookmarks)) state.bookmarks = data.bookmarks;
    if (data.siteOverrides) state.siteOverrides = data.siteOverrides;
    if (data.shieldRules) state.shieldRules = data.shieldRules;
    if (data.protectionProfile) state.protectionProfile = data.protectionProfile;
    if (data.tabDockPosition) state.tabDockPosition = data.tabDockPosition;
    saveSessionToDisk(true);
    broadcastState();
    return { ok: true, tabsCount: state.tabs.length, bookmarksCount: state.bookmarks.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:export-bookmarks', async (_e, format = 'html', opts = {}) => {
  const allBms = Array.isArray(state.bookmarks) ? state.bookmarks : [];
  const onlyIds = Array.isArray(opts.onlyIds) && opts.onlyIds.length > 0 ? new Set(opts.onlyIds) : null;
  const cleanPrefix = normalizeBmFolderPath(opts.folderPrefixFilter || '');
  const bms = allBms.filter((b) => {
    if (onlyIds && !onlyIds.has(b.id)) return false;
    if (cleanPrefix) {
      const p = getEffectiveBmFolderPath(b);
      if (p !== cleanPrefix && !p.startsWith(cleanPrefix + '/')) return false;
    }
    return true;
  });

  const isJson = format === 'json';
  const defaultName = isJson
    ? `Favoritos_Browser_NC_${new Date().toISOString().slice(0, 10)}.json`
    : `Favoritos_Browser_NC_${new Date().toISOString().slice(0, 10)}.html`;

  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar Árbol de Favoritos — Browser NC',
    defaultPath: path.join(state.lastUsedSaveDir || state.downloadsDir || app.getPath('downloads'), defaultName),
    filters: isJson
      ? [{ name: 'Archivo JSON Multinivel de Browser NC', extensions: ['json'] }]
      : [{ name: 'Marcadores HTML Estándar', extensions: ['html'] }]
  });

  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  state.lastUsedSaveDir = path.dirname(res.filePath);

  if (isJson) {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      folders: state.bookmarkFolders || [],
      groups: state.groups,
      bookmarks: bms.map((b) => ({
        ...b,
        folderPath: getEffectiveBmFolderPath(b)
      }))
    };
    fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
  } else {
    // Generar Netscape HTML recursivo multinivel (ej. telefono -> yt -> gracioso -> items)
    const makeNode = () => ({ children: new Map(), items: [] });
    const rootNode = makeNode();

    if (!onlyIds && Array.isArray(state.bookmarkFolders)) {
      state.bookmarkFolders.forEach((f) => {
        if (cleanPrefix && f.path !== cleanPrefix && !f.path.startsWith(cleanPrefix + '/')) return;
        let cur = rootNode;
        f.path.split('/').filter(Boolean).forEach((seg) => {
          if (!cur.children.has(seg)) cur.children.set(seg, makeNode());
          cur = cur.children.get(seg);
        });
      });
    }

    for (const b of bms) {
      const p = getEffectiveBmFolderPath(b);
      let cur = rootNode;
      if (p) {
        p.split('/').filter(Boolean).forEach((seg) => {
          if (!cur.children.has(seg)) cur.children.set(seg, makeNode());
          cur = cur.children.get(seg);
        });
      }
      cur.items.push(b);
    }

    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const lines = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<!-- Exportado por Browser NC -->',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>Bookmarks Browser NC</TITLE>',
      '<H1>Favoritos de Browser NC</H1>',
      '<DL><p>'
    ];

    const renderTree = (node, indent, pathSoFar) => {
      for (const item of node.items) {
        const ts = Math.floor((item.createdAt || Date.now()) / 1000);
        lines.push(`${indent}<DT><A HREF="${esc(item.url)}" ADD_DATE="${ts}" FOLDER_PATH="${esc(pathSoFar)}">${esc(item.title)}</A>`);
      }
      for (const [childName, childNode] of node.children.entries()) {
        const nextPath = pathSoFar ? `${pathSoFar}/${childName}` : childName;
        lines.push(`${indent}<DT><H3>${esc(childName)}</H3>`);
        lines.push(`${indent}<DL><p>`);
        renderTree(childNode, indent + '  ', nextPath);
        lines.push(`${indent}</DL><p>`);
      }
    };

    renderTree(rootNode, '  ', '');
    lines.push('</DL><p>');
    fs.writeFileSync(res.filePath, lines.join('\n'), 'utf8');
  }

  saveSessionToDisk();
  shell.showItemInFolder(res.filePath);
  return { ok: true, filePath: res.filePath };
});

// --- Puente Estructurado de Galerías -> Descargador Externo (nc.downloader.job.v1) ---
ipcMain.handle('nc:set-external-downloader-url', (_e, urlStr) => {
  state.externalDownloaderEndpoint = String(urlStr || 'http://127.0.0.1:8765').trim().replace(/\/+$/, '');
  saveSessionToDisk();
  broadcastState();
  return { ok: true, endpoint: state.externalDownloaderEndpoint };
});

ipcMain.handle('nc:bridge-gallery-job', async (_e, { mode = 'send' } = {}) => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab) return { ok: false, message: '⚠️ Sin pestaña activa' };
  const view = await ensureTabAwake(tab);
  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    return { ok: false, message: '⚠️ La pestaña aún no está lista' };
  }

  try {
    const pageUrl = view.webContents.getURL() || tab.url;
    const ua = view.webContents.getUserAgent();
    const rawCookies = await view.webContents.session.cookies.get({ url: pageUrl }).catch(() => []);
    const cookieHeader = rawCookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const extracted = await view.webContents.executeJavaScript(
      `window.__ncExtractStructuredGalleryJob ? window.__ncExtractStructuredGalleryJob() : null`
    );
    const job = extracted && typeof extracted === 'object' ? extracted : {
      schema: 'nc.downloader.job.v1',
      jobType: 'generic_page',
      site: 'web',
      url: pageUrl,
      batchUrls: [pageUrl]
    };

    job.sourceApp = 'BrowserNC-Desktop';
    job.timestamp = Date.now();
    job.session = {
      referer: pageUrl,
      userAgent: ua,
      cookies: cookieHeader
    };

    const queueDir = path.join(state.downloadsDir || app.getPath('downloads'), 'NC_Downloader_Queue');
    const saveJobToQueueDisk = () => {
      fs.mkdirSync(queueDir, { recursive: true });
      const baseId = (job.gallery && job.gallery.id) || String(Date.now()).slice(-6);
      const siteTag = String(job.site || 'web').replace(/[^a-z0-9_-]/gi, '');
      const jsonPath = path.join(queueDir, `job_${siteTag}_${baseId}.ncdl.json`);
      fs.writeFileSync(jsonPath, JSON.stringify(job, null, 2), 'utf8');

      const txtLinks = [];
      if (job.gallery && job.gallery.url) txtLinks.push(job.gallery.url);
      if (Array.isArray(job.batchUrls)) txtLinks.push(...job.batchUrls);
      if (txtLinks.length > 0) {
        const txtPath = path.join(queueDir, `enlaces_${siteTag}_${baseId}.txt`);
        fs.writeFileSync(txtPath, Array.from(new Set(txtLinks)).join('\n') + '\n', 'utf8');
      }
      return jsonPath;
    };

    if (mode === 'local_download') {
      const pages = job.gallery && Array.isArray(job.gallery.pages) ? job.gallery.pages.filter((p) => p.url && /^https?:\/\//i.test(p.url)) : [];
      if (pages.length === 0) {
        return { ok: false, message: '⚠️ Abre una galería compatible en la pestaña activa, o usa 📋 Cola' };
      }
      const folderName = (job.gallery.sanitizedFolderName || `Galeria_${job.gallery.id}`).replace(/[\\/:*?"<>|]+/g, '_');
      const outDir = path.join(state.downloadsDir || app.getPath('downloads'), folderName);
      fs.mkdirSync(outDir, { recursive: true });

      const dlId = 'gal-' + Date.now();
      const dlEntry = {
        id: dlId,
        filename: `${folderName} (${pages.length} págs)`,
        savePath: outDir,
        url: pageUrl,
        sourcePageUrl: pageUrl,
        totalBytes: pages.length,
        receivedBytes: 0,
        progress: 0,
        speedText: `0/${pages.length} págs`,
        status: 'progressing',
        startedAt: Date.now()
      };
      downloadsRegistry.unshift(dlEntry);
      broadcastDownloads({ notifyRecent: true });

      (async () => {
        let saved = 0;
        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          try {
            const resp = await view.webContents.session.fetch(p.url, { headers: { Referer: pageUrl } });
            if (resp.ok) {
              const buf = Buffer.from(await resp.arrayBuffer());
              fs.writeFileSync(path.join(outDir, p.filename || `${String(i + 1).padStart(3, '0')}.jpg`), buf);
              saved++;
            }
          } catch (e) {}
          dlEntry.receivedBytes = i + 1;
          dlEntry.progress = Math.round(((i + 1) / pages.length) * 100);
          dlEntry.speedText = `${saved}/${pages.length} págs`;
          broadcastDownloads();
        }
        dlEntry.status = saved > 0 ? 'completed' : 'failed';
        dlEntry.speedText = saved > 0 ? `¡Galería lista (${saved} págs)!` : 'Error al bajar páginas';
        persistDownloadsHistory();
        broadcastDownloads({ notifyRecent: true });
      })();

      return { ok: true, message: `⬇️ Descargando ${pages.length} páginas en ${folderName}` };
    }

    if (mode === 'manifest') {
      const savedPath = saveJobToQueueDisk();
      shell.showItemInFolder(savedPath);
      const countLabel = job.gallery ? `${(job.gallery.pages || []).length} págs` : `${(job.batchUrls || []).length} enlaces`;
      return { ok: true, message: `📋 Manifiesto guardado (${countLabel}) en NC_Downloader_Queue` };
    }

    // Modo 'send': enviar por POST al Descargador Externo; si aún está cerrado, guardar en cola automáticamente
    const endpoint = (state.externalDownloaderEndpoint || 'http://127.0.0.1:8765').replace(/\/+$/, '');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3200);
      const resp = await fetch(`${endpoint}/api/v1/enqueue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(job),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (resp.ok) {
        return { ok: true, message: `🚀 Enviado directo a ${endpoint} (${String(job.site).toUpperCase()})` };
      }
    } catch (e) {}

    const fallbackPath = saveJobToQueueDisk();
    return {
      ok: true,
      queuedOffline: true,
      message: `📦 Descargador apagado · Guardado en cola: ${path.basename(fallbackPath)}`
    };
  } catch (err) {
    return { ok: false, message: `❌ Error: ${err.message}` };
  }
});

ipcMain.handle('nc:switch-group', async (_e, groupId) => {
  const grp = state.groups.find((g) => g.id === groupId);
  if (!grp) return false;

  state.activeGroupId = groupId;

  // Hibernar todas las pestañas de otros grupos inmediatamente para liberar RAM
  for (const [liveId] of Array.from(liveViews.entries())) {
    const t = state.tabs.find((x) => x.id === liveId);
    if (t && t.groupId !== groupId) {
      await hibernateTabById(liveId);
    }
  }

  // Buscar la pestaña accedida más recientemente dentro del grupo seleccionado
  const groupTabs = state.tabs.filter((t) => t.groupId === groupId);
  if (groupTabs.length > 0) {
    groupTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    await switchToTab(groupTabs[0].id);
  } else {
    await createNewTab({ groupId, switchTo: true });
  }
  return true;
});

ipcMain.handle('nc:delete-group', async (_e, groupId) => {
  if (state.groups.length <= 1) return false; // Siempre mantener al menos 1 grupo
  const idx = state.groups.findIndex((g) => g.id === groupId);
  if (idx === -1) return false;

  // Cerrar/hibernar las pestañas de ese grupo
  const toRemove = state.tabs.filter((t) => t.groupId === groupId);
  for (const t of toRemove) {
    await hibernateTabById(t.id);
  }
  state.tabs = state.tabs.filter((t) => t.groupId !== groupId);
  state.groups.splice(idx, 1);

  if (state.activeGroupId === groupId) {
    await switchToGroupFallback(state.groups[0].id);
  } else {
    saveSessionToDisk();
    broadcastState();
  }
  return true;
});

async function switchToGroupFallback(groupId) {
  state.activeGroupId = groupId;
  const groupTabs = state.tabs.filter((t) => t.groupId === groupId);
  if (groupTabs.length > 0) {
    await switchToTab(groupTabs[0].id);
  } else {
    await createNewTab({ groupId, switchTo: true });
  }
}

// --- Navegación ---

ipcMain.handle('nc:navigate', async (_e, input) => {
  let tab = state.tabs.find((t) => t.id === state.activeTabId);
  const targetUrl = resolveInputToUrl(input);

  // Si estábamos viendo el Centro de Pestañas (Ctrl+K), lo cerramos automáticamente para mostrar la búsqueda
  state.overlayOpen = false;

  if (!tab) {
    await createNewTab({ url: targetUrl, groupId: state.activeGroupId, switchTo: true });
    return true;
  }

  tab.url = targetUrl;
  tab.scrollY = 0;

  const alreadyLoaded = liveViews.has(tab.id);
  const view = await ensureTabAwake(tab);
  if (alreadyLoaded && view.webContents && !view.webContents.isDestroyed()) {
    view.webContents.loadURL(targetUrl).catch(() => {});
  }
  updateActiveViewLayout();
  saveSessionToDisk();
  broadcastState();
  return true;
});

ipcMain.handle('nc:go-back', () => {
  const view = liveViews.get(state.activeTabId);
  if (view && view.webContents && view.webContents.canGoBack()) {
    view.webContents.goBack();
  }
});

ipcMain.handle('nc:go-forward', () => {
  const view = liveViews.get(state.activeTabId);
  if (view && view.webContents && view.webContents.canGoForward()) {
    view.webContents.goForward();
  }
});

ipcMain.handle('nc:reload', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab) return;
  const view = await ensureTabAwake(tab);
  view.webContents.reload();
});

// --- Modos de Escudos NC y Privacidad Efímera ---

ipcMain.handle('nc:toggle-shields', () => {
  state.shieldsEnabled = !state.shieldsEnabled;
  saveSessionToDisk();
  broadcastState();
  return state.shieldsEnabled;
});

ipcMain.handle('nc:toggle-librewolf', async () => {
  state.libreWolfMode = !state.libreWolfMode;
  // Al alternar el modo LibreWolf, reciclamos las vistas vivas para que pasen a la sesión efímera endurecida
  const currentActive = state.activeTabId;
  for (const [liveId] of Array.from(liveViews.entries())) {
    await hibernateTabById(liveId);
  }
  if (currentActive) {
    await switchToTab(currentActive);
  }
  saveSessionToDisk();
  broadcastState();
  return state.libreWolfMode;
});

ipcMain.handle('nc:purge-data', async () => {
  try {
    await session.defaultSession.clearStorageData();
    await session.defaultSession.clearCache();
    const lwSession = session.fromPartition('nc-librewolf-ephemeral', { cache: false });
    await lwSession.clearStorageData();
    await lwSession.clearCache();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('nc:set-max-loaded-tabs', (_e, max) => {
  const val = Math.max(1, Math.min(20, Number(max) || 4));
  state.maxLoadedTabs = val;
  enforceRamBudget(state.activeTabId);
  saveSessionToDisk();
  broadcastState();
  return val;
});

ipcMain.handle('nc:set-overlay-open', (_e, isOpen) => {
  state.overlayOpen = Boolean(isOpen);
  updateActiveViewLayout();
  return state.overlayOpen;
});

ipcMain.handle('nc:set-sidepanel-width', (_e, width) => {
  state.sidePanelWidth = Math.max(0, Number(width) || 0);
  updateActiveViewLayout();
  return state.sidePanelWidth;
});

ipcMain.handle('nc:set-layout-config', (_e, { tabDockPosition, tabBarMinimized, tabBarHidden, hideOtherGroupsInBar, enableTabPreviews }) => {
  if (typeof tabDockPosition === 'string' && ['top', 'bottom', 'left', 'right'].includes(tabDockPosition)) {
    state.tabDockPosition = tabDockPosition;
  }
  if (typeof tabBarMinimized === 'boolean') {
    state.tabBarMinimized = tabBarMinimized;
  }
  if (typeof tabBarHidden === 'boolean') {
    state.tabBarHidden = tabBarHidden;
  }
  if (typeof hideOtherGroupsInBar === 'boolean') {
    state.hideOtherGroupsInBar = hideOtherGroupsInBar;
  }
  if (typeof enableTabPreviews === 'boolean') {
    state.enableTabPreviews = enableTabPreviews;
  }
  updateActiveViewLayout();
  saveSessionToDisk();
  broadcastState();
  return {
    tabDockPosition: state.tabDockPosition,
    tabBarMinimized: state.tabBarMinimized,
    tabBarHidden: Boolean(state.tabBarHidden),
    hideOtherGroupsInBar: state.hideOtherGroupsInBar,
    enableTabPreviews: state.enableTabPreviews
  };
});

// Controlador de Perfiles de Protección (Sin protección -> Extrema), Reglas de Escudo (Generales o por Sitio Web), Incógnito y Anti-Rastreo
ipcMain.handle('nc:update-privacy-perf', async (_e, payload = {}) => {
  let needsViewRecycle = false;

  // 1. Si el usuario está guardando o borrando una configuración ESPECÍFICA para un sitio web
  if (typeof payload.siteHost === 'string' && payload.siteHost.trim()) {
    const cleanHost = payload.siteHost.trim().toLowerCase().replace(/^www\./, '');
    if (payload.clearSiteOverride) {
      delete state.siteOverrides[cleanHost];
    } else {
      const prev = state.siteOverrides[cleanHost] || {
        protectionProfile: state.protectionProfile || 'standard',
        shieldRules: { ...getRulesForProfilePreset(state.protectionProfile || 'standard'), ...state.shieldRules }
      };
      let nextProf = prev.protectionProfile;
      let nextRules = { ...prev.shieldRules };

      if (typeof payload.protectionProfile === 'string') {
        nextProf = payload.protectionProfile;
        nextRules = getRulesForProfilePreset(nextProf);
      }
      if (payload.shieldRules && typeof payload.shieldRules === 'object') {
        nextRules = { ...nextRules, ...payload.shieldRules };
      }

      state.siteOverrides[cleanHost] = {
        protectionProfile: nextProf,
        shieldRules: nextRules,
        updatedAt: Date.now()
      };
    }
    needsViewRecycle = true;
  } else {
    // 2. Configuración GENERAL (aplica a todos los sitios que no tengan configuración específica)
    if (typeof payload.protectionProfile === 'string') {
      state.protectionProfile = payload.protectionProfile;
      needsViewRecycle = true;

      state.shieldRules = getRulesForProfilePreset(payload.protectionProfile);
      state.shieldsEnabled = payload.protectionProfile !== 'none';
      state.libreWolfMode = ['high', 'extreme'].includes(payload.protectionProfile);
    }

    if (payload.shieldRules && typeof payload.shieldRules === 'object') {
      state.shieldRules = { ...state.shieldRules, ...payload.shieldRules };
      needsViewRecycle = true;
    }
  }

  if (typeof payload.incognitoMode === 'boolean' && payload.incognitoMode !== state.incognitoMode) {
    state.incognitoMode = payload.incognitoMode;
    needsViewRecycle = true;
  }

  if (typeof payload.hideOtherGroupsInBar === 'boolean') {
    state.hideOtherGroupsInBar = payload.hideOtherGroupsInBar;
  }

  if (typeof payload.enableTabPreviews === 'boolean') {
    state.enableTabPreviews = payload.enableTabPreviews;
  }

  if (needsViewRecycle) {
    const currentActive = state.activeTabId;
    for (const [liveId] of Array.from(liveViews.entries())) {
      await hibernateTabById(liveId);
    }
    if (currentActive) {
      await switchToTab(currentActive);
    }
  }

  saveSessionToDisk();
  broadcastState();
  return state;
});

ipcMain.handle('nc:get-blocked-log', () => {
  return recentBlockedLog;
});

// Historial con caducidad programable (Sesión, 1 Mes, 1 Año, 5 Años, Nunca)
ipcMain.handle('nc:get-history', () => {
  pruneHistoryNow();
  return {
    retention: state.historyRetention,
    items: browsingHistory
  };
});

ipcMain.handle('nc:clear-history', () => {
  browsingHistory = [];
  try {
    fs.writeFileSync(HISTORY_FILE, '[]', 'utf8');
  } catch (e) {}
  return { ok: true };
});

ipcMain.handle('nc:set-history-retention', (_e, policy) => {
  if (['session', '1m', '1y', '5y', 'never'].includes(policy)) {
    state.historyRetention = policy;
    pruneHistoryNow();
    saveSessionToDisk();
    broadcastState();
  }
  return state.historyRetention;
});

// Escáner Automático de motores de IA Locales (LM Studio, Ollama, Jan, LocalAI, TextGenWebUI)
async function scanLocalLLMServers() {
  const candidates = [
    { name: 'LM Studio', base: 'http://127.0.0.1:1234', v0ModelsUrl: 'http://127.0.0.1:1234/api/v0/models', modelsUrl: 'http://127.0.0.1:1234/v1/models', chatUrl: 'http://127.0.0.1:1234/v1/chat/completions' },
    { name: 'Ollama', base: 'http://127.0.0.1:11434', modelsUrl: 'http://127.0.0.1:11434/v1/models', chatUrl: 'http://127.0.0.1:11434/v1/chat/completions' },
    { name: 'Jan AI', base: 'http://127.0.0.1:1337', modelsUrl: 'http://127.0.0.1:1337/v1/models', chatUrl: 'http://127.0.0.1:1337/v1/chat/completions' },
    { name: 'TextGen / Kobold / LocalAI', base: 'http://127.0.0.1:5000', modelsUrl: 'http://127.0.0.1:5000/v1/models', chatUrl: 'http://127.0.0.1:5000/v1/chat/completions' },
    { name: 'vLLM / Local Server (:8080)', base: 'http://127.0.0.1:8080', modelsUrl: 'http://127.0.0.1:8080/v1/models', chatUrl: 'http://127.0.0.1:8080/v1/chat/completions' }
  ];

  const found = [];
  for (const c of candidates) {
    try {
      // Si es LM Studio, intentamos primero /api/v0/models para detectar cuál modelo está 'loaded' en VRAM
      let loadedModels = [];
      let allModels = [];
      if (c.v0ModelsUrl) {
        try {
          const ctrl0 = new AbortController();
          const t0 = setTimeout(() => ctrl0.abort(), 800);
          const r0 = await fetch(c.v0ModelsUrl, { signal: ctrl0.signal });
          clearTimeout(t0);
          if (r0.ok) {
            const j0 = await r0.json();
            if (Array.isArray(j0.data)) {
              const chatOnly = j0.data.filter((m) => m.type !== 'embeddings');
              loadedModels = chatOnly.filter((m) => m.state === 'loaded').map((m) => m.id);
              allModels = chatOnly.map((m) => m.id).filter(Boolean);
            }
          }
        } catch (e) {}
      }

      if (allModels.length === 0) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 900);
        const res = await fetch(c.modelsUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          const json = await res.json();
          allModels = Array.isArray(json.data)
            ? json.data.map((m) => m.id || m.name).filter((id) => id && !id.includes('embed'))
            : [];
        } else {
          continue;
        }
      }

      // Poner primero los modelos que ya están cargados en RAM/VRAM ('loaded')
      const sortedModels = [
        ...loadedModels,
        ...allModels.filter((id) => !loadedModels.includes(id))
      ];

      found.push({
        name: c.name,
        chatUrl: c.chatUrl,
        loadedModels,
        models: sortedModels.length > 0 ? sortedModels : ['local-model']
      });
    } catch (e) {
      // No está activo en ese puerto
    }
  }
  return found;
}

ipcMain.handle('nc:detect-local-llms', async () => {
  const found = await scanLocalLLMServers();
  return { ok: true, servers: found };
});

// ============================================================================
// 6. INTEGRACIÓN CON IA LOCAL (LM STUDIO / OLLAMA) Y EXTERNA (NC AI)
// ============================================================================

ipcMain.handle('nc:get-ai-config', () => aiConfig);

ipcMain.handle('nc:save-ai-config', (_e, newCfg) => {
  aiConfig = { ...aiConfig, ...newCfg };
  try {
    fs.writeFileSync(AI_CONFIG_FILE, JSON.stringify(aiConfig, null, 2), 'utf8');
  } catch (e) {}
  return aiConfig;
});

ipcMain.handle('nc:get-page-context', async () => {
  const view = liveViews.get(state.activeTabId);
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    return {
      title: tab?.title || '',
      url: tab?.url || '',
      selection: '',
      bodyText: '(Pestaña hibernada; solo metadatos disponibles)'
    };
  }

  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve({
        title: tab?.title || '',
        url: tab?.url || '',
        selection: '',
        bodyText: ''
      });
    }, 1500);

    ipcMain.once('nc:page-context-result', (_event, data) => {
      clearTimeout(timeout);
      resolve(data);
    });

    view.webContents.send('nc:extract-page-context');
  });
});

/**
 * Ejecuta comandos nativos del navegador solicitados por la IA o directamente por lenguaje natural
 */
async function executeAiAgentAction(cmd = {}) {
  const act = String(cmd.action || '').toLowerCase();

  if (act === 'search' || act === 'navigate') {
    const rawTarget = cmd.query || cmd.url || '';
    if (!rawTarget) return 'Sin destino';
    let finalUrl = rawTarget;
    if (act === 'search' && !rawTarget.startsWith('http')) {
      const site = String(cmd.site || '').toLowerCase();
      if (site.includes('youtube') || site === 'yt') {
        finalUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(rawTarget);
      } else if (site.includes('github') || site === 'gh') {
        finalUrl = 'https://github.com/search?q=' + encodeURIComponent(rawTarget);
      } else if (site.includes('reddit')) {
        finalUrl = 'https://www.reddit.com/search/?q=' + encodeURIComponent(rawTarget);
      } else if (site.includes('wikipedia') || site === 'wiki') {
        finalUrl = 'https://es.wikipedia.org/w/index.php?search=' + encodeURIComponent(rawTarget);
      } else {
        finalUrl = resolveInputToUrl(rawTarget);
      }
    } else {
      finalUrl = resolveInputToUrl(rawTarget);
    }

    await executeBotCommand({ action: 'navigate', url: finalUrl });
    return `Navegué a: ${finalUrl}`;
  }

  if (act === 'new_tab' || act === 'open') {
    const targetUrl = resolveInputToUrl(cmd.url || cmd.query || 'https://search.brave.com');
    await createNewTab({ url: targetUrl, groupId: state.activeGroupId, switchTo: true });
    return `Abrí nueva pestaña en: ${targetUrl}`;
  }

  if (act === 'create_group') {
    const id = 'grp-' + Date.now();
    state.groups.push({
      id,
      name: (cmd.name || 'Grupo IA').trim(),
      color: cmd.color || '#ff2a85',
      icon: cmd.icon || '✨'
    });
    await createNewTab({ groupId: id, switchTo: true });
    return `Creé el grupo "${cmd.name}"`;
  }

  if (act === 'click') {
    const selectorOrText = cmd.selector || cmd.text || '';
    const view = liveViews.get(state.activeTabId);
    if (view && view.webContents && !view.webContents.isDestroyed()) {
      const clicked = await view.webContents.executeJavaScript(`
        (() => {
          const q = ${JSON.stringify(selectorOrText)};
          let el = null;
          try { el = document.querySelector(q); } catch (e) {}
          if (!el) {
            const all = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"], ytd-video-renderer a#video-title'));
            el = all.find(x => (x.innerText || x.value || '').toLowerCase().includes(q.toLowerCase()));
          }
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.click();
            return (el.innerText || el.href || 'Elemento').slice(0, 80);
          }
          return null;
        })()
      `);
      return clicked ? `Hice clic en "${clicked}"` : `No encontré "${selectorOrText}" para hacer clic`;
    }
  }

  if (act === 'type') {
    await executeBotCommand({ action: 'type', selector: cmd.selector || 'input[type="search"], input[type="text"], textarea', value: cmd.value || '' });
    return `Escribí "${cmd.value}"`;
  }

  if (act === 'scroll') {
    const view = liveViews.get(state.activeTabId);
    if (view && view.webContents && !view.webContents.isDestroyed()) {
      const dir = String(cmd.direction || 'down').toLowerCase();
      const delta = dir === 'up' ? -650 : 650;
      await view.webContents.executeJavaScript(`window.scrollBy({ top: ${delta}, behavior: 'smooth' });`);
      return `Desplacé la página hacia ${dir === 'up' ? 'arriba' : 'abajo'}`;
    }
  }

  if (act === 'reader_mode') {
    const view = liveViews.get(state.activeTabId);
    if (view && view.webContents) view.webContents.send('nc:toggle-reader-mode');
    return 'Alterné el Modo Libro (Lectura)';
  }

  if (act === 'screenshot') {
    await captureBrowserScreenshot(cmd.mode || 'visible');
    return 'Tomé captura de pantalla y la guardé en Imágenes';
  }

  if (act === 'download_video') {
    const tab = state.tabs.find((t) => t.id === state.activeTabId);
    const view = liveViews.get(state.activeTabId);
    if (tab) {
      startSmartVideoDownload({
        pageUrl: view?.webContents?.getURL() || tab.url,
        videoSrc: '',
        title: tab.title,
        format: cmd.format || 'mp4',
        sender: view ? view.webContents : null
      });
      return `Inicié la descarga del video en ${(cmd.format || 'mp4').toUpperCase()}`;
    }
  }

  if (act === 'hibernate_others') {
    for (const [liveId] of Array.from(liveViews.entries())) {
      if (liveId !== state.activeTabId) await hibernateTabById(liveId);
    }
    broadcastState();
    return 'Hiberné todas las pestañas inactivas a 0 MB de RAM';
  }

  return null;
}

/**
 * Intérprete Instantáneo de Comandos Directos y Conversacionales en Español:
 * Detecta cualquier forma en que el usuario pida buscar algo, abrir un sitio, hacer clic, etc.,
 * ejecuta la navegación/acción en el navegador SIN bloquearse, y permite que la IA local (LM Studio / Ollama)
 * procese y responda con el contenido real de la búsqueda.
 */
async function tryInstantNaturalCommand(userText) {
  const txt = String(userText || '').trim();
  const lower = txt.toLowerCase();

  // Limpiar introducciones conversacionales comunes ("quiero que...", "por favor...", "puedes...", "me gustaría que...")
  const cleaned = txt
    .replace(/^(?:oye\s+)?(?:por\s+favor\s+)?(?:(?:quiero|quisiera|me\s+gustar[ií]a|puedes|podr[ií]as|necesito|te\s+pido)\s+(?:que\s+)?)?(?:me\s+|nos\s+)?/i, '')
    .trim();

  // 1. Búsqueda o apertura en YouTube: "busca en youtube X", "busques X en youtube", "pon en youtube X"
  const ytMatch =
    cleaned.match(/^(?:busca(?:r|s|me)?|pon(?:er|gas)?|abre|abrir|abras|reproduce|reproduzcas)\s+(?:en\s+)?(?:youtube|yt)\s+(?:sobre\s+|acerca\s+de\s+)?(.+)$/i) ||
    cleaned.match(/^(?:busca(?:r|s|me)?|encuentra|encuentres|pon(?:er|gas)?)\s+(.+?)\s+en\s+(?:youtube|yt)$/i);
  if (ytMatch) {
    const q = ytMatch[1].replace(/^["'«]|["'»]$/g, '').trim();
    const step = await executeAiAgentAction({ action: 'search', site: 'youtube', query: q });
    return {
      executed: true,
      isSearchOrNav: true,
      query: q,
      site: 'YouTube',
      step,
      directReply: `Listo. Ya busqué **"${q}"** en YouTube.`
    };
  }

  // 2. Búsqueda en GitHub / Wikipedia / Reddit
  const siteSearchMatch =
    cleaned.match(/^(?:busca(?:r|s|me)?|investiga(?:r|s)?)\s+en\s+(github|wikipedia|reddit)\s+(.+)$/i) ||
    cleaned.match(/^(?:busca(?:r|s|me)?|investiga(?:r|s)?)\s+(.+?)\s+en\s+(github|wikipedia|reddit)$/i);
  if (siteSearchMatch) {
    const isSiteFirst = ['github', 'wikipedia', 'reddit'].includes(siteSearchMatch[1].toLowerCase());
    const site = (isSiteFirst ? siteSearchMatch[1] : siteSearchMatch[2]).toLowerCase();
    const q = (isSiteFirst ? siteSearchMatch[2] : siteSearchMatch[1]).replace(/^["'«]|["'»]$/g, '').trim();
    const step = await executeAiAgentAction({ action: 'search', site, query: q });
    return {
      executed: true,
      isSearchOrNav: true,
      query: q,
      site,
      step,
      directReply: `¡Listo, mi Señor! ❤️ Busqué **"${q}"** directamente en **${site}**.`
    };
  }

  // 3. Búsqueda general o específica ("busca X", "busques X", "búscame información sobre X", "investiga X", "encuentra X")
  const genSearchMatch = cleaned.match(
    /^(?:busca(?:r|s|me)?|b[uú]scame|investiga(?:r|s|me)?|encuentra|encuentres|averigua|averigües|consulta(?:r|s)?)\s+(?:informaci[oó]n\s+(?:sobre|de|acerca\s+de)\s+|algo\s+(?:sobre|de)\s+|todo\s+sobre\s+|sobre\s+|acerca\s+de\s+|lo\s+siguiente\s*[:,-]?\s*)?(.+)$/i
  );
  if (genSearchMatch) {
    const q = genSearchMatch[1].replace(/\s+por\s+m[ií]$/i, '').replace(/^["'«]|["'»]$/g, '').trim();
    if (q) {
      const step = await executeAiAgentAction({ action: 'search', query: q });
      return {
        executed: true,
        isSearchOrNav: true,
        query: q,
        site: 'Web',
        step,
        directReply: `Listo. Ya busqué **"${q}"** en tu pestaña activa.`
      };
    }
  }

  // 4. "abre <sitio o url>" / "ve a <sitio o url>" / "entra a <sitio>"
  const navMatch = cleaned.match(/^(?:abre|abrir|abras|ve\s+a|vayas\s+a|ir\s+a|entra\s+a|entres\s+a|navega\s+a|navegues\s+a)\s+(.+)$/i);
  if (navMatch) {
    const target = navMatch[1].replace(/^la\s+p[aá]gina\s+(?:de\s+)?/i, '').trim();
    const step = await executeAiAgentAction({ action: 'navigate', url: target });
    return {
      executed: true,
      isSearchOrNav: true,
      query: target,
      site: target,
      step,
      directReply: `¡A tus órdenes, mi Señor! ❤️ Ya abrí **${target}** en tu navegador.`
    };
  }

  // 5. "haz clic en <texto>" / "click en <texto>" / "abre el primer resultado"
  const clickMatch = cleaned.match(/^(?:haz\s+clic(?:k)?\s+en|hagas\s+clic(?:k)?\s+en|da(?:le)?\s+clic(?:k)?\s+(?:en|a)|clic(?:k)?\s+en|presiona|pulsa)\s+(.+)$/i);
  if (clickMatch) {
    const target = clickMatch[1].trim();
    const step = await executeAiAgentAction({ action: 'click', text: target });
    return { executed: true, isSearchOrNav: false, step, directReply: `Hecho (${step}).` };
  }

  // 6. "modo lectura" / "modo libro"
  if (lower.includes('modo lectura') || lower.includes('modo libro') || lower === 'leer como libro') {
    const step = await executeAiAgentAction({ action: 'reader_mode' });
    return { executed: true, isSearchOrNav: false, step, directReply: `Listo. Activé el **Modo Libro** para lectura cómoda.` };
  }

  // 7. "toma captura" / "captura de pantalla"
  if (lower.includes('captura de pantalla') || lower.includes('toma captura') || lower.includes('toma una captura')) {
    const isFull = lower.includes('completa') || lower.includes('toda');
    const step = await executeAiAgentAction({ action: 'screenshot', mode: isFull ? 'fullpage' : 'visible' });
    return { executed: true, isSearchOrNav: false, step, directReply: `¡Captura tomada, mi Señor! 📸 (${step}).` };
  }

  // 8. "descarga este video" / "baja este video"
  if (lower.includes('descarga este video') || lower.includes('descargar video') || lower.includes('baja este video')) {
    const fmt = lower.includes('mp3') || lower.includes('audio') ? 'mp3' : 'mp4';
    const step = await executeAiAgentAction({ action: 'download_video', format: fmt });
    return { executed: true, isSearchOrNav: false, step, directReply: `Iniciando descarga (${step}).` };
  }

  return { executed: false };
}

function sendAiProgress(statusText) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nc:ai-progress', statusText);
    }
  } catch (e) {}
}

ipcMain.handle('nc:ask-ai', async (_e, { messages, includePageContext, includeAllTabsContext, agentMode = true }) => {
  const executedSteps = [];
  const lastUserMsg = Array.isArray(messages) && messages.length > 0 ? messages[messages.length - 1].content : '';
  let instantResult = null;

  // 1. Si el Modo Agente está activo, verificamos si el usuario pidió buscar o navegar a algo específico
  if (agentMode && lastUserMsg) {
    instantResult = await tryInstantNaturalCommand(lastUserMsg);
    if (instantResult.executed) {
      executedSteps.push(instantResult.step);
      // Si es una acción simple de interfaz (modo libro, captura, descarga), respondemos al instante en 0ms
      if (!instantResult.isSearchOrNav) {
        return {
          ok: true,
          reply: instantResult.directReply,
          executedSteps
        };
      }
      // Si fue una búsqueda o navegación, avisamos al panel que ya abrimos la búsqueda y que ahora el LLM de su PC
      // va a leer los resultados y responderle (¡así la IA de su PC trabaja de verdad sobre lo buscado!)
      sendAiProgress(`⚡ ${instantResult.step} — Leyendo resultados y consultando a tu IA local (${aiConfig.model || 'LLM'})... 🐾`);
      await new Promise((r) => setTimeout(r, 950));
    }
  }

  try {
    // 2. Si el modelo es genérico ('local-model') o queremos asegurar conexión con LM Studio / Ollama activos,
    // verificamos rápidamente si hay un modelo cargado en memoria ('loaded') para que no falle ni se quede quieto
    if (!aiConfig.model || aiConfig.model === 'local-model' || aiConfig.endpoint.includes('127.0.0.1') || aiConfig.endpoint.includes('localhost')) {
      const detected = await scanLocalLLMServers();
      if (detected.length > 0) {
        const srv = detected[0];
        const bestModel = (srv.loadedModels && srv.loadedModels[0]) || srv.models[0];
        if (bestModel && (!aiConfig.model || aiConfig.model === 'local-model' || !srv.models.includes(aiConfig.model))) {
          aiConfig.endpoint = srv.chatUrl;
          aiConfig.model = bestModel;
        }
      }
    }

    let contextBlocks = [];

    if (includePageContext || (instantResult && instantResult.isSearchOrNav)) {
      const view = liveViews.get(state.activeTabId);
      const tab = state.tabs.find((t) => t.id === state.activeTabId);
      if (view && view.webContents && !view.webContents.isDestroyed()) {
        try {
          const extracted = await Promise.race([
            view.webContents.executeJavaScript(`({
              title: document.title || '',
              url: location.href || '',
              selection: window.getSelection ? window.getSelection().toString() : '',
              text: document.body ? document.body.innerText.slice(0, 4200) : ''
            })`),
            new Promise((r) => setTimeout(() => r(null), 1100))
          ]);
          if (extracted && (extracted.title || extracted.text)) {
            contextBlocks.push(
              `[CONTEXTO EN VIVO DE LA PESTAÑA / RESULTADOS DE BÚSQUEDA]\nTítulo: ${extracted.title}\nURL: ${extracted.url}\n` +
              (extracted.selection ? `Texto Seleccionado: ${extracted.selection}\n` : '') +
              `Contenido visible:\n${extracted.text}`
            );
          }
        } catch (e) {}
      } else if (tab) {
        contextBlocks.push(`[PESTAÑA ACTIVA]: ${tab.title} (${tab.url})`);
      }
    }

    if (includeAllTabsContext) {
      const summary = state.groups.map((g) => {
        const gTabs = state.tabs.filter((t) => t.groupId === g.id);
        return `Grupo "${g.name}" (${gTabs.length} pestañas):\n` +
          gTabs.map((t) => `  - [${liveViews.has(t.id) ? 'ACTIVA EN RAM' : 'HIBERNADA 0-RAM'}] ${t.title} -> ${t.url}`).join('\n');
      }).join('\n\n');
      contextBlocks.push(`[MAPA DE TODAS LAS PESTAÑAS Y GRUPOS DEL USUARIO]:\n${summary}`);
    }

    const agentInstructions = agentMode
      ? `\n\n[CAPACIDAD DE AGENTE CONTROLADOR DEL NAVEGADOR]:
Tienes permiso total para controlar el navegador cuando el usuario te pida buscar algo, abrir una web, hacer clic, desplazarte, tomar capturas, activar modo lectura o descargar videos.
${instantResult && instantResult.isSearchOrNav ? `NOTA: Ya ejecutaste en el navegador la acción: "${instantResult.step}". Analiza los resultados del contexto de la página y responde de forma concisa y útil sobre lo que encontraste.` : `Si necesitas ejecutar una acción adicional en el navegador, incluye en tu respuesta una línea con el formato exacto:
[[NC_CMD:{"action":"search","query":"lo que buscas","site":"youtube|brave|github|wikipedia"}]]
[[NC_CMD:{"action":"navigate","url":"https://..."}]]
[[NC_CMD:{"action":"new_tab","url":"https://..."}]]
[[NC_CMD:{"action":"click","text":"texto del botón o enlace"}]]
[[NC_CMD:{"action":"scroll","direction":"down"}]]`}`
      : '';

    const systemMessage = {
      role: 'system',
      content: aiConfig.systemPrompt + agentInstructions + (contextBlocks.length > 0 ? '\n\n' + contextBlocks.join('\n\n') : '')
    };

    const apiMessages = [systemMessage, ...(messages || [])];

    const headers = { 'Content-Type': 'application/json' };
    if (aiConfig.apiKey && aiConfig.apiKey.trim() !== '') {
      headers['Authorization'] = `Bearer ${aiConfig.apiKey.trim()}`;
    }

    sendAiProgress(`🧠 Trabajando con tu IA local (${aiConfig.model})... 🐾`);

    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 45000);

    const response = await fetch(aiConfig.endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: aiConfig.model || 'local-model',
        messages: apiMessages,
        temperature: 0.7,
        max_tokens: 900
      })
    });
    clearTimeout(fetchTimeout);

    if (!response.ok) {
      const errText = await response.text();
      if (instantResult && instantResult.executed) {
        return {
          ok: true,
          reply: `${instantResult.directReply}\n\n*(Nota: Tu servidor LLM devolvió HTTP ${response.status}, verifica que haya un modelo cargado en LM Studio)*`,
          executedSteps
        };
      }
      return {
        ok: false,
        error: `Error HTTP ${response.status} en tu LLM (${aiConfig.model}): ${errText.slice(0, 260)}`
      };
    }

    const data = await response.json();
    let reply =
      data?.choices?.[0]?.message?.content ||
      data?.message?.content ||
      data?.response ||
      JSON.stringify(data);

    // Limpiar bloques <think>...</think> si el modelo local usa razonamiento interno
    if (typeof reply === 'string') {
      reply = reply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    }

    // Extraer y ejecutar cualquier bloque [[NC_CMD:{...}]] generado por el LLM (si no se había ejecutado ya)
    if (agentMode && typeof reply === 'string') {
      const cmdRegex = /\[\[NC_CMD:(\{[\s\S]*?\})\]\]/g;
      let match;
      while ((match = cmdRegex.exec(reply)) !== null) {
        try {
          const cmdObj = JSON.parse(match[1]);
          if (!instantResult || !instantResult.executed) {
            const stepRes = await executeAiAgentAction(cmdObj);
            if (stepRes) executedSteps.push(stepRes);
          }
        } catch (e) {}
      }
      reply = reply.replace(cmdRegex, '').trim();
    }

    return {
      ok: true,
      reply: reply || (instantResult ? instantResult.directReply : 'Listo.'),
      executedSteps
    };
  } catch (err) {
    if (instantResult && instantResult.executed) {
      return {
        ok: true,
        reply: instantResult.directReply,
        executedSteps
      };
    }
    return {
      ok: false,
      error: `No pude recibir respuesta a tiempo de ${aiConfig.endpoint} (${err.name === 'AbortError' ? 'Tiempo de espera agotado en el modelo local' : err.message}). Verifica que tu modelo esté cargado en LM Studio.`
    };
  }
});

// ============================================================================
// 7. MOTOR DE AUTOMATIZACIÓN, BOT API (:9333) Y DEVTOOLS PARA PROGRAMADORES
// ============================================================================

const BOT_API_PORT = 9333;
const CDP_PORT = 9222;
let botServer = null;

/**
 * Ejecuta una acción de bot sobre la pestaña activa o la pestaña indicada por tabId
 */
async function executeBotCommand(payload = {}) {
  const {
    action = 'eval',
    tabId = null,
    url = null,
    groupId = null,
    selector = '',
    value = '',
    code = '',
    timeoutMs = 5000
  } = payload;

  if (action === 'status') {
    return {
      ok: true,
      botApiPort: BOT_API_PORT,
      cdpPort: CDP_PORT,
      cdpEndpoint: `http://127.0.0.1:${CDP_PORT}`,
      botEndpoint: `http://127.0.0.1:${BOT_API_PORT}`,
      activeGroupId: state.activeGroupId,
      activeTabId: state.activeTabId,
      liveCount: liveViews.size,
      totalTabs: state.tabs.length,
      groups: state.groups,
      tabs: state.tabs.map((t) => ({
        id: t.id,
        groupId: t.groupId,
        title: t.title,
        url: t.url,
        hibernated: !liveViews.has(t.id)
      }))
    };
  }

  if (action === 'open' || action === 'new-tab') {
    const newTab = await createNewTab({
      url: url || 'https://search.brave.com',
      groupId: groupId || state.activeGroupId,
      switchTo: payload.switchTo !== false
    });
    return { ok: true, tab: newTab };
  }

  const targetId = tabId || state.activeTabId;
  const tab = state.tabs.find((t) => t.id === targetId);
  if (!tab) {
    return { ok: false, error: 'No se encontró la pestaña objetivo.' };
  }

  // Si la pestaña estaba hibernada, la despertamos automáticamente para que el bot pueda operar en ella
  const view = await ensureTabAwake(tab);
  const wc = view.webContents;

  if (action === 'navigate' && url) {
    const resolved = resolveInputToUrl(url);
    tab.url = resolved;
    tab.scrollY = 0;
    state.overlayOpen = false;
    try {
      // No bloquear eternamente si un sitio pesado (ej. YouTube o portales con streaming) tarda en disparar 'load':
      // esperamos hasta que el DOM inicial esté listo o máximo 1.8 segundos para responder al instante.
      await Promise.race([
        wc.loadURL(resolved),
        new Promise((resolve) => {
          wc.once('dom-ready', resolve);
          setTimeout(resolve, 1800);
        })
      ]);
    } catch (e) {
      // ERR_ABORTED (-3) ocurre normalmente cuando sitios como YouTube redirigen internamente durante la carga
      if (!String(e.message || '').includes('ERR_ABORTED')) {
        // Ignorar errores menores de subrecursos para no abortar el flujo del bot/agente
      }
    }
    updateActiveViewLayout();
    saveSessionToDisk();
    broadcastState();
    return { ok: true, url: wc.getURL() || resolved };
  }

  if (action === 'click') {
    const res = await wc.executeJavaScript(`
      (() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { ok: false, error: 'Selector no encontrado: ' + ${JSON.stringify(selector)} };
        el.scrollIntoView({ behavior: 'instant', block: 'center' });
        el.click();
        return { ok: true, tagName: el.tagName, text: (el.innerText || '').slice(0, 120) };
      })()
    `);
    return res;
  }

  if (action === 'type' || action === 'fill') {
    const res = await wc.executeJavaScript(`
      (() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { ok: false, error: 'Selector no encontrado: ' + ${JSON.stringify(selector)} };
        el.focus();
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: el.value };
      })()
    `);
    return res;
  }

  if (action === 'wait') {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = await wc.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (found) return { ok: true, found: true, elapsedMs: Date.now() - start };
      await new Promise((r) => setTimeout(r, 150));
    }
    return { ok: false, error: `Timeout esperando selector: ${selector}` };
  }

  if (action === 'scrape') {
    const data = await wc.executeJavaScript(`
      (() => {
        const sel = ${JSON.stringify(selector)};
        if (sel) {
          const els = Array.from(document.querySelectorAll(sel));
          return els.map(e => ({
            text: (e.innerText || e.textContent || '').trim(),
            href: e.href || null,
            value: e.value || null,
            html: e.innerHTML.slice(0, 500)
          }));
        }
        return {
          title: document.title,
          url: location.href,
          links: Array.from(document.querySelectorAll('a[href]')).slice(0, 100).map(a => ({ text: a.innerText.trim(), href: a.href })),
          inputs: Array.from(document.querySelectorAll('input, textarea, button, select')).slice(0, 100).map(i => ({
            tag: i.tagName.toLowerCase(),
            type: i.type || '',
            id: i.id ? '#' + i.id : '',
            name: i.name || '',
            placeholder: i.placeholder || '',
            text: (i.innerText || i.value || '').trim().slice(0, 60)
          })),
          textPreview: (document.body ? document.body.innerText : '').slice(0, 5000)
        };
      })()
    `);
    return { ok: true, data };
  }

  if (action === 'cookies') {
    const ses = getActiveSession();
    const cookies = await ses.cookies.get({ url: tab.url });
    return { ok: true, cookies };
  }

  // Por defecto: 'eval' (ejecuta cualquier JS asíncrono o síncrono en el DOM de la página)
  const evalResult = await wc.executeJavaScript(`
    (async () => {
      ${code}
    })()
  `);
  return { ok: true, result: evalResult };
}

function startLocalBotServer() {
  if (botServer) return;
  botServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const urlObj = new URL(req.url, `http://127.0.0.1:${BOT_API_PORT}`);

    if (req.method === 'GET' && (urlObj.pathname === '/' || urlObj.pathname === '/bot/status')) {
      const st = await executeBotCommand({ action: 'status' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(st, null, 2));
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', async () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          // Mapear ruta /bot/<accion> si no viene en el JSON
          const routeAction = urlObj.pathname.replace(/^\/bot\/?/, '').trim();
          if (routeAction && !parsed.action) {
            parsed.action = routeAction;
          }
          const result = await executeBotCommand(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result, null, 2));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Endpoint no encontrado. Usa GET /bot/status o POST /bot/{open,navigate,click,type,wait,scrape,eval,cookies}' }));
  });

  botServer.on('error', (err) => {
    console.warn('[NC Bot Server] Puerto 9333 ocupado o no disponible:', err.message);
  });

  botServer.listen(BOT_API_PORT, '127.0.0.1', () => {
    console.log(`[NC Bot Server] API para Programadores activa en http://127.0.0.1:${BOT_API_PORT} (CDP en :${CDP_PORT})`);
  });
}

ipcMain.handle('nc:toggle-devtools', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab) return false;
  const view = await ensureTabAwake(tab);
  if (view && view.webContents && !view.webContents.isDestroyed()) {
    if (view.webContents.isDevToolsOpened()) {
      view.webContents.closeDevTools();
    } else {
      view.webContents.openDevTools({ mode: 'detach' });
    }
    return true;
  }
  return false;
});

ipcMain.handle('nc:run-bot-action', async (_e, payload) => {
  try {
    return await executeBotCommand(payload);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('nc:get-bot-status', async () => {
  return await executeBotCommand({ action: 'status' });
});

// ============================================================================
// 7.5. MENÚ CONTEXTUAL DE PESTAÑAS, DESCARGADOR DE VIDEOS, CAPTURAS Y MODO LECTURA
// ============================================================================

/**
 * Menú de clic derecho sobre cualquier pestaña de la barra:
 * - Cerrar pestaña
 * - Cerrar todas las demás pestañas (del grupo)
 * - Cerrar todas las pestañas de abajo / a la derecha
 * - Hibernar esta pestaña o todas las demás a 0 MB
 * - Duplicar pestaña / Copiar enlace
 */
ipcMain.handle('nc:show-tab-context-menu', async (_e, tabId, selectedIds = []) => {
  const targetTab = state.tabs.find((t) => t.id === tabId);
  if (!targetTab) return false;

  const groupTabs = state.tabs.filter((t) => t.groupId === targetTab.groupId);
  const idxInGroup = groupTabs.findIndex((t) => t.id === tabId);
  const tabsBelow = idxInGroup >= 0 ? groupTabs.slice(idxInGroup + 1) : [];
  const otherTabsInGroup = groupTabs.filter((t) => t.id !== tabId);

  const multiItems = Array.isArray(selectedIds) && selectedIds.length > 1
    ? [
        {
          label: `🗑️ Cerrar ${selectedIds.length} pestañas seleccionadas`,
          click: async () => {
            const idsSet = new Set(selectedIds);
            for (const id of idsSet) {
              await hibernateTabById(id);
            }
            state.tabs = state.tabs.filter((t) => !idsSet.has(t.id));
            if (state.tabs.length === 0) {
              await createNewTab({ url: NEWTAB_URL, groupId: targetTab.groupId, switchTo: true });
              return;
            }
            if (idsSet.has(state.activeTabId)) {
              const fallback = state.tabs.find((t) => t.groupId === targetTab.groupId) || state.tabs[0];
              await switchToTab(fallback.id);
            } else {
              saveSessionToDisk();
              broadcastState();
            }
          }
        },
        {
          label: `❄️ Hibernar ${selectedIds.length} seleccionadas (0 MB RAM)`,
          click: async () => {
            for (const id of selectedIds) {
              if (id !== state.activeTabId) await hibernateTabById(id);
            }
            broadcastState();
          }
        },
        { type: 'separator' }
      ]
    : [];

  const targetGroupObj = state.groups.find((g) => g.id === targetTab.groupId);
  const groupSubgroups = (targetGroupObj && Array.isArray(targetGroupObj.subgroups)) ? targetGroupObj.subgroups : [];
  const targetIdsForMove = (Array.isArray(selectedIds) && selectedIds.length > 1) ? selectedIds : [tabId];

  const subgroupMenuItems = [
    ...groupSubgroups.map((s) => ({
      label: `🏷️ ${s.name}${targetTab.subgroupId === s.id && targetIdsForMove.length === 1 ? ' ✓' : ''}`,
      click: () => {
        const setIds = new Set(targetIdsForMove);
        state.tabs.forEach((t) => {
          if (setIds.has(t.id)) t.subgroupId = s.id;
        });
        saveSessionToDisk();
        broadcastState();
      }
    })),
    {
      label: '📤 Sin división (parte superior del grupo)',
      click: () => {
        const setIds = new Set(targetIdsForMove);
        state.tabs.forEach((t) => {
          if (setIds.has(t.id)) t.subgroupId = '';
        });
        saveSessionToDisk();
        broadcastState();
      }
    },
    { type: 'separator' },
    {
      label: '📅 Crear divisiones Lunes a Domingo en este grupo',
      click: () => {
        if (!targetGroupObj) return;
        if (!Array.isArray(targetGroupObj.subgroups)) targetGroupObj.subgroups = [];
        const days = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sabado', 'domingo'];
        days.forEach((d, i) => {
          if (!targetGroupObj.subgroups.some((x) => x.name.toLowerCase() === d)) {
            targetGroupObj.subgroups.push({
              id: 'sub-day-' + Date.now() + '-' + i,
              name: d,
              color: getDefaultSubgroupColor(d, i)
            });
          }
        });
        saveSessionToDisk();
        broadcastState();
      }
    }
  ];

  const moveGroupMenuItems = state.groups.map((g) => ({
    label: `${g.icon || '📁'} ${g.name}${g.id === targetTab.groupId ? ' (Actual)' : ''}`,
    click: async () => {
      const setIds = new Set(targetIdsForMove);
      for (const t of state.tabs) {
        if (setIds.has(t.id)) {
          if (t.groupId !== g.id) t.subgroupId = '';
          t.groupId = g.id;
          if (g.id !== state.activeGroupId && t.id !== state.activeTabId) {
            await hibernateTabById(t.id);
          }
        }
      }
      saveSessionToDisk();
      broadcastState();
    }
  }));

  const template = [
    ...multiItems,
    {
      label: `📂 Mover ${targetIdsForMove.length > 1 ? targetIdsForMove.length + ' pestañas ' : ''}a División / Subgrupo`,
      submenu: subgroupMenuItems
    },
    {
      label: `📁 Mover ${targetIdsForMove.length > 1 ? targetIdsForMove.length + ' pestañas ' : ''}a otro Grupo`,
      submenu: moveGroupMenuItems
    },
    { type: 'separator' },
    {
      label: '❄️ Hibernar esta pestaña ahora (0 MB RAM)',
      enabled: liveViews.has(tabId),
      click: async () => {
        await hibernateTabById(tabId);
        updateActiveViewLayout();
        broadcastState();
      }
    },
    {
      label: '❄️ Hibernar todas las demás pestañas a 0 MB',
      click: async () => {
        for (const [liveId] of Array.from(liveViews.entries())) {
          if (liveId !== tabId) await hibernateTabById(liveId);
        }
        broadcastState();
      }
    },
    { type: 'separator' },
    {
      label: '📑 Duplicar pestaña',
      click: async () => {
        await createNewTab({ url: targetTab.url, groupId: targetTab.groupId, switchTo: true });
      }
    },
    {
      label: '🔗 Copiar enlace de la pestaña',
      click: () => {
        clipboard.writeText(targetTab.url || '');
      }
    },
    { type: 'separator' },
    {
      label: `⏬ Cerrar pestañas de abajo / derecha (${tabsBelow.length})`,
      enabled: tabsBelow.length > 0,
      click: async () => {
        const idsToRemove = new Set(tabsBelow.map((t) => t.id));
        for (const id of idsToRemove) {
          await hibernateTabById(id);
        }
        state.tabs = state.tabs.filter((t) => !idsToRemove.has(t.id));
        if (idsToRemove.has(state.activeTabId)) {
          await switchToTab(tabId);
        } else {
          saveSessionToDisk();
          broadcastState();
        }
      }
    },
    {
      label: `🧹 Cerrar todas menos esta (${otherTabsInGroup.length})`,
      enabled: otherTabsInGroup.length > 0,
      click: async () => {
        const idsToRemove = new Set(otherTabsInGroup.map((t) => t.id));
        for (const id of idsToRemove) {
          await hibernateTabById(id);
        }
        state.tabs = state.tabs.filter((t) => !idsToRemove.has(t.id));
        await switchToTab(tabId);
      }
    },
    {
      label: '✕ Cerrar esta pestaña',
      click: async () => {
        const idx = state.tabs.findIndex((t) => t.id === tabId);
        if (idx === -1) return;
        await hibernateTabById(tabId);
        state.tabs.splice(idx, 1);
        if (state.tabs.length === 0) {
          await createNewTab({ groupId: state.activeGroupId, switchTo: true });
        } else if (state.activeTabId === tabId) {
          const rem = state.tabs.filter((t) => t.groupId === targetTab.groupId);
          const next = rem.length > 0 ? rem[rem.length - 1] : state.tabs[0];
          await switchToTab(next.id);
        } else {
          saveSessionToDisk();
          broadcastState();
        }
      }
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  menu.popup({ window: mainWindow });
  return true;
});

/**
 * Descargador Universal de Videos + Gestor Completo de Descargas:
 * - Usa `python -m yt_dlp` actualizado con `--no-check-certificates`, `--js-runtimes node` y `-c` (continue/resume)
 *   más la ruta de `ffmpeg` detectada automáticamente para unir video HD + audio o extraer MP3.
 * - Si es un archivo MP4/WebM directo, usa el gestor de Chromium si yt-dlp no aplica.
 * - Guarda cada descarga en el historial con su enlace original (`url` y `pageUrl`) para poder rastrearla,
 *   pausarla, reanudarla o reintentarla en 1 clic si llega a fallar.
 */
function findFfmpegDir() {
  const candidates = [
    'C:\\Users\\gohan\\Documents\\IAAUDIO\\ffmpeg_extract\\ffmpeg-7.1.1-essentials_build\\bin',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links')
  ];
  for (const dir of candidates) {
    try {
      if (dir && fs.existsSync(path.join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'))) {
        return dir;
      }
    } catch (e) {}
  }
  return null;
}

function sanitizeFilename(raw) {
  return String(raw || 'Video')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 95) || 'Video';
}

/**
 * Exporta las cookies activas en memoria de la sesión actual de Browser NC en formato Netscape
 * para que yt-dlp y ffmpeg descarguen con los mismos tokens/CF_Clearance del reproductor sin pedir login.
 */
async function exportLiveCookiesForDomain(targetUrl) {
  try {
    const ses = getActiveSession();
    const allCookies = await ses.cookies.get({});
    if (!allCookies || allCookies.length === 0) return { cookieFilePath: null, cookieHeader: '' };

    let targetHost = '';
    try {
      targetHost = new URL(targetUrl).hostname.replace(/^www\./, '');
    } catch (e) {}

    const lines = ['# Netscape HTTP Cookie File'];
    const headerPairs = [];

    for (const c of allCookies) {
      const dom = String(c.domain || '');
      const flag = dom.startsWith('.') ? 'TRUE' : 'FALSE';
      const pathStr = c.path || '/';
      const secure = c.secure ? 'TRUE' : 'FALSE';
      const exp = c.expirationDate ? Math.floor(c.expirationDate) : Math.floor(Date.now() / 1000) + 86400;
      lines.push(`${dom}\t${flag}\t${pathStr}\t${secure}\t${exp}\t${c.name}\t${c.value}`);

      if (targetHost && dom.replace(/^\./, '').endsWith(targetHost)) {
        headerPairs.push(`${c.name}=${c.value}`);
      }
    }

    const cookieFilePath = path.join(USER_DATA_DIR, 'nc-live-cookies.txt');
    fs.writeFileSync(cookieFilePath, lines.join('\n') + '\n', 'utf8');
    return { cookieFilePath, cookieHeader: headerPairs.join('; ') };
  } catch (e) {
    return { cookieFilePath: null, cookieHeader: '' };
  }
}

async function startSmartVideoDownload({ pageUrl, videoSrc, title, format = 'mp4', sender = null, existingRecordId = null }) {
  const downloadsDir = getSafeConfiguredDownloadsDir();

  const notify = (msg) => {
    try {
      if (sender && !sender.isDestroyed()) {
        sender.send('nc:video-download-progress', msg);
      }
    } catch (e) {}
  };

  // 1. Revisar el Sniffer de Red de esta pestaña para ver si capturamos el stream real (.m3u8, .mpd, .mp4)
  const wcId = sender && !sender.isDestroyed() ? sender.id : null;
  const sniffedList = (wcId && tabDetectedStreams.get(wcId)) || [];
  const bestSniffed = sniffedList.length > 0 ? sniffedList[0] : null;

  const targetUrl = pageUrl || videoSrc || (bestSniffed ? bestSniffed.url : '');
  if (!targetUrl) {
    notify('❌ No se detectó URL de video');
    return { ok: false, error: 'Sin URL de video' };
  }

  let record = existingRecordId ? downloadItems.find((d) => d.id === existingRecordId) : null;
  const dlId = record ? record.id : 'dl-' + Date.now() + '-' + Math.floor(Math.random() * 1000);

  const cleanTitle = sanitizeFilename(
    String(title || 'Video descargado').replace(/\s*-\s*(YouTube|XHamster|XVideos|Pornhub|Twitch).*$/i, '')
  );

  const desiredVideoFilename = `${cleanTitle}.${format.toLowerCase()}`;
  const originHost = extractSiteHost(pageUrl || targetUrl);
  const resolvedVideo = !record
    ? resolveDownloadTargetFile(downloadsDir, desiredVideoFilename, { askUser: true, originHost })
    : { canceled: false, fileName: path.basename(record.savePath), savePath: record.savePath };
  if (resolvedVideo.canceled) {
    notify('⚠️ Descarga cancelada');
    return { ok: false, canceled: true };
  }

  const chosenTargetDir = path.dirname(resolvedVideo.savePath);

  if (!record) {
    record = {
      id: dlId,
      title: resolvedVideo.fileName,
      url: targetUrl,
      pageUrl: pageUrl || targetUrl,
      videoSrc: videoSrc || (bestSniffed ? bestSniffed.url : ''),
      sniffedType: bestSniffed ? bestSniffed.type : '',
      format: format.toUpperCase(),
      savePath: resolvedVideo.savePath,
      targetDir: chosenTargetDir,
      progress: 0,
      speedText: 'Capturando stream en vivo...',
      status: 'downloading',
      error: '',
      engine: 'coccoc-hybrid',
      timestamp: Date.now()
    };
    downloadItems.unshift(record);
  } else {
    record.status = 'downloading';
    record.error = '';
    record.speedText = 'Reanudando captura...';
    record.targetDir = chosenTargetDir;
  }

  saveDownloadsHistory();
  broadcastDownloads();
  openRecentDownloadsPopover(true);
  notify(`⏳ Capturando (${format.toUpperCase()})...`);

  const ffmpegDir = findFfmpegDir();
  const ffmpegBin = ffmpegDir ? path.join(ffmpegDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg') : 'ffmpeg';
  const userAgent = (sender && !sender.isDestroyed() ? sender.getUserAgent() : '') ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';
  const { cookieFilePath, cookieHeader } = await exportLiveCookiesForDomain(pageUrl || targetUrl);

  const isYoutube = /youtube\.com|youtu\.be/i.test(targetUrl);
  const directMediaUrl =
    (videoSrc && /^https?:\/\//i.test(videoSrc) && /\.(mp4|webm|mov)(\?|$)/i.test(videoSrc) ? videoSrc : null) ||
    (bestSniffed && bestSniffed.type === 'direct' ? bestSniffed.url : null);
  const hlsOrDashUrl =
    (bestSniffed && (bestSniffed.type === 'hls' || bestSniffed.type === 'dash') ? bestSniffed.url : null) ||
    (videoSrc && /\.(m3u8|mpd)(\?|$)/i.test(videoSrc) ? videoSrc : null);

  // Función auxiliar Nivel 2: Descarga directa de stream HLS (.m3u8) o DASH (.mpd) con FFmpeg inyectando cabeceras de la pestaña y metadatos de origen
  const runFfmpegStreamRip = (streamUrl) => {
    const outFile = record.savePath || path.join(downloadsDir, `${cleanTitle}.${format.toLowerCase()}`);
    record.savePath = outFile;
    record.title = path.basename(outFile);
    record.speedText = 'Ensamblando stream HLS/MP4 en vivo...';
    broadcastDownloads();

    const headersList = [
      `User-Agent: ${userAgent}`,
      `Referer: ${pageUrl || targetUrl}`
    ];
    if (cookieHeader) headersList.push(`Cookie: ${cookieHeader}`);
    const headerArg = headersList.join('\r\n') + '\r\n';

    const originMetaComment = `Descargado desde: ${pageUrl || targetUrl} | Stream: ${streamUrl}`;
    const ffArgs = [
      '-y',
      '-headers', headerArg,
      '-i', streamUrl,
      '-metadata', `comment=${originMetaComment}`,
      '-metadata', `description=${pageUrl || targetUrl}`,
      ...(format.toLowerCase() === 'mp3'
        ? ['-vn', '-acodec', 'libmp3lame', '-q:a', '2', outFile]
        : ['-c', 'copy', '-bsf:a', 'aac_adtstoasc', outFile])
    ];

    try {
      const ffProc = spawn(ffmpegBin, ffArgs, { windowsHide: true });
      activeDownloadHandles.set(dlId, { type: 'ffmpeg', proc: ffProc });
      let totalDurationSec = 0;

      const onFfData = (chunk) => {
        const txt = chunk.toString();
        const durMatch = txt.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (durMatch) {
          totalDurationSec = parseInt(durMatch[1], 10) * 3600 + parseInt(durMatch[2], 10) * 60 + parseFloat(durMatch[3]);
        }
        const timeMatch = txt.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (timeMatch) {
          const curSec = parseInt(timeMatch[1], 10) * 3600 + parseInt(timeMatch[2], 10) * 60 + parseFloat(timeMatch[3]);
          if (totalDurationSec > 0) {
            const pct = Math.min(99, Math.round((curSec / totalDurationSec) * 100));
            record.progress = pct;
            record.speedText = `Capturando stream: ${pct}%`;
            notify(`⬇️ ${pct}%`);
          } else {
            record.progress = Math.min(95, (record.progress || 10) + 2);
            record.speedText = `Capturando (${Math.floor(curSec)}s)...`;
            notify(`⬇️ ${Math.floor(curSec)}s`);
          }
          broadcastDownloads();
        }
      };

      ffProc.stdout.on('data', onFfData);
      ffProc.stderr.on('data', onFfData);

      ffProc.on('close', (code) => {
        activeDownloadHandles.delete(dlId);
        if (record.status === 'paused') return;
        if (code === 0 && fs.existsSync(outFile)) {
          record.status = 'completed';
          record.progress = 100;
          try {
            record.totalBytes = fs.statSync(outFile).size;
            record.receivedBytes = record.totalBytes;
          } catch (e) {}
          record.speedText = record.totalBytes >= 1048576
            ? `${(record.totalBytes / 1048576).toFixed(1)} MB`
            : 'Stream listo';
          writeDownloadOriginMetadata(outFile, { sourceUrl: streamUrl, pageUrl: pageUrl || targetUrl, title: record.title });
          notify('✅ ¡Guardado!');
          openRecentDownloadsPopover(true);
        } else {
          record.status = 'failed';
          record.error = `Stream cerrado (${code})`;
          record.speedText = 'Falló captura (Clic en Reintentar)';
          notify('⚠️ Falló captura');
        }
        saveDownloadsHistory();
        broadcastDownloads();
      });
    } catch (e) {
      record.status = 'failed';
      record.error = e.message;
      saveDownloadsHistory();
      broadcastDownloads();
    }
  };

  // A) Si NO es YouTube, es MP4 y ya interceptamos un archivo .mp4/.webm directo en el reproductor -> Descarga instantánea por Chromium (usa la misma conexión y cookies de la pestaña)
  if (!isYoutube && format.toLowerCase() === 'mp4' && directMediaUrl && sender && !sender.isDestroyed()) {
    // Eliminamos el registro temporal porque `will-download` creará el registro oficial de Chromium con bytes exactos
    downloadItems = downloadItems.filter((d) => d.id !== dlId);
    sender.downloadURL(directMediaUrl);
    notify('⚡ Descargando stream directo...');
    return { ok: true, id: dlId, downloadsDir };
  }

  // B) Si NO es YouTube y ya interceptamos el manifiesto HLS (.m3u8) o DASH (.mpd) en vivo (ej. XHamster, Luxury, Anime, etc.) -> Lo ensamblamos directo con FFmpeg o yt-dlp sobre el stream interceptado
  if (!isYoutube && hlsOrDashUrl && ffmpegDir) {
    runFfmpegStreamRip(hlsOrDashUrl);
    return { ok: true, id: dlId, downloadsDir };
  }

  // C) Motor Universal yt-dlp (auto-descarga binario portable oficial si no existe, sin requerir Python)
  async function ensureYtDlpCommand() {
    const isWin = process.platform === 'win32';
    const binDir = path.join(app.getPath('userData'), 'bin');
    const localBin = path.join(binDir, isWin ? 'yt-dlp.exe' : 'yt-dlp');

    if (fs.existsSync(localBin) && fs.statSync(localBin).size > 1024 * 1024) {
      return { cmd: localBin, prefixArgs: [] };
    }

    // Descargar binario portable oficial de yt-dlp una sola vez
    try {
      fs.mkdirSync(binDir, { recursive: true });
      const dlUrl = isWin
        ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
        : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
      record.speedText = 'Preparando motor de video (1ª vez)...';
      notify('⬇️ Preparando motor de video (solo 1ª vez)...');
      broadcastDownloads();

      const tmpFile = `${localBin}.tmp`;
      await new Promise((resolve, reject) => {
        const fetchWithRedirect = (urlStr, redirectsLeft = 6) => {
          if (redirectsLeft <= 0) return reject(new Error('Demasiadas redirecciones'));
          const mod = urlStr.startsWith('https') ? https : http;
          const req = mod.get(urlStr, { headers: { 'User-Agent': 'Browser-NC' }, timeout: 30000 }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
              res.resume();
              return fetchWithRedirect(res.headers.location, redirectsLeft - 1);
            }
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`HTTP ${res.statusCode}`));
            }
            const out = fs.createWriteStream(tmpFile);
            res.pipe(out);
            out.on('finish', () => out.close(() => resolve()));
            out.on('error', (err) => { try { fs.unlinkSync(tmpFile); } catch (_) {} reject(err); });
          });
          req.on('error', reject);
          req.on('timeout', () => { req.destroy(); reject(new Error('Timeout descargando yt-dlp')); });
        };
        fetchWithRedirect(dlUrl);
      });

      fs.renameSync(tmpFile, localBin);
      if (!isWin) {
        try { fs.chmodSync(localBin, 0o755); } catch (_) {}
      }
      return { cmd: localBin, prefixArgs: [] };
    } catch (_) {
      // Fallback a python -m yt_dlp si no se pudo descargar el binario portable
      return { cmd: isWin ? 'python' : 'python3', prefixArgs: ['-m', 'yt_dlp'] };
    }
  }

  const ytRunner = await ensureYtDlpCommand();
  const baseFlags = [
    ...ytRunner.prefixArgs,
    '--no-check-certificates',
    '--js-runtimes',
    'node',
    '--newline',
    '-c',
    '--no-playlist',
    '--user-agent',
    userAgent,
    '--referer',
    pageUrl || targetUrl,
    '--print',
    'after_move:filepath'
  ];
  if (cookieFilePath && fs.existsSync(cookieFilePath)) {
    baseFlags.push('--cookies', cookieFilePath);
  }
  if (ffmpegDir) {
    baseFlags.push('--ffmpeg-location', ffmpegDir);
  }

  // Respetar siempre la ruta y nombre exactos elegidos en resolveDownloadTargetFile (tanto en modo Guardar Como como en Automático)
  const outputTemplate = record.savePath || path.join(downloadsDir, `${cleanTitle}.${format.toLowerCase()}`);
  const prefQ = String(state.downloadQuality || 'best');
  const heightFilter = prefQ === '1080' ? '[height<=1080]' : prefQ === '720' ? '[height<=720]' : prefQ === '480' ? '[height<=480]' : '';
  const formatFlags =
    format.toLowerCase() === 'mp3'
      ? ['-x', '--audio-format', 'mp3', '-o', outputTemplate, targetUrl]
      : ['-f', `bestvideo${heightFilter}[ext=mp4]+bestaudio[ext=m4a]/best${heightFilter}[ext=mp4]/best${heightFilter}/best`, '--merge-output-format', 'mp4', '-o', outputTemplate, targetUrl];

  const fullArgs = [...baseFlags, ...formatFlags];

  try {
    const proc = spawn(ytRunner.cmd, fullArgs, { windowsHide: true });
    activeDownloadHandles.set(dlId, { type: 'ytdlp', proc });

    const parseOutput = (chunk) => {
      const text = chunk.toString();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        if (/^[A-Za-z]:\\/.test(line) || line.startsWith('/')) {
          record.savePath = line;
          record.title = path.basename(line);
        }
        const matchPct = line.match(/(\d+(?:\.\d+)?)%/);
        if (matchPct) {
          const pct = Math.min(99.9, parseFloat(matchPct[1]));
          record.progress = Math.round(pct);
          const speedMatch = line.match(/at\s+([0-9.]+[A-Za-z/]+)/i);
          const etaMatch = line.match(/ETA\s+([0-9:]+)/i);
          record.speedText = `${pct.toFixed(1)}%` + (speedMatch ? ` · ${speedMatch[1]}` : '') + (etaMatch ? ` (ETA ${etaMatch[1]})` : '');
          notify(`⬇️ ${pct.toFixed(0)}%`);
          broadcastDownloads();
        }
      }
    };

    proc.stdout.on('data', parseOutput);
    proc.stderr.on('data', parseOutput);

    proc.on('error', (err) => {
      activeDownloadHandles.delete(dlId);
      if (hlsOrDashUrl && ffmpegDir) {
        runFfmpegStreamRip(hlsOrDashUrl);
      } else if ((directMediaUrl || videoSrc) && sender && !sender.isDestroyed()) {
        downloadItems = downloadItems.filter((d) => d.id !== dlId);
        sender.downloadURL(directMediaUrl || videoSrc);
        notify('✅ Descargando stream directo...');
      } else {
        record.status = 'failed';
        record.error = err.message;
        record.speedText = 'Falló motor (Clic en Reintentar)';
        notify('❌ Error al lanzar descargador');
        saveDownloadsHistory();
        broadcastDownloads();
      }
    });

    proc.on('close', (code) => {
      activeDownloadHandles.delete(dlId);
      if (record.status === 'paused') {
        saveDownloadsHistory();
        broadcastDownloads();
        return;
      }

      if (code === 0) {
        record.status = 'completed';
        record.progress = 100;
        if (record.savePath && fs.existsSync(record.savePath)) {
          try {
            record.totalBytes = fs.statSync(record.savePath).size;
            record.receivedBytes = record.totalBytes;
          } catch (e) {}
          writeDownloadOriginMetadata(record.savePath, { sourceUrl: targetUrl, pageUrl: pageUrl || targetUrl, title: record.title });
        }
        record.speedText = record.totalBytes >= 1048576
          ? `${(record.totalBytes / 1048576).toFixed(1)} MB`
          : '¡Completado!';
        notify('✅ ¡Guardado!');
        saveDownloadsHistory();
        broadcastDownloads();
        openRecentDownloadsPopover(true);
      } else if (hlsOrDashUrl && ffmpegDir) {
        // Fallback automático al Sniffer HLS/DASH si yt-dlp no conocía la página
        runFfmpegStreamRip(hlsOrDashUrl);
      } else if ((directMediaUrl || videoSrc) && sender && !sender.isDestroyed()) {
        downloadItems = downloadItems.filter((d) => d.id !== dlId);
        sender.downloadURL(directMediaUrl || videoSrc);
        notify('✅ Descargando archivo directo...');
      } else {
        record.status = 'failed';
        record.error = `Código de salida ${code}`;
        record.speedText = 'Reproduce el video 2s y pulsa Reintentar';
        notify('⚠️ Reproduce 2s el video y reintenta');
        saveDownloadsHistory();
        broadcastDownloads();
      }
    });

    return { ok: true, id: dlId, downloadsDir };
  } catch (err) {
    record.status = 'failed';
    record.error = err.message;
    record.speedText = 'Error al iniciar';
    saveDownloadsHistory();
    broadcastDownloads();
    return { ok: false, error: err.message };
  }
}

ipcMain.on('nc:trigger-video-download', (event, payload) => {
  startSmartVideoDownload({
    ...payload,
    sender: event.sender
  });
});

ipcMain.handle('nc:download-current-video', async (_e, format = 'mp4') => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  const view = liveViews.get(state.activeTabId);
  if (!tab) return { ok: false, error: 'No hay pestaña activa' };
  const pageUrl = (view && view.webContents && !view.webContents.isDestroyed())
    ? view.webContents.getURL()
    : tab.url;
  return startSmartVideoDownload({
    pageUrl,
    videoSrc: '',
    title: tab.title,
    format,
    sender: view ? view.webContents : null
  });
});

// --- IPC Handlers del Gestor de Descargas (Minimizado & Completo) ---

ipcMain.handle('nc:get-downloads', () => {
  return buildDownloadsPayload();
});

function buildDownloadsPayload() {
  const activeList = downloadItems.filter((d) => d.status === 'downloading');
  const overallPercent = activeList.length > 0
    ? Math.round(activeList.reduce((acc, d) => acc + (Number(d.progress) || 0), 0) / activeList.length)
    : 0;
  const activeView = liveViews.get(state.activeTabId);
  const wcId = activeView && activeView.webContents && !activeView.webContents.isDestroyed() ? activeView.webContents.id : null;
  const detectedStreams = (wcId && tabDetectedStreams.get(wcId)) || [];
  const incompleteVideos = Object.values(videoResumeMap || {})
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 40);
  return {
    downloadsDir: state.downloadsDir || app.getPath('downloads'),
    askWhereToSaveDownloads: Boolean(state.askWhereToSaveDownloads),
    downloadQuality: state.downloadQuality || 'best',
    smartVideoResume: state.smartVideoResume !== false,
    detectedStreams,
    incompleteVideos,
    activeCount: activeList.length,
    overallPercent,
    items: downloadItems
  };
}

let _saveVideoResumeTimer = null;
function loadVideoResumeData() {
  try {
    if (fs.existsSync(VIDEO_RESUME_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VIDEO_RESUME_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        videoResumeMap = parsed;
      }
    }
  } catch (e) {
    videoResumeMap = {};
  }
}

function saveVideoResumeData(immediate = false) {
  if (state.incognitoMode) return;
  const writeNow = () => {
    try {
      const entries = Object.values(videoResumeMap || {})
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 250);
      const trimmed = {};
      for (const item of entries) {
        if (item && item.key) trimmed[item.key] = item;
      }
      videoResumeMap = trimmed;
      fs.writeFileSync(VIDEO_RESUME_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
    } catch (e) {}
  };
  if (immediate) {
    if (_saveVideoResumeTimer) clearTimeout(_saveVideoResumeTimer);
    writeNow();
    return;
  }
  if (_saveVideoResumeTimer) clearTimeout(_saveVideoResumeTimer);
  _saveVideoResumeTimer = setTimeout(writeNow, 1200);
}

ipcMain.handle('nc:video-resume-get', (_e, key) => {
  if (state.smartVideoResume === false || !key) return null;
  return videoResumeMap[key] || null;
});

ipcMain.on('nc:video-resume-save', (_e, payload = {}) => {
  if (state.smartVideoResume === false) return;
  const { key, url, title, host, time, duration } = payload;
  if (!key || !duration || duration < 40) return;
  // Si ya se vio hasta el final (>= 95% o faltan <= 15s), lo quitamos de incompletos
  if (time >= duration - 15 || time / duration >= 0.95) {
    if (videoResumeMap[key]) {
      delete videoResumeMap[key];
      saveVideoResumeData();
      broadcastDownloads();
    }
    return;
  }
  if (time < 8) return;
  videoResumeMap[key] = {
    key,
    url: String(url || ''),
    title: String(title || 'Video en curso').slice(0, 140),
    host: String(host || ''),
    time: Math.floor(time),
    duration: Math.floor(duration),
    updatedAt: Date.now()
  };
  saveVideoResumeData();
});

ipcMain.on('nc:video-resume-clear', (_e, key) => {
  if (key && videoResumeMap[key]) {
    delete videoResumeMap[key];
    saveVideoResumeData();
    broadcastDownloads();
  }
});

ipcMain.handle('nc:remove-incomplete-video', (_e, key) => {
  if (key === '__ALL__') {
    videoResumeMap = {};
  } else if (key && videoResumeMap[key]) {
    delete videoResumeMap[key];
  }
  saveVideoResumeData(true);
  broadcastDownloads();
  return { ok: true };
});

ipcMain.handle('nc:set-smart-video-resume', (_e, enabled) => {
  state.smartVideoResume = Boolean(enabled);
  saveSessionToDisk();
  broadcastDownloads();
  return { ok: true, smartVideoResume: state.smartVideoResume };
});

ipcMain.handle('nc:download-direct-url', async (_e, { targetUrl, format = 'mp4' } = {}) => {
  const cleanUrl = String(targetUrl || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    return { ok: false, error: 'Introduce un enlace válido que empiece con http:// o https://' };
  }
  const lower = cleanUrl.toLowerCase();
  const isDirectBinary = /\.(exe|msi|zip|rar|7z|iso|apk|pdf|dmg|deb|rpm|appimage|tar\.gz|png|jpg|jpeg|webp)(\?|$)/i.test(lower);
  const view = liveViews.get(state.activeTabId);
  if (isDirectBinary && view && view.webContents && !view.webContents.isDestroyed()) {
    view.webContents.downloadURL(cleanUrl);
    return { ok: true, direct: true };
  }
  return startSmartVideoDownload({
    pageUrl: cleanUrl,
    videoSrc: /\.(mp4|webm|m3u8|mpd)(\?|$)/i.test(lower) ? cleanUrl : '',
    title: '',
    format,
    sender: view ? view.webContents : null
  });
});

ipcMain.handle('nc:set-download-quality', (_e, quality = 'best') => {
  state.downloadQuality = String(quality || 'best');
  saveSessionToDisk();
  broadcastDownloads();
  return { ok: true, downloadQuality: state.downloadQuality };
});

ipcMain.handle('nc:download-stream-url', async (_e, { streamUrl, format = 'mp4' } = {}) => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  const view = liveViews.get(state.activeTabId);
  if (!streamUrl) return { ok: false };
  return startSmartVideoDownload({
    pageUrl: tab ? tab.url : streamUrl,
    videoSrc: streamUrl,
    title: tab ? tab.title : 'Stream',
    format,
    sender: view ? view.webContents : null
  });
});

// ============================================================================
// NC GLANCE (VISTAZO RÁPIDO FLOTANTE) + MODO ENFOQUE + REPRODUCTOR INTEGRADO NC
// ============================================================================
let glanceWindow = null;
let glanceView = null;
let glanceCurrentUrl = '';
let glanceSourceTabId = null;

function openZenGlanceWindow(targetUrl, sourceTabId = null) {
  if (!targetUrl || !mainWindow || mainWindow.isDestroyed()) return;
  glanceCurrentUrl = targetUrl;
  glanceSourceTabId = sourceTabId || state.activeTabId;

  if (glanceWindow && !glanceWindow.isDestroyed()) {
    glanceWindow.focus();
    if (glanceView && glanceView.webContents && !glanceView.webContents.isDestroyed()) {
      glanceView.webContents.loadURL(targetUrl).catch(() => {});
    }
    glanceWindow.webContents.send('nc:glance-meta', { url: targetUrl, title: 'Cargando vistazo...' });
    return;
  }

  const parentBounds = mainWindow.getBounds();
  const gw = Math.min(1020, Math.max(680, Math.round(parentBounds.width * 0.76)));
  const gh = Math.min(760, Math.max(480, Math.round(parentBounds.height * 0.80)));
  const gx = Math.round(parentBounds.x + (parentBounds.width - gw) / 2);
  const gy = Math.round(parentBounds.y + (parentBounds.height - gh) / 2);

  glanceWindow = new BrowserWindow({
    x: gx,
    y: gy,
    width: gw,
    height: gh,
    parent: mainWindow,
    frame: false,
    backgroundColor: '#0e111a',
    resizable: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  glanceWindow.loadFile(path.join(__dirname, 'ui', 'glance.html'));

  glanceView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload-web.js'),
      session: getActiveSession(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const layoutGlance = () => {
    if (!glanceWindow || glanceWindow.isDestroyed() || !glanceView) return;
    const b = glanceWindow.getContentBounds();
    glanceView.setBounds({ x: 6, y: 44, width: Math.max(200, b.width - 12), height: Math.max(150, b.height - 50) });
  };

  glanceWindow.contentView.addChildView(glanceView);
  layoutGlance();
  glanceWindow.on('resize', layoutGlance);

  glanceView.webContents.on('page-title-updated', (_e, title) => {
    if (glanceWindow && !glanceWindow.isDestroyed()) {
      glanceWindow.webContents.send('nc:glance-meta', { url: glanceView.webContents.getURL() || glanceCurrentUrl, title });
    }
  });
  glanceView.webContents.on('did-navigate', (_e, u) => {
    glanceCurrentUrl = u;
    if (glanceWindow && !glanceWindow.isDestroyed()) {
      glanceWindow.webContents.send('nc:glance-meta', { url: u, title: glanceView.webContents.getTitle() || u });
    }
  });

  glanceWindow.webContents.once('did-finish-load', () => {
    if (glanceWindow && !glanceWindow.isDestroyed()) {
      glanceWindow.webContents.send('nc:glance-meta', { url: targetUrl, title: 'Cargando vistazo...' });
    }
  });

  glanceView.webContents.loadURL(targetUrl).catch(() => {});

  glanceWindow.on('closed', () => {
    try {
      if (glanceView && glanceView.webContents && !glanceView.webContents.isDestroyed()) {
        glanceView.webContents.close();
      }
    } catch (e) {}
    glanceView = null;
    glanceWindow = null;
  });
}

ipcMain.on('nc:zen-glance-link', (event, url) => {
  const srcTab = getTabByWebContentsId(event.sender.id);
  openZenGlanceWindow(url, srcTab ? srcTab.id : state.activeTabId);
});

ipcMain.handle('nc:open-zen-glance', (_e, url) => {
  const target = url || (state.tabs.find((t) => t.id === state.activeTabId)?.url);
  if (target) openZenGlanceWindow(target, state.activeTabId);
  return { ok: true };
});

ipcMain.handle('nc:glance-action', async (_e, action) => {
  if (action === 'close') {
    if (glanceWindow && !glanceWindow.isDestroyed()) glanceWindow.close();
    return { ok: true };
  }
  if (action === 'copy') {
    clipboard.writeText(glanceCurrentUrl || '');
    return { ok: true };
  }
  if (action === 'promote-tab') {
    const urlToOpen = glanceCurrentUrl;
    const anchor = glanceSourceTabId || state.activeTabId;
    if (glanceWindow && !glanceWindow.isDestroyed()) glanceWindow.close();
    if (urlToOpen) {
      await createNewTab({ url: urlToOpen, groupId: state.activeGroupId, switchTo: true, afterTabId: anchor });
    }
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('nc:toggle-zen-mode', () => {
  state.zenCompactMode = !state.zenCompactMode;
  updateActiveViewLayout();
  broadcastState();
  return { ok: true, zenCompactMode: state.zenCompactMode };
});

let mediaPlayerWindow = null;
let recentDownloadsWindow = null;
let _recentPopoverAutoTimer = null;

function openRecentDownloadsPopover(autoClose = false, anchorRightOffset = 92) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
    positionRecentPopover(anchorRightOffset);
    recentDownloadsWindow.showInactive();
    if (autoClose) scheduleRecentPopoverAutoClose();
    return;
  }

  recentDownloadsWindow = new BrowserWindow({
    width: 356,
    height: 310,
    parent: mainWindow,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#14161f',
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  positionRecentPopover(anchorRightOffset);
  recentDownloadsWindow.loadFile(path.join(__dirname, 'ui', 'recent-downloads.html'));

  recentDownloadsWindow.once('ready-to-show', () => {
    if (!recentDownloadsWindow || recentDownloadsWindow.isDestroyed()) return;
    if (autoClose) {
      recentDownloadsWindow.showInactive();
      scheduleRecentPopoverAutoClose();
    } else {
      recentDownloadsWindow.show();
      recentDownloadsWindow.focus();
    }
  });

  recentDownloadsWindow.on('blur', () => {
    if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
      recentDownloadsWindow.close();
    }
  });

  recentDownloadsWindow.on('closed', () => {
    if (_recentPopoverAutoTimer) {
      clearTimeout(_recentPopoverAutoTimer);
      _recentPopoverAutoTimer = null;
    }
    recentDownloadsWindow = null;
  });
}

function positionRecentPopover(anchorRightOffset = 92) {
  if (!recentDownloadsWindow || recentDownloadsWindow.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return;
  const b = mainWindow.getContentBounds();
  const popW = 356;
  const x = Math.max(b.x + 12, b.x + b.width - popW - anchorRightOffset);
  const y = b.y + 46;
  recentDownloadsWindow.setBounds({ x, y, width: popW, height: 310 });
}

function scheduleRecentPopoverAutoClose() {
  if (_recentPopoverAutoTimer) clearTimeout(_recentPopoverAutoTimer);
  _recentPopoverAutoTimer = setTimeout(() => {
    if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed() && !recentDownloadsWindow.isFocused()) {
      const hasActive = downloadItems.some((d) => d.status === 'downloading');
      if (!hasActive) recentDownloadsWindow.close();
    }
  }, 6500);
}

ipcMain.handle('nc:toggle-recent-downloads-popover', () => {
  if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
    recentDownloadsWindow.close();
    return { open: false };
  }
  openRecentDownloadsPopover(false, 92);
  return { open: true };
});

ipcMain.handle('nc:recent-popover-action', (_e, action) => {
  if (recentDownloadsWindow && !recentDownloadsWindow.isDestroyed()) {
    recentDownloadsWindow.close();
  }
  if (action === 'open-full' && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('nc:shortcut', 'open-downloads-full');
  }
  return { ok: true };
});

// Herramientas Superusuario para el Hub de Pestañas (Ctrl+K): Limpiar duplicadas, Ordenar y Lote
ipcMain.handle('nc:dedupe-tabs', async (_e, targetGroupId = null) => {
  const seen = new Set();
  const toClose = [];
  for (const t of state.tabs) {
    if (targetGroupId && targetGroupId !== 'ALL' && t.groupId !== targetGroupId) continue;
    const normUrl = String(t.url || '').trim().replace(/\/$/, '');
    const key = `${t.groupId}::${normUrl}`;
    if (seen.has(key) && t.id !== state.activeTabId) {
      toClose.push(t.id);
    } else {
      seen.add(key);
    }
  }
  for (const id of toClose) {
    await hibernateTabById(id);
  }
  if (toClose.length > 0) {
    const rmSet = new Set(toClose);
    state.tabs = state.tabs.filter((t) => !rmSet.has(t.id));
    saveSessionToDisk();
    broadcastState();
  }
  return { ok: true, removed: toClose.length };
});

ipcMain.handle('nc:sort-group-tabs', (_e, { groupId, by = 'domain' } = {}) => {
  const grpTabs = state.tabs.filter((t) => t.groupId === groupId);
  const others = state.tabs.filter((t) => t.groupId !== groupId);
  grpTabs.sort((a, b) => {
    if (by === 'title') {
      return String(a.title || '').localeCompare(String(b.title || ''));
    }
    const ha = extractSiteHost(a.url) || a.url || '';
    const hb = extractSiteHost(b.url) || b.url || '';
    return ha.localeCompare(hb) || String(a.title || '').localeCompare(String(b.title || ''));
  });
  state.tabs = [...others, ...grpTabs];
  saveSessionToDisk();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('nc:bulk-tabs-action', async (_e, { tabIds = [], action = '', targetGroupId = '', targetSubgroupId = '' } = {}) => {
  const idSet = new Set(Array.isArray(tabIds) ? tabIds : []);
  if (idSet.size === 0) return { ok: false };

  if (action === 'hibernate') {
    for (const id of idSet) {
      if (id !== state.activeTabId) await hibernateTabById(id);
    }
    broadcastState();
    return { ok: true };
  }

  if (action === 'move') {
    for (const t of state.tabs) {
      if (idSet.has(t.id)) {
        if (targetGroupId) t.groupId = targetGroupId;
        t.subgroupId = targetSubgroupId || '';
        if (t.groupId !== state.activeGroupId && t.id !== state.activeTabId) {
          await hibernateTabById(t.id);
        }
      }
    }
    saveSessionToDisk();
    broadcastState();
    return { ok: true };
  }

  if (action === 'close') {
    for (const id of idSet) {
      await hibernateTabById(id);
    }
    state.tabs = state.tabs.filter((t) => !idSet.has(t.id));
    if (state.tabs.length === 0) {
      await createNewTab({ groupId: state.activeGroupId, switchTo: true });
    } else if (idSet.has(state.activeTabId)) {
      const next = state.tabs.find((t) => t.groupId === state.activeGroupId) || state.tabs[0];
      await switchToTab(next.id);
    } else {
      saveSessionToDisk();
      broadcastState();
    }
    return { ok: true };
  }

  return { ok: false };
});
function openIntegratedMediaPlayer(initialMedia = null) {
  if (mediaPlayerWindow && !mediaPlayerWindow.isDestroyed()) {
    mediaPlayerWindow.focus();
    if (initialMedia) {
      mediaPlayerWindow.webContents.send('nc:player-load-media', initialMedia);
    }
    return;
  }

  mediaPlayerWindow = new BrowserWindow({
    width: 780,
    height: 520,
    minWidth: 420,
    minHeight: 300,
    frame: false,
    alwaysOnTop: true,
    backgroundColor: '#090b11',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'browser-nc-v2.ico' : 'browser-nc.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false // Permite reproducir tanto archivos locales descargados (file://) como streams remotos CORS
    }
  });

  mediaPlayerWindow.loadFile(path.join(__dirname, 'ui', 'player.html'));
  mediaPlayerWindow.webContents.once('did-finish-load', () => {
    if (initialMedia && mediaPlayerWindow && !mediaPlayerWindow.isDestroyed()) {
      mediaPlayerWindow.webContents.send('nc:player-load-media', initialMedia);
    }
  });
  mediaPlayerWindow.on('closed', () => {
    mediaPlayerWindow = null;
  });
}

ipcMain.handle('nc:open-media-player', (_e, payload = null) => {
  let mediaPayload = payload;
  if (payload && payload.downloadId) {
    const rec = downloadItems.find((d) => d.id === payload.downloadId);
    if (rec && rec.savePath && fs.existsSync(rec.savePath)) {
      mediaPayload = {
        url: pathToFileURL(rec.savePath).href,
        title: rec.title,
        isLocal: true
      };
    }
  } else if (!payload) {
    // Si no se pasó archivo, intentar cargar el mejor stream detectado de la pestaña activa
    const activeView = liveViews.get(state.activeTabId);
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    const wcId = activeView && activeView.webContents && !activeView.webContents.isDestroyed() ? activeView.webContents.id : null;
    const streams = (wcId && tabDetectedStreams.get(wcId)) || [];
    if (streams.length > 0) {
      mediaPayload = {
        url: streams[0].url,
        title: activeTab ? activeTab.title : 'Stream en vivo',
        isLocal: false
      };
    }
  }
  openIntegratedMediaPlayer(mediaPayload);
  return { ok: true };
});

ipcMain.handle('nc:get-player-playlist', () => {
  const localFiles = downloadItems
    .filter((d) => d.status === 'completed' && d.savePath && /\.(mp4|webm|mkv|mp3|m4a|wav|ogg)$/i.test(d.savePath) && fs.existsSync(d.savePath))
    .map((d) => ({
      id: d.id,
      title: d.title,
      url: pathToFileURL(d.savePath).href,
      badge: '💾 Descargado'
    }));

  const activeView = liveViews.get(state.activeTabId);
  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  const wcId = activeView && activeView.webContents && !activeView.webContents.isDestroyed() ? activeView.webContents.id : null;
  const liveStreams = ((wcId && tabDetectedStreams.get(wcId)) || []).map((s, i) => ({
    id: 'stream-' + i,
    title: `${activeTab ? activeTab.title.slice(0, 42) : 'Stream'} (${s.type.toUpperCase()})`,
    url: s.url,
    badge: `📡 ${s.type.toUpperCase()}`
  }));

  return { items: [...liveStreams, ...localFiles] };
});

ipcMain.handle('nc:player-window-control', (_e, cmd) => {
  if (!mediaPlayerWindow || mediaPlayerWindow.isDestroyed()) return { ok: false };
  if (cmd === 'close') {
    mediaPlayerWindow.close();
    return { ok: true };
  }
  if (cmd === 'minimize') {
    mediaPlayerWindow.minimize();
    return { ok: true };
  }
  if (cmd === 'toggle-pin') {
    const next = !mediaPlayerWindow.isAlwaysOnTop();
    mediaPlayerWindow.setAlwaysOnTop(next);
    return { ok: true, pinned: next };
  }
  return { ok: false };
});

ipcMain.handle('nc:set-ask-where-to-save', (_e, ask) => {
  state.askWhereToSaveDownloads = Boolean(ask);
  saveSessionToDisk();
  broadcastDownloads();
  broadcastState();
  return { ok: true, askWhereToSaveDownloads: state.askWhereToSaveDownloads };
});

ipcMain.handle('nc:choose-downloads-dir', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Seleccionar carpeta donde guardar tus descargas — Browser NC',
    defaultPath: state.downloadsDir || app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (!res.canceled && res.filePaths && res.filePaths[0]) {
    state.downloadsDir = res.filePaths[0];
    saveSessionToDisk();
    broadcastDownloads();
    broadcastState();
  }
  return { ok: !res.canceled, downloadsDir: state.downloadsDir };
});

ipcMain.handle('nc:open-downloads-dir', async () => {
  const dir = state.downloadsDir || app.getPath('downloads');
  await shell.openPath(dir);
  return { ok: true, dir };
});

ipcMain.handle('nc:open-download-file', async (_e, id) => {
  const rec = downloadItems.find((d) => d.id === id);
  if (!rec) return { ok: false };
  if (rec.savePath && fs.existsSync(rec.savePath)) {
    await shell.openPath(rec.savePath);
    return { ok: true };
  }
  await shell.openPath(rec.targetDir || state.downloadsDir || app.getPath('downloads'));
  return { ok: true };
});

ipcMain.handle('nc:show-download-in-folder', (_e, id) => {
  const rec = downloadItems.find((d) => d.id === id);
  if (!rec) return { ok: false };
  if (rec.savePath && fs.existsSync(rec.savePath)) {
    shell.showItemInFolder(rec.savePath);
    return { ok: true };
  }
  shell.openPath(rec.targetDir || state.downloadsDir || app.getPath('downloads'));
  return { ok: true };
});

ipcMain.handle('nc:pause-download', (_e, id) => {
  const rec = downloadItems.find((d) => d.id === id);
  const handle = activeDownloadHandles.get(id);
  if (!rec) return { ok: false };

  rec.status = 'paused';
  rec.speedText = 'En pausa (Clic en ▶ para reanudar)';

  if (handle) {
    if (handle.type === 'electron' && handle.item) {
      try { handle.item.pause(); } catch (e) {}
    } else if ((handle.type === 'ytdlp' || handle.type === 'ffmpeg') && handle.proc) {
      try { handle.proc.kill(); } catch (e) {}
      activeDownloadHandles.delete(id);
    }
  }
  saveDownloadsHistory();
  broadcastDownloads();
  return { ok: true };
});

ipcMain.handle('nc:resume-download', (_e, id) => {
  const rec = downloadItems.find((d) => d.id === id);
  if (!rec) return { ok: false };
  const handle = activeDownloadHandles.get(id);

  if (handle && handle.type === 'electron' && handle.item) {
    try {
      if (handle.item.canResume()) {
        handle.item.resume();
        rec.status = 'downloading';
        rec.speedText = 'Reanudando...';
        saveDownloadsHistory();
        broadcastDownloads();
        return { ok: true };
      }
    } catch (e) {}
  }

  // Si es yt-dlp / Media Sniffer o una descarga de Chromium que ya expiró, la relanzamos/reanudamos
  if (rec.engine === 'yt-dlp' || rec.engine === 'coccoc-sniffer' || rec.pageUrl) {
    const view = liveViews.get(state.activeTabId);
    const fmt = (rec.format || 'MP4').toLowerCase() === 'mp3' ? 'mp3' : 'mp4';
    return startSmartVideoDownload({
      pageUrl: rec.pageUrl || rec.url,
      videoSrc: rec.videoSrc || '',
      title: rec.title,
      format: fmt,
      sender: view ? view.webContents : null,
      existingRecordId: rec.id
    });
  } else if (rec.url) {
    const view = liveViews.get(state.activeTabId);
    if (view && view.webContents && !view.webContents.isDestroyed()) {
      downloadItems = downloadItems.filter((d) => d.id !== id);
      view.webContents.downloadURL(rec.url);
      return { ok: true };
    }
  }
  return { ok: false };
});

ipcMain.handle('nc:remove-download', (_e, id) => {
  const handle = activeDownloadHandles.get(id);
  if (handle) {
    try {
      if (handle.type === 'electron' && handle.item) handle.item.cancel();
      if ((handle.type === 'ytdlp' || handle.type === 'ffmpeg') && handle.proc) handle.proc.kill();
    } catch (e) {}
    activeDownloadHandles.delete(id);
  }
  downloadItems = downloadItems.filter((d) => d.id !== id);
  saveDownloadsHistory();
  broadcastDownloads();
  return { ok: true };
});

ipcMain.handle('nc:clear-downloads', () => {
  downloadItems = downloadItems.filter((d) => d.status === 'downloading' || d.status === 'paused');
  saveDownloadsHistory();
  broadcastDownloads();
  return { ok: true };
});

/**
 * Modo Lectura (Libro / Reader View)
 */
ipcMain.handle('nc:toggle-reader-mode', async () => {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab) return false;
  const view = await ensureTabAwake(tab);
  if (view && view.webContents && !view.webContents.isDestroyed()) {
    view.webContents.send('nc:toggle-reader-mode');
    return true;
  }
  return false;
});

/**
 * Captura de Pantalla del Navegador (Área Visible o Página Completa / Full Page)
 */
async function captureBrowserScreenshot(mode = 'visible') {
  const tab = state.tabs.find((t) => t.id === state.activeTabId);
  if (!tab) return { ok: false, error: 'Sin pestaña activa' };
  const view = await ensureTabAwake(tab);
  const wc = view.webContents;
  if (!wc || wc.isDestroyed()) return { ok: false, error: 'Vista no disponible' };

  const picturesDir = path.join(app.getPath('pictures'), 'Browser NC Captures');
  fs.mkdirSync(picturesDir, { recursive: true });
  const filename = `Captura_NC_${new Date().toISOString().replace(/[:.]/g, '-')}_${mode}.png`;
  const fullPath = path.join(picturesDir, filename);

  try {
    if (mode === 'fullpage') {
      // Subir forzosamente al inicio (0, 0) para que la captura empiece desde arriba hacia abajo sin invertirse ni cortarse, y luego restaurar scroll
      const scrollMeta = await wc.executeJavaScript(`
        (() => {
          const origX = window.scrollX || 0;
          const origY = window.scrollY || 0;
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
          if (document.documentElement) document.documentElement.scrollTop = 0;
          if (document.body) document.body.scrollTop = 0;
          const docW = Math.max(
            document.documentElement ? document.documentElement.scrollWidth : 0,
            document.body ? document.body.scrollWidth : 0,
            window.innerWidth || 1280
          );
          const docH = Math.max(
            document.documentElement ? document.documentElement.scrollHeight : 0,
            document.body ? document.body.scrollHeight : 0,
            window.innerHeight || 800
          );
          return { origX, origY, docW, docH };
        })();
      `);
      await new Promise((r) => setTimeout(r, 160));

      const dbg = wc.debugger;
      const wasAttached = dbg.isAttached();
      if (!wasAttached) dbg.attach('1.3');
      const metrics = await dbg.sendCommand('Page.getLayoutMetrics');
      const contentSize = metrics.cssContentSize || metrics.contentSize || { width: scrollMeta.docW, height: scrollMeta.docH };
      const width = Math.min(4096, Math.max(800, Math.ceil(Math.max(contentSize.width || 0, scrollMeta.docW || 0))));
      const height = Math.min(16384, Math.max(600, Math.ceil(Math.max(contentSize.height || 0, scrollMeta.docH || 0))));

      const shot = await dbg.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: {
          x: 0,
          y: 0,
          width,
          height,
          scale: 1
        }
      });
      if (!wasAttached) dbg.detach();

      await wc.executeJavaScript(`window.scrollTo({ top: ${Number(scrollMeta.origY) || 0}, left: ${Number(scrollMeta.origX) || 0}, behavior: 'instant' });`).catch(() => {});

      fs.writeFileSync(fullPath, Buffer.from(shot.data, 'base64'));
    } else {
      const img = await wc.capturePage();
      fs.writeFileSync(fullPath, img.toPNG());
    }

    shell.showItemInFolder(fullPath);
    return { ok: true, path: fullPath };
  } catch (err) {
    // Fallback a captura visible si algún sitio restringe el clip extendido
    try {
      const img = await wc.capturePage();
      fs.writeFileSync(fullPath, img.toPNG());
      shell.showItemInFolder(fullPath);
      return { ok: true, path: fullPath };
    } catch (e2) {
      return { ok: false, error: e2.message };
    }
  }
}

ipcMain.handle('nc:take-screenshot', async (_e, mode = 'visible') => {
  return await captureBrowserScreenshot(mode);
});

// ============================================================================
// 8. CICLO DE VIDA Y ATAJOS DE TECLADO RÁPIDOS
// ============================================================================

app.whenReady().then(async () => {
  startLocalBotServer();
  await createMainWindow();

  // Registrar atajos cuando la ventana está enfocada (y también en las vistas hijas para F11 / Esc en pantalla completa)
  const handleGlobalOrViewKey = (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        const nextFs = !mainWindow.isFullScreen();
        if (!nextFs) state.isHtmlFullscreen = false;
        mainWindow.setFullScreen(nextFs);
        updateActiveViewLayout();
      }
      return;
    }
    if (input.key === 'Escape' && mainWindow && !mainWindow.isDestroyed() && (state.isHtmlFullscreen || mainWindow.isFullScreen())) {
      state.isHtmlFullscreen = false;
      mainWindow.__ncAutoEnteredFs = false;
      const activeV = liveViews.get(state.activeTabId);
      if (activeV && activeV.webContents && !activeV.webContents.isDestroyed()) {
        activeV.webContents.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});').catch(() => {});
      }
      if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
      updateActiveViewLayout();
      return;
    }
  };
  mainWindow.webContents.on('before-input-event', handleGlobalOrViewKey);

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    if (input.key === 'F12' || (ctrl && input.shift && input.key.toLowerCase() === 'i')) {
      event.preventDefault();
      ipcMain.emit('nc:toggle-devtools-shortcut');
      const tab = state.tabs.find((t) => t.id === state.activeTabId);
      if (tab) {
        ensureTabAwake(tab).then((v) => {
          if (v && v.webContents) {
            if (v.webContents.isDevToolsOpened()) v.webContents.closeDevTools();
            else v.webContents.openDevTools({ mode: 'detach' });
          }
        });
      }
    } else if (ctrl && input.shift && input.key.toLowerCase() === 's') {
      event.preventDefault();
      captureBrowserScreenshot('fullpage');
    } else if (ctrl && input.alt && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      const tab = state.tabs.find((t) => t.id === state.activeTabId);
      if (tab) {
        ensureTabAwake(tab).then((v) => {
          if (v && v.webContents) v.webContents.send('nc:toggle-reader-mode');
        });
      }
    } else if (ctrl && input.key.toLowerCase() === 'k') {
      event.preventDefault();
      mainWindow.webContents.send('nc:shortcut', 'toggle-command-center');
    } else if (ctrl && input.shift && input.key.toLowerCase() === 'a') {
      event.preventDefault();
      mainWindow.webContents.send('nc:shortcut', 'toggle-tab-hub');
    } else if (ctrl && input.key.toLowerCase() === 't') {
      event.preventDefault();
      createNewTab({ groupId: state.activeGroupId, switchTo: true });
    } else if (ctrl && input.key.toLowerCase() === 'w') {
      event.preventDefault();
      if (state.activeTabId) {
        const closingId = state.activeTabId;
        const idx = state.tabs.findIndex((t) => t.id === closingId);
        if (idx !== -1) {
          const closingTab = state.tabs[idx];
          hibernateTabById(closingId).then(async () => {
            state.tabs.splice(idx, 1);
            if (state.tabs.length === 0) {
              await createNewTab({ groupId: state.activeGroupId, switchTo: true });
            } else {
              const sameGroup = state.tabs.filter((t) => t.groupId === closingTab.groupId);
              const nextTab = sameGroup.length > 0 ? sameGroup[sameGroup.length - 1] : state.tabs[0];
              await switchToTab(nextTab.id);
            }
          });
        }
      }
    } else if (input.alt && input.key.toLowerCase() === 'z') {
      event.preventDefault();
      state.zenCompactMode = !state.zenCompactMode;
      updateActiveViewLayout();
      broadcastState();
    } else if (ctrl && input.alt && /^[1-9]$/.test(input.key)) {
      event.preventDefault();
      const pIdx = parseInt(input.key, 10) - 1;
      if (state.profiles && state.profiles[pIdx]) {
        switchProfile(state.profiles[pIdx].id);
      }
    } else if (ctrl && input.key.toLowerCase() === 'j') {
      event.preventDefault();
      mainWindow.webContents.send('nc:shortcut', 'toggle-ai-panel');
    }
  });

  // ============================================================================
  // IPC HANDLERS: PERFILES NC (MULTI-NAVEGADOR AISLADO EN UNO)
  // ============================================================================
  ipcMain.handle('nc:switch-profile', async (_e, profileId) => {
    return await switchProfile(profileId);
  });

  ipcMain.handle('nc:create-profile', async (_e, opts = {}) => {
    syncActiveProfileSnapshot();
    const id = 'prof-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const name = String(opts.name || 'Nuevo Perfil').trim().slice(0, 32) || 'Nuevo Perfil';
    const icon = String(opts.icon || '🌐').trim().slice(0, 4) || '🌐';
    const color = String(opts.color || '#38bdf8').trim();
    const isolatedCookies = Boolean(opts.isolatedCookies);

    let initialGroups = [
      { id: 'grp-main-' + Date.now(), name: 'General', color, icon: '⚡', subgroups: [] }
    ];
    if (opts.cloneGroupsFromActive && Array.isArray(state.groups) && state.groups.length > 0) {
      initialGroups = state.groups.map((g, idx) => ({
        id: 'grp-' + Date.now() + '-' + idx,
        name: g.name,
        color: g.color,
        icon: g.icon,
        subgroups: Array.isArray(g.subgroups)
          ? g.subgroups.map((sg, sIdx) => ({ id: 'sub-' + Date.now() + '-' + idx + '-' + sIdx, name: sg.name }))
          : []
      }));
    }

    const newProfile = {
      id,
      name,
      icon,
      color,
      isolatedCookies,
      activeGroupId: initialGroups[0].id,
      activeTabId: null,
      groups: initialGroups,
      bookmarks: [],
      bookmarkFolders: [],
      groupNotes: {},
      tabs: []
    };

    state.profiles.push(newProfile);
    saveSessionToDisk();
    if (opts.switchNow !== false) {
      await switchProfile(id);
    } else {
      broadcastState();
    }
    return { ok: true, id };
  });

  ipcMain.handle('nc:update-profile', async (_e, payload = {}) => {
    const prof = (state.profiles || []).find((p) => p.id === payload.id);
    if (!prof) return { ok: false, error: 'Perfil no encontrado' };
    if (typeof payload.name === 'string' && payload.name.trim()) prof.name = payload.name.trim().slice(0, 32);
    if (typeof payload.icon === 'string' && payload.icon.trim()) prof.icon = payload.icon.trim().slice(0, 4);
    if (typeof payload.color === 'string' && payload.color.trim()) prof.color = payload.color.trim();
    if (typeof payload.isolatedCookies === 'boolean') {
      const changed = prof.isolatedCookies !== payload.isolatedCookies;
      prof.isolatedCookies = payload.isolatedCookies;
      // Si es el perfil activo y cambió el modo de cookies, hibernamos y recargamos la pestaña activa en la nueva partición
      if (changed && prof.id === state.activeProfileId) {
        const curActive = state.activeTabId;
        for (const id of Array.from(liveViews.keys())) {
          try { await hibernateTabById(id); } catch (e) {}
        }
        if (curActive) await switchToTab(curActive);
      }
    }
    saveSessionToDisk();
    broadcastState();
    return { ok: true };
  });

  ipcMain.handle('nc:delete-profile', async (_e, profileId) => {
    if (!Array.isArray(state.profiles) || state.profiles.length <= 1) {
      return { ok: false, error: 'Debe existir al menos un perfil activo.' };
    }
    const idx = state.profiles.findIndex((p) => p.id === profileId);
    if (idx === -1) return { ok: false, error: 'Perfil no encontrado.' };
    const target = state.profiles[idx];

    if (target.id === state.activeProfileId) {
      const fallback = state.profiles[idx === 0 ? 1 : idx - 1];
      await switchProfile(fallback.id);
    }

    // Limpiar datos de la partición aislada si la tenía
    if (target.isolatedCookies) {
      try {
        const ses = session.fromPartition('persist:nc-profile-' + target.id);
        await ses.clearStorageData();
        await ses.clearCache();
      } catch (e) {}
    }

    const delIdx = state.profiles.findIndex((p) => p.id === profileId);
    if (delIdx !== -1) state.profiles.splice(delIdx, 1);
    saveSessionToDisk();
    broadcastState();
    return { ok: true };
  });

  ipcMain.handle('nc:clear-profile-data', async (_e, profileId) => {
    const prof = (state.profiles || []).find((p) => p.id === profileId);
    if (!prof) return { ok: false };
    try {
      const ses = prof.isolatedCookies
        ? session.fromPartition('persist:nc-profile-' + prof.id)
        : session.defaultSession;
      await ses.clearStorageData();
      await ses.clearCache();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('nc:toggle-profile-rail', () => {
    state.profileRailCollapsed = !state.profileRailCollapsed;
    updateActiveViewLayout();
    saveSessionToDisk();
    broadcastState();
    return { collapsed: state.profileRailCollapsed };
  });

  // ============================================================================
  // ACTUALIZADOR FÁCIL VÍA GITHUB RELEASES (SIN CERTIFICADOS NI DEPENDENCIAS EXTRA)
  // ============================================================================
  function compareSemver(v1, v2) {
    const a = String(v1 || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const b = String(v2 || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((a[i] || 0) > (b[i] || 0)) return 1;
      if ((a[i] || 0) < (b[i] || 0)) return -1;
    }
    return 0;
  }

  function checkForBrowserNCUpdates() {
    return new Promise((resolve) => {
      const currentVersion = app.getVersion() || '1.1.0';
      const fallbackUrl = 'https://github.com/NoirSoftware1/NC-Browser/releases/latest';
      const req = https.get(
        'https://api.github.com/repos/NoirSoftware1/NC-Browser/releases/latest',
        {
          headers: {
            'User-Agent': `Browser-NC/${currentVersion}`,
            'Accept': 'application/vnd.github+json'
          },
          timeout: 8000
        },
        (res) => {
          let body = '';
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) {
                return resolve({ ok: false, currentVersion, hasUpdate: false, releaseUrl: fallbackUrl, error: `HTTP ${res.statusCode}` });
              }
              const data = JSON.parse(body);
              const latestTag = String(data.tag_name || '').trim();
              const latestVersion = latestTag.replace(/^v/i, '');
              const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
              const assets = Array.isArray(data.assets) ? data.assets : [];

              let preferredAsset = null;
              if (process.platform === 'win32') {
                preferredAsset =
                  assets.find((a) => /setup.*\.exe$/i.test(a.name || '')) ||
                  assets.find((a) => /\.exe$/i.test(a.name || '')) ||
                  assets.find((a) => /\.zip$/i.test(a.name || ''));
              } else if (process.platform === 'linux') {
                preferredAsset =
                  assets.find((a) => /\.AppImage$/i.test(a.name || '')) ||
                  assets.find((a) => /\.deb$/i.test(a.name || ''));
              }

              resolve({
                ok: true,
                currentVersion,
                latestVersion: latestVersion || currentVersion,
                hasUpdate,
                releaseUrl: data.html_url || fallbackUrl,
                downloadUrl: (preferredAsset && preferredAsset.browser_download_url) || data.html_url || fallbackUrl,
                assetName: preferredAsset ? preferredAsset.name : ''
              });
            } catch (err) {
              resolve({ ok: false, currentVersion, hasUpdate: false, releaseUrl: fallbackUrl, error: err.message });
            }
          });
        }
      );
      req.on('error', (err) => resolve({ ok: false, currentVersion, hasUpdate: false, releaseUrl: fallbackUrl, error: err.message }));
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, currentVersion, hasUpdate: false, releaseUrl: fallbackUrl, error: 'Tiempo de espera agotado' });
      });
    });
  }

  ipcMain.handle('nc:check-updates', async () => {
    return await checkForBrowserNCUpdates();
  });

  ipcMain.handle('nc:open-update-download', async (_e, targetUrl) => {
    const safeUrl = (typeof targetUrl === 'string' && /^https:\/\/github\.com\/NoirSoftware1\/NC-Browser\//i.test(targetUrl))
      ? targetUrl
      : 'https://github.com/NoirSoftware1/NC-Browser/releases/latest';
    await shell.openExternal(safeUrl);
    return { ok: true };
  });

  // Verificación silenciosa en segundo plano al iniciar (6s después)
  setTimeout(async () => {
    try {
      const info = await checkForBrowserNCUpdates();
      if (info && info.ok && info.hasUpdate && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('nc:update-available', info);
      }
    } catch (_) {}
  }, 6000);
});

app.on('before-quit', () => {
  saveSessionToDisk(true);
  saveDownloadsHistory();
  saveVideoResumeData(true);
});

app.on('window-all-closed', () => {
  saveSessionToDisk(true);
  saveDownloadsHistory();
  saveVideoResumeData(true);
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
