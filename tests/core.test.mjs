// Tests de la logique de l'outil : node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const C = require("../src/tool/core.js");
const cfg = C.normalizeConfig({});
const demoCfg = C.normalizeConfig({ dims: C.DEMO_DIMS });

const snap = C.snapshotFromRows([
  { name: "A", description: "Alpha" }, { name: "B", description: "Beta" }, { name: "C", description: "Gamma" },
]);
const statuses = (plan) => Object.fromEntries(plan.items.map((i) => [i.member, i.status]));
const messages = (plan) => plan.items.flatMap((i) => i.issues.map((x) => x[1])).join("\n");

test("sha256 identique a node:crypto", () => {
  for (const s of ["", "abc", "é".repeat(1000), "x".repeat(55), "x".repeat(56), "x".repeat(64)]) {
    assert.equal(C.sha256(s), createHash("sha256").update(s, "utf8").digest("hex"));
  }
});

test("base64url aller-retour UTF-8 sans , ni =", () => {
  const s = JSON.stringify([{ After: "Créances, échues = 100 %" }]);
  const enc = C.b64urlEncode(s);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.equal(C.b64urlDecode(enc), s);
});

test("CSV : ; guillemets, BOM, lignes vides", () => {
  const p = C.CSV.parse('\uFEFFmember;new_description\r\nA;"x; ""y"""\r\n\r\nB;z\r\n');
  assert.deepEqual(p.header, ["member", "new_description"]);
  assert.equal(p.records[0].new_description, 'x; "y"');
  assert.equal(p.records.length, 2);
  const out = C.CSV.stringify(["a"], [["x;y"]]);
  assert.equal(out, '\uFEFFa\r\n"x;y"\r\n');
});

test("renommage : statuts", () => {
  const plan = C.buildPlan("rename", [{ member: "A", new_description: "Alpha bis" }, { member: "B", new_description: "Beta" }], snap, cfg);
  assert.deepEqual(statuses(plan), { A: "would_update", B: "unchanged" });
  assert.equal(plan.errors, 0);
});

test("renommage : membre inconnu, doublon, espaces, caracteres invisibles", () => {
  const plan = C.buildPlan("rename", [
    { member: "Z", new_description: "Zed" }, { member: "A", new_description: "x" }, { member: "A", new_description: "y" },
    { member: "B", new_description: " Beta " }, { member: "C", new_description: "Ga\nmma" },
  ], snap, cfg);
  const m = messages(plan);
  assert.match(m, /introuvable/);
  assert.match(m, /déjà présent ligne 3/);
  assert.match(m, /espace en début/);
  assert.match(m, /invisible/);
  assert.ok(plan.errors >= 4);
});

test("renommage : description deja utilisee = avertissement seulement", () => {
  const plan = C.buildPlan("rename", [{ member: "A", new_description: "Gamma" }], snap, cfg);
  assert.equal(plan.errors, 0);
  assert.match(messages(plan), /déjà portée par : C/);
});

test("ajout d'entites : regles", () => {
  const s = C.snapshotFromRows([{ name: "HOLD", description: "Holding" }, { name: "EXIST", description: "x" }]);
  const plan = C.buildPlan("add_entity", [
    { name: "NEW1", description: "Filiale 1", parent: "HOLD", currency: "EUR", ownership_pct: "100", consolidation_pct: "100", method: "FullConsolidation", is_ic: "oui" },
    { name: "NEW2", description: "Sous-filiale", parent: "NEW1", currency: "eur", ownership_pct: "80", consolidation_pct: "", method: "", is_ic: "non" },
    { name: "EXIST", description: "Doublon", parent: "HOLD", currency: "EUR", is_ic: "oui" },
    { name: "NEW 3", description: "Orphelin", parent: "NOPE", currency: "EURO", method: "Magic", is_ic: "peut-être" },
  ], s, cfg);
  const st = statuses(plan);
  assert.equal(st.NEW1, "would_create");
  assert.equal(st.NEW2, "would_create");
  assert.equal(st.EXIST, "error");
  assert.equal(st["NEW 3"], "error");
  const m = messages(plan);
  for (const re of [/hors périmètre/, /existe déjà/, /Parent introuvable/, /Devise/, /Méthode inconnue/, /IC : oui ou non/, /lettres sans accent/]) assert.match(m, re);
});

test("ajout de comptes : type obligatoire", () => {
  const s = C.snapshotFromRows([{ name: "60", description: "Achats" }]);
  const plan = C.buildPlan("add_account", [{ name: "601", description: "x", parent: "60", account_type: "Charge", is_ic: "non" }], s, cfg);
  assert.match(messages(plan), /Type de compte inconnu/);
});

test("le hash change si une valeur change", () => {
  const a = C.buildPlan("rename", [{ member: "A", new_description: "v1" }], snap, cfg);
  const b = C.buildPlan("rename", [{ member: "A", new_description: "v2" }], snap, cfg);
  assert.notEqual(a.hash, b.hash);
});

test("demo : extraction, dry run, application, conflit", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, demoCfg, { baseUrl: "https://demo" }), "secret", demo.transport);
  const ping = await C.ping(client, demoCfg);
  assert.ok(ping.ok);

  const rows = await C.extract(client, demoCfg, "ud7");
  const s = C.snapshotFromRows(rows);
  assert.equal(s.get("ud7_capex").description, "Capex");

  const plan = C.buildPlan("rename", [{ member: "UD7_CAPEX", new_description: "Investissements" }, { member: "UD7_OPEX", new_description: "Opex" }], s, cfg);
  const dry = await C.runPlan(plan, client, cfg, "dry-run", { actor: "t" });
  assert.equal(dry.failed, 0);
  assert.equal(dry.counts.would_update, 1);
  assert.equal(demo.state.dims.UD7_Principal.ud7_capex.description, "Capex"); // rien n'est sauvegarde

  const applied = await C.runPlan(plan, client, cfg, "apply", { actor: "t" });
  assert.equal(applied.counts.updated, 1);
  assert.equal(demo.state.dims.UD7_Principal.ud7_capex.description, "Investissements");

  // meme plan rejoue : la valeur actuelle n'est plus celle de la liste -> conflit
  const again = await C.runPlan(plan, client, cfg, "dry-run", { actor: "t" });
  assert.equal(again.entries[0].status, "unchanged"); // deja a la valeur cible
  const other = C.buildPlan("rename", [{ member: "UD7_CAPEX", new_description: "Autre" }], s, cfg);
  const conflict = await C.runPlan(other, client, cfg, "dry-run", { actor: "t" });
  assert.equal(conflict.entries[0].status, "conflict");
  assert.equal(conflict.failed, 1);
});

test("refus d'un plan modifie ou en erreur", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, cfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const plan = C.buildPlan("rename", [{ member: "A", new_description: "x" }], snap, cfg);
  plan.items[0].after = "modifie";
  await assert.rejects(C.runPlan(plan, client, cfg, "apply", {}), /a changé/);
  const bad = C.buildPlan("rename", [{ member: "Z", new_description: "x" }], snap, cfg);
  await assert.rejects(C.runPlan(bad, client, cfg, "apply", {}), /erreur/);
});

test("messages HTTP compréhensibles", async () => {
  const client = C.makeClient(Object.assign({}, cfg, { baseUrl: "https://x" }), "s", async () => ({ status: 401, text: "" }));
  await assert.rejects(C.ping(client, cfg), /Clé refusée/);
});

test("configuration : migration des anciennes dimensions et filtres par defaut", () => {
  const c = C.normalizeConfig({ dims: { UD7: { dimType: "UD7", dimName: "X7", filter: "U7#Root.Descendants" } } });
  assert.equal(c.dims.length, 1);
  assert.equal(c.dims[0].dimName, "X7");
  const d = C.normalizeConfig({ dims: [{ label: "Flux", dimType: "Flow", dimName: "Flux" }, { dimType: "Bidon", dimName: "Z" }] });
  assert.equal(d.dims.length, 1);
  assert.equal(d.dims[0].filter, "F#Root.Descendants");
  assert.deepEqual(C.dimsFor("add_member", demoCfg).map((x) => x.key), ["ud7", "ud1", "flow"]);
  assert.deepEqual(C.dimsFor("add_entity", demoCfg).map((x) => x.key), ["entity"]);
});

test("demo : renommage sur une autre dimension (UD1) et ajout generique", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, demoCfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const s = C.snapshotFromRows(await C.extract(client, demoCfg, "ud1"));
  const plan = C.buildPlan("rename", [{ member: "ACT_IND", new_description: "Industrie lourde" }], s, demoCfg, "ud1");
  assert.equal(plan.dimName, "UD1_Activites");
  const run = await C.runPlan(plan, client, demoCfg, "apply", {});
  assert.equal(run.counts.updated, 1);
  assert.equal(demo.state.dims.UD1_Activites.act_ind.description, "Industrie lourde");
  const add = C.buildPlan("add_member", [{ name: "F_FUS", description: "Fusions", parent: "F_TOP" }],
    C.snapshotFromRows(await C.extract(client, demoCfg, "flow")), demoCfg, "flow");
  assert.equal(add.items[0].status, "would_create");
});
