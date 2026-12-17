/**
 * Browser NC — Preload para las pestañas web (WebContentsView)
 * Aplica:
 *  - Perfiles de Protección (none, minimal, standard, medium, high, extreme)
 *  - Modo Anti-Rastreable & Letterboxing / Falsificación de Tamaño de Interfaz e Idioma/Hardware
 *  - Adblock Cosmético Real + Anti-Adblock de YouTube (JSON Interceptor + Auto-Skip)
 *  - Botón Flotante Descargador Universal de Videos sobre cualquier <video>
 *  - Modo Lectura (Libro / Reader View) con temas Sepia, Oscuro y Claro
 */
const { ipcRenderer } = require('electron');

const getArgVal = (prefix, fallback) => {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
};

const protectionProfile = getArgVal('--nc-profile=', 'standard');
const antiTrackResize = process.argv.includes('--nc-spoof-viewport');
const adblockActive = !process.argv.includes('--nc-adblock-off');
const popupsBlocked = !process.argv.includes('--nc-popups-allowed');
const canvasFarblingActive = !process.argv.includes('--nc-farbling-off');

const injectEarlyMainWorldHooks = () => {
  // 1. Inyección ULTRA-TEMPRANA en el Main World (antes de que carguen los scripts de YouTube o de anuncios)
  if (protectionProfile !== 'none') {
    try {
      const script = document.createElement('script');
      script.textContent = `
        (() => {
          if (window.__ncHooksInstalled) return;
          window.__ncHooksInstalled = true;
          const profile = ${JSON.stringify(protectionProfile)};
          const spoofViewport = ${antiTrackResize ? 'true' : 'false'};
          const farbleCanvas = ${canvasFarblingActive ? 'true' : 'false'};
          const blockAds = ${adblockActive ? 'true' : 'false'};
          const blockPopups = ${popupsBlocked ? 'true' : 'false'};

          try {
            Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
            Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
            Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
          } catch (e) {}

          if (spoofViewport || profile === 'high' || profile === 'extreme' || profile === 'fortress') {
            try {
              const origInnerW = Object.getOwnPropertyDescriptor(window, 'innerWidth')?.get;
              const origInnerH = Object.getOwnPropertyDescriptor(window, 'innerHeight')?.get;
              const isFsNow = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
              const SPOOF_W = 1920;
              const SPOOF_H = 1080;
              Object.defineProperty(window, 'innerWidth', {
                get: () => (isFsNow() && origInnerW ? origInnerW.call(window) : SPOOF_W),
                configurable: true
              });
              Object.defineProperty(window, 'innerHeight', {
                get: () => (isFsNow() && origInnerH ? origInnerH.call(window) : SPOOF_H - 120),
                configurable: true
              });
              Object.defineProperty(window, 'outerWidth', { get: () => SPOOF_W, configurable: true });
              Object.defineProperty(window, 'outerHeight', { get: () => SPOOF_H, configurable: true });
              Object.defineProperty(window, 'devicePixelRatio', { get: () => 1, configurable: true });
              if (window.screen) {
                Object.defineProperty(window.screen, 'width', { get: () => SPOOF_W, configurable: true });
                Object.defineProperty(window.screen, 'height', { get: () => SPOOF_H, configurable: true });
                Object.defineProperty(window.screen, 'availWidth', { get: () => SPOOF_W, configurable: true });
                Object.defineProperty(window.screen, 'availHeight', { get: () => (isFsNow() ? SPOOF_H : SPOOF_H - 40), configurable: true });
                Object.defineProperty(window.screen, 'colorDepth', { get: () => 24, configurable: true });
                Object.defineProperty(window.screen, 'pixelDepth', { get: () => 24, configurable: true });
              }
            } catch (e) {}
          }

          if (profile === 'medium' || profile === 'high' || profile === 'extreme' || profile === 'fortress') {
            try {
              Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4, configurable: true });
              Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true });
              if (navigator.getBattery) navigator.getBattery = undefined;
            } catch (e) {}
          }

          // Modo Fortaleza Zero-Trust: Bloquear sendBeacon, sensores y huella de AudioContext
          if (profile === 'fortress') {
            try {
              if (navigator.sendBeacon) {
                navigator.sendBeacon = function() { return true; };
              }
              if (typeof AudioBuffer !== 'undefined' && AudioBuffer.prototype.getChannelData) {
                const origGetChannel = AudioBuffer.prototype.getChannelData;
                AudioBuffer.prototype.getChannelData = function(channel) {
                  const arr = origGetChannel.call(this, channel);
                  if (arr && arr.length > 16 && !this.__ncFarbled) {
                    this.__ncFarbled = true;
                    for (let i = 0; i < arr.length; i += 257) {
                      arr[i] = arr[i] + 1e-7;
                    }
                  }
                  return arr;
                };
              }
            } catch (e) {}
          }

          if (farbleCanvas && (profile === 'standard' || profile === 'medium' || profile === 'high' || profile === 'extreme' || profile === 'fortress')) {
            try {
              const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
              HTMLCanvasElement.prototype.toDataURL = function(...args) {
                try {
                  const ctx = this.getContext('2d');
                  if (ctx && this.width > 0 && this.height > 0) {
                    const imgData = ctx.getImageData(0, 0, Math.min(this.width, 2), Math.min(this.height, 2));
                    imgData.data[0] = (imgData.data[0] + 1) % 256;
                    ctx.putImageData(imgData, 0, 0);
                  }
                } catch (e) {}
                return origToDataURL.apply(this, args);
              };
            } catch (e) {}
          }

          if ((profile === 'high' || profile === 'extreme' || profile === 'fortress') && typeof WebGLRenderingContext !== 'undefined') {
            try {
              const origGetParam = WebGLRenderingContext.prototype.getParameter;
              WebGLRenderingContext.prototype.getParameter = function(param) {
                if (param === 37445) return 'Generic WebGL Vendor';
                if (param === 37446) return 'Generic WebGL Renderer (Hardened)';
                return origGetParam.apply(this, [param]);
              };
            } catch (e) {}
          }

          // Interceptor profundo de Anuncios (ExoClick / MagSrv / AdSpyglass / TrafficStars / AdCash en Hitomi, 3hentai, nhentai + YouTube)
          if (blockAds) {
            try {
              const noopPush = { push: function() { return 0; } };
              const freezeStub = (prop, val) => {
                try {
                  Object.defineProperty(window, prop, {
                    configurable: false,
                    get: () => val,
                    set: () => {}
                  });
                } catch (e) {
                  try { window[prop] = val; } catch (e2) {}
                }
              };
              freezeStub('AdProvider', noopPush);
              freezeStub('adsbyexoclick', noopPush);
              freezeStub('adsbyjuicy', noopPush);
              freezeStub('adsbygoogle', noopPush);
              freezeStub('BetterJsPop', { add: () => {}, config: () => {}, reset: () => {} });
              freezeStub('exoNoExternalUI38djdkjddJsio96', true);
              freezeStub('popns', 'nc_blocked');
              freezeStub('_pop', noopPush);
              freezeStub('ts_popunder', () => {});
              freezeStub('TSPopunder', () => {});
              freezeStub('aclib', { runPop: () => {}, runBanner: () => {}, runAutoTag: () => {}, runInPagePush: () => {} });
              window.googletag = window.googletag || { cmd: [] };
              window.googletag.cmd.push = function() {};
            } catch (e) {}

            if (location.hostname.includes('youtube.com') || location.hostname.includes('youtu.be')) {
              const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
              const stripYtAdsDeep = (obj, depth = 0) => {
                if (!obj || typeof obj !== 'object' || depth > 5) return obj;
                try {
                  for (const k of AD_KEYS) {
                    if (k in obj) delete obj[k];
                  }
                  if (Array.isArray(obj.adSlots)) obj.adSlots = [];
                  if (Array.isArray(obj.adPlacements)) obj.adPlacements = [];
                  if (Array.isArray(obj.playerAds)) obj.playerAds = [];
                  if (obj.playerResponse && typeof obj.playerResponse === 'object') {
                    stripYtAdsDeep(obj.playerResponse, depth + 1);
                  }
                  if (obj.onResponseReceivedEndpoints && Array.isArray(obj.onResponseReceivedEndpoints)) {
                    for (const ep of obj.onResponseReceivedEndpoints) {
                      stripYtAdsDeep(ep, depth + 1);
                    }
                  }
                } catch (e) {}
                return obj;
              };

              let _ytPlayerResp = window.ytInitialPlayerResponse;
              if (_ytPlayerResp) stripYtAdsDeep(_ytPlayerResp);
              try {
                Object.defineProperty(window, 'ytInitialPlayerResponse', {
                  configurable: true,
                  get: () => _ytPlayerResp,
                  set: (val) => { _ytPlayerResp = stripYtAdsDeep(val); }
                });
              } catch (e) {}

              let _ytInitData = window.ytInitialData;
              if (_ytInitData) stripYtAdsDeep(_ytInitData);
              try {
                Object.defineProperty(window, 'ytInitialData', {
                  configurable: true,
                  get: () => _ytInitData,
                  set: (val) => { _ytInitData = stripYtAdsDeep(val); }
                });
              } catch (e) {}

              // Interceptar JSON.parse en toda la página para limpiar /youtubei/v1/player y /youtubei/v1/next
              const origParse = JSON.parse;
              JSON.parse = function(...args) {
                const res = origParse.apply(this, args);
                if (res && typeof res === 'object') {
                  stripYtAdsDeep(res);
                }
                return res;
              };

              // Interceptar Response.prototype.json() usado por fetch() en la SPA de YouTube
              if (window.Response && Response.prototype.json) {
                const origJson = Response.prototype.json;
                Response.prototype.json = async function(...args) {
                  const data = await origJson.apply(this, args);
                  if (data && typeof data === 'object') {
                    stripYtAdsDeep(data);
                  }
                  return data;
                };
              }

              // Vigilante ultra-rápido del reproductor de YouTube (salta y silencia cualquier anuncio residual en <50ms)
              const nukeVideoAd = () => {
                try {
                  const skipSelectors = [
                    '.ytp-ad-skip-button',
                    '.ytp-ad-skip-button-modern',
                    '.ytp-skip-ad-button',
                    '.ytp-ad-SkipButton',
                    '.ytp-ad-skip-button-slot button',
                    'button.ytp-ad-overlay-close-button',
                    '[id^="skip-button"] button'
                  ];
                  for (const sel of skipSelectors) {
                    const btns = document.querySelectorAll(sel);
                    btns.forEach((b) => { try { b.click(); } catch (e) {} });
                  }

                  const player = document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
                  if (player) {
                    const video = player.querySelector('video');
                    if (video) {
                      video.muted = true;
                      video.playbackRate = 16;
                      if (!isNaN(video.duration) && video.duration > 0 && isFinite(video.duration)) {
                        video.currentTime = Math.max(0, video.duration - 0.05);
                      } else {
                        video.currentTime += 30;
                      }
                    }
                    // Intentar método nativo del reproductor movie_player
                    const mp = document.getElementById('movie_player');
                    if (mp && typeof mp.skipAd === 'function') {
                      mp.skipAd();
                    }
                  }
                } catch (e) {}
              };
              setInterval(nukeVideoAd, 65);
            }
          }

          // ==================================================================
          // ESCUDO ANTI-POPUPS / ANTI-CLIC-SECUESTRADO (JKANIME / ANIMEFLV / ALIEXPRESS)
          // Neutraliza window.open hacia afiliados/anuncios y capas invisibles sobre reproductores
          // ==================================================================
          if (blockPopups) {
            const BAD_POPUP_HOSTS = [
              '/afu.php', 'aliexpress.com', 'alitems.com', '1xbet', 'bet365', 'caliente', 'stake.com', 'mostbet',
              'exoclick', 'exosrv', 'magsrv', 'pemsrv', 'realsrv', 'lasrv', 'tsyndicate', 'sacdnssedge',
              'popads', 'popcash', 'propellerads', 'adsterra', 'highperformanceformat', 'effectivegatecpm',
              'hilltopads', 'juicyads', 'trafficjunky', 'trafficstars', 'trafficfactory', 'twinrdsyn',
              'adspyglass', 'spklw', 'bmcdn6', 'spotscenered', 'agacelebir', 'cheerkiosk',
              'xlirdr', 'xlviirdr', 'doppiocdn', 'bcvcdn', 'strpst', 'mnaspm', 'wmctjd', 'rmhfrtnd',
              'plugrush', 'clickadu', 'clickaine', 'adcash', 'onclicka', 'onclckmn', 'acscdn', 'aso1.net',
              'chaturbate', 'stripchat', 'livejasmin', 'bongacams', 'camsoda', 'jerkmate', 'faphouse',
              'onclickads', 'onclasrv', 'adtng', 'nutaku', 'erogames', 'hooligapps'
            ];

            // Bloquear a.click() sintético hacia enlaces ocultos como adv.clickadu.net/afu.php
            try {
              const origAnchorClick = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function() {
                try {
                  const h = String(this.href || '').toLowerCase();
                  if (h && BAD_POPUP_HOSTS.some((p) => h.includes(p))) return;
                  if (h.startsWith('http') && !this.hasAttribute('download') && this.target === '_blank') {
                    const curH = window.location.hostname.toLowerCase().replace(/^www\\./, '');
                    const dstH = new URL(h, window.location.href).hostname.toLowerCase().replace(/^www\\./, '');
                    if (curH && dstH && curH !== dstH && !dstH.endsWith('.' + curH)) return;
                  }
                } catch (e) {}
                return origAnchorClick.apply(this, arguments);
              };
            } catch (e) {}

            const origWinOpen = window.open;
            window.open = function(url, target, features) {
              try {
                const strUrl = String(url || '').toLowerCase();
                if (!strUrl || strUrl === 'about:blank' || BAD_POPUP_HOSTS.some((h) => strUrl.includes(h))) {
                  return null;
                }
                const curHost = window.location.hostname.toLowerCase().replace(/^www\\./, '');
                const destHost = new URL(url, window.location.href).hostname.toLowerCase().replace(/^www\\./, '');
                if (curHost && destHost && curHost !== destHost && !destHost.endsWith('.' + curHost)) {
                  const isAllowedExt = /\\.(mp4|mkv|webm|mp3|m4a|zip|rar|7z|apk|pdf|epub|cbz|cbr|torrent)(\\?|$)|mediafire\\.com|mega\\.nz|drive\\.google\\.com|pixeldrain\\.com|gofile\\.io|catbox\\.moe|accounts\\.google\\.com|github\\.com|discord\\.com|facebook\\.com|microsoftonline\\.com/i.test(strUrl);
                  if (!isAllowedExt) return null;
                }
              } catch (e) {
                return null;
              }
              return origWinOpen.apply(this, arguments);
            };

            // Interceptar y eliminar enlaces <a target="_blank"> ocultos o superpuestos desde pointerdown/mousedown/click
            const interceptHiddenOverlayLink = (ev) => {
              try {
                const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
                if (!a) return;
                const href = (a.getAttribute('href') || a.href || '').toLowerCase();
                if (!href) return;
                if (BAD_POPUP_HOSTS.some((h) => href.includes(h))) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  ev.stopImmediatePropagation();
                  a.remove();
                  return false;
                }
                const st = window.getComputedStyle(a);
                const r = a.getBoundingClientRect();
                const isInvisibleTrap =
                  (st.position === 'fixed' || st.position === 'absolute') &&
                  r.width > 160 &&
                  r.height > 100 &&
                  (parseFloat(st.opacity) < 0.15 || parseInt(st.zIndex, 10) > 9999 || ((a.innerText || '').trim() === '' && !a.querySelector('img, svg, picture, video, canvas')));
                if (isInvisibleTrap) {
                  const curH = window.location.hostname.toLowerCase().replace(/^www\\./, '');
                  const dstH = new URL(a.href, window.location.href).hostname.toLowerCase().replace(/^www\\./, '');
                  if (curH && dstH && curH !== dstH && !dstH.endsWith('.' + curH)) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    ev.stopImmediatePropagation();
                    a.remove();
                    return false;
                  }
                }
              } catch (e) {}
            };
            ['pointerdown', 'mousedown', 'auxclick', 'click'].forEach((evType) => {
              window.addEventListener(evType, interceptHiddenOverlayLink, true);
            });
          }

          // ==================================================================
          // SNIFFER UNIVERSAL DE MEDIOS EN MUNDO PRINCIPAL (FETCH / XHR / MSE)
          // ==================================================================
          const recordDetectedStream = (rawUrl) => {
            try {
              if (!rawUrl || typeof rawUrl !== 'string') return;
              if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return;
              const full = new URL(rawUrl, window.location.href).href;
              const lower = full.toLowerCase();
              if (
                lower.includes('doubleclick') ||
                lower.includes('googlesyndication') ||
                lower.includes('exoclick') ||
                lower.includes('magsrv') ||
                lower.includes('tsyndicate') ||
                lower.includes('juicyads') ||
                lower.includes('trafficjunky') ||
                lower.includes('clickadu')
              ) return;

              // Filtrar segmentos sueltos fMP4/HLS (ej. init-v1-a1.mp4 de xHamster, seg-1.m4s, chunk, frag)
              // para que nunca pisen el manifiesto .m3u8/.mpd completo
              const cleanPath = lower.split('?')[0].split('#')[0];
              const isSegmentNoise =
                /\\/(init|seg|chunk|frag|part)[\\-_a-z0-9]*\\.(mp4|m4s|m4v|ts|webm)$/i.test(cleanPath) ||
                /media=hls\\/[^/]*\\.(mp4|m4s|ts)$/i.test(lower) ||
                /[\\/_\\-]init[\\-_]?v\\d/i.test(cleanPath);
              if (isSegmentNoise) return;

              const isManifest =
                lower.includes('.m3u8') ||
                lower.includes('.mpd') ||
                lower.includes('manifest') ||
                lower.includes('master.json');
              const isDirectVideo = /\\.(mp4|webm|m4v)(\\?|$)/i.test(lower);

              if (isManifest || isDirectVideo) {
                const prev = (document.documentElement.getAttribute('data-nc-detected-stream') || '').toLowerCase();
                const prevIsManifest = prev.includes('.m3u8') || prev.includes('.mpd');
                // No degradar un manifiesto HLS/DASH ya capturado por un MP4 suelto
                if (!isManifest && prevIsManifest) return;
                document.documentElement.setAttribute('data-nc-detected-stream', full);
              }
            } catch (e) {}
          };

          // Hook fetch() para capturar manifiestos HLS/DASH pedidos por reproductores JS
          if (window.fetch) {
            const origFetch = window.fetch;
            window.fetch = function(input, init) {
              try {
                const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
                recordDetectedStream(urlStr);
              } catch (e) {}
              return origFetch.apply(this, arguments);
            };
          }

          // Hook XMLHttpRequest.open para capturar peticiones de HLS.js / Shaka / JWPlayer / VideoJS
          if (window.XMLHttpRequest && XMLHttpRequest.prototype.open) {
            const origOpen = XMLHttpRequest.prototype.open;
            XMLHttpRequest.prototype.open = function(method, url) {
              try {
                recordDetectedStream(typeof url === 'string' ? url : String(url));
              } catch (e) {}
              return origOpen.apply(this, arguments);
            };
          }
        })();
      `;
      (document.head || document.documentElement).appendChild(script);
      script.remove();
      return true;
    } catch (e) {
      return false;
    }
  }
  return true;
};

// Intentar inyección inmediata antes de DOMContentLoaded (tan pronto exista documentElement)
if (document.documentElement) {
  injectEarlyMainWorldHooks();
} else {
  const obs = new MutationObserver(() => {
    if (document.documentElement) {
      obs.disconnect();
      injectEarlyMainWorldHooks();
    }
  });
  obs.observe(document, { childList: true });
}

const injectAllProtections = () => {
  injectEarlyMainWorldHooks();

  // 2. Motor Cosmético Anti-Anuncios y Limpiador de Banners/Popups en toda la Web
  if (adblockActive && protectionProfile !== 'none') {
    try {
      if (!document.getElementById('nc-cosmetic-adblock')) {
        const style = document.createElement('style');
        style.id = 'nc-cosmetic-adblock';
        style.textContent = `
          ins.adsbygoogle,
          a[href*="/afu.php"],
          a[href*="clickadu."],
          ins[class^="eas"],
          ins[data-zoneid],
          [data-zoneid],
          [data-adzone],
          [data-spots],
          .adsbyexoclick,
          .adsbyjuicy,
          [id^="exo_"],
          [class^="exo_"],
          [id^="ts_ad_"],
          [id^="asg-"],
          [class*="asg-"],
          [id^="juicy_"],
          .ts-outstream-video,
          .ts-inpage-push,
          section.advertisement,
          div.advertisement,
          .hitomi-ad,
          [class*="hitomi-ad"],
          #top-ad,
          #bottom-ad,
          .ad-top,
          .ad-bottom,
          iframe[src*="magsrv"],
          iframe[src*="pemsrv"],
          iframe[src*="realsrv"],
          iframe[src*="exoclick"],
          iframe[src*="tsyndicate"],
          iframe[src*="juicyads"],
          iframe[src*="trafficjunky"],
          iframe[src*="trafficstars"],
          iframe[src*="adspyglass"],
          iframe[src*="spklw"],
          iframe[src*="xlirdr"],
          iframe[src*="xlviirdr"],
          iframe[src*="doppiocdn"],
          iframe[src*="strpst"],
          iframe[src*="nutaku"],
          iframe[src*="doubleclick.net"],
          iframe[src*="googlesyndication.com"],
          iframe[src*="adnxs.com"],
          iframe[src*="taboola.com"],
          iframe[src*="outbrain.com"],
          iframe[id^="google_ads_"],
          div[id^="google_ads_iframe_"],
          div[id^="div-gpt-ad"],
          div[class*="ad-container"],
          div[class*="ad-banner"],
          div[class*="ad-wrapper"],
          aside[class*="ad-"],
          .ad-slot, .adsbox, .ad-unit, .sponsored-content, .OUTBRAIN, .taboola-widget,
          ytd-ad-slot-renderer,
          ytd-in-feed-ad-layout-renderer,
          ytd-banner-promo-renderer,
          ytd-statement-banner-renderer,
          ytd-promoted-sparkles-web-renderer,
          ytd-promoted-video-renderer,
          ytd-compact-promoted-video-renderer,
          ytd-display-ad-renderer,
          ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
          ytd-merch-shelf-renderer,
          .ytp-ad-overlay-container,
          .ytp-ad-message-container,
          .ytp-ad-image-overlay,
          .ytp-ad-text-overlay,
          .ytp-ad-player-overlay-layout,
          #masthead-ad,
          #player-ads,
          #panels > ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"] {
            display: none !important;
            visibility: hidden !important;
            height: 0 !important;
            min-height: 0 !important;
            max-height: 0 !important;
            opacity: 0 !important;
            pointer-events: none !important;
          }
        `;
        (document.head || document.documentElement).appendChild(style);
      }

      // Purgador activo en tiempo real para sitios doujin/manga (Hitomi.la, es.3hentai.net, nhentai.net, etc.) contra dominios rotativos
      const curHost = window.location.hostname.toLowerCase().replace(/^www\./, '');
      if (/hitomi\.la|3hentai|nhentai|imhentai|hentaifox|e-hentai/i.test(curHost) && !window.__ncDoujinPurgerActive) {
        window.__ncDoujinPurgerActive = true;
        const safeExt = /3hentai|hitomi\.la|nhentai|e-hentai|twitter\.com|x\.com|pixiv\.net|patreon\.com|fanbox\.cc|fantia\.jp|discord|github\.com|reddit\.com/i;
        const sweepDoujinAds = () => {
          try {
            document.querySelectorAll(
              'ins[class^="eas"], ins[data-zoneid], [data-zoneid], [data-adzone], [data-spots], ' +
              'section.advertisement, div.advertisement, .hitomi-ad, [class*="hitomi-ad"], #top-ad, #bottom-ad, ' +
              'iframe:not([src*="cloudflare.com"]):not([src*="hcaptcha.com"]):not([src*="recaptcha"])'
            ).forEach((el) => {
              if (el.querySelector && el.querySelector('#thumbnail-container, .thumb-container, #comicImages')) return;
              const p = el.parentElement;
              el.remove();
              if (p && p !== document.body && p.childElementCount === 0 && (p.innerText || '').trim() === '') p.remove();
            });

            document.querySelectorAll('a[href^="http"]').forEach((a) => {
              if (!a.querySelector('img, video, canvas')) return;
              try {
                const dstH = new URL(a.href, window.location.href).hostname.toLowerCase();
                if (dstH && dstH !== curHost && !dstH.endsWith('.' + curHost) && !safeExt.test(dstH)) {
                  const wrap = a.closest('section.advertisement, .advertisement, .ad, .ads, .hitomi-ad');
                  if (wrap && wrap !== document.body) wrap.remove();
                  else a.remove();
                }
              } catch (e) {}
            });
          } catch (e) {}
        };
        sweepDoujinAds();
        setInterval(sweepDoujinAds, 350);
        if (document.documentElement) {
          new MutationObserver(sweepDoujinAds).observe(document.documentElement, { childList: true, subtree: true });
        }
      }

      // Purgador universal de modales/overlays falsos in-page (Opera GX / Monetag / PropellerAds en JKAnime, AnimeFLV, etc.)
      if (!window.__ncFakeOverlayPurgerActive) {
        window.__ncFakeOverlayPurgerActive = true;
        const FAKE_MODAL_RE = /(instala\s+opera\s*gx|install\s+opera\s*gx|descarga\s+opera\s*gx|para\s+desbloquear\s+el\s+contenido|unlock\s+the\s+content|haz\s+clic\s+en\s+permitir|click\s+allow\s+to\s+continue|tu\s+(dispositivo|navegador)\s+está\s+(infectado|desactualizado))/i;
        const isAnimeOrStreamHost = /jkanime|animeflv|tioanime|monoschinos|hentaila|cuevana|pelisplus/i.test(curHost);

        const sweepFakeOverlays = () => {
          try {
            const candidates = document.querySelectorAll('div, section, aside, dialog, iframe');
            for (let i = 0; i < candidates.length; i++) {
              const el = candidates[i];
              if (!el || el === document.body || el === document.documentElement) continue;
              if (el.id && el.id.startsWith('nc-')) continue;
              const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
              const pos = style ? style.position : (el.style ? el.style.position : '');
              const zIdx = style ? parseInt(style.zIndex, 10) || 0 : 0;

              if (pos === 'fixed' || pos === 'sticky' || zIdx >= 9999) {
                const txt = (el.innerText || el.textContent || '').trim();
                if (txt.length > 0 && txt.length < 400 && FAKE_MODAL_RE.test(txt)) {
                  el.remove();
                  continue;
                }
                // En sitios de anime: eliminar overlays fixed de z-index extremo inyectados por ad-networks
                if (
                  isAnimeOrStreamHost &&
                  pos === 'fixed' &&
                  zIdx >= 2147483000 &&
                  !el.querySelector('video, .plyr, .vjs-tech, #player')
                ) {
                  el.remove();
                  continue;
                }
              }

              // También revisar ShadowRoot abierto si algún script escondió el modal ahí
              if (el.shadowRoot) {
                const sTxt = (el.shadowRoot.textContent || '').trim();
                if (sTxt.length > 0 && sTxt.length < 500 && FAKE_MODAL_RE.test(sTxt)) {
                  el.remove();
                }
              }
            }
          } catch (e) {}
        };

        sweepFakeOverlays();
        setInterval(sweepFakeOverlays, 300);
        if (document.documentElement) {
          new MutationObserver(sweepFakeOverlays).observe(document.documentElement, { childList: true, subtree: true });
        }
      }
    } catch (e) {}
  }

  // 2.5. Barra de Desplazamiento (Scrollbar) Personalizada Browser NC para todas las páginas web
  try {
    if (!document.getElementById('nc-custom-scrollbar-style')) {
      const sbStyle = document.createElement('style');
      sbStyle.id = 'nc-custom-scrollbar-style';
      sbStyle.textContent = `
        ::-webkit-scrollbar {
          width: 10px !important;
          height: 10px !important;
        }
        ::-webkit-scrollbar-track {
          background: rgba(11, 12, 16, 0.82) !important;
          border-left: 1px solid rgba(255, 255, 255, 0.05) !important;
        }
        ::-webkit-scrollbar-thumb {
          background: linear-gradient(180deg, #38bdf8 0%, #a855f7 52%, #ff2a85 100%) !important;
          border-radius: 999px !important;
          border: 2px solid rgba(11, 12, 16, 0.85) !important;
          background-clip: padding-box !important;
        }
        ::-webkit-scrollbar-thumb:hover {
          background: linear-gradient(180deg, #7dd3fc 0%, #c084fc 50%, #ff5500 100%) !important;
          border: 1px solid rgba(11, 12, 16, 0.6) !important;
        }
        ::-webkit-scrollbar-corner {
          background: #0b0c10 !important;
        }
      `;
      (document.head || document.documentElement).appendChild(sbStyle);
    }
  } catch (e) {}

  // 3. Botón Flotante Descargador Universal de Videos sobre cualquier video activo
  setupCocCocVideoSniffer();

  // 3.5. Motor Inteligente para Reanudar Videos Incompletos (Pornhub, xHamster, XVideos, YouTube, Anime, etc.)
  setupSmartVideoResume();
};

function setupSmartVideoResume() {
  try {
    if (window.__ncSmartVideoResumeReady) return;
    window.__ncSmartVideoResumeReady = true;

    const formatClock = (sec) => {
      const s = Math.max(0, Math.floor(Number(sec) || 0));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const r = s % 60;
      return h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
        : `${m}:${String(r).padStart(2, '0')}`;
    };

    const hasExplicitUrlTimeParam = () => {
      try {
        const sp = new URL(window.location.href).searchParams;
        return Boolean(sp.get('t') || sp.get('start') || sp.get('time_continue'));
      } catch (e) {
        return false;
      }
    };

    const computeVideoKey = () => {
      try {
        const u = new URL(window.location.href);
        const rawHost = u.hostname.toLowerCase().replace(/^(www|m|es|de|fr|it|pt|ru|jp|nl|pl)\./, '');
        if (rawHost.includes('youtube.com') || rawHost === 'youtu.be') {
          const vid =
            u.searchParams.get('v') ||
            (u.pathname.startsWith('/shorts/') ? u.pathname.split('/')[2] : '') ||
            (u.pathname.startsWith('/embed/') ? u.pathname.split('/')[2] : '') ||
            (rawHost === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : '');
          return vid ? `yt:${vid}` : '';
        }
        if (rawHost.includes('pornhub.')) {
          const vk = u.searchParams.get('viewkey');
          if (vk) return `ph:${vk}`;
        }
        if (rawHost.includes('xhamster')) {
          const cleanPath = u.pathname.replace(/\/$/, '');
          if (cleanPath.includes('/videos/') || cleanPath.includes('/moments/')) {
            return `xh:${cleanPath}`;
          }
        }
        const cleanPath = u.pathname.replace(/\/+$/, '');
        if (!cleanPath || cleanPath === '/') return '';
        return `web:${rawHost}${cleanPath}`;
      } catch (e) {
        return '';
      }
    };

    const isAdOrPreviewVideo = (video) => {
      if (!video) return true;
      const dur = Number(video.duration);
      // Previews de miniaturas en Pornhub/xHamster duran 4-16s; solo rastreamos videos reales >= 40s
      if (!isFinite(dur) || dur < 40) return true;
      if (video.loop) return true;
      const rect = video.getBoundingClientRect();
      if (rect.width > 0 && rect.width < 200 && rect.height > 0 && rect.height < 120) return true;
      if (video.closest('.ad-showing, .ad-interrupting, [class*="preview"], [class*="thumb"]')) return true;
      return false;
    };

    const showResumeToast = (video, resumedSec, onRestartZero) => {
      try {
        const prev = document.getElementById('nc-smart-resume-toast');
        if (prev) prev.remove();

        const r = video.getBoundingClientRect();
        const toast = document.createElement('div');
        toast.id = 'nc-smart-resume-toast';
        toast.style.cssText = `
          position: fixed;
          top: ${Math.max(14, Math.round(r.top > 0 ? r.top + 48 : 64))}px;
          left: ${Math.max(14, Math.round(r.left > 0 ? r.left + 14 : 24))}px;
          z-index: 2147483646;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 7px 12px;
          border-radius: 999px;
          background: rgba(12, 15, 26, 0.92);
          border: 1px solid rgba(168, 85, 247, 0.65);
          color: #f8fafc;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 12px;
          font-weight: 600;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
          backdrop-filter: blur(10px);
          transition: opacity 0.25s ease;
        `;
        toast.innerHTML = `
          <span style="color:#c084fc;">⏯️ Reanudado en <strong>${formatClock(resumedSec)}</strong></span>
          <button id="nc-resume-zero-btn" style="background:rgba(255,255,255,0.12);color:#e2e8f0;border:1px solid rgba(255,255,255,0.2);border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;cursor:pointer;">↺ Desde 0:00</button>
          <button id="nc-resume-close-btn" style="background:transparent;color:#94a3b8;border:none;font-size:12px;cursor:pointer;padding:0 2px;">✕</button>
        `;
        document.body.appendChild(toast);

        const hide = () => {
          toast.style.opacity = '0';
          setTimeout(() => toast.remove(), 260);
        };
        const timer = setTimeout(hide, 6500);

        toast.querySelector('#nc-resume-zero-btn')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          clearTimeout(timer);
          onRestartZero();
          hide();
        });
        toast.querySelector('#nc-resume-close-btn')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          clearTimeout(timer);
          hide();
        });
      } catch (e) {}
    };

    const restoredKeysInThisView = new Set();
    let lastSaveStamp = 0;

    const tryRestoreVideoPosition = async (video) => {
      if (!video || isAdOrPreviewVideo(video)) return;
      if (hasExplicitUrlTimeParam()) return;
      const key = computeVideoKey();
      if (!key || restoredKeysInThisView.has(key)) return;

      restoredKeysInThisView.add(key);
      let saved = null;
      try {
        saved = await ipcRenderer.invoke('nc:video-resume-get', key);
      } catch (e) {}
      if (!saved || !saved.time || saved.time < 8) return;
      if (saved.time >= video.duration - 12) return;
      // Solo auto-saltar si el reproductor está iniciando cerca del principio (< 12s)
      if (video.currentTime > 12) return;

      const targetSec = Math.min(saved.time, Math.floor(video.duration - 10));
      const applySeek = (sec) => {
        try {
          video.currentTime = sec;
          if (location.hostname.includes('youtube.com')) {
            const mp = document.getElementById('movie_player');
            if (mp && typeof mp.seekTo === 'function') mp.seekTo(sec, true);
          }
        } catch (e) {}
      };

      applySeek(targetSec);
      // Segunda verificación 650ms después por si el reproductor HLS/MSE de Pornhub/xHamster reseteó currentTime a 0 al iniciar el buffer
      setTimeout(() => {
        if (!video.paused && video.currentTime < 4 && targetSec >= 8) {
          applySeek(targetSec);
        }
      }, 650);

      showResumeToast(video, targetSec, () => {
        applySeek(0);
        ipcRenderer.send('nc:video-resume-clear', key);
      });
    };

    const persistCurrentProgress = (video, force = false) => {
      if (!video || isAdOrPreviewVideo(video)) return;
      const now = Date.now();
      if (!force && now - lastSaveStamp < 3200) return;
      const key = computeVideoKey();
      if (!key) return;

      const cur = Number(video.currentTime) || 0;
      const dur = Number(video.duration) || 0;
      if (!isFinite(dur) || dur < 40) return;

      lastSaveStamp = now;
      ipcRenderer.send('nc:video-resume-save', {
        key,
        url: window.location.href,
        title: (document.title || 'Video').replace(/\s*-\s*(Pornhub\.com|xHamster|XVIDEOS\.COM|YouTube).*$/i, '').trim(),
        host: window.location.hostname.replace(/^www\./, ''),
        time: cur,
        duration: dur
      });
    };

    const bindVideoElement = (video) => {
      if (!video || video.__ncResumeBound) return;
      video.__ncResumeBound = true;

      const checkRestore = () => tryRestoreVideoPosition(video);
      video.addEventListener('loadedmetadata', checkRestore);
      video.addEventListener('canplay', checkRestore);
      video.addEventListener('playing', checkRestore);
      video.addEventListener('timeupdate', () => persistCurrentProgress(video, false));
      video.addEventListener('pause', () => persistCurrentProgress(video, true));
      video.addEventListener('ended', () => {
        const key = computeVideoKey();
        if (key) ipcRenderer.send('nc:video-resume-clear', key);
      });

      if (video.readyState >= 1) {
        checkRestore();
      }
    };

    const scanAllVideos = () => {
      document.querySelectorAll('video').forEach(bindVideoElement);
    };

    scanAllVideos();
    const mutObs = new MutationObserver(scanAllVideos);
    if (document.documentElement) {
      mutObs.observe(document.documentElement, { childList: true, subtree: true });
    }
    window.addEventListener('yt-navigate-finish', () => {
      setTimeout(scanAllVideos, 350);
    });
    window.addEventListener('beforeunload', () => {
      document.querySelectorAll('video').forEach((v) => persistCurrentProgress(v, true));
    });
  } catch (e) {}
}

function setupCocCocVideoSniffer() {
  try {
    let floatingBar = null;
    let currentHoveredVideo = null;
    let hideTimer = null;

    const ensureFloatingBar = () => {
      if (floatingBar) return floatingBar;
      floatingBar = document.createElement('div');
      floatingBar.id = 'nc-coccoc-video-bar';
      floatingBar.style.cssText = `
        position: fixed;
        z-index: 2147483646;
        display: none;
        align-items: center;
        gap: 6px;
        background: rgba(15, 23, 42, 0.94);
        border: 1px solid #10b981;
        border-radius: 8px;
        padding: 5px 10px;
        color: #f8fafc;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 12px;
        font-weight: 700;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
        backdrop-filter: blur(8px);
        pointer-events: auto;
        user-select: none;
      `;
      floatingBar.innerHTML = `
        <span style="color:#34d399;">⬇️ NC Video</span>
        <button data-fmt="mp4" style="background:#10b981;color:#fff;border:none;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;">MP4 (Video)</button>
        <button data-fmt="mp3" style="background:#6366f1;color:#fff;border:none;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;">MP3 (Audio)</button>
        <span id="nc-dl-status-pill" style="font-size:11px;color:#a7f3d0;display:none;"></span>
      `;

      floatingBar.addEventListener('mouseenter', () => {
        if (hideTimer) clearTimeout(hideTimer);
      });
      floatingBar.addEventListener('mouseleave', () => {
        hideTimer = setTimeout(() => {
          if (floatingBar) floatingBar.style.display = 'none';
        }, 1200);
      });

      floatingBar.querySelectorAll('button[data-fmt]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const format = btn.getAttribute('data-fmt');
          let videoSrc =
            (currentHoveredVideo && (currentHoveredVideo.currentSrc || currentHoveredVideo.src)) || '';

          if ((!videoSrc || videoSrc.startsWith('blob:')) && currentHoveredVideo) {
            const sourceEl = currentHoveredVideo.querySelector('source[src]');
            if (sourceEl && sourceEl.src && !sourceEl.src.startsWith('blob:')) {
              videoSrc = sourceEl.src;
            }
          }

          const sniffedStream = document.documentElement.getAttribute('data-nc-detected-stream') || '';
          if (!videoSrc || videoSrc.startsWith('blob:')) {
            videoSrc = sniffedStream;
          }

          const statusPill = floatingBar.querySelector('#nc-dl-status-pill');
          if (statusPill) {
            statusPill.style.display = 'inline';
            statusPill.textContent = '⏳ Capturando stream...';
          }
          ipcRenderer.send('nc:trigger-video-download', {
            pageUrl: window.location.href,
            videoSrc: videoSrc.startsWith('blob:') ? '' : videoSrc,
            title: document.title || 'video',
            format
          });
        });
      });

      document.body.appendChild(floatingBar);
      return floatingBar;
    };

    ipcRenderer.on('nc:video-download-progress', (_e, msg) => {
      if (!floatingBar) return;
      const statusPill = floatingBar.querySelector('#nc-dl-status-pill');
      if (statusPill) {
        statusPill.style.display = 'inline';
        statusPill.textContent = msg;
      }
    });

      const hideBarOnFullscreen = () => {
        if (floatingBar && (document.fullscreenElement || document.webkitFullscreenElement)) {
          floatingBar.style.display = 'none';
        }
      };
      document.addEventListener('fullscreenchange', hideBarOnFullscreen);
      document.addEventListener('webkitfullscreenchange', hideBarOnFullscreen);

      window.addEventListener(
      'mousemove',
      (e) => {
        if (!document.body) return;
        // En pantalla completa no mostrar nunca iconos ni barra flotante encima del video
        if (document.fullscreenElement || document.webkitFullscreenElement) {
          if (floatingBar) floatingBar.style.display = 'none';
          return;
        }
        const x = e.clientX;
        const y = e.clientY;
        const videos = document.querySelectorAll('video');
        let matchedVideo = null;
        let matchedRect = null;

        for (let i = 0; i < videos.length; i++) {
          const v = videos[i];
          const r = v.getBoundingClientRect();
          if (r.width >= 140 && r.height >= 90 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
            matchedVideo = v;
            matchedRect = r;
            break;
          }
        }

        if (matchedVideo && matchedRect) {
          currentHoveredVideo = matchedVideo;
          const bar = ensureFloatingBar();
          if (hideTimer) clearTimeout(hideTimer);
          bar.style.display = 'inline-flex';
          bar.style.top = Math.max(8, matchedRect.top + 12) + 'px';
          bar.style.left = Math.max(8, matchedRect.left + 12) + 'px';
        }
      },
      { passive: true }
    );
  } catch (e) {}
}

window.addEventListener('DOMContentLoaded', injectAllProtections, { once: true });

// ============================================================================
// 4. MODO LECTURA (LIBRO / READER VIEW)
// ============================================================================

ipcRenderer.on('nc:toggle-reader-mode', () => {
  try {
    const existing = document.getElementById('nc-reader-book-overlay');
    if (existing) {
      existing.remove();
      document.documentElement.style.overflow = '';
      return;
    }

    // Extraer el artículo o contenido principal de la página
    const rootCandidate =
      document.querySelector('article, [role="main"], main, .post-content, .article-body, #content, #bodyContent') ||
      document.body;

    const blocks = [];
    const elements = rootCandidate.querySelectorAll('h1, h2, h3, h4, p, blockquote, pre, ul, ol');
    elements.forEach((el) => {
      const txt = (el.innerText || '').trim();
      if (txt.length < 25 && !/^H[1-4]$/.test(el.tagName)) return;
      const tag = el.tagName.toLowerCase();
      if (tag === 'pre') {
        blocks.push(`<pre class="nc-book-pre">${ txt.replace(/</g, '&lt;') }</pre>`);
      } else if (tag === 'blockquote') {
        blocks.push(`<blockquote class="nc-book-quote">${ txt.replace(/</g, '&lt;') }</blockquote>`);
      } else if (/^h[1-4]$/.test(tag)) {
        blocks.push(`<${tag} class="nc-book-heading">${ txt.replace(/</g, '&lt;') }</${tag}>`);
      } else {
        blocks.push(`<p class="nc-book-p">${ txt.replace(/</g, '&lt;') }</p>`);
      }
    });

    if (blocks.length === 0 && document.body) {
      const rawLines = (document.body.innerText || '').split(/\n{2,}/).filter((l) => l.trim().length > 30);
      rawLines.forEach((l) => {
        blocks.push(`<p class="nc-book-p">${ l.trim().replace(/</g, '&lt;') }</p>`);
      });
    }

    const overlay = document.createElement('div');
    overlay.id = 'nc-reader-book-overlay';
    overlay.setAttribute('data-theme', 'sepia');
    overlay.innerHTML = `
      <style>
        #nc-reader-book-overlay {
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          overflow-y: auto;
          padding: 40px 20px 80px;
          transition: background 0.2s, color 0.2s;
          font-family: Georgia, 'Cambria', 'Times New Roman', serif;
        }
        #nc-reader-book-overlay[data-theme="sepia"] {
          background: #f4ecd8;
          color: #2c221e;
        }
        #nc-reader-book-overlay[data-theme="dark"] {
          background: #11131a;
          color: #e2e8f0;
        }
        #nc-reader-book-overlay[data-theme="light"] {
          background: #ffffff;
          color: #1e293b;
        }
        .nc-book-toolbar {
          position: sticky;
          top: 0;
          max-width: 780px;
          margin: 0 auto 28px;
          padding: 10px 16px;
          border-radius: 12px;
          background: rgba(15, 23, 42, 0.92);
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-family: system-ui, sans-serif;
          font-size: 13px;
          box-shadow: 0 10px 25px rgba(0,0,0,0.25);
          backdrop-filter: blur(8px);
        }
        .nc-book-toolbar button {
          background: rgba(255,255,255,0.12);
          color: #fff;
          border: 1px solid rgba(255,255,255,0.2);
          padding: 5px 10px;
          border-radius: 6px;
          cursor: pointer;
          font-weight: 600;
          font-size: 12px;
        }
        .nc-book-toolbar button:hover {
          background: rgba(255,255,255,0.24);
        }
        .nc-book-container {
          max-width: 740px;
          margin: 0 auto;
          padding: 48px 56px;
          border-radius: 14px;
          box-shadow: 0 12px 40px rgba(0,0,0,0.12);
          background: rgba(255,255,255,0.25);
          line-height: 1.85;
          font-size: 19px;
        }
        #nc-reader-book-overlay[data-theme="dark"] .nc-book-container {
          background: #181b26;
          box-shadow: 0 12px 40px rgba(0,0,0,0.55);
        }
        .nc-book-title {
          font-size: 32px;
          line-height: 1.25;
          margin-bottom: 12px;
          font-weight: 800;
        }
        .nc-book-meta {
          font-family: system-ui, sans-serif;
          font-size: 13px;
          opacity: 0.7;
          margin-bottom: 32px;
          padding-bottom: 18px;
          border-bottom: 1px solid rgba(128,128,128,0.3);
        }
        .nc-book-p {
          margin-bottom: 20px;
          text-align: justify;
        }
        .nc-book-heading {
          margin: 30px 0 14px;
          line-height: 1.3;
        }
        .nc-book-quote {
          border-left: 4px solid #ff5500;
          padding-left: 16px;
          font-style: italic;
          margin: 20px 0;
          opacity: 0.9;
        }
        .nc-book-pre {
          background: #0d1117;
          color: #a5d6ff;
          padding: 14px;
          border-radius: 8px;
          overflow-x: auto;
          font-family: Consolas, monospace;
          font-size: 14px;
          margin: 18px 0;
        }
      </style>
      <div class="nc-book-toolbar">
        <span>📖 <strong>Modo Libro NC</strong></span>
        <div style="display:flex; gap:6px; align-items:center;">
          <button data-set-theme="sepia">📜 Papel Sepia</button>
          <button data-set-theme="dark">🌙 Noche</button>
          <button data-set-theme="light">☀️ Claro</button>
          <button data-font="-1">A-</button>
          <button data-font="1">A+</button>
          <button id="nc-close-reader-btn" style="background:#ef4444;border-color:#ef4444;">✕ Salir del Modo Libro</button>
        </div>
      </div>
      <div class="nc-book-container" id="nc-book-page">
        <h1 class="nc-book-title">${ (document.title || 'Artículo').replace(/</g, '&lt;') }</h1>
        <div class="nc-book-meta">${ location.hostname } · Lectura limpia sin distracciones</div>
        ${ blocks.join('\n') }
      </div>
    `;

    document.body.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';

    let currentFontSize = 19;
    const bookPage = overlay.querySelector('#nc-book-page');

    overlay.querySelectorAll('button[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        overlay.setAttribute('data-theme', btn.getAttribute('data-set-theme'));
      });
    });

    overlay.querySelectorAll('button[data-font]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.getAttribute('data-font')) || 0;
        currentFontSize = Math.max(14, Math.min(28, currentFontSize + delta * 2));
        bookPage.style.fontSize = currentFontSize + 'px';
      });
    });

    overlay.querySelector('#nc-close-reader-btn').addEventListener('click', () => {
      overlay.remove();
      document.documentElement.style.overflow = '';
    });
  } catch (e) {}
});

// NC Glance (Alt + Clic sobre cualquier enlace abre un Vistazo Rápido Flotante sin perder tu lugar)
window.addEventListener('click', (e) => {
  if (e.altKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && a.href && /^https?:\/\//i.test(a.href)) {
      e.preventDefault();
      e.stopPropagation();
      ipcRenderer.send('nc:zen-glance-link', a.href);
    }
  }
}, true);

// Gestos de ratón rápidos (Clic derecho + arrastrar: Izquierda=Atrás, Derecha=Adelante)
let _gStart = null;
window.addEventListener('mousedown', (e) => {
  if (e.button === 2) _gStart = { x: e.clientX, y: e.clientY };
}, true);
window.addEventListener('mouseup', (e) => {
  if (e.button === 2 && _gStart) {
    const dx = e.clientX - _gStart.x;
    const dy = e.clientY - _gStart.y;
    _gStart = null;
    if (Math.abs(dx) > 95 && Math.abs(dx) > Math.abs(dy) * 1.8) {
      if (dx < 0) history.back();
      else history.forward();
    }
  }
}, true);

// Escuchar solicitud del proceso principal para extraer contexto limpio para el panel de IA
ipcRenderer.on('nc:extract-page-context', () => {
  try {
    const selection = window.getSelection ? window.getSelection().toString().trim() : '';
    const title = document.title || '';
    const url = window.location.href || '';
    const metaDesc = document.querySelector('meta[name="description"]')?.content || '';

    let bodyText = '';
    if (document.body) {
      bodyText = document.body.innerText || '';
      if (bodyText.length > 12000) {
        bodyText = bodyText.slice(0, 12000) + '\n...[Texto truncado para optimizar tokens]...';
      }
    }

    ipcRenderer.send('nc:page-context-result', {
      title,
      url,
      metaDesc,
      selection,
      bodyText
    });
  } catch (e) {
    ipcRenderer.send('nc:page-context-result', {
      title: document.title || '',
      url: window.location.href || '',
      selection: '',
      bodyText: 'No se pudo extraer el texto de esta página.'
    });
  }
});

// Extractor Estructurado 3Hentai / Hitomi.la / NHentai -> Puente Descargador Externo (nc.downloader.job.v1)
window.__ncExtractStructuredGalleryJob = async function () {
  const sanitizeFolder = (raw) =>
    String(raw || '')
      .replace(/[<>:"/\\|?*@\x00-\x1F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. \]]+$/, '')
      .slice(0, 200);

  const href = window.location.href;
  const host = window.location.hostname.toLowerCase().replace(/^www\./, '');
  const cleanDocTitle = (document.title || 'Galeria').trim();

  if (host.includes('3hentai.net')) {
    const idMatch = href.match(/\/d\/(\d+)/i);
    if (idMatch) {
      const galleryId = idMatch[1];
      const h1 = document.querySelector('h1.text-left, h1');
      const title = (h1 ? h1.innerText : cleanDocTitle).replace(/\s*-\s*3Hentai.*$/i, '').trim();
      const tags = Array.from(document.querySelectorAll('.tag-container a.name, a[href*="/tags/"], a[href*="/artists/"]'))
        .map((a) => (a.innerText || '').trim())
        .filter(Boolean);
      const artists = Array.from(document.querySelectorAll('a[href*="/artists/"]'))
        .map((a) => (a.innerText || '').trim())
        .filter(Boolean);

      const pages = [];
      document.querySelectorAll('#main-content .thumb-container img, .gallery .thumb-container img, a[href*="/d/' + galleryId + '/"] img').forEach((im, idx) => {
        const rawThumb = im.getAttribute('data-src') || im.getAttribute('data-original') || im.currentSrc || im.src || '';
        if (!rawThumb) return;
        const fullImg = rawThumb.replace(/(\/\d+)t\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i, '$1.$2');
        const extMatch = fullImg.match(/\.(jpg|jpeg|png|webp|gif)(\?|$)/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
        const pageNum = idx + 1;
        pages.push({
          page: pageNum,
          url: fullImg,
          ext,
          filename: `${galleryId}_${String(pageNum).padStart(3, '0')}.${ext}`
        });
      });

      return {
        schema: 'nc.downloader.job.v1',
        jobType: 'gallery',
        site: '3hentai',
        gallery: {
          id: galleryId,
          url: `https://${window.location.hostname}/d/${galleryId}`,
          title: title || `3hentai_${galleryId}`,
          sanitizedFolderName: sanitizeFolder(title || `3hentai_${galleryId}`),
          artists: Array.from(new Set(artists)),
          tags: Array.from(new Set(tags)),
          pageCount: pages.length,
          pages
        },
        batchUrls: []
      };
    }
    const batch = Array.from(document.querySelectorAll('a[href*="/d/"]'))
      .map((a) => a.href)
      .filter((u) => /\/d\/\d+\/?$/i.test(u));
    return {
      schema: 'nc.downloader.job.v1',
      jobType: 'batch_links',
      site: '3hentai',
      gallery: null,
      batchUrls: Array.from(new Set(batch))
    };
  }

  if (host.includes('hitomi.la')) {
    const idMatch = href.match(/(?:\/galleries\/|\/reader\/|-)(\d{5,8})(?:\.html|#|$)/i);
    if (idMatch) {
      const galleryId = idMatch[1];
      let gInfo = window.galleryinfo || null;
      if (!gInfo) {
        for (const cdn of ['https://ltn.gold-usergeneratedcontent.net', 'https://ltn.hitomi.la']) {
          try {
            const r = await fetch(`${cdn}/galleries/${galleryId}.js`);
            if (r.ok) {
              const jsTxt = await r.text();
              gInfo = JSON.parse(jsTxt.replace(/^\s*var\s+galleryinfo\s*=\s*/, '').replace(/;\s*$/, ''));
              break;
            }
          } catch (e) {}
        }
      }
      const title = (gInfo && (gInfo.title || gInfo.japanese_title)) || cleanDocTitle.replace(/\s*\|\s*Hitomi\.la.*$/i, '');
      const artists = gInfo && Array.isArray(gInfo.artists) ? gInfo.artists.map((x) => x.artist).filter(Boolean) : [];
      const tags = gInfo && Array.isArray(gInfo.tags) ? gInfo.tags.map((x) => (x.female ? `female:${x.tag}` : x.male ? `male:${x.tag}` : x.tag)).filter(Boolean) : [];
      const files = (gInfo && Array.isArray(gInfo.files)) ? gInfo.files : [];
      const pages = files.map((f, idx) => {
        const pageNum = idx + 1;
        const preferExt = f.hasavif ? 'avif' : (f.haswebp ? 'webp' : (f.name ? f.name.split('.').pop() : 'jpg'));
        let resolvedUrl = '';
        try {
          if (typeof window.url_from_url_from_hash === 'function') {
            resolvedUrl = window.url_from_url_from_hash(galleryId, f, f.haswebp ? 'webp' : undefined, undefined, 'a') || '';
          }
        } catch (e) {}
        const finalExt = resolvedUrl ? ((resolvedUrl.match(/\.(webp|avif|jpg|png)(\?|$)/i) || ['', preferExt])[1]) : preferExt;
        return {
          page: pageNum,
          url: resolvedUrl,
          hash: f.hash || '',
          name: f.name || '',
          haswebp: Boolean(f.haswebp),
          hasavif: Boolean(f.hasavif),
          width: f.width || 0,
          height: f.height || 0,
          ext: finalExt,
          filename: `${galleryId}_${String(pageNum).padStart(3, '0')}.${finalExt}`
        };
      });

      return {
        schema: 'nc.downloader.job.v1',
        jobType: 'gallery',
        site: 'hitomi',
        gallery: {
          id: galleryId,
          url: href,
          metadataJsUrl: `https://ltn.gold-usergeneratedcontent.net/galleries/${galleryId}.js`,
          title: title || `hitomi_${galleryId}`,
          sanitizedFolderName: sanitizeFolder(title || `hitomi_${galleryId}`),
          language: (gInfo && gInfo.language) || '',
          artists,
          tags,
          pageCount: pages.length,
          pages
        },
        batchUrls: []
      };
    }
    const batch = Array.from(document.querySelectorAll('a[href*=".html"]'))
      .map((a) => a.href)
      .filter((u) => /(?:\/galleries\/|-)(\d{5,8})\.html$/i.test(u));
    return {
      schema: 'nc.downloader.job.v1',
      jobType: 'batch_links',
      site: 'hitomi',
      gallery: null,
      batchUrls: Array.from(new Set(batch))
    };
  }

  if (host.includes('nhentai')) {
    const idMatch = href.match(/\/g\/(\d+)/i);
    if (idMatch) {
      const galleryId = idMatch[1];
      const h1 = document.querySelector('h1.title, h1');
      const title = (h1 ? h1.innerText : cleanDocTitle).trim();
      const tags = Array.from(document.querySelectorAll('.tags a .name, a.tag .name'))
        .map((el) => (el.innerText || '').trim())
        .filter(Boolean);
      const pages = [];
      document.querySelectorAll('#thumbnail-container img, .gallerythumb img').forEach((im, idx) => {
        const rawThumb = im.getAttribute('data-src') || im.currentSrc || im.src || '';
        if (!rawThumb) return;
        const fullImg = rawThumb
          .replace(/\/\/t(\d*)\.nhentai/i, '//i$1.nhentai')
          .replace(/(\/\d+)t\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i, '$1.$2');
        const extMatch = fullImg.match(/\.(jpg|jpeg|png|webp|gif)(\?|$)/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
        const pageNum = idx + 1;
        pages.push({
          page: pageNum,
          url: fullImg,
          ext,
          filename: `${galleryId}_${String(pageNum).padStart(3, '0')}.${ext}`
        });
      });
      return {
        schema: 'nc.downloader.job.v1',
        jobType: 'gallery',
        site: 'nhentai',
        gallery: {
          id: galleryId,
          url: href,
          title: title || `nhentai_${galleryId}`,
          sanitizedFolderName: sanitizeFolder(title || `nhentai_${galleryId}`),
          artists: [],
          tags: Array.from(new Set(tags)),
          pageCount: pages.length,
          pages
        },
        batchUrls: []
      };
    }
  }

  return {
    schema: 'nc.downloader.job.v1',
    jobType: 'generic_page',
    site: host,
    title: cleanDocTitle,
    url: href,
    gallery: null,
    batchUrls: [href]
  };
};
