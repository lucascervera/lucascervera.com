---
title: Reconstruir la web sobre el modelo
status: open
---

# Encargo

El 2026-12-13 el usuario pidió mantener la **filosofía de la página original**,
añadir una **sección sobre IA** y **modernizar** la presentación. El dominio ya no
se migra a una copia nueva: la fuente de verdad sigue siendo este repositorio.

# Decisiones técnicas

- `index.html` y `assets/site.css` se generan con `node scripts/build.mjs`.
  No se editan a mano.
- El contenido nuevo debe ser **dato del modelo**, no literales del generador:
  - `Perfil.seccion_ia` → párrafo de la sección de IA.
  - `Perfil.ancla` → año de referencia de la sección de IA (2021).
  - `Perfil.videos` → URLs de prueba separadas por `,`.
  - `Actividad.url` → enlace de la tarjeta de actividad.
- `assets/site.css` deja de generarse: el diseño es estable y muy largo para
  mantenerlo dentro de una plantilla JS.

# Pendiente

- Captura de referencia del diseño anterior (opcional).
- Revisar con Impeccable `critique` / `audit` después de publicar.
