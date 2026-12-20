// Construit :
//   outil/OneStream-Outil.html                (page unique : CSS + JS integres)
//   outil/modeles/*.csv                        (modeles a remplir)
//   docs/outil.html                            (meme page, demonstration en ligne)
//   docs/processus/*.html                      (une fiche par processus)
//   docs/feuille-de-route.html, FEUILLE-DE-ROUTE.md (a faire, depuis src/site/roadmap.mjs)
//   docs/telechargement/OneStream-Outil.zip    (tout le necessaire pour le poste local)
// Usage : node build/build.mjs          -> ecrit les fichiers
//         node build/build.mjs --check  -> echoue si les fichiers commites ne sont pas a jour
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { PROCESSES, STATUS } from "../src/site/processes.mjs";
import { AXES, TYPES } from "../src/site/roadmap.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");
const require = createRequire(import.meta.url);
const core = require(join(ROOT, "src/tool/core.js"));
const outputs = new Map(); // chemin -> Buffer
const VERSION = readFileSync(join(ROOT, "VERSION"), "utf8").trim();
const read = (p) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const put = (p, content) => outputs.set(p, Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ------------------------------------------------------------------ 1. page unique
const js = (p) => read(p).replace(/<\/script/gi, "<\\/script");
const tool = read("src/tool/tool.html")
  .replace("/*@CSS*/", () => read("src/tool/style.css"))
  .replace("/*@CORE*/", () => js("src/tool/core.js"))
  .replace("/*@APP*/", () => js("src/tool/app.js"))
  .replace("/*@REFERENTIEL*/", () => js("src/tool/referentiel.js"))
  .replace("/*@CONSO*/", () => js("src/tool/conso.js"))
  .replace("__VERSION__", VERSION);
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

// ------------------------------------------------------------------ 3 bis. feuille de route (page + markdown)
{
  const PRIO = { P1: "Prochain lot", P2: "Ensuite", P3: "Si utile" };
  const EFFORT = { S: "moins d'une journée", M: "quelques jours", L: "une semaine ou plus" };
  const all = AXES.flatMap((a) => a.items.map((it) => ({ ...it })));
  const count = (f) => all.filter(f).length;
  const preview = `<h2>Aperçu : connexion, confirmation et compte rendu</h2>
<p class="small muted">Maquette des trois éléments ID-01, EX-01 et EX-06, livrés en version 0.6.0 : à essayer dans la démonstration. Valeurs fictives.</p>
<div class="grid">
  <div class="card"><h3>Badge en haut à droite</h3>
    <p><span class="badge test">TEST</span> <span class="badge" style="background:var(--ok-soft);color:var(--ok)">● connecté</span></p>
    <p class="small"><b>j.martin</b> · Jeanne Martin<br>Application <code>CONSO_TEST</code><br><span class="muted">vérifié il y a 2 min · peut appliquer</span></p>
    <p class="small muted">Un clic ouvre le panneau « Où suis-je ? » : serveur, profil, dimension, filtre, liste lue le…</p></div>
  <div class="card"><h3>Confirmation avant exécution</h3>
    <p class="small"><b>Vous allez appliquer 42 modifications</b><br>
    TEST · CONSO_TEST · utilisateur j.martin<br>Renommage · <code>UD7_Principal</code> (UD7#Root.Descendants)</p>
    <p class="small">Résultat prévu (dry run de 10:42) : 42 modifiées, 3 inchangées ignorées, 0 erreur.<br>
    <span class="old">Capex</span> → <span class="new">Investissements (CAPEX)</span> · …</p>
    <p class="small muted">Réversible : retour arrière en un clic depuis le journal.</p>
    <p class="row"><button>Annuler</button><button class="primary">Exécuter</button></p></div>
  <div class="card"><h3>Compte rendu d'audit</h3>
    <p class="small">Lot <code>apply-20261220-104512</code> · 6 s · j.martin<br>
    <span class="pill ok">modifié</span> 42 &nbsp; <span class="pill info">inchangé</span> 3 &nbsp; <span class="pill err">erreur</span> 0</p>
    <p class="small">Vérification après application : <b>0 écart</b>.<br>Journal : <code>journaux\\2026-12\\apply-…csv</code></p>
    <p class="row"><button>Copier le résumé</button><button>Imprimer</button></p></div>
</div>`;
  const row = (it) => `<tr data-type="${it.type}" data-prio="${it.prio}" data-done="${it.done ? 1 : 0}">
<td class="mono small">${esc(it.id)}</td>
<td><b>${esc(it.t)}</b>${it.done ? ` <span class="pill ok">livré v${esc(it.done)}</span>` : ""}${it.ask ? ' <span class="pill warn">demandé</span>' : ""}<div class="small muted">${esc(it.d)}</div>${it.dep ? `<div class="small">Dépend de : ${esc(it.dep)}</div>` : ""}</td>
<td class="small">${esc(TYPES[it.type])}</td>
<td><span class="pill ${it.prio === "P1" ? "err" : it.prio === "P2" ? "warn" : "info"}">${esc(it.prio)}</span></td>
<td class="small" title="${esc(EFFORT[it.effort])}">${esc(it.effort)}</td></tr>`;

  const sections = AXES.map((a) => {
    const items = a.items.map((it) => ({ ...it }));
    return `<h2 id="${a.id}">${esc(a.title)}</h2>
<p class="small muted">${esc(a.intro)}</p>
<div class="tablebox" style="max-height:none"><table>
<thead><tr><th style="width:70px">Réf.</th><th>Élément</th><th style="width:140px">Type</th><th style="width:60px">Priorité</th><th style="width:60px">Effort</th></tr></thead>
<tbody>${items.map(row).join("\n")}</tbody></table></div>`;
  }).join("\n");
  const body = `<h1>Feuille de route</h1>
<p class="lead">Tout ce qui peut être ajouté ou amélioré, classé par thème. Les éléments marqués <span class="pill ok">livré</span> sont dans l'outil ;
les autres servent à choisir ensemble le prochain lot.</p>
<div class="kpis">
  <div class="kpi"><b>${all.length}</b><span>éléments</span></div>
  <div class="kpi"><b>${count((i) => i.done)}</b><span>livrés</span></div>
  ${Object.entries(PRIO).map(([k, l]) => `<div class="kpi"><b>${count((i) => i.prio === k)}</b><span>${esc(k)} · ${esc(l)}</span></div>`).join("")}
  <div class="kpi"><b>${count((i) => i.ask)}</b><span>demandés</span></div>
  <div class="kpi"><b>${count((i) => i.dep)}</b><span>dépendent de OneStream ou de l'admin</span></div>
</div>
<div class="card"><div class="row">
  <label>Priorité <select id="fPrio"><option value="">Toutes</option>${Object.entries(PRIO).map(([k, l]) => `<option value="${k}">${k} · ${esc(l)}</option>`).join("")}</select></label>
  <label>État <select id="fDone"><option value="">Tous</option><option value="0">À faire</option><option value="1">Livrés</option></select></label>
  <label>Type <select id="fType"><option value="">Tous</option>${Object.entries(TYPES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
  <span class="small muted">Effort : S = ${esc(EFFORT.S)}, M = ${esc(EFFORT.M)}, L = ${esc(EFFORT.L)}.</span>
</div>
<p class="small" style="margin:10px 0 0">Thèmes : ${AXES.map((a) => `<a href="#${a.id}">${esc(a.title)}</a>`).join(" · ")}</p></div>
${preview}
${sections}
<script>
  const f = () => { const p = document.getElementById("fPrio").value, t = document.getElementById("fType").value, d = document.getElementById("fDone").value;
    document.querySelectorAll("tr[data-prio]").forEach((r) => { r.hidden = (p && r.dataset.prio !== p) || (t && r.dataset.type !== t) || (d && r.dataset.done !== d); }); };
  ["fPrio", "fType", "fDone"].forEach((id) => (document.getElementById(id).onchange = f));
</script>`;
  put("docs/feuille-de-route.html", layout("Feuille de route", body, 0));

  const md = [`# Feuille de route`, ``,
    `Généré depuis \`src/site/roadmap.mjs\` (ne pas modifier à la main). Version en ligne : page « Feuille de route » du site. Les éléments livrés sont retirés de cette liste et décrits dans \`CHANGELOG.md\` ; les références (ID-06, QOL-03…) ne changent jamais.`, ``,
    `Priorité : P1 = ${PRIO.P1}, P2 = ${PRIO.P2}, P3 = ${PRIO.P3}. Effort : S = ${EFFORT.S}, M = ${EFFORT.M}, L = ${EFFORT.L}.`, ``];

  for (const a of AXES) {
    md.push(`## ${a.title}`, ``, a.intro, ``);
    for (const it of a.items) {
      const id = it.id;
      md.push(`- [${it.done ? "x" : " "}] **${id} · ${it.t}**${it.done ? ` (livré v${it.done})` : ""} (${it.prio}, ${it.effort}, ${TYPES[it.type]}${it.ask ? ", demandé" : ""}${it.dep ? `, dépend de : ${it.dep}` : ""})  `, `  ${it.d}`);
    }
    md.push(``);
  }
  put("FEUILLE-DE-ROUTE.md", md.join("\n"));
}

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
  { name: Z + "demarrage-automatique.ps1", data: bom(read("outil/demarrage-automatique.ps1")) },
  { name: Z + "Demarrage-Automatique.cmd", data: crlf(read("outil/Demarrage-Automatique.cmd")) },
  { name: Z + "archiver-journaux.ps1", data: bom(read("outil/archiver-journaux.ps1")) },
  { name: Z + "LISEZ-MOI.txt", data: crlf(read("outil/LISEZ-MOI.txt")) },
  { name: Z + "serveurs-autorises.txt", data: crlf(read("outil/serveurs-autorises.txt")) },
  ...Object.entries(csvModels).map(([n, c]) => ({ name: Z + "modeles/" + n, data: Buffer.from(c, "utf8") })),
  { name: Z + "pour-administrateur/README.md", data: crlf(read("onestream/README.md")) },
  { name: Z + "pour-administrateur/OS_MetadataSync.vb", data: crlf(read("onestream/business_rules/OS_MetadataSync.vb")) },
  { name: Z + "pour-administrateur/OS_ConsoAuto.vb", data: crlf(read("onestream/business_rules/OS_ConsoAuto.vb")) },
  { name: Z + "pour-administrateur/XFC_MetadataSyncLog.sql", data: crlf(read("onestream/sql/XFC_MetadataSyncLog.sql")) },
];
const zipBuf = zip(zipFiles);
put("docs/telechargement/OneStream-Outil.zip", zipBuf);
// empreinte publiee a cote du zip (format sha256sum) : permet de verifier que le fichier n'a pas ete modifie
put("docs/telechargement/OneStream-Outil.zip.sha256", `${createHash("sha256").update(zipBuf).digest("hex")}  OneStream-Outil.zip\n`);

// ------------------------------------------------------------------ ecriture / verification
let stale = [];
for (const [p, buf] of outputs) {
  const full = join(ROOT, p);
  const same = existsSync(full) && Buffer.compare(readFileSync(full), buf) === 0;
  // le zip depend de la version de zlib : il est regenere a la publication, on ne le compare pas
  if (CHECK) {
    if (!same && !p.endsWith(".zip") && !p.endsWith(".sha256")) {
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
