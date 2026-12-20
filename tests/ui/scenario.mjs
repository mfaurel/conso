// Scenario de bout en bout de l'outil, en mode demonstration, dans un navigateur sans interface (Chrome ou Edge).
// Usage : node tests/ui/scenario.mjs <chemin du navigateur> [dossier de captures]
// Code de sortie 1 au premier controle en echec ou en cas d'erreur JavaScript dans la page.
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [, , browser, shotDir] = process.argv;
if (!browser) { console.error("Usage : node tests/ui/scenario.mjs <navigateur> [captures]"); process.exit(2); }
const html = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "outil", "OneStream-Outil.html");
const profile = mkdtempSync(join(tmpdir(), "osoutil-ui-"));
const port = 9300 + Math.floor(Math.random() * 500);
const flags = ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1400,1000", "--no-first-run", "--no-default-browser-check"];
if (process.platform === "linux") flags.push("--no-sandbox", "--disable-gpu");
const proc = spawn(browser, [...flags, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets;
for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(250); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const jsErrors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") jsErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") jsErrors.push(d.params.args.map((a) => a.value).join(" "));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, replMode: true });
  if (r.result.exceptionDetails) throw new Error(`${expr.slice(0, 120)} -> ${r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text}`);
  return r.result.result.value;
};
const shot = async (name) => {
  if (!shotDir) return;
  mkdirSync(shotDir, { recursive: true });
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(shotDir, `${name}.png`), Buffer.from(r.result.data, "base64"));
};
let failures = 0;
const check = (label, cond, detail) => { console.log(`${cond ? "ok  " : "ÉCHEC"}  ${label}${detail !== undefined ? " : " + detail : ""}`); if (!cond) failures++; };
async function waitFor(expr, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr)) return true; await sleep(200); } return false; }
const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const setVal = (sel, v, evt = "input") => ev(`{ const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event(${JSON.stringify(evt)}, { bubbles: true })); }`);
const text = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ""`);
const modalTitle = () => text("#modalTitle");
const modalOpen = () => ev(`!document.getElementById("modal").hidden`);

try {
  await send("Runtime.enable"); await send("Page.enable");
  await send("Page.navigate", { url: pathToFileURL(html).href });
  await sleep(1200);
  check("page d'accueil", (await ev(`document.querySelector("section.active").dataset.panel`)) === "start");
  check("badge : non connecté", (await text("#idBadge")).includes("Non connecté"));

  // 1. connexion demo : identite + parametrage + membres
  await click("#startDemo");
  check("connexion puis Référentiel", await waitFor(`document.querySelector("section.active").dataset.panel === "referentiel"`, 30000));
  check("badge : utilisateur OneStream", (await text("#idBadge")).includes("Jeanne Martin"), await text("#idBadge"));
  check("badge : vérifié (vert)", await ev(`document.getElementById("idBadge").classList.contains("ok")`));
  check("référentiel : UD1 = Fonctions dans le cube Groupe", (await text("table.matrix")).includes("UD1_Fonctions"));
  check("référentiel : 6 dimensions modifiables", (await ev(`document.querySelectorAll('[data-panel=referentiel] [data-read]').length`)) === 6);
  check("référentiel : toutes les listes chargées", (await text("#refProgress")).includes("6 / 6"), await text("#refProgress"));
  await shot("1-referentiel");

  // 2. ou suis-je ?
  await click("#idBadge");
  check("panneau Où suis-je ?", await waitFor(`document.getElementById("modalTitle").textContent === "Où suis-je ?"`));
  const where = await text("#modalBody");
  check("panneau : identité, droits et application", where.includes("j.martin") && where.includes("Peut appliquer") && where.includes("Demo"));
  await shot("2-ou-suis-je");
  await click("#modalCancel");

  // 3. renommage sur UD1 (Fonctions), dimension choisie dans la liste lue
  await click('#tabs [data-tab="rename"]');
  await setVal("#rename_dim", "ud1_fonctions", "change");
  check("fil d'Ariane : dimension Fonctions", (await text("[data-panel=rename] .crumbs")).includes("Fonctions"));
  await click("#rename_bulk");
  check("sélecteur en arborescence", (await text("#pickerInfo")).includes("arborescence"));
  await setVal("#pickerSearch", "prod");
  await click("#pickAll"); await click("#pickOk");
  await sleep(200);
  const members = await ev(`[...document.querySelectorAll('#rename_rows .pick .v')].map(x => x.textContent).join(",")`);
  check("membres ajoutés depuis la liste", members === "FCT_PROD", members);
  await setVal('#rename_rows input[data-k="new_description"]', "Production industrielle");
  await ev(`document.querySelector('#rename_rows input[data-k="new_description"]').dispatchEvent(new Event("change", { bubbles: true }))`);
  await setVal("#rename_filter", "err", "change");
  check("filtre du tableau", (await text("#rename_count")).startsWith("0 ligne"), await text("#rename_count"));
  await setVal("#rename_filter", "", "change");
  await setVal("#rename_reason", "Test UI");
  await click("#rename_dry");
  check("confirmation du dry run", await waitFor(`document.getElementById("modalTitle").textContent === "Lancer le dry run ?"`));
  const recap = await text("#modalBody");
  check("récapitulatif : cible complète", recap.includes("UD1_Fonctions") && recap.includes("j.martin") && recap.includes("rien n'est modifié"));
  check("confirmation : détail technique sans clé", recap.includes("Détail technique") && recap.includes("DryRun") && !/secret|Bearer/i.test(recap));
  await shot("3-confirmation-dry-run");
  await click("#modalOk");
  check("compte rendu du dry run", await waitFor(`document.getElementById("modalTitle").textContent === "Compte rendu : dry run"`, 15000));
  check("dry run sans anomalie", (await text("#modalBody")).includes("Aucune anomalie"));
  await click("#modalOk");

  await click("#rename_apply");
  check("confirmation de l'application", await waitFor(`document.getElementById("modalTitle").textContent.startsWith("Appliquer")`));
  check("bouton bloqué tant que non relu", await ev(`document.getElementById("modalOk").disabled`));
  check("réversibilité annoncée", (await text("#modalBody")).includes("Réversible"));
  await ev(`{ const c = document.getElementById("confirmRead"); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); }`);
  check("bouton actif après relecture", !(await ev(`document.getElementById("modalOk").disabled`)));
  await click("#modalOk");
  check("compte rendu de l'application", await waitFor(`document.getElementById("modalTitle").textContent === "Compte rendu : application"`, 15000));
  const rep = await text("#modalBody");
  check("vérification après application : 0 écart", rep.includes("0 écart"), rep.slice(0, 200));
  await shot("4-compte-rendu");
  await click("#modalOk");
  check("retour arrière proposé", await ev(`!!document.querySelector('[data-panel=rename] [data-undo]')`));

  // 3 bis. confort : raccourcis, chemin du membre, brouillon, tout-profils
  await ev(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }))`);
  check("raccourcis : ? ouvre la liste", await waitFor(`document.getElementById("modalTitle").textContent === "Raccourcis clavier"`) && (await text("#modalBody")).includes("Alt + D"));
  await click("#modalOk");
  // 4. entites : parent choisi dans l'arbre, listes deroulantes
  await click('#tabs [data-tab="add_entity"]');
  await click("#add_entity_add");
  await setVal('#add_entity_rows input[data-k="name"]', "IT_SUB5");
  check("brouillon enregistré affiché", (await text("#add_entity_saved")).includes("Brouillon enregistré"), await text("#add_entity_saved"));
  await setVal('#add_entity_rows input[data-k="description"]', "Filiale Italia Srl");
  await ev(`document.querySelector('#add_entity_rows input[data-k="description"]').dispatchEvent(new Event("change", { bubbles: true }))`);
  await click("#add_entity_rows .pick");
  await setVal("#pickerSearch", "holding");
  await ev(`document.getElementById("pickerSearch").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))`);
  await sleep(200);
  check("entité : parent choisi, statut à créer", (await text("#add_entity_rows .pick .v")) === "FR_HOLDING" && (await text("#add_entity_rows .pill")).includes("créer"));

  // 4 bis. confort : coller un bloc Excel, trier, annuler, motifs predefinis
  await ev(`{ const dt = new DataTransfer(); dt.setData("text", "ZZ_B\\tDesc B\\nAA_A\\tDesc A"); document.querySelector('#add_entity_rows input[data-k="name"]').dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }`);
  await sleep(200);
  check("coller un bloc Excel : 2 lignes remplies", (await ev(`[...document.querySelectorAll('#add_entity_rows input[data-k="name"]')].map(i => i.value).join(",")`)) === "ZZ_B,AA_A");
  await ev(`document.querySelector('[data-panel=add_entity] th[data-sort="name"]').click()`);
  await sleep(200);
  check("tri par clic sur l'en-tête", (await ev(`[...document.querySelectorAll('#add_entity_rows input[data-k="name"]')].map(i => i.value).join(",")`)) === "AA_A,ZZ_B");
  await ev(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))`);
  await sleep(200);
  check("Ctrl+Z annule le tri", (await ev(`[...document.querySelectorAll('#add_entity_rows input[data-k="name"]')].map(i => i.value).join(",")`)) === "ZZ_B,AA_A");
  await click("#add_entity_undo"); await sleep(100);
  check("annuler le collage : retour à une seule ligne", (await ev(`document.querySelectorAll('#add_entity_rows input[data-k="name"]').length`)) === 1);
  await click("#add_entity_redo"); await sleep(100);
  check("rétablir le collage", (await ev(`document.querySelectorAll('#add_entity_rows input[data-k="name"]').length`)) === 2);
  await setVal("#add_entity_preset", "Clôture mensuelle", "change");
  await setVal("#add_entity_ticket", "INC42");
  check("motif prédéfini et ticket composent le motif", (await ev(`document.getElementById("add_entity_reason").value`)) === "Clôture mensuelle (ticket INC42)");

  // 5. consolidation manuelle puis planifiee
  await click('#tabs [data-tab="conso"]');
  check("conso : cubes lus dans OneStream", (await ev(`[...document.querySelectorAll("#cCube option")].map(o => o.value).join(",")`)).includes("Groupe"));
  await setVal("#cCube", "Groupe", "change"); await setVal("#cEntity", "GROUPE"); await setVal("#cScenario", "Actual", "change");
  await setVal('[data-ck="0"][data-f="script"]', "A#EcartBilan:C#Local");
  await setVal('[data-ck="1"][data-f="script"]', "A#EcartIC:C#Elimination");
  await click("#cSave");
  await click("#cLaunch");
  check("conso : confirmation avec périmètre", await waitFor(`document.getElementById("modalTitle").textContent.startsWith("Lancer la consolidation")`) && (await text("#modalBody")).includes("GROUPE"));
  await click("#modalOk");
  check("conso : terminée avec rapport", await waitFor(`(document.querySelector("#cHist tbody tr") || {}).textContent?.includes("terminée")`, 30000),
    await text("#cHist tbody tr"));
  check("conso : contrôles conformes", (await text("#cHist tbody tr")).includes("2 ✓ · 0 ✗"), await text("#cHist tbody tr"));
  const now = new Date(), slot = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  await setVal("#cSlots", slot);
  await ev(`document.querySelectorAll("[data-day]").forEach(c => c.checked = true)`);
  await click("#cSave");
  await click("#cToggle");
  check("planification : confirmation", await waitFor(`document.getElementById("modalTitle").textContent === "Activer la planification ?"`));
  await click("#modalOk");
  await sleep(300);
  check("planification active", (await text("#consoStatus")).includes("ACTIVE"));
  await ev(`window.OSConso.tick()`);
  check("créneau lancé automatiquement", await waitFor(`[...document.querySelectorAll("#cHist tbody tr")].some(tr => tr.textContent.includes(${JSON.stringify(slot)}) && tr.textContent.includes("terminée"))`, 30000));
  check("conso : exécutions lancées par OneStream listées", await waitFor(`document.querySelectorAll("#cSched tbody tr").length === 2`, 15000), await text("#cSched"));
  await click('#cSched [data-srep]');
  check("conso : rapport d'une exécution planifiée", await waitFor(`document.getElementById("modalTitle").textContent === "Rapport de consolidation"`) && (await text("#modalBody")).includes("OneStream (Task Scheduler)"));
  await click("#modalOk");
  await shot("5-consolidation");
  await click("#cToggle");
  check("planification désactivée", (await text("#consoStatus")).includes("inactive"));

  // 6. journal et connexion
  await click('#tabs [data-tab="journal"]');
  check("journal : compte rendu disponible", (await ev(`document.querySelectorAll("#journalRuns [data-report]").length`)) >= 2);
  await click('#tabs [data-tab="connexion"]');
  await ev(`document.querySelector('label:has(#f_baseUrl) .help').click()`);
  check("aide contextuelle d'un champ", await waitFor(`document.getElementById("modalTitle").textContent === "Adresse OneStream"`));
  await click("#modalOk");
  check("connexion : dimensions en lecture automatique", (await ev(`document.querySelector('input[name="dimSource"][value="auto"]').checked`)) && (await text("#dimsEditor")).includes("UD2_Produits"));
} catch (e) {
  failures++;
  console.log("ÉCHEC  exception : " + e.message);
}
check("aucune erreur JavaScript", jsErrors.length === 0, jsErrors.join(" | ") || "aucune");
console.log(failures ? `\n${failures} contrôle(s) en échec` : "\nScénario complet : tout est conforme");
proc.kill();
try { rmSync(profile, { recursive: true, force: true }); } catch { /* fichiers verrouilles par le navigateur */ }
process.exit(failures ? 1 : 0);
