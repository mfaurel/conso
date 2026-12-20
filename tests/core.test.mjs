// Tests de la logique de l'outil : node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const C = require("../src/tool/core.js");
const cfg = C.normalizeConfig({ dimSource: "manual", dims: [
  { dimType: "UD7", dimName: "UD7_Principal" }, { dimType: "Entity", dimName: "Entites" }, { dimType: "Account", dimName: "Comptes" }] });
const demoCfg = C.normalizeConfig({ dimSource: "manual", dims: C.DEMO_DIMS });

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

  const rows = await C.extract(client, demoCfg, "ud7_principal");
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
  assert.deepEqual(C.dimsFor("add_member", demoCfg).map((x) => x.key), ["ud7_principal", "ud1_fonctions", "flux"]);
  assert.deepEqual(C.dimsFor("add_entity", demoCfg).map((x) => x.key), ["entites"]);
  assert.equal(C.normalizeConfig({}).dimSource, "auto");
  assert.equal(C.normalizeConfig({ dims: [{ dimType: "UD1", dimName: "X" }] }).dimSource, "manual"); // ancien profil
  const k = C.normalizeConfig({ conso: { cube: "G", schedule: { enabled: true } } });
  assert.equal(k.conso.cube, "G");
  assert.deepEqual(k.conso.schedule.slots, ["07:00", "13:00", "18:00", "22:00"]);
  assert.equal(k.conso.sequenceName, "OS_ConsoAuto");
});

test("demo : renommage sur une autre dimension (UD1) et ajout generique", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, demoCfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const s = C.snapshotFromRows(await C.extract(client, demoCfg, "ud1_fonctions"));
  const plan = C.buildPlan("rename", [{ member: "FCT_PROD", new_description: "Production industrielle" }], s, demoCfg, "ud1_fonctions");
  assert.equal(plan.dimName, "UD1_Fonctions");
  const run = await C.runPlan(plan, client, demoCfg, "apply", {});
  assert.equal(run.counts.updated, 1);
  assert.equal(demo.state.dims.UD1_Fonctions.fct_prod.description, "Production industrielle");
  const add = C.buildPlan("add_member", [{ name: "F_FUS", description: "Fusions", parent: "F_TOP" }],
    C.snapshotFromRows(await C.extract(client, demoCfg, "flux")), demoCfg, "flux");
  assert.equal(add.items[0].status, "would_create");
});

test("identite : lecture du Ping et alertes d'incoherence", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, demoCfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const p = await C.ping(client, demoCfg);
  assert.equal(p.identity.user, "j.martin");
  assert.equal(p.identity.fullName, "Jeanne Martin (démo)");
  assert.equal(p.identity.canApply, true);
  assert.deepEqual(p.identity.groups, []); // ni groupes ni e-mail dans la table partagee
  const ok = C.identityWarnings(p.identity, { appName: "Demo", windowsUser: "jmartin", actor: "Jeanne Martin" });
  assert.equal(ok.length, 0);
  const bad = C.identityWarnings(p.identity, { appName: "Prod", windowsUser: "pdupont", actor: "Paul Dupont" });
  assert.deepEqual(bad.map((x) => x[0]), ["error", "warning", "warning"]);
  // ancienne regle : seulement "pong"
  const old = C.identityFromPing([{ Status: "pong", UserName: "x" }]);
  assert.equal(old.user, "x");
  assert.equal(old.canApply, null);
});

test("decouverte : dimensions, cubes et affectations lues dans OneStream", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, cfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const d = await C.discover(client, C.normalizeConfig({}));
  assert.deepEqual(d.cubes.map((c) => c.name), ["Groupe", "Budget"]);
  assert.deepEqual(d.scenarios.map((x) => x.name), ["Actual", "Budget", "Forecast"]);
  const ud1 = d.dims.find((x) => x.dimType === "UD1");
  assert.equal(ud1.name, "UD1_Fonctions");
  assert.deepEqual(ud1.cubes, ["Groupe", "Budget"]);
  const dims = C.dimsFromDiscovery(d);
  assert.ok(!dims.some((x) => x.dimType === "Scenario" || /^Root/.test(x.dimName)));
  assert.deepEqual(dims.map((x) => x.dimType), ["Entity", "Account", "Flow", "UD1", "UD2", "UD7"]);
  const c = C.normalizeConfig({ dims });
  assert.equal(C.dimsFor("rename", c).find((x) => x.dimType === "UD1").label, "Fonctions");
  assert.equal(C.dimTypeOf("10"), "UD1");
  assert.equal(C.dimTypeOf("ud8"), "UD8");
  // requete en echec : message clair
  const failing = C.makeClient(Object.assign({}, cfg, { baseUrl: "https://x" }), "s", async () => ({ status: 500, text: "Invalid object name 'Dim'" }));
  await assert.rejects(C.discover(failing, C.normalizeConfig({})), /liste des dimensions/);
});

test("arbre et comparaison", () => {
  const rows = [{ name: "Root", parent: "" }, { name: "A", parent: "Root" }, { name: "A1", parent: "A" }, { name: "B", parent: "Root" }, { name: "X", parent: "Inconnu" }];
  const t = C.buildTree(rows);
  assert.deepEqual(t.map((r) => `${r.depth}:${r.name}`), ["0:Root", "1:A", "2:A1", "1:B", "0:X"]);
  assert.deepEqual(t[2].path, ["Root", "A", "A1"]);
  const cyc = C.buildTree([{ name: "P", parent: "Q" }, { name: "Q", parent: "P" }]);
  assert.equal(cyc.length, 2);
  const a = [{ dimension: "D", name: "A", description: "a", parent: "R" }, { dimension: "D", name: "B", description: "b", parent: "R" }];
  const b = [{ dimension: "D", name: "A", description: "a2", parent: "S" }, { dimension: "D", name: "C", description: "c", parent: "R" }];
  assert.deepEqual(C.diffMembers(a, b).map((x) => `${x.change}:${x.name}`), ["removed:B", "added:C", "parent:A", "description:A"]);
});

test("planification : creneaux, rattrapage, periodes", () => {
  assert.deepEqual(C.parseSlots("7h, 13:00 ; 18h30 22:00 25:00 x").slots, ["07:00", "13:00", "18:30", "22:00"]);
  assert.deepEqual(C.parseSlots("25:00 x").bad, ["25:00", "x"]);
  const s = { enabled: true, slots: ["07:00", "13:00"], days: [1, 2, 3, 4, 5], graceMin: 20, skipDates: ["2026-12-25"] };
  const mon = new Date(2026, 11, 21, 13, 5); // lundi 21/12/2026 13:05
  assert.equal(C.dueSlot(s, mon, {}).key, "2026-12-21 13:00");
  assert.equal(C.dueSlot(s, mon, { "2026-12-21 13:00": "run" }), null);
  assert.equal(C.dueSlot(s, new Date(2026, 11, 21, 13, 30), {}), null); // delai de grace depasse
  assert.equal(C.dueSlot(s, new Date(2026, 11, 20, 13, 5), {}), null); // dimanche
  assert.equal(C.dueSlot(s, new Date(2026, 11, 25, 7, 1), {}), null); // jour ferme
  assert.equal(C.dueSlot(Object.assign({}, s, { enabled: false }), mon, {}), null);
  assert.equal(C.nextSlot(s, new Date(2026, 11, 24, 14, 0)).key, "2026-12-28 07:00"); // jeudi apres-midi -> lundi (25 ferme, WE)
  const missed = C.missedSlots(s, new Date(2026, 11, 21, 6, 0), new Date(2026, 11, 21, 15, 0), { "2026-12-21 07:00": "r" });
  assert.deepEqual(missed.map((x) => x.key), ["2026-12-21 13:00"]);
  const now = new Date(2026, 0, 15);
  assert.equal(C.resolvePeriod("M", now), "2026M1");
  assert.equal(C.resolvePeriod("M-1", now), "2025M12");
  assert.equal(C.resolvePeriod("2026m11", now), "2026M11");
  assert.equal(C.resolvePeriod("Y-1", now), "2025");
  assert.throws(() => C.resolvePeriod("hier", now), /Période illisible/);
});

test("demo : consolidation lancee, suivie puis rapport", async () => {
  const demo = C.createDemoBackend();
  demo.state.consoDelayMs = 0;
  const client = C.makeClient(Object.assign({}, cfg, { baseUrl: "https://demo" }), "s", demo.transport);
  const job = Object.assign({}, C.normalizeConfig({}).conso, { cube: "Groupe", entity: "GROUPE", scenario: "Actual", time: "2026M11" });
  job.checks = [{ label: "Bilan équilibré", script: "A#Ecart", expected: "0", tolerance: "1" }, { label: "Écart interco", script: "A#IC", expected: "0", tolerance: "0.1" }];
  await C.consoLaunch(client, cfg, job, "conso-test");
  const st = await C.consoStatus(client, cfg, "conso-test");
  assert.ok(st.started);
  assert.equal(st.report.status, "finished_with_issues");
  assert.deepEqual(st.report.checks.map((c) => c.status), ["ok", "ko"]);
  assert.equal(st.report.ko, 1);
  await assert.rejects(C.consoLaunch(client, cfg, Object.assign({}, job, { cube: "" }), "x"), /obligatoires/);
});

test("requetes importees : SELECT seul, table de journal en identifiant simple", () => {
  assert.ok(C.safeSelect("SELECT d.Name, d.LastUpdate FROM Dim d ORDER BY d.Name", "x").startsWith("SELECT"));
  for (const bad of ["DELETE FROM Dim", "SELECT 1; DROP TABLE Dim", "SELECT * INTO T FROM Dim", "SELECT 1 -- x", "EXEC sp_who", "SELECT * FROM Dim /* x */", "SELECT 1 WAITFOR DELAY '0:0:5'"]) {
    assert.throws(() => C.safeSelect(bad, "x"), /refusée/, bad);
  }
  assert.equal(C.safeIdent("dbo.XFC_MetadataSyncLog"), "dbo.XFC_MetadataSyncLog");
  assert.throws(() => C.safeIdent("XFC_Log; DROP TABLE Dim"), /invalide/);
});

// ---- TST-05 : encodages et formats de fichiers
const enc = (s, bom) => Buffer.concat([bom ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0), Buffer.from(s, "utf8")]);
const ansi = (s) => Buffer.from([...s].map((c) => ({ "é": 0xe9, "è": 0xe8, "à": 0xe0, "ç": 0xe7, "ô": 0xf4, "€": 0x80, "’": 0x92 }[c] ?? c.charCodeAt(0))));
const toBuf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
test("CSV : UTF-8 avec ou sans BOM, ANSI Windows-1252 (export Excel)", () => {
  const txt = "member;new_description\nA;Café Hôtel 5 €\n";
  assert.equal(C.CSV.decode(toBuf(enc(txt, false))), txt);
  assert.equal(C.CSV.decode(toBuf(enc(txt, true))), txt);
  assert.equal(C.CSV.decode(toBuf(ansi(txt))), txt);
  assert.equal(C.CSV.parse(C.CSV.decode(toBuf(ansi(txt)))).records[0].new_description, "Café Hôtel 5 €");
});
test("CSV : séparateur point-virgule, virgule ou tabulation, fins de ligne CRLF, LF, CR", () => {
  for (const d of [";", ",", "\t"]) for (const nl of ["\r\n", "\n", "\r"]) {
    const p = C.CSV.parse(["member", "new_description"].join(d) + nl + ["A", "Libellé"].join(d) + nl + ["B", "Autre"].join(d));
    assert.equal(p.delim, d);
    assert.deepEqual(p.records.map((r) => [r.member, r.new_description]), [["A", "Libellé"], ["B", "Autre"]]);
  }
});
test("CSV : guillemets, séparateur et retour à la ligne dans une valeur, aller-retour", () => {
  const rows = [["A", 'Dit "oui"; puis non'], ["B", "ligne1\nligne2"], ["C", "a,b"]];
  const back = C.CSV.parse(C.CSV.stringify(["member", "new_description"], rows));
  assert.deepEqual(back.records.map((r) => [r.member, r.new_description]), rows);
});
test("CSV : ligne avec trop de colonnes signalée, ligne courte complétée", () => {
  const p = C.CSV.parse("a;b\n1;2;3\n4\n");
  assert.equal(p.records[0]._extra, true);
  assert.equal(p.records[1].b, "");
});
test("jwtExpiry : date d'expiration d'un JWT, null pour un jeton opaque", () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = `${b64({ alg: "none" })}.${b64({ exp: 1893456000 })}.sig`;
  assert.equal(C.jwtExpiry(jwt).toISOString(), "2030-01-01T00:00:00.000Z");
  assert.equal(C.jwtExpiry("Bearer " + jwt).getTime(), 1893456000000);
  assert.equal(C.jwtExpiry("abcdef0123456789"), null);
  assert.equal(C.jwtExpiry("a.b.c"), null);
});

// ---- EX-09 : arrêt propre entre deux paquets
test("runPlan : arrêt demandé entre deux paquets, lignes non envoyées signalées", async () => {
  const demo = C.createDemoBackend();
  const small = Object.assign({}, demoCfg, { baseUrl: "https://demo", chunkSize: 1 });
  const client = C.makeClient(small, "secret", demo.transport);
  const s = C.snapshotFromRows(await C.extract(client, small, "ud7_principal"));
  const names = [...s.keys()].slice(0, 3);
  const plan = C.buildPlan("rename", names.map((m, i) => ({ member: s.get(m).name, new_description: "Nouveau " + i })), s, small);
  const progress = [];
  let calls = 0;
  const run = await C.runPlan(plan, client, small, "apply", { actor: "t", onProgress: (m, d, t) => progress.push([d, t]), shouldStop: () => ++calls >= 1 });
  assert.equal(run.stopped, true);
  assert.equal(run.counts.updated, 1);
  assert.equal(run.counts.not_sent, 2);
  assert.equal(run.packets.sent, 1);
  assert.ok(run.failed >= 2); // un lot interrompu n'est jamais « sans écart »
  assert.deepEqual(progress[0], [0, 3]);
  assert.equal(run.entries.filter((e) => e.status === "not_sent").length, 2);
});
test("journal : le parent et les propriétés d'une création sont conservés (promotion vers un autre environnement)", async () => {
  const demo = C.createDemoBackend();
  const client = C.makeClient(Object.assign({}, demoCfg, { baseUrl: "https://demo" }), "secret", demo.transport);
  const s = C.snapshotFromRows(await C.extract(client, demoCfg, "entites"));
  const parent = [...s.values()][0].name;
  const plan = C.buildPlan("add_entity", [{ name: "NEW_E1", description: "Nouvelle", parent, currency: "EUR", ownership_pct: "100", consolidation_pct: "100", method: "FullConsolidation", is_ic: "non" }], s, demoCfg, "entites");
  const run = await C.runPlan(plan, client, demoCfg, "dry-run", { actor: "t" });
  assert.equal(run.entries[0].parent, parent);
  assert.equal(run.entries[0].props.Currency, "EUR");
});

// ---- TST-04 : volumes
function bigList(n) {
  const rows = [{ name: "ROOT", description: "Racine", parent: "" }];
  for (let i = 1; i < n; i++) rows.push({ name: "M" + String(i).padStart(6, "0"), description: "Membre numéro " + i, parent: i < 50 ? "ROOT" : "M" + String(Math.floor(i / 20)).padStart(6, "0") });
  return rows;
}
for (const n of [5000, 20000]) {
  test(`volume : ${n} membres, arbre, index et contrôle d'un lot de ${Math.min(n, 5000)} lignes`, () => {
    const rows = bigList(n);
    let t = Date.now();
    const snap = C.snapshotFromRows(rows);
    const tree = C.buildTree(rows);
    assert.equal(tree.length, n);
    assert.ok(Date.now() - t < 5000, `arbre + index : ${Date.now() - t} ms`);
    const lines = rows.slice(1, Math.min(n, 5001)).map((r, i) => ({ member: r.name, new_description: r.description + " (révisé)" }));
    t = Date.now();
    const plan = C.buildPlan("rename", lines, snap, cfg);
    assert.equal(plan.errors, 0);
    assert.equal(plan.items.filter((i) => i.status === "would_update").length, lines.length);
    assert.ok(Date.now() - t < 5000, `contrôle : ${Date.now() - t} ms`);
    assert.equal(Math.ceil(lines.length / cfg.chunkSize), Math.ceil(lines.length / 100)); // découpage en paquets de 100
  });
}
test("volume : différences entre deux listes de 20 000 membres", () => {
  const a = bigList(20000), b = bigList(20000).map((r, i) => (i % 100 === 0 ? { ...r, description: r.description + "!" } : r)).slice(0, 19990);
  const t = Date.now();
  const d = C.diffMembers(a.map((r) => ({ ...r, dimension: "X" })), b.map((r) => ({ ...r, dimension: "X" })));
  assert.ok(d.filter((x) => x.change === "removed").length === 10);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

// ---- NAV-06 : parents multiples (hiérarchies alternatives)
test("parents multiples : extraction regroupée, arbre avec liens, écarts d'ensemble", async () => {
  const demo = C.createDemoBackend();
  const dcfg = C.normalizeConfig({ baseUrl: "https://demo", dimSource: "manual", dims: [{ dimType: "UD2", dimName: "UD2_Produits" }] });
  const client = C.makeClient(dcfg, "secret", demo.transport);
  const rows = await C.extract(client, dcfg, dcfg.dims[0].key);
  const collab = rows.find((r) => r.name === "PRD_COLLAB");
  assert.equal(rows.filter((r) => r.name === "PRD_COLLAB").length, 1);
  assert.equal(collab.parent, "PRD_PAP");
  assert.deepEqual(collab.others, ["PRD_ACC"]);
  const tree = C.buildTree(rows);
  assert.equal(tree.filter((t) => t.name === "PRD_COLLAB").length, 2);
  assert.equal(tree.filter((t) => t.name === "PRD_COLLAB" && t.alt).length, 1);
  assert.equal(tree.find((t) => t.name === "PRD_COLLAB" && t.alt).path.at(-2), "PRD_ACC");
  assert.equal(tree.filter((t) => !t.alt).length, rows.length);
  // même ensemble de parents dans un autre ordre = pas d'écart ; parent retiré = écart
  const a = [{ dimension: "X", name: "M", description: "d", parent: "A", others: ["B"] }];
  assert.equal(C.diffMembers(a, [{ dimension: "X", name: "M", description: "d", parent: "B", others: ["A"] }]).length, 0);
  const d = C.diffMembers(a, [{ dimension: "X", name: "M", description: "d", parent: "A", others: [] }]);
  assert.equal(d.length, 1); assert.equal(d[0].change, "parent"); assert.equal(d[0].before, "A | B");
  assert.deepEqual(C.mergeParents([{ name: "M", parent: "A" }, { name: "m", parent: "B" }, { name: "M", parent: "a" }]), [{ name: "M", parent: "A", others: ["B"] }]);
});
