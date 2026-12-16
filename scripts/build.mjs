#!/usr/bin/env node
/**
 * Projects the iNNfo domain at kNNowledge/personal-site_NN.md into the published site.
 *
 * Contract:
 *   - The model is the only source of content. This file is never hand-edited.
 *   - Output is deterministic: no timestamps, no randomness, stable ordering.
 *   - Fails loudly when the model is missing a required field.
 *
 * Usage: node scripts/build.mjs [--out <dir>]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MODEL_PATH = join(ROOT, "kNNowledge", "personal-site_NN.md");
const DOMAIN = "https://lucascervera.com";
const SITE_NAME = "Lucas Cervera";

const CONCEPTS = ["Perfil", "Contexto", "Emprendimiento", "Actividad", "Galeria"];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--out") {
      out.out = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

function parseFrontmatter(lines) {
  const fm = {};
  if (lines[0] !== "---") return { fm, start: 0 };
  let i = 1;
  for (; i < lines.length; i += 1) {
    if (lines[i] === "---") break;
    const m = /^([A-Za-z_]+):\s*(.*)$/.exec(lines[i]);
    if (m) fm[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return { fm, start: i + 1 };
}

/** Parses `# NN <Concept>` sections, `## NN <Concept>: <Element>` blocks and `key:: value` fields. */
export function parseModel(text) {
  const lines = text.split(/\r?\n/);
  const { fm, start } = parseFrontmatter(lines);
  const model = { title: fm.title ?? "", version: fm.knowledge_version ?? "", concepts: {} };
  let concept = null;
  let element = null;

  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const h1 = /^# NN (\S+)\s*$/.exec(line);
    if (h1) {
      concept = CONCEPTS.includes(h1[1]) ? h1[1] : null;
      element = null;
      if (concept && !model.concepts[concept]) model.concepts[concept] = [];
      continue;
    }
    const h2 = /^## NN (\S+):\s*(.+?)\s*$/.exec(line);
    if (h2) {
      if (!concept || h2[1] !== concept) {
        concept = null;
        element = null;
        continue;
      }
      element = { id: h2[2].trim(), fields: {} };
      model.concepts[concept].push(element);
      continue;
    }
    const field = /^([a-z_0-9]+)::\s?(.*)$/.exec(line);
    if (field && element) {
      if (field[1] in element.fields) {
        const previous = element.fields[field[1]];
        element.fields[field[1]] = Array.isArray(previous) ? [...previous, field[2].trim()] : [previous, field[2].trim()];
      } else {
        element.fields[field[1]] = field[2].trim();
      }
    }
  }
  return model;
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeUrl(value) {
  const raw = String(value ?? "").trim();
  return /^https?:\/\/[^\s"'<>]+$/.test(raw) ? raw : null;
}

/** Reads repeated `<url> | <label>` fields, as used by `videos` and `playlist`. */
function parseLinks(values) {
  const list = Array.isArray(values) ? values : values ? [values] : [];
  return list
    .map((value) => String(value).split("|").map((part) => part.trim()))
    .filter(([url]) => safeUrl(url))
    .map(([url, label]) => ({ url, label: label ?? "" }));
}

export function requireModel(model) {
  const problems = [];
  const perfil = model.concepts.Perfil ?? [];
  if (perfil.length !== 1) problems.push(`Perfil must have exactly one element, found ${perfil.length}`);
  const p = perfil[0]?.fields ?? {};
  for (const key of ["nombre", "titular", "resumen", "email", "actualizado", "seccion_ia", "ancla"]) {
    if (!p[key]) problems.push(`Perfil.${key} is required`);
  }
  const spots = [
    "sillones con forma de aguacate",
    "modificar una foto tuya",
    "planificar un viaje",
    "En 2023 ya se podían hacer muchas más cosas",
    "startups de IA y los primeros casos de implantación a nivel empresarial",
  ];
  for (const spot of spots) {
    if (!String(p.seccion_ia ?? "").includes(spot)) problems.push(`Perfil.seccion_ia must keep the phrase "${spot}" so its link has an anchor`);
  }
  for (const { url } of parseLinks(p.videos)) {
    if (!safeUrl(url)) problems.push(`Perfil.videos carries an invalid url: ${url}`);
  }
  for (const concept of ["Emprendimiento", "Actividad"]) {
    for (const el of model.concepts[concept] ?? []) {
      if (!el.fields.nombre) problems.push(`${concept}:${el.id} is missing nombre`);
    }
  }
  for (const el of model.concepts.Galeria ?? []) {
    if (!el.fields.nombre) problems.push(`Galeria:${el.id} is missing nombre`);
    const items = el.fields.item;
    if (!items) problems.push(`Galeria:${el.id} is missing item`);
  }
  for (const el of model.concepts.Contexto ?? []) {
    if (!el.fields.titulo) problems.push(`Contexto:${el.id} is missing titulo`);
    if (!el.fields.cuerpo) problems.push(`Contexto:${el.id} is missing cuerpo`);
  }
  if (problems.length) {
    throw new Error(`Model is not publishable:\n  - ${problems.join("\n  - ")}`);
  }
}

function sortedVentures(model) {
  return [...(model.concepts.Emprendimiento ?? [])].sort((a, b) => {
    const ya = Number.parseInt(a.fields.anio ?? "0", 10) || 0;
    const yb = Number.parseInt(b.fields.anio ?? "0", 10) || 0;
    return yb - ya;
  });
}

function renderJsonLd(model) {  const p = model.concepts.Perfil[0].fields;
  const ventures = sortedVentures(model).filter((el) => safeUrl(el.fields.url));
  const sameAs = [safeUrl(p.linkedin), "https://github.com/lucascervera", "https://cognnitive.com"].filter(
    (value, index, list) => value && list.indexOf(value) === index,
  );

  const person = {
    "@type": "Person",
    "@id": `${DOMAIN}/#person`,
    name: p.nombre,
    jobTitle: p.titular,
    description: p.resumen,
    url: `${DOMAIN}/`,
    knowsAbout: [
      "Inteligencia Artificial",
      "Innovación",
      "Adopción de Inteligencia Artificial en negocios",
      "Transformación digital",
      "Modelos de negocio",
      "Emprendimiento",
    ],
    sameAs,
    founds: ventures.map((el) => ({
      "@type": "Organization",
      name: el.fields.nombre,
      url: safeUrl(el.fields.url),
    })),
  };
  if (p.foto) person.image = `${DOMAIN}/${String(p.foto).replace(/^\/+/, "")}`;
  if (p.email) person.email = `mailto:${p.email}`;
  if (p.ubicacion) person.address = { "@type": "PostalAddress", addressCountry: "ES" };

  const website = {
    "@type": "WebSite",
    "@id": `${DOMAIN}/#website`,
    url: `${DOMAIN}/`,
    name: p.nombre,
    inLanguage: "es",
    publisher: { "@id": `${DOMAIN}/#person` },
  };
  if (p.actualizado) website.dateModified = p.actualizado;

  return JSON.stringify({ "@context": "https://schema.org", "@graph": [person, website] }, null, 2);
}

function renderNav(model) {
  const items = [
    ["#perfil", "Perfil"],
    ["#ia", "IA"],
    ["#servicios", "Servicios"],
    ["#cognitive", "cogNNitive"],
    ["#proyectos", "Proyectos"],
    ["#actividades", "Actividades"],
    ...(model.concepts.Galeria ?? []).map((el) => [
      `#${el.id.toLowerCase()}`,
      el.fields.nombre,
    ]),
    ["#contacto", "Contacto"],
  ];  return items
    .map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`)
    .join("\n        ");
}
/**
 * Inlines the AI links into the narrative. The copy stays plain in the model; each anchor decorates
 * the exact fragment it names, so rewording drops the link, never the sentence.
 */
function renderProse(model) {
  const perfil = model.concepts.Perfil[0].fields;
  const videos = parseLinks(perfil.videos);
  const playlist = parseLinks(perfil.playlist)[0];
  const link = (item, text = esc(item.label)) =>
    `<a href="${esc(item.url)}" rel="noopener" target="_blank">${text}</a>`;
  const byLabel = (pattern) => videos.find((item) => pattern.test(item.label));

  const anchors = {
    "sillones con forma de aguacate": byLabel(/tiktok/i) ?? videos[0],
    "modificar una foto tuya": byLabel(/foto de prom|leonardo/i),
    "planificar un viaje": byLabel(/viaje/) ?? byLabel(/singularidad/i),
    "En 2023 ya se podían hacer muchas más cosas": byLabel(/resumen|2023/i),
    "startups de IA y los primeros casos de implantación a nivel empresarial": playlist,
  };

  let text = esc(perfil.seccion_ia);
  for (const [phrase, item] of Object.entries(anchors)) {
    const at = text.indexOf(phrase);
    if (at === -1 || !item) continue;
    text = `${text.slice(0, at)}${link(item, phrase)}${text.slice(at + phrase.length)}`;
  }

  return text
    .split(". ")
    .map((sentence, index, all) => `<p>${sentence}${index < all.length - 1 ? "." : ""}</p>`)
    .join("\n      ");
}

function renderFigure(model, field, alt, className, { cta = true } = {}) {
  const value = model.concepts.Perfil[0].fields[field];
  if (!field || !value) return "";
  const button = cta ? `\n        <a class="figure-cta" href="#contacto">Contactar</a>` : "";
  return `      <figure class="${className}">
        <img src="assets/${esc(String(value).replace(/^assets\//, ""))}" alt="${esc(alt)}" width="720" height="1080" loading="lazy" />${button}
      </figure>`;
}

function renderAiSection(model) {
  return `    <section id="ia">
      <div class="ia-copy">
        <h2>Inteligencia Artificial</h2>
${renderProse(model)}
      </div>
${renderFigure(model, "foto_ia", `${model.concepts.Perfil[0].fields.nombre} junto a un robot humanoide`, "section-figure")}
    </section>`;
}

function renderVideoNote(model, text) {
  const ventures = model.concepts.Emprendimiento ?? [];
  const innteresante = ventures.find((el) => el.id === "Innteresante")?.fields ?? {};
  const impulsar = ventures.find((el) => el.id === "ImpulsarAI")?.fields ?? {};
  const link = (url, label) =>
    `<a href="${esc(url)}" rel="noopener" target="_blank">${label}</a>`;
  const anchors = [
    ["TikTok", safeUrl(innteresante.tiktok_url)],
    ["YouTube", safeUrl(innteresante.video_url)],
    ["impulsar.ai", safeUrl(impulsar.video_url) ?? safeUrl(impulsar.url)],
  ];
  let html = esc(text);
  for (const [phrase, url] of anchors) {
    if (!url) continue;
    const at = html.indexOf(phrase);
    if (at === -1) continue;
    html = `${html.slice(0, at)}${link(url, phrase)}${html.slice(at + phrase.length)}`;
  }
  return html;
}

function renderGalleries(model) {
  return (model.concepts.Galeria ?? [])
    .map((el) => {
      const f = el.fields;
      const external = safeUrl(f.url_externa);
      const anchor = el.id.toLowerCase();
      const note = f.descripcion
        ? el.id === "Videos"
          ? renderVideoNote(model, f.descripcion)
          : esc(f.descripcion)
        : "";
      const seeAll = external ? `<a class="see-all" href="${esc(external)}" rel="noopener" target="_blank">Ver todas</a>` : "";
      return `    <section id="${esc(anchor)}">
      <div class="section-body">
        <h2>${esc(f.nombre)}</h2>
        <p class="section-note">${note}${seeAll ? ` ${seeAll}` : ""}</p>
        ${renderGallery(el)}
      </div>
${
  anchor === "videos"
    ? renderFigure(model, "foto_divulgacion", `${model.concepts.Perfil[0].fields.nombre} con una cámara de vídeo`, "section-figure")
    : anchor === "fotos"
      ? renderFigure(model, "foto_fotos", `${model.concepts.Perfil[0].fields.nombre} con una cámara de fotos`, "section-figure")
      : ""
}
    </section>`;
    })
    .join("\n\n");
}

/** One card per Drive file: thumbnail, its name, and the file itself as the link. */
function renderGallery(gallery) {
  const items = (Array.isArray(gallery.fields.item) ? gallery.fields.item : gallery.fields.item ? [gallery.fields.item] : [])
    .map((value) => String(value).split("|").map((part) => part.trim()))
    .filter(([id]) => /^[A-Za-z0-9_-]{20,}$/.test(id));
  if (items.length === 0) return "";
  const isVideos = gallery.id === "Videos";
  const initialCount = isVideos ? 6 : 8;
  const imgWidth = isVideos ? 640 : 600;
  const imgHeight = isVideos ? 360 : 600;
  const collapsible = items.length > initialCount;
  const listId = `${gallery.id.toLowerCase()}-tiles`;
  // Thumbnails are baked into assets/gallery by hand from Drive, so the page never waits on Google.
  const cards = items
    .map(
      ([id, title], index) => `          <li class="tile">
            <a href="https://drive.google.com/file/d/${esc(id)}/view" rel="noopener" target="_blank">
              <img src="assets/gallery/${esc(id)}.jpg" alt="${esc(title)}" loading="${index < initialCount ? "eager" : "lazy"}" decoding="async" width="${imgWidth}" height="${imgHeight}" />
              <span class="tile-name">${esc(title)}</span>
            </a>
          </li>`,
    )
    .join("\n");
  const toggle = collapsible
    ? `\n        <button class="gallery-toggle" type="button" aria-controls="${esc(listId)}" aria-expanded="false">Ver más</button>`
    : "";
  return `<ul class="tiles${collapsible ? " is-collapsed" : ""}" id="${esc(listId)}">
${cards}
        </ul>${toggle}`;
}

function renderCognitive(model) {
  const perfil = model.concepts.Perfil[0].fields;
  const url = safeUrl(perfil.cognitive_url);
  const shot = perfil.cognitive_imagen
    ? `assets/${esc(String(perfil.cognitive_imagen).replace(/^assets\//, ""))}`
    : "";
  if (!perfil.cognitive_texto || !shot) return "";
  const figure = renderFigure(model, "foto_cognitive", `${perfil.nombre} trabajando de pie con el portátil`, "section-figure");
  const caption = url ? `<figcaption><a href="${esc(url)}" rel="noopener" target="_blank">cognnitive.com</a></figcaption>` : "";

  // The screenshot is cropped into the product's own headline area, so the text reads even at card size.
  return `    <section id="cognitive">
      <div class="section-body">
        <h2>cogNNitive</h2>
        <p class="cognitive-text">${esc(perfil.cognitive_texto)}${url ? ` <a class="see-all" href="${esc(url)}" rel="noopener" target="_blank">cognnitive.com →</a>` : ""}</p>
        <figure class="product-shot">
          <a href="${esc(url ?? "#")}" rel="noopener" target="_blank">
            <img src="${shot}" alt="Portada de cogNNitive" width="1200" height="800" loading="lazy" />
          </a>
          ${caption}
        </figure>
      </div>
${figure}
    </section>`;
}

function renderServices(model) {
  const perfil = model.concepts.Perfil[0].fields;
  const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);
  const situations = asList(perfil.servicio_caso_1).concat(asList(perfil.servicio_caso_2), asList(perfil.servicio_caso_3));
  const outcomes = asList(perfil.servicio_ayuda_1).concat(asList(perfil.servicio_ayuda_2), asList(perfil.servicio_ayuda_3));
  if (situations.length + outcomes.length === 0) return "";

  const cards = situations
    .map(
      (text, index) => `          <li class="case-card">
            <span class="case-index">${String(index + 1).padStart(2, "0")}</span>
            <p>${esc(text)}</p>
          </li>`,
    )
    .join("\n");
  const steps = outcomes
    .map(
      (text, index) => `          <li class="step">
            <span class="step-index">${String(index + 1).padStart(2, "0")}</span>
            <p>${esc(text)}</p>
          </li>`,
    )
    .join("\n");

  return `    <section id="servicios">
      <div class="section-body">
        <h2>Servicios</h2>
        <h3 class="services-eyebrow">Te pueden interesar mis servicios si…</h3>
        <ul class="case-grid" role="list">
${cards}
        </ul>
        <h3 class="services-eyebrow">${esc(perfil.servicios_ayuda)}</h3>
        <ol class="step-list" role="list">
${steps}
        </ol>
      </div>
${renderFigure(model, "foto_servicios", `${perfil.nombre} mostrando un diagrama de flujo en una tablet`, "section-figure")}
    </section>`;
}

function renderVentures(model) {
  return sortedVentures(model)
    .map((el) => {
      const f = el.fields;
      const url = safeUrl(f.url);
      const name = url
        ? `<a href="${esc(url)}" rel="noopener">${esc(f.nombre)}</a>`
        : esc(f.nombre);
      const year = f.anio ? `<span class="year">${esc(f.anio)}</span>` : "";
      const desc = f.descripcion ? `<p>${esc(f.descripcion)}</p>` : "";
      return `        <li class="card">
          <div class="card-head">${name}${year}</div>
          ${desc}
        </li>`;
    })
    .join("\n");
}

function renderActivities(model) {
  return (model.concepts.Actividad ?? [])
    .map((el) => {
      const f = el.fields;
      const metric =
        f.metrica_etiqueta && f.metrica_valor
          ? `<p class="metric"><span class="metric-label">${esc(f.metrica_etiqueta)}</span><span class="metric-value">${esc(f.metrica_valor)}</span></p>`
          : "";
      return `        <li class="activity">
          <div class="activity-body">
            <h3>${esc(f.nombre)}</h3>
            ${f.descripcion ? `<p>${esc(f.descripcion)}</p>` : ""}
            ${safeUrl(f.url) ? `<a class="activity-link" href="${esc(safeUrl(f.url))}" rel="noopener">Ver</a>` : ""}
          </div>
          ${metric}
        </li>`;
    })
    .join("\n");
}

function renderHtml(model) {
  const perfil = model.concepts.Perfil[0].fields;
  const shortTitle = (perfil.titular_corto ?? perfil.titular.split("|")[0]).trim();
  const jsonLd = renderJsonLd(model).replace(/</g, "\\u003c");
  const foto = perfil.foto ? `assets/${esc(String(perfil.foto).replace(/^assets\//, ""))}` : "";
  const ogImage = perfil.foto ? `${DOMAIN}/${String(perfil.foto).replace(/^\/+/, "")}` : null;
  const ogImageTags = ogImage
    ? `  <meta property="og:image" content="${esc(ogImage)}" />
  <meta property="og:image:alt" content="Retrato de ${esc(perfil.nombre)}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:image" content="${esc(ogImage)}" />`
    : "";
  const linkedin = safeUrl(perfil.linkedin);
  const favicon =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23141414'/%3E%3Ctext x='32' y='43' font-family='Georgia,serif' font-size='28' fill='%23fbfaf8' text-anchor='middle'%3ELC%3C/text%3E%3C/svg%3E";

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(perfil.nombre)} — ${esc(shortTitle)}</title>
  <meta name="description" content="${esc(perfil.resumen)}" />
  <meta name="author" content="${esc(perfil.nombre)}" />
  <meta property="og:type" content="profile" />
  <meta property="og:title" content="${esc(perfil.nombre)}" />
  <meta property="og:description" content="${esc(perfil.resumen)}" />
  <meta property="og:url" content="${DOMAIN}/" />
${ogImageTags}
  <link rel="canonical" href="${DOMAIN}/" />
  <link rel="icon" href="${favicon}" />
  <link rel="stylesheet" href="assets/site.css" />
  <noscript><style>.tiles.is-collapsed .tile { display: list-item !important; } .gallery-toggle, .copy-email { display: none !important; }</style></noscript>
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body>
  <a class="skip" href="#contenido">Saltar al contenido</a>

  <header class="site-header">
    <nav aria-label="Principal">
      <a class="brand" href="/">${esc(perfil.nombre)}</a>
      <ul>
        ${renderNav(model)}
      </ul>
    </nav>
  </header>

  <main id="contenido">
    <section class="hero" id="perfil">
      <div class="hero-reveal">${
        foto
          ? `<div class="portrait-frame">
        <img class="portrait" src="${foto}" alt="Retrato de ${esc(perfil.nombre)}" width="320" height="320" />
      </div>`
          : ""
      }</div>
      <div class="hero-copy hero-reveal">
        <h1>${esc(perfil.nombre)}</h1>
        <p class="headline">${esc(perfil.titular)}</p>
        <p class="summary">${esc(perfil.resumen)}</p>
        ${perfil.ubicacion ? `<p class="location">${esc(perfil.ubicacion)}</p>` : ""}
      </div>
    </section>

    ${renderAiSection(model)}

    ${renderServices(model)}

    ${renderCognitive(model)}

    <section id="proyectos">
      <div class="section-body">
        <h2>Proyectos</h2>
        <ul class="cards">
${renderVentures(model)}
        </ul>
      </div>
${renderFigure(model, "foto_proyectos", `${model.concepts.Perfil[0].fields.nombre} con un portátil bajo el brazo`, "section-figure")}
    </section>

    <section id="actividades">
      <div class="section-body">
        <h2>Actividades</h2>
        <ul class="activities">
${renderActivities(model)}
        </ul>
      </div>
${renderFigure(model, "foto_actividades", `${model.concepts.Perfil[0].fields.nombre} hablando con un micrófono`, "section-figure")}
    </section>

${renderGalleries(model)}

    <section id="contacto">
      <div class="section-body">
        <h2>Contacto</h2>
        <p class="contact-email"><a href="mailto:${esc(perfil.email)}">${esc(perfil.email)}</a> <button class="copy-email" type="button" data-email="${esc(perfil.email)}">Copiar email</button></p>
        ${linkedin ? `<p><a href="${esc(linkedin)}" rel="noopener">LinkedIn</a></p>` : ""}
      </div>
${renderFigure(model, "foto_contacto", `${model.concepts.Perfil[0].fields.nombre} con un sobre`, "section-figure", { cta: false })}
    </section>
  </main>

  <footer class="site-footer">
    <p>Contenido publicado por ${esc(perfil.nombre)} bajo <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">Licencia CC BY 4.0</a>.</p>
    <p class="generated">Sitio generado desde el modelo de conocimiento del dominio. No editar a mano.</p>
  </footer>
  <script>
    document.querySelectorAll(".gallery-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var list = document.getElementById(btn.getAttribute("aria-controls"));
        if (!list) return;
        var expanded = !list.classList.toggle("is-collapsed");
        btn.setAttribute("aria-expanded", String(expanded));
        btn.textContent = expanded ? "Ver menos" : "Ver más";
      });
    });
    document.querySelectorAll(".copy-email").forEach(function (btn) {
      var timer;
      btn.addEventListener("click", function () {
        var email = btn.getAttribute("data-email");
        if (!email) return;
        var done = function () {
          btn.textContent = "Copiado";
          btn.classList.add("is-copied");
          clearTimeout(timer);
          timer = setTimeout(function () {
            btn.textContent = "Copiar email";
            btn.classList.remove("is-copied");
          }, 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(email).then(done, function () {
            var ta = document.createElement("textarea");
            ta.value = email;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            done();
          });
        } else {
          var ta = document.createElement("textarea");
          ta.value = email;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          done();
        }
      });
    });
  </script>
</body>
</html>
`;
}


function renderLlms(model) {
  const perfil = model.concepts.Perfil[0].fields;
  const ventures = sortedVentures(model)
    .map((el) => {
      const f = el.fields;
      const url = safeUrl(f.url);
      return `- ${f.nombre}${f.anio ? ` (${f.anio})` : ""}${f.descripcion ? `: ${f.descripcion}` : ""}${url ? ` — ${url}` : ""}`;
    })
    .join("\n");
  const activities = (model.concepts.Actividad ?? [])
    .map((el) => {
      const f = el.fields;
      const metric = f.metrica_etiqueta && f.metrica_valor ? ` — ${f.metrica_etiqueta}: ${f.metrica_valor}` : "";
      return `- ${f.nombre}${f.descripcion ? `: ${f.descripcion}` : ""}${metric}`;
    })
    .join("\n");
  const galleries = (model.concepts.Galeria ?? [])
    .map((el) => {
      const f = el.fields;
      const url = safeUrl(f.url_externa) ?? safeUrl(f.url);
      return `- ${f.nombre}${f.descripcion ? `: ${f.descripcion}` : ""}${url ? ` — ${url}` : ""}`;
    })
    .join("\n");

  return `# ${perfil.nombre}

> ${perfil.titular}

${perfil.resumen}

## Perfil
- Nombre: ${perfil.nombre}
- Ubicación: ${perfil.ubicacion ?? "No declarada"}
- Email: ${perfil.email}
- LinkedIn: ${perfil.linkedin ?? "No declarado"}

## Proyectos
${ventures}

## Actividades
${activities}

## Galerías
${galleries}

## Fuente
Este contenido se genera desde el modelo de conocimiento del dominio en ${DOMAIN}/kNNowledge/personal-site_NN.md.
Documento completo para máquinas: ${DOMAIN}/llms-full.txt
Licencia: CC BY 4.0.
`;
}

const AI_AGENTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "CCBot",
  "Applebot-Extended",
  "Amazonbot",
  "meta-externalagent",
  "Bytespider",
];

function renderLlmsFull(model) {
  const p = model.concepts.Perfil[0].fields;
  const contexto = (model.concepts.Contexto ?? [])
    .map((el) => `## ${el.fields.titulo}\n\n${el.fields.cuerpo}`)
    .join("\n\n");
  const ventures = sortedVentures(model)
    .map((el) => {
      const f = el.fields;
      const url = safeUrl(f.url);
      return `- **${f.nombre}**${f.anio ? ` (${f.anio})` : ""}: ${f.descripcion ?? ""}${url ? ` — ${url}` : ""}`;
    })
    .join("\n");
  const activities = (model.concepts.Actividad ?? [])
    .map((el) => {
      const f = el.fields;
      const metric =
        f.metrica_etiqueta && f.metrica_valor ? ` ${f.metrica_etiqueta}: ${f.metrica_valor}.` : "";
      return `- **${f.nombre}**: ${f.descripcion ?? ""}${metric}`;
    })
    .join("\n");
  const galleries = (model.concepts.Galeria ?? [])
    .map((el) => {
      const f = el.fields;
      const url = safeUrl(f.url_externa) ?? safeUrl(f.url);
      return `- **${f.nombre}**${f.descripcion ? `: ${f.descripcion}` : ""}${url ? ` — ${url}` : ""}`;
    })
    .join("\n");
  const linkedin = safeUrl(p.linkedin);

  return `# ${p.nombre}

> ${p.titular}

${contexto}

## Proyectos

${ventures}

## Actividades

${activities}

## Galerías

${galleries}

## Contacto

- Email: ${p.email}
${linkedin ? `- LinkedIn: ${linkedin}\n` : ""}- Ubicación: ${p.ubicacion ?? "No declarada"}

## Fuente y licencia

Este documento se genera desde el modelo de conocimiento del dominio en ${DOMAIN}/kNNowledge/personal-site_NN.md.
Última actualización: ${p.actualizado}.
Licencia: CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
`;
}

function renderRobots() {
  const explicit = AI_AGENTS.map((agent) => `User-agent: ${agent}\nAllow: /`).join("\n\n");
  return `# This site is a public professional profile: every crawler is welcome.
# Training and retrieval crawlers are both allowed on purpose.

User-agent: *
Allow: /

${explicit}

Sitemap: ${DOMAIN}/sitemap.xml
`;
}

function renderSitemap(model) {
  const updated = model.concepts.Perfil[0].fields.actualizado;
  const lastmod = updated ? `\n    <lastmod>${esc(updated)}</lastmod>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${DOMAIN}/</loc>${lastmod}
  </url>
</urlset>
`;
}

export function build({ outDir = ROOT } = {}) {
  const model = parseModel(readFileSync(MODEL_PATH, "utf8"));
  requireModel(model);

  const files = {
    "index.html": renderHtml(model),
    "robots.txt": renderRobots(),
    "sitemap.xml": renderSitemap(model),
    "llms.txt": renderLlms(model),
    "llms-full.txt": renderLlmsFull(model),
  };

  for (const [relative, content] of Object.entries(files)) {
    const target = join(outDir, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, "utf8");
  }
  return { files: Object.keys(files), model: MODEL_PATH, outDir };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    const { out } = parseArgs(process.argv.slice(2));
    const result = build({ outDir: out ? resolve(out) : ROOT });
    process.stdout.write(`Built ${result.files.length} files from ${MODEL_PATH}\n`);
    for (const file of result.files) process.stdout.write(`  - ${file}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
