/**
 * Ejemplo de cómo controlar tu propio Browser NC como Bot desde cualquier proyecto externo
 * sin necesidad de levantar otro Chrome pesado ni perder tus sesiones iniciadas.
 *
 * Ejecuta: node ejemplo_bot_control.js
 */

const BOT_API = 'http://127.0.0.1:9333';

async function demoBot() {
  console.log('🐾 Conectando con el motor Bot de Browser NC en', BOT_API);

  // 1. Obtener estado de todos los grupos y pestañas (activas e hibernadas)
  const stRes = await fetch(`${BOT_API}/bot/status`);
  const status = await stRes.json();
  console.log('Estado actual:', {
    cdpEndpoint: status.cdpEndpoint,
    botEndpoint: status.botEndpoint,
    liveTabsInRam: status.liveCount,
    totalTabs: status.totalTabs
  });

  // 2. Ejecutar JavaScript o extraer información de la pestaña activa
  const evalRes = await fetch(`${BOT_API}/bot/eval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: `return { titulo: document.title, url: location.href, enlacesTotales: document.querySelectorAll('a').length };`
    })
  });
  const evalData = await evalRes.json();
  console.log('Resultado DOM en vivo:', evalData);
}

demoBot().catch((e) => console.error('Asegúrate de que Browser NC esté abierto:', e.message));
