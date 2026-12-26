# jpescudero markets

Base editorial y laboratorio visual de estudios estadísticos sobre mercados, microestructura de velas y seguimiento de cartera.

## Enfoque visual y técnico

- **Estilo editorial:** Inspirado en [everyday-needs.com](https://www.everyday-needs.com/) — tipografía neo-grotesca limpia (`Inter` + `IBM Plex Mono`), escritura en *sentence case*, retícula asimétrica con rail izquierdo fijo, placas verticales `4:5` en tonos mate (`sage`, `slate`, `stone`, `charcoal`), esquinas rectas (`border-radius: 0`) y acordeones minimalistas con hairlines.
- **Animaciones y transiciones:** Conserva el lenguaje de movimiento de [jpescudero.github.io](https://jpescudero.github.io/) — `Astro ClientRouter` con cortina de transición, cursor de retícula cuadrada (`#sq-cursor-frame`), barra de progreso de scroll, revelados enmascarados con GSAP + ScrollTrigger, atracción magnética y lienzos `<canvas>` interactivos.
- **Contenido científico:** Astro Content Collections en **MDX** con ecuaciones matemáticas nativas (**KaTeX**) y laboratorios interactivos conectados mediante contratos JSON tipados.

## Desarrollo local

```bash
npm install
npm run dev      # http://localhost:4321
npm run check    # Verificación de TypeScript y Astro
npm run build    # Compilación estática en ./dist
npm run preview  # Previsualización de producción
```

## Cómo conectar `backtesting-engine` (privado) sin exponerlo

Recomendación para no acabar con cientos de repositorios:

1. **`jpescudero-markets/backtesting-engine`** *(Privado)*: ejecuta simulaciones reales y exporta únicamente archivos JSON agregados (`streak-reversal-1m.json`, `portfolio.json`).
2. **`jpescudero-markets/research-notebooks`** *(Público, 1 único repo)*: contiene subcarpetas por estudio (`estudios/001-siete-velas-rojas-1m/notebook.ipynb`) con el desarrollo teórico reproducible.
3. **Este repositorio (`jpescudero-markets.github.io`)**: publica el blog en GitHub Pages leyendo esos JSONs validados con TypeScript.

> **Nota de transparencia:** `src/data/studies/streak-reversal-1m.json` (`schemaVersion: "2.0.0"`, `"sourceMode": "backtesting-engine"`) contiene datos empíricos reales verificados (2018–2026, 9,07M de velas 1m en EURUSD, SP500 y XAUUSD con spreads bid-ask observados minuto a minuto y costes Darwinex). `src/data/portfolio.json` permanece marcado como `"sourceMode": "synthetic-demo"` hasta conectar una cuenta real o un DARWIN activo.

## Añadir un nuevo estudio

1. Crea `src/content/estudios/<slug>.mdx` siguiendo el esquema de `src/content.config.ts`.
2. Exporta (opcionalmente) su dataset agregado en `src/data/studies/<slug>.json`.
3. Enlaza el cuaderno teórico en `notebookUrl`.
