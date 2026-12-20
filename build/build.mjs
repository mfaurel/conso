// Construit :
//   outil/OneStream-Outil.html                (page unique : CSS + JS integres)
//   outil/modeles/*.csv                        (modeles a remplir)
//   docs/outil.html                            (meme page, demonstration en ligne)
//   docs/processus/*.html                      (une fiche par processus)
//   docs/telechargement/OneStream-Outil.zip    (tout le necessaire pour le poste local)
// Usage : node build/build.mjs          -> ecrit les fichiers
//         node build/build.mjs --check  -> echoue si les fichiers commites ne sont pas a jour
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { deflateRawSync } from "node:zlib";
import { PROCESSES, STATUS } from "../src/site/processes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");
const require = createRequire(import.meta.url);
const core = require(join(ROOT, "src/tool/core.js"));
const outputs = new Map(); // chemin -> Buffer
const read = (p) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const put = (p, content) => outputs.set(p, Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ------------------------------------------------------------------ 1. page unique
const js = (p) => read(p).replace(/<\/script/gi, "<\\/script");
const tool = read("src/tool/tool.html")
  .replace("/*@CSS*/", () => read("src/tool/style.css"))
  .replace("/*@CORE*/", () => js("src/tool/core.js"))
  .replace("/*@APP*/", () => js("src/tool/app.js"));
put("outil/OneStream-Outil.html", tool);
put("docs/outil.html", tool);

// ------------------------------------------------------------------ 2. modeles CSV
const csvModels = {};
for (const [id, def] of Object.entries(core.PROCESSES)) {
  const content = core.CSV.stringify(def.columns.map((c) => c.key), def.template);
  csvModels[`modele-${id}.csv`] = content;
  put(`outil/modeles/modele-${id}.csv`, content);
}

// ------------------------------------------------------------------ 3. fiches processus
const layout = (title, body, depth) => {
  const base = "../".repeat(depth);
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} – Outil OneStream</title>
<link rel="stylesheet" href="${base}assets/style.css">
</head>
<body>
<main class="wrap">
${body}
</main>
<script src="${base}assets/common.js" data-base="${base}"></script>
<script type="module">
  import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
  mermaid.initialize({ startOnLoad: true, theme: "base", themeVariables: { fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif", primaryColor: "#faf8f5", primaryBorderColor: "#8a5a3b", primaryTextColor: "#141414", lineColor: "#6f675f", secondaryColor: "#f4ede6", tertiaryColor: "#ffffff", actorBkg: "#ffffff", actorBorder: "#141414", actorTextColor: "#141414", signalColor: "#141414", signalTextColor: "#141414", noteBkgColor: "#f4ede6", noteBorderColor: "#8a5a3b", labelBoxBkgColor: "#faf8f5", sequenceNumberColor: "#ffffff" }, securityLevel: "strict" });
</script>
</body>
</html>
`;
};
const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
for (const p of PROCESSES) {
  const [cls, label] = STATUS[p.status];
  const body = `<p class="small"><a href="index.html">← Tous les processus</a></p>
<h1>${esc(p.title)}</h1>
<p><span class="pill ${cls}">${esc(label)}</span></p>
<p class="lead">${esc(p.summary)}</p>
${p.demo ? `<p><a class="btn primary" href="../outil.html#${p.demo}" target="_blank" rel="noopener">Voir en démonstration</a></p>` : ""}
<div class="grid">
  <div class="card"><h3>Pour qui</h3><p class="small">${esc(p.who)}</p></div>
  <div class="card"><h3>Quand</h3><p class="small">${esc(p.when)}</p></div>
  <div class="card"><h3>Données d'entrée</h3><div class="small">${list(p.inputs)}</div></div>
</div>
<h2>Déroulé</h2>
<ol class="steps">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
<h2>Diagramme de séquence</h2>
<pre class="mermaid">
${esc(p.diagram)}
</pre>
<div class="grid">
  <div class="card"><h3>Contrôles et garde-fous</h3><div class="small">${list(p.controls)}</div></div>
  <div class="card"><h3>API OneStream utilisées</h3><div class="small mono">${list(p.api)}</div></div>
  <div class="card"><h3>Objets OneStream</h3><div class="small">${list(p.objects)}</div></div>
  <div class="card"><h3>Limites connues</h3><div class="small">${list(p.limits)}</div></div>
</div>`;
  put(`docs/processus/${p.id}.html`, layout(p.title, body, 1));
}
const index = `<h1>Processus</h1>
<p class="lead">Une fiche par processus : à quoi il sert, comment il se déroule, ce qui est contrôlé et quelles API OneStream il utilise.
Les processus « disponibles » se testent tout de suite en démonstration. Les autres servent à décider ensemble de la suite.</p>
<div class="kpis">${Object.entries(STATUS).map(([k, [c, l]]) => `<div class="kpi"><b>${PROCESSES.filter((p) => p.status === k).length}</b><span>${esc(l)}</span></div>`).join("")}</div>
<div class="tablebox" style="max-height:none"><table>
<thead><tr><th>Processus</th><th>Objet</th><th>État</th></tr></thead><tbody>
${PROCESSES.map((p) => `<tr><td><a href="${p.id}.html"><b>${esc(p.title)}</b></a></td><td class="small">${esc(p.summary)}</td><td><span class="pill ${STATUS[p.status][0]}">${esc(STATUS[p.status][1])}</span></td></tr>`).join("\n")}
</tbody></table></div>`;
put("docs/processus/index.html", layout("Processus", index, 1));

// ------------------------------------------------------------------ 4. zip
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) { // [{name, data:Buffer}] ; date fixe pour un resultat reproductible
  const locals = [], centrals = [];
  let offset = 0;
  const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const comp = deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp); centrals.push(ch, name);
    offset += lh.length + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const crlf = (s) => Buffer.from(s.replace(/\r?\n/g, "\r\n"), "utf8");
const bom = (s) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), crlf(s)]);
const Z = "OutilOneStream/";
const zipFiles = [
  { name: Z + "OneStream-Outil.html", data: outputs.get("outil/OneStream-Outil.html") },
  { name: Z + "Lancer-Outil.cmd", data: crlf(read("outil/Lancer-Outil.cmd")) },
  { name: Z + "relais.ps1", data: bom(read("outil/relais.ps1")) }, // BOM : PowerShell 5.1
  { name: Z + "LISEZ-MOI.txt", data: crlf(read("outil/LISEZ-MOI.txt")) },
  ...Object.entries(csvModels).map(([n, c]) => ({ name: Z + "modeles/" + n, data: Buffer.from(c, "utf8") })),
  { name: Z + "pour-administrateur/README.md", data: crlf(read("onestream/README.md")) },
  { name: Z + "pour-administrateur/OS_MetadataSync.vb", data: crlf(read("onestream/business_rules/OS_MetadataSync.vb")) },
  { name: Z + "pour-administrateur/XFC_MetadataSyncLog.sql", data: crlf(read("onestream/sql/XFC_MetadataSyncLog.sql")) },
];
put("docs/telechargement/OneStream-Outil.zip", zip(zipFiles));

// ------------------------------------------------------------------ ecriture / verification
let stale = [];
for (const [p, buf] of outputs) {
  const full = join(ROOT, p);
  const same = existsSync(full) && Buffer.compare(readFileSync(full), buf) === 0;
  // le zip depend de la version de zlib : il est regenere a la publication, on ne le compare pas
  if (CHECK) {
    if (!same && !p.endsWith(".zip")) {
      stale.push(p);
      if (process.env.GITHUB_ACTIONS && existsSync(full)) {
        const old = readFileSync(full); let i = 0;
        while (i < old.length && i < buf.length && old[i] === buf[i]) i++;
        console.log(`::error file=${p}::ecart a l'octet ${i} (taille ${old.length} vs ${buf.length}) : fichier=${JSON.stringify(old.subarray(i, i + 60).toString())} genere=${JSON.stringify(buf.subarray(i, i + 60).toString())}`);
      }
    }
    continue;
  }
  if (!same) { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, buf); console.log("écrit", p); }
}
if (CHECK && stale.length) { console.error("Fichiers générés pas à jour (lancer node build/build.mjs) :\n  " + stale.join("\n  ")); process.exit(1); }
console.log(CHECK ? "Fichiers générés à jour." : `${outputs.size} fichiers générés.`);
