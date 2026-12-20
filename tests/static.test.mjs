// Analyse statique sans dependance : syntaxe des sources JavaScript, liens et ancres du site, contenu du zip.
// Lancer : node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const walk = (dir, ext) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === "node_modules" || n === ".git" ? [] : walk(p, ext)) : ext.some((e) => n.endsWith(e)) ? [p] : [];
});

test("syntaxe : tous les fichiers .js et .mjs (node --check)", () => {
  const files = [...walk(join(ROOT, "src"), [".js", ".mjs"]), ...walk(join(ROOT, "docs", "assets"), [".js"]).filter((f) => !f.includes("vendor")), ...walk(join(ROOT, "tests"), [".mjs"]), ...walk(join(ROOT, "build"), [".mjs"])];
  assert.ok(files.length >= 8);
  for (const f of files) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    assert.equal(r.status, 0, `${relative(ROOT, f)} : ${r.stderr.split("\n").slice(0, 4).join(" ")}`);
  }
});

test("aucune fonction ou variable globale oubliee dans l'interface (console.log, debugger)", () => {
  for (const f of walk(join(ROOT, "src", "tool"), [".js"])) {
    const code = readFileSync(f, "utf8");
    assert.ok(!/\bdebugger\b/.test(code), `${relative(ROOT, f)} : debugger`);
    assert.ok(!/console\.log\(/.test(code), `${relative(ROOT, f)} : console.log`);
  }
});

test("site : tous les liens et ancres internes existent", () => {
  const docs = join(ROOT, "docs");
  const pages = walk(docs, [".html"]);
  const ids = new Map(pages.map((p) => [p, new Set([...readFileSync(p, "utf8").matchAll(/\b(?:id|data-panel)="([^"]+)"/g)].map((m) => m[1]))]));
  const broken = [];
  for (const p of pages) {
    if (p.endsWith("outil.html")) continue; // page generee : ses liens sont ceux de l'outil
    const html = readFileSync(p, "utf8");
    for (const m of html.matchAll(/\b(?:href|src)="([^"#]*)(#[^"]*)?"/g)) {
      const [, path, hash] = m;
      if (/^(https?:|mailto:|data:|javascript:)/.test(path)) continue;
      const target = path ? resolve(dirname(p), path) : p;
      let file = target;
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      if (!existsSync(file)) { broken.push(`${relative(ROOT, p)} : ${path} introuvable`); continue; }
      if (hash && hash.length > 1 && file.endsWith(".html") && !(ids.get(file) || new Set()).has(hash.slice(1))) broken.push(`${relative(ROOT, p)} : ancre ${path}${hash} introuvable`);
    }
  }
  assert.deepEqual(broken, []);
});

test("zip : contient tous les fichiers livres du dossier outil/ et la somme SHA-256 correspond", async () => {
  const zip = readFileSync(join(ROOT, "docs/telechargement/OneStream-Outil.zip"));
  const names = [];
  for (let i = zip.length - 22; i >= 0; i--) if (zip.readUInt32LE(i) === 0x06054b50) {
    let off = zip.readUInt32LE(i + 16);
    for (let n = zip.readUInt16LE(i + 10); n > 0; n--) {
      const len = zip.readUInt16LE(off + 28), extra = zip.readUInt16LE(off + 30), com = zip.readUInt16LE(off + 32);
      names.push(zip.toString("utf8", off + 46, off + 46 + len)); off += 46 + len + extra + com;
    }
    break;
  }
  for (const f of readdirSync(join(ROOT, "outil")).filter((n) => statSync(join(ROOT, "outil", n)).isFile())) {
    assert.ok(names.includes("OutilOneStream/" + f), `${f} absent du zip`);
  }
  const { createHash } = await import("node:crypto");
  const sum = readFileSync(join(ROOT, "docs/telechargement/OneStream-Outil.zip.sha256"), "utf8").trim().split(/\s+/)[0];
  assert.equal(sum, createHash("sha256").update(zip).digest("hex"));
});

test("site : aucune ressource externe, bibliothèque de diagrammes locale et verrouillée par SHA-384", async () => {
  const { createHash } = await import("node:crypto");
  const pages = walk(join(ROOT, "docs"), [".html", ".js"]).filter((f) => !f.includes("vendor"));
  const external = [];
  for (const p of pages) {
    const t = readFileSync(p, "utf8");
    for (const m of t.matchAll(/(?:<script[^>]+src|<link[^>]+href|import\s[^;]*from)\s*=?\s*["'](https?:\/\/[^"']+)["']/g)) external.push(`${relative(ROOT, p)} : ${m[1]}`);
  }
  assert.deepEqual(external, []);
  const lib = readFileSync(join(ROOT, "docs/assets/vendor/mermaid.min.js"));
  const sri = "sha384-" + createHash("sha384").update(lib).digest("base64");
  assert.ok(readFileSync(join(ROOT, "docs/assets/diagrammes.js"), "utf8").includes(sri), "somme SRI de diagrammes.js différente du fichier vendor");
  assert.ok(readFileSync(join(ROOT, "docs/assets/vendor/LISEZ-MOI.md"), "utf8").includes(sri));
});
