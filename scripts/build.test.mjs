import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, parseModel, requireModel } from "./build.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MODEL = readFileSync(join(ROOT, "kNNowledge", "personal-site_NN.md"), "utf8");

function tmp(name) {
  return mkdtempSync(join(tmpdir(), `lucascervera-${name}-`));
}

test("the model declares the five concepts with the expected element counts", () => {
  const model = parseModel(MODEL);
  assert.deepEqual(Object.keys(model.concepts).sort(), [
    "Actividad",
    "Contexto",
    "Emprendimiento",
    "Galeria",
    "Perfil",
  ]);
  assert.equal(model.concepts.Perfil.length, 1);
  assert.equal(model.concepts.Contexto.length, 4);
  assert.equal(model.concepts.Emprendimiento.length, 9);
  assert.equal(model.concepts.Actividad.length, 5);
  assert.equal(model.concepts.Galeria.length, 2);
});

test("every element carries the fields its concept requires", () => {
  const model = parseModel(MODEL);
  const perfil = model.concepts.Perfil[0].fields;
  for (const key of ["nombre", "titular", "resumen", "email", "linkedin", "foto", "actualizado", "seccion_ia", "ancla", "playlist"]) {
    assert.ok(perfil[key], `Perfil.${key} must be present`);
  }
  const videos = perfil.videos;
  assert.ok(Array.isArray(videos), "videos must repeat once per video");
  assert.equal(videos.length, 4, "the four supplied videos must stay in the model");
  for (const entry of videos) {
    const [url, label] = entry.split("|").map((part) => part.trim());
    assert.match(url, /^https:\/\/www\.(youtube|tiktok)\.com\//, `${url} is not a supported video link`);
    assert.ok(label, `${url} needs a short label`);
  }
  assert.match(perfil.seccion_ia, /sillones con forma de aguacate/);
  assert.match(perfil.seccion_ia, /ayudar a organizaciones a alcanzar su máximo potencial/);
  assert.match(perfil.playlist, /list=PLlBqsiZp-obBB8zwhaicNmm-zc_GmaIoT/);
  for (const concept of ["Emprendimiento", "Actividad"]) {
    for (const element of model.concepts[concept]) {
      assert.ok(element.fields.nombre, `${concept}:${element.id} is missing nombre`);
    }
  }
  for (const element of model.concepts.Emprendimiento) {
    assert.match(element.fields.anio, /^\d{4}$/, `${element.id} must declare a four-digit year`);
  }
});

test("building twice produces byte-identical output", () => {
  const first = tmp("a");
  const second = tmp("b");
  try {
    const { files } = build({ outDir: first });
    build({ outDir: second });
    for (const relative of files) {
      const one = readFileSync(join(first, relative));
      const two = readFileSync(join(second, relative));
      assert.ok(one.equals(two), `${relative} differs between two runs`);
    }
  } finally {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  }
});

test("ventures are rendered newest first", () => {
  const out = tmp("order");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    const innV0 = html.indexOf("innV0");
    const metaCube = html.indexOf("metoCube");
    assert.ok(innV0 > -1 && metaCube > -1, "both ventures must be rendered");
    assert.ok(innV0 < metaCube, "2025 must render before 2004");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the generated site carries no legacy tooling", () => {
  const out = tmp("legacy");
  try {
    const { files } = build({ outDir: out });
    for (const relative of files) {
      const content = readFileSync(join(out, relative), "utf8");
      assert.doesNotMatch(content, /tailwind/i, `${relative} references Tailwind`);
      assert.doesNotMatch(content, /docsify/i, `${relative} references Docsify`);
      assert.doesNotMatch(content, /logseq/i, `${relative} references Logseq`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("an incomplete profile fails the build instead of publishing a broken page", () => {
  const broken = parseModel(`# NN Perfil\n\n## NN Perfil: nobody\nnombre:: Nadie\n`);
  assert.throws(() => requireModel(broken), /Perfil\.titular is required/);
});

test("galleries render as Drive tiles anchored by their element id", () => {
  const out = tmp("gallery");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.match(html, /<section id="videos">/);
    assert.match(html, /<section id="fotos">/);
    assert.match(html, /href="#videos"/, "the nav must link to the videos anchor");
    assert.match(html, /href="#fotos"/, "the nav must link to the photos anchor");
    assert.doesNotMatch(html, /<iframe/, "no Drive iframe may remain");

    const tiles = [...html.matchAll(/<li class="tile">[\s\S]*?<\/li>/g)].map((m) => m[0]);
    assert.equal(tiles.length, 42, "30 videos plus 12 photos");
    for (const tile of tiles) {
      assert.match(tile, /href="https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]+\/view"/, "each tile links to its file");
      const local = /src="assets\/gallery\/([A-Za-z0-9_-]+)\.jpg"/.exec(tile);
      assert.ok(local, "each tile loads a local thumbnail");
      assert.ok(existsSync(join(ROOT, "assets/gallery", `${local[1]}.jpg`)), `missing thumbnail for ${local[1]}`);
      assert.doesNotMatch(tile, /drive\.google\.com\/thumbnail/, "tiles must not hit Google for the image");
      assert.match(tile, /loading="(lazy|eager)"/, "every tile declares a loading policy");
      assert.match(tile, /class="tile-name">[^<]+</, "each tile carries its name");
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the Recursos section is gone from every generated output", () => {
  const out = tmp("no-recursos");
  try {
    const { files } = build({ outDir: out });
    for (const relative of files) {
      const content = readFileSync(join(out, relative), "utf8");
      assert.doesNotMatch(content, /id="recursos"/, `${relative} still renders the section`);
      assert.doesNotMatch(content, /Recursos/, `${relative} still mentions Recursos`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the projects section is labelled Proyectos everywhere", () => {
  const out = tmp("proyectos");
  try {
    const { files } = build({ outDir: out });
    for (const relative of files) {
      const content = readFileSync(join(out, relative), "utf8");
      assert.doesNotMatch(content, /Trayectoria/, `${relative} still says Trayectoria`);
    }
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.match(html, /<section id="proyectos">/);
    assert.match(html, /<h2>Proyectos<\/h2>/);
    assert.match(html, /href="#proyectos"/);
    assert.match(html, /Software de gestión de la información con IA/, "cogNNitive must carry its new description");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the AI section renders between the hero and the projects", () => {
  const out = tmp("ia");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    const ia = html.indexOf('<section id="ia">');
    assert.ok(ia > -1, "the AI section must exist");
    assert.ok(html.indexOf('id="perfil"') < ia, "the AI section follows the hero");
    assert.ok(ia < html.indexOf('id="proyectos"'), "the AI section precedes the projects");
    const section = html.slice(ia, html.indexOf("</section>", ia));
    assert.match(section, /<h2>Inteligencia Artificial<\/h2>/);
    assert.match(html, /href="#ia"/);
    assert.equal([...section.matchAll(/<a href="https:\/\/www\.(youtube|tiktok)\.com/g)].length, 5, "the TikTok, two videos, the 2023 recap and the interview series are linked");
    assert.doesNotMatch(section, /fact-head|class="source"/, "the AI section carries no stat boxes or badges");
    assert.match(section, /<a href="https:\/\/www\.tiktok\.com\/@lucascervera\/video\/6994777115954597125"[^>]*>sillones con forma de aguacate<\/a>/);
    assert.match(section, /<a href="https:\/\/www\.youtube\.com\/watch\?v=VBERzoSLqms"[^>]*>modificar una foto tuya<\/a>/);
    assert.match(section, /<a href="https:\/\/www\.youtube\.com\/watch\?v=WzOhY9g5Mcw"[^>]*>planificar un viaje<\/a>/);
    assert.match(section, /sillones con forma de aguacate/);
    assert.match(section, /ayudar a organizaciones a alcanzar su máximo potencial/);
    assert.match(html, /class="activity-link"/, "the linked activity shows its link");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("every section carries its own studio shot, all on the same rig", () => {
  const out = tmp("fotos");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    for (const file of ["lucas-robot", "lucas-servicios", "lucas-cognitive", "lucas-proyectos", "lucas-actividades", "lucas-fotos", "lucas-divulgacion", "lucas-contacto"]) {
      assert.match(html, new RegExp(`src="assets/${file}\\.png"`), `${file} must be on the page`);
      assert.ok(existsSync(join(ROOT, `assets/${file}.png`)), `${file} is missing on disk`);
    }
    assert.match(html, /width="720" height="1080"/, "figures must declare the shared rig size");
    assert.equal([...html.matchAll(/class="section-figure"/g)].length, 8, "one figure per illustrated section");
    assert.match(html, /alt="Lucas Cervera junto a un robot humanoide"/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the page title stays short and the phrase is capitalised", () => {
  const out = tmp("headline");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    const title = /<title>(.*?)<\/title>/.exec(html)?.[1] ?? "";
    assert.ok(title.length > 0, "the page needs a title");
    assert.ok(title.length <= 70, `title is ${title.length} characters: ${title}`);
    assert.match(title, /Inteligencia Artificial|IA/, "the title must name the field");
    for (const relative of ["index.html", "llms.txt", "llms-full.txt"]) {
      const content = readFileSync(join(out, relative), "utf8");
      // The AI section speaks idiomatically; the field name stays capitalised.
      const prose = relative === "index.html"
        ? content
            .replace(/<section id="ia">[\s\S]*?<\/section>/, "")
            .replace(/<section id="cognitive">[\s\S]*?<\/section>/, "")
        : content;
      assert.doesNotMatch(
        prose,
        /inteligencia artificial/,
        `${relative} still has the phrase in lowercase`,
      );
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the machine-readable dossier carries passages the page never shows", () => {
  const out = tmp("llmsfull");
  try {
    const { files } = build({ outDir: out });
    assert.ok(files.includes("llms-full.txt"), "the build must emit llms-full.txt");

    const full = readFileSync(join(out, "llms-full.txt"), "utf8");
    assert.match(full, /## Qué hace/);
    assert.match(full, /## Cómo empezó/);
    assert.match(full, /## Qué es cogNNitive/);
    assert.match(full, /## Servicios profesionales/);
    assert.match(full, /capacidad, no dependencia/i);
    assert.match(full, /En 2026 fundó cogNNitive/);
    assert.match(full, /En 2021 reconoce el potencial/);
    assert.doesNotMatch(full, /Empezó en 2004/);

    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.doesNotMatch(html, /capacidad, no dependencia/i, "machine-only copy leaked into the page");
    assert.doesNotMatch(html, /## Servicios profesionales/, "the page must not render the dossier");
    assert.doesNotMatch(html, /En 2026 fundó cogNNitive/, "the page must keep its own copy");

    const index = readFileSync(join(out, "llms.txt"), "utf8");
    assert.match(index, /llms-full\.txt/, "llms.txt must point at the full dossier");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("every local reference in the published page resolves on disk", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map((match) => match[1])
    .filter((url) => !/^(https?:|mailto:|data:|\/)/.test(url));
  assert.ok(refs.length > 0, "the page must reference at least one local asset");
  for (const ref of refs) {
    assert.ok(existsSync(join(ROOT, ref)), `${ref} is referenced by index.html but missing on disk`);
  }
});

test("the page exposes Person and WebSite structured data", () => {
  const out = tmp("jsonld");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
    assert.ok(block, "the page must carry a JSON-LD block");
    const data = JSON.parse(block[1]);
    assert.equal(data["@context"], "https://schema.org");
    assert.deepEqual(
      data["@graph"].map((node) => node["@type"]),
      ["Person", "WebSite"],
    );
    const person = data["@graph"][0];
    assert.equal(person.name, "Lucas Cervera");
    assert.match(person.jobTitle, /Inteligencia Artificial/);
    assert.ok(person.sameAs.includes("https://es.linkedin.com/in/lucascervera"));
    assert.ok(person.knowsAbout.some((topic) => /Inteligencia Artificial/.test(topic)));
    assert.equal(person.image, "https://lucascervera.com/assets/lucas.png");
    assert.equal(data["@graph"][1].dateModified, "2026-12-13");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("robots.txt welcomes every crawler and forbids nothing", () => {
  const out = tmp("robots");
  try {
    build({ outDir: out });
    const robots = readFileSync(join(out, "robots.txt"), "utf8");
    for (const agent of [
      "GPTBot",
      "OAI-SearchBot",
      "ClaudeBot",
      "Claude-SearchBot",
      "PerplexityBot",
      "Google-Extended",
      "CCBot",
    ]) {
      assert.match(robots, new RegExp(`User-agent: ${agent}\\nAllow: /`), `${agent} must be allowed`);
    }
    assert.doesNotMatch(robots, /Disallow/i, "nothing may be disallowed");
    assert.match(robots, /Sitemap: https:\/\/lucascervera\.com\/sitemap\.xml/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the sitemap carries the model's last-modified date", () => {
  const out = tmp("lastmod");
  try {
    build({ outDir: out });
    const xml = readFileSync(join(out, "sitemap.xml"), "utf8");
    assert.match(xml, /<lastmod>2026-12-13<\/lastmod>/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the page exposes an Open Graph image", () => {
  const out = tmp("og");
  try {
    build({ outDir: out });
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.match(html, /<meta property="og:image" content="https:\/\/lucascervera\.com\/assets\/lucas\.png" \/>/);
    assert.match(html, /<meta name="twitter:card" content="summary" \/>/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
