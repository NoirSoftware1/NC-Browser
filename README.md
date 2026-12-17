# Browser NC

Navegador de escritorio ultra privado, ligero y personalizable para **Windows** y **Linux**, construido con Electron. Diseñado para ofrecer máximo control sobre la privacidad, consumo mínimo de RAM y productividad avanzada.

**Creado por:** `noir.1.`

---

## Características principales

- **Motor Zero-RAM de Grupos de Pestañas**: Hiberna automáticamente pestañas y grupos inactivos destruyendo su proceso de renderizado para liberar memoria real.
- **Perfiles NC (Espacios aislados)**: Múltiples perfiles independientes con sus propios grupos, pestañas y cookies en una sola ventana, con barra lateral ocultable.
- **Escudos NC y Privacidad Avanzada**: Bloqueo de anuncios y rastreadores, limpieza automática de parámetros UTM, protección WebRTC, Anti-Fingerprinting, Modo Incógnito y Modo Efímero endurecido.
- **Interfaz adaptable y Modo Enfoque**: Barra de pestañas acoplable (`Arriba`, `Abajo`, `Izquierda`, `Derecha`) con modos **Expandido → Compacto → Oculto total (`0px`)**, temas visuales y **NC Glance** (vista rápida flotante con `Alt+Clic`).
- **Centro de Descargas y Media Sniffer**: Gestor de descargas integrado, detección de streams multimedia, descarga de video/audio y **NC Player** integrado.
- **NC AI & Dev/Bot Studio**: Panel de IA con auto-detección de modelos locales (**LM Studio** / **Ollama**) o API externa, más herramientas de automatización (`API REST :9333` y `CDP :9222`).

---

## Instalación y ejecución

### Requisitos
- [Node.js](https://nodejs.org/) (v18 o superior)

### Pasos
```bash
npm install
npm start
```

### Compilar ejecutables
```bash
# Windows (.exe instalador y portable)
npm run build:exe

# Linux (AppImage y .deb)
npm run build:linux
```

---

## Licencia y Derechos de Autor

Copyright © 2026 **noir.1.** Todos los derechos reservados.

Este software es **de código visible (Source-Available)** para que cualquiera pueda inspeccionarlo y verificar su seguridad, y es **gratuito para descargar y usar** con fines personales. Sin embargo, **no está permitido modificar, redistribuir ni resubir** el código fuente o los binarios sin permiso previo por escrito del autor. Consulta el archivo [LICENSE](./LICENSE) para más detalles.
