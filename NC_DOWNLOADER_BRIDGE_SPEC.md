# Browser NC — Especificación del Puente al Descargador Externo (`nc.downloader.job.v1`)

Este contrato conecta **Browser NC (PC y Android)** directamente con el **Descargador Universal NC**, aprovechando que Browser NC ya resolvió Cloudflare, `cf_clearance`, `User-Agent`, `window.galleryinfo` y las URLs de alta resolución.

---

## 1. Modos de Conexión Soportados por Browser NC

1. **Envío en Directo por HTTP (`POST <endpoint>/api/v1/enqueue`):**
   - Por defecto apunta a `http://127.0.0.1:8765/api/v1/enqueue` (configurable desde la pestaña **Descargas** a cualquier puerto local como `:8000` o a la IP Tailscale/LAN de tu PC para enviar galerías desde el celular Android directo a tu PC).
2. **Cola Basada en Archivos (`Queue/*.ncdl.json` + `enlaces_*.txt`):**
   - Si el programa externo aún está cerrado, Browser NC guarda automáticamente el manifiesto completo `.ncdl.json` (y además un `.txt` con los enlaces puros compatible con tus scripts actuales) en:
     - **PC:** `<CarpetaDescargas>/NC_Downloader_Queue/`
     - **Android:** `Downloads/BrowserNC/Queue/`
   - Tu nuevo descargador solo necesita vigilar esa carpeta o tener un botón **"Importar Cola de Browser NC"**.

---

## 2. Esquema JSON del Trabajo (`nc.downloader.job.v1`)

```json
{
  "schema": "nc.downloader.job.v1",
  "sourceApp": "BrowserNC-Desktop | BrowserNC-Android",
  "timestamp": 1795570000000,
  "jobType": "gallery | batch_links | video | generic_page",
  "site": "3hentai | hitomi | nhentai | youtube | ...",
  "gallery": {
    "id": "543210",
    "url": "https://es.3hentai.net/d/543210",
    "metadataJsUrl": "https://ltn.gold-usergeneratedcontent.net/galleries/543210.js",
    "title": "Título limpio de la galería",
    "sanitizedFolderName": "Título limpio de la galería",
    "language": "spanish",
    "artists": ["artista_1"],
    "tags": ["tag_1", "tag_2"],
    "pageCount": 28,
    "pages": [
      {
        "page": 1,
        "url": "https://s1.3hentai.net/d543210/1.jpg",
        "hash": "opcional_para_hitomi",
        "name": "001.jpg",
        "haswebp": true,
        "hasavif": false,
        "ext": "jpg",
        "filename": "543210_001.jpg"
      }
    ]
  },
  "batchUrls": [
    "https://es.3hentai.net/d/543210"
  ],
  "session": {
    "referer": "https://es.3hentai.net/d/543210",
    "userAgent": "Mozilla/5.0 ...",
    "cookies": "cf_clearance=...; sessionid=..."
  }
}
```

---

## 3. Esqueleto Receptor Mínimo en Python (Listo para cuando rehagamos el Descargador)

```python
from http.server import BaseHTTPRequestHandler, HTTPServer
import json

class NcBridgeHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/v1/ping":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok": true, "app": "NCDownloaderBridge"}')

    def do_POST(self):
        if self.path == "/api/v1/enqueue":
            length = int(self.headers.get("Content-Length", 0))
            job = json.loads(self.rfile.read(length).decode("utf-8"))
            print(f"[+] Trabajo recibido: {job.get('site')} - {job.get('jobType')}")
            # Aquí encolamos job['gallery']['pages'] usando job['session']['cookies'] y Referer sin necesitar Selenium!
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok": true, "queued": true}')

if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8765), NcBridgeHandler).serve_forever()
```
