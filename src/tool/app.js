/* Interface de l'outil OneStream. Toute la logique metier est dans core.js (OSCore). */
(function () {
  "use strict";
  const C = window.OSCore;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast("Stockage du navigateur plein : téléchargez puis videz le journal."); } },
  };
  const K = { profiles: "osoutil.profiles", current: "osoutil.currentProfile", mode: "osoutil.mode", demo: "osoutil.demoState",
    history: "osoutil.history", draft: (p) => "osoutil.draft." + p };

  // ------------------------------------------------------------------ relais local
  const relayKey = (document.querySelector('meta[name="relay-key"]') || {}).content || "";
  const relayAvailable = location.protocol.startsWith("http") && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && relayKey && !relayKey.startsWith("__");
  const isPublicDemo = /github\.io$/.test(location.hostname);
  const relayUser = (document.querySelector('meta[name="relay-user"]') || {}).content || "";
  let actor = LS.get("osoutil.actor", "") || (relayUser.startsWith("__") ? "" : relayUser);

  // ------------------------------------------------------------------ etat
  let profiles = LS.get(K.profiles, []);
  let currentProfile = LS.get(K.current, null);
  let mode = isPublicDemo ? "demo" : LS.get(K.mode, "demo");
  let secret = sessionStorage.getItem("osoutil.secret") || "";
  let demo = C.createDemoBackend(LS.get(K.demo, null) || undefined);
  let history = LS.get(K.history, []);
  const proc = {}; // par processus : {rows, snapshot, snapshotInfo, plan, lastDry, lastRun, busy}

  function cfg() {
    if (mode === "demo") return Object.assign(structuredClone(C.DEFAULT_CONFIG), { name: "Démonstration", baseUrl: "https://demo.invalid", appName: "Demo" });
    const p = profiles.find((x) => x.name === currentProfile);
    return Object.assign(structuredClone(C.DEFAULT_CONFIG), p || {});
  }
  function saveDemo() { LS.set(K.demo, demo.state); }

  // ------------------------------------------------------------------ transport
  async function transport(req) {
    if (mode === "demo") { const r = await demo.transport(req); saveDemo(); return r; }
    const c = cfg();
    if (c.transport === "relay") {
      if (!relayAvailable) return { status: 0, text: "Relais local non détecté : fermez cette page et double-cliquez sur « Lancer-Outil.cmd »." };
      try {
        const res = await fetch("/__proxy", { method: "POST", headers: { "Content-Type": "application/json", "X-Relay-Key": relayKey }, body: JSON.stringify(req) });
        const data = await res.json();
        return { status: data.status, text: data.text };
      } catch (e) { return { status: 0, text: "Le relais local ne répond plus : la fenêtre noire a-t-elle été fermée ?" }; }
    }
    if (req.headers.Cookie) return { status: 0, text: "Un navigateur ne peut pas envoyer de cookie en appel direct : utilisez le relais local." };
    try {
      const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, mode: "cors" });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      return { status: 0, text: "Le navigateur a bloqué l'appel direct (CORS ou réseau). Utilisez le relais local." };
    }
  }
  function client() {
    const c = cfg();
    if (mode !== "demo" && !secret) throw new C.OneStreamError("Clé d'accès manquante : onglet Connexion.");
    if (mode !== "demo" && (!c.baseUrl || !c.appName)) throw new C.OneStreamError("Adresse ou application manquante : onglet Connexion.");
    return C.makeClient(c, mode === "demo" ? "demo" : secret, transport);
  }

  async function writeLocalFile(name, content, header) {
    if (mode === "demo" || !relayAvailable) return false;
    try {
      const res = await fetch("/__log", { method: "POST", headers: { "Content-Type": "application/json", "X-Relay-Key": relayKey },
        body: JSON.stringify({ name, content, header: header || null }) });
      return res.ok;
    } catch (e) { return false; }
  }

  // ------------------------------------------------------------------ utilitaires UI
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 5000);
  }
  function download(name, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: type || "text/csv;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function modal(title, bodyHtml, { okLabel = "Confirmer", danger = false, check } = {}) {
    return new Promise((resolve) => {
      $("modalTitle").textContent = title;
      $("modalBody").innerHTML = bodyHtml;
      const ok = $("modalOk");
      ok.textContent = okLabel; ok.className = danger ? "danger" : "primary";
      const refresh = () => (ok.disabled = check ? !check() : false);
      $("modalBody").oninput = refresh; refresh();
      $("modal").hidden = false;
      const close = (v) => { $("modal").hidden = true; ok.onclick = $("modalCancel").onclick = null; resolve(v); };
      ok.onclick = () => close(true);
      $("modalCancel").onclick = () => close(false);
    });
  }
  async function readFileText(file) { return C.CSV.decode(await file.arrayBuffer()); }
  const STATUS = {
    would_update: ["ok", "à modifier"], would_create: ["ok", "à créer"], updated: ["ok", "modifié"], created: ["ok", "créé"],
    unchanged: ["info", "inchangé"], error: ["err", "erreur"], conflict: ["warn", "conflit"], not_found: ["err", "introuvable"],
    exists: ["err", "existe déjà"], missing_result: ["warn", "sans réponse"],
  };
  const pill = (s) => { const [c, l] = STATUS[s] || ["err", s]; return `<span class="pill ${c}">${esc(l)}</span>`; };

  // ------------------------------------------------------------------ onglets et bandeau
  function showTab(name) {
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll("section[data-panel]").forEach((s) => s.classList.toggle("active", s.dataset.panel === name));
    if (C.PROCESSES[name]) renderProcess(name);
    if (name === "journal") renderJournal();
    if (name === "connexion") fillConfigForm();
    location.hash = name;
  }
  $("tabs").addEventListener("click", (e) => e.target.dataset.tab && showTab(e.target.dataset.tab));

  function renderHeader() {
    const c = cfg();
    $("modeBadge").className = "badge " + (mode === "demo" ? "demo" : "");
    $("modeBadge").textContent = mode === "demo" ? "DÉMONSTRATION" : "OneStream réel";
    $("envBadge").className = "badge " + (mode === "demo" ? "" : c.isProd ? "prod" : "test");
    $("envBadge").textContent = mode === "demo" ? "aucune donnée réelle" : (c.name || "profil ?") + (c.isProd ? " · PRODUCTION" : " · test");
    $("prodBanner").hidden = !(mode === "real" && c.isProd);
    const rs = $("relayStatus");
    if (isPublicDemo) { rs.className = "callout warn small"; rs.innerHTML = "Version de présentation en ligne : seul le <b>mode démonstration</b> est utilisable ici. Pour travailler sur votre OneStream, téléchargez l'outil et lancez-le sur votre poste."; }
    else if (relayAvailable) { rs.className = "callout ok small"; rs.textContent = "Relais local actif : les appels à OneStream passent par lui, et les journaux sont écrits dans le dossier « journaux »."; }
    else { rs.className = "callout small"; rs.innerHTML = "Page ouverte directement, sans relais local. Pour OneStream réel, double-cliquez plutôt sur <code>Lancer-Outil.cmd</code>."; }
  }

  // ------------------------------------------------------------------ connexion
  const FIELDS = ["name", "baseUrl", "appName", "apiPath", "webServerUrl", "apiVersion", "sequenceName", "logTable", "chunkSize", "maxDescriptionLength", "authType", "transport"];
  const AUTH_HELP = {
    pat: "Créé dans OneStream (menu de votre profil › Personal Access Tokens), ou fourni par l'administrateur. Commence souvent par « os_ ».",
    bearer: "Jeton OAuth obtenu auprès du fournisseur d'identité (Entra ID…). Il expire en général au bout d'une heure.",
    cookie: "Valeur d'en-tête Cookie d'une session OneStream. Non garanti : l'API REST attend normalement un jeton. À n'utiliser que sur avis de l'administrateur.",
  };
  function fillConfigForm() {
    $("cfgMode").value = mode;
    $("realConfig").hidden = mode === "demo";
    $("cfgMode").disabled = isPublicDemo;
    $("profileSelect").innerHTML = profiles.length ? profiles.map((p) => `<option ${p.name === currentProfile ? "selected" : ""}>${esc(p.name)}</option>`).join("") : "<option value=''>(aucun)</option>";
    const c = cfg();
    FIELDS.forEach((f) => { const el = $("f_" + f); if (el) el.value = mode === "demo" && f === "name" ? "" : c[f] ?? ""; });
    $("f_isProd").value = String(!!c.isProd);
    ["UD7", "Entity", "Account"].forEach((d) => { $(`d_${d}_dimName`).value = c.dims[d].dimName; $(`d_${d}_filter`).value = c.dims[d].filter; });
    $("secret").value = secret;
    $("rememberSecret").checked = !!sessionStorage.getItem("osoutil.secret");
    $("authHelp").textContent = AUTH_HELP[$("f_authType").value];
  }
  function readConfigForm() {
    const c = structuredClone(C.DEFAULT_CONFIG);
    FIELDS.forEach((f) => { const v = $("f_" + f).value.trim(); if (v !== "") c[f] = ["chunkSize", "maxDescriptionLength"].includes(f) ? Number(v) : v; });
    c.baseUrl = c.baseUrl.replace(/\/+$/, "").replace(/\/OneStreamWeb$/i, "");
    c.isProd = $("f_isProd").value === "true";
    ["UD7", "Entity", "Account"].forEach((d) => { c.dims[d].dimName = $(`d_${d}_dimName`).value.trim(); c.dims[d].filter = $(`d_${d}_filter`).value.trim(); });
    return c;
  }
  $("f_authType").onchange = () => ($("authHelp").textContent = AUTH_HELP[$("f_authType").value]);
  $("cfgMode").onchange = () => { mode = $("cfgMode").value; LS.set(K.mode, mode); resetProcessState(); fillConfigForm(); renderHeader(); };
  $("profileSelect").onchange = () => { currentProfile = $("profileSelect").value; LS.set(K.current, currentProfile); resetProcessState(); fillConfigForm(); renderHeader(); };
  $("profileNew").onclick = () => { currentProfile = null; mode = "real"; LS.set(K.mode, mode); fillConfigForm(); $("f_name").value = ""; $("f_name").focus(); renderHeader(); };
  $("profileDelete").onclick = async () => {
    if (!currentProfile) return;
    if (!(await modal("Supprimer le profil", `<p>Supprimer le profil <b>${esc(currentProfile)}</b> ? (La clé n'est jamais enregistrée.)</p>`))) return;
    profiles = profiles.filter((p) => p.name !== currentProfile); LS.set(K.profiles, profiles);
    currentProfile = profiles[0]?.name || null; LS.set(K.current, currentProfile); fillConfigForm(); renderHeader();
  };
  $("toggleSecret").onclick = () => { const s = $("secret"); s.type = s.type === "password" ? "text" : "password"; $("toggleSecret").textContent = s.type === "password" ? "Afficher" : "Masquer"; };
  $("secret").oninput = () => { secret = $("secret").value.trim(); if ($("rememberSecret").checked) sessionStorage.setItem("osoutil.secret", secret); };
  $("rememberSecret").onchange = () => { if ($("rememberSecret").checked) sessionStorage.setItem("osoutil.secret", secret); else sessionStorage.removeItem("osoutil.secret"); };

  $("saveCfg").onclick = () => {
    if (mode === "demo") { toast("Mode démonstration : rien à enregistrer."); return; }
    const c = readConfigForm();
    if (!c.name) { toast("Donnez un nom au profil."); return; }
    profiles = profiles.filter((p) => p.name !== c.name && p.name !== currentProfile).concat([c]);
    currentProfile = c.name; LS.set(K.profiles, profiles); LS.set(K.current, currentProfile);
    fillConfigForm(); renderHeader(); toast("Profil enregistré (sans la clé).");
  };
  $("exportCfg").onclick = () => download(`config-${(cfg().name || "onestream").replace(/[^\w-]+/g, "_")}.json`, JSON.stringify(cfg(), null, 2), "application/json");
  $("importCfg").onchange = async (e) => {
    try {
      const c = Object.assign(structuredClone(C.DEFAULT_CONFIG), JSON.parse(await e.target.files[0].text()));
      delete c.secret;
      profiles = profiles.filter((p) => p.name !== c.name).concat([c]); currentProfile = c.name; mode = "real";
      LS.set(K.profiles, profiles); LS.set(K.current, currentProfile); LS.set(K.mode, mode);
      fillConfigForm(); renderHeader(); toast(`Profil « ${c.name} » importé.`);
    } catch (err) { toast("Fichier de configuration illisible."); }
    e.target.value = "";
  };
  $("resetDemo").onclick = () => { demo = C.createDemoBackend(); saveDemo(); resetProcessState(); toast("Démonstration remise à zéro."); };

  $("testCfg").onclick = async () => {
    if (mode === "real") $("saveCfg").click();
    const ul = $("testResult");
    const line = (state, text) => { const li = document.createElement("li"); li.innerHTML = `${state === "ok" ? "✅" : state === "ko" ? "❌" : '<span class="spinner"></span>'} ${text}`; ul.appendChild(li); return li; };
    ul.innerHTML = "";
    const c = cfg();
    let cl;
    try { cl = client(); line("ok", "Configuration complète."); }
    catch (e) { line("ko", esc(e.message)); return; }
    let li = line("wait", "Connexion à OneStream et vérification de la clé…");
    try {
      await cl.sqlQuery(`SELECT TOP 1 LogId FROM ${c.logTable}`);
      li.innerHTML = "✅ OneStream joignable, clé acceptée, table de journal présente.";
    } catch (e) { li.innerHTML = "❌ " + esc(e.message); return; }
    li = line("wait", "Vérification de la règle et de la séquence…");
    try {
      const p = await C.ping(cl, c);
      li.innerHTML = p.ok ? `✅ La règle répond (utilisateur OneStream : <b>${esc(p.rows[0].UserName || "?")}</b>). Tout est prêt.`
        : "❌ La séquence s'exécute mais la règle n'a rien écrit : vérifier la règle OS_MetadataSync avec l'administrateur.";
    } catch (e) { li.innerHTML = "❌ " + esc(e.message) + " <br><small>Vérifier que la séquence « " + esc(c.sequenceName) + " » existe et que vous y avez accès.</small>"; }
  };

  // ------------------------------------------------------------------ processus
  const PROC_TEXT = {
    rename: { intro: "Changer la description de membres existants. La dimension est réglée dans Connexion › Paramètres avancés (UD7 par défaut)." },
    add_entity: { intro: "Créer de nouvelles entités sous un parent existant. Pour un périmètre détenu à 100 %, l'outil signale tout pourcentage différent de 100.",
      note: "Le dry run des créations est opérationnel. L'application réelle doit d'abord être activée par l'administrateur OneStream, après validation en test." },
    add_account: { intro: "Créer de nouveaux comptes sous un parent existant.",
      note: "Le dry run des créations est opérationnel. L'application réelle doit d'abord être activée par l'administrateur OneStream, après validation en test." },
  };
  function P(id) {
    if (!proc[id]) proc[id] = { rows: LS.get(K.draft(id), []), snapshot: null, snapshotInfo: "", plan: null, lastDry: null, lastRun: null, busy: false, reason: "" };
    return proc[id];
  }
  function resetProcessState() { Object.keys(proc).forEach((k) => { proc[k].snapshot = null; proc[k].snapshotInfo = ""; proc[k].lastDry = null; proc[k].lastRun = null; }); }
  function saveDraft(id) { LS.set(K.draft(id), P(id).rows); }

  function renderProcess(id) {
    const def = C.PROCESSES[id], st = P(id), c = cfg(), txt = PROC_TEXT[id];
    const dim = c.dims[def.dimKey];
    st.plan = C.buildPlan(id, st.rows, st.snapshot, c);
    const plan = st.plan;
    const panel = document.querySelector(`section[data-panel="${id}"]`);
    const actionable = plan.items.filter((i) => C.ACTIONABLE.includes(i.status)).length;
    const dryOk = st.lastDry && st.lastDry.planHash === plan.hash && st.lastDry.failed === 0 && st.lastDry.modeKey === modeKey();
    const showBefore = id === "rename";

    panel.innerHTML = `
      <h1>${esc(def.label)}</h1>
      <p class="lead">${esc(txt.intro)}<br><span class="small">Dimension : <code>${esc(dim.dimName)}</code> · ${mode === "demo" ? "démonstration" : esc(c.name)}</span></p>
      ${txt.note ? `<div class="callout warn small">${esc(txt.note)}</div>` : ""}

      <div class="step"><span class="num">1</span><h2>Liste actuelle des membres</h2></div>
      <div class="card"><div class="row">
        <button id="${id}_extract" class="primary">Lire depuis OneStream</button>
        <label class="btn">ou importer un CSV <input type="file" id="${id}_snapFile" accept=".csv,.txt" hidden></label>
        <span class="small ${st.snapshot ? "" : "muted"}">${st.snapshot ? "✅ " + esc(st.snapshotInfo) : "Pas encore chargée : recommandé pour un contrôle complet."}</span>
        ${st.snapshot ? `<button id="${id}_snapDl">Télécharger la liste</button>` : ""}
      </div></div>

      <div class="step"><span class="num">2</span><h2>Vos lignes</h2></div>
      <div class="card">
        <div class="row">
          <label class="btn">Importer un CSV <input type="file" id="${id}_file" accept=".csv,.txt" hidden></label>
          <button id="${id}_add">+ Ajouter une ligne</button>
          <button id="${id}_template">Télécharger le modèle Excel (CSV)</button>
          <button id="${id}_clear">Tout effacer</button>
        </div>
        <details style="margin-top:10px"><summary class="small">Coller depuis Excel</summary>
          <p class="small muted">Copiez les colonnes dans cet ordre : ${def.columns.map((x) => esc(x.label)).join(" · ")}. Une ligne d'en-tête est ignorée.</p>
          <textarea id="${id}_paste"></textarea>
          <div class="row" style="margin-top:6px"><button id="${id}_pasteAdd">Ajouter ces lignes</button>
            <label class="check small"><input type="checkbox" id="${id}_pasteReplace"> remplacer les lignes existantes</label></div>
        </details>
        <div class="kpis">${kpis(plan)}</div>
        ${plan.general.map(([lvl, m]) => `<div class="callout ${lvl === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}
        <div class="tablebox"><table>
          <thead><tr><th style="width:46px">Ligne</th>${def.columns.map((col, i) =>
            (showBefore && i === 1 ? "<th>Description actuelle</th>" : "") + `<th style="${col.width ? "width:" + col.width : ""}">${esc(col.label)}</th>`).join("")}
            <th style="width:100px">Contrôle</th><th style="width:22%">Remarques</th><th></th></tr></thead>
          <tbody id="${id}_rows">${plan.items.map((it, i) => `<tr>
            <td class="mono">${esc(it.line)}</td>
            ${def.columns.map((col, j) => (showBefore && j === 1 ? `<td class="small">${it.before == null ? '<span class="muted">—</span>' : `<span class="${it.status === "would_update" ? "old" : ""}">${esc(it.before)}</span>`}</td>` : "") +
              `<td><input data-i="${i}" data-k="${col.key}" value="${esc(st.rows[i][col.key])}" placeholder="${esc(col.placeholder || "")}" class="${showBefore && j === 1 && it.status === "would_update" ? "new" : ""}"></td>`).join("")}
            <td>${pill(it.status)}</td>
            <td class="small">${it.issues.map(([l, m]) => `<div class="issue-${l}">${esc(m)}</div>`).join("")}</td>
            <td><button data-del="${i}" title="Supprimer la ligne">✕</button></td></tr>`).join("") ||
            `<tr><td colspan="${def.columns.length + 4}" class="muted">Aucune ligne : importez un CSV, collez depuis Excel ou ajoutez une ligne.</td></tr>`}</tbody>
        </table></div>
        <div class="row"><button id="${id}_exportRows">Télécharger mes lignes (CSV)</button></div>
      </div>

      <div class="step"><span class="num">3</span><h2>Dry run : OneStream vérifie sans rien modifier</h2></div>
      <div class="card">
        <div class="row">
          <label>Votre nom (journal)
            <input id="${id}_actor" value="${esc(actor)}" placeholder="Prénom Nom"></label>
          <label style="flex:1">Motif / référence (obligatoire, inscrit au journal)
            <input id="${id}_reason" value="${esc(st.reason)}" placeholder="ex. Demande DAF du 12/01, ticket 123"></label>
          <button id="${id}_dry" class="primary" ${plan.errors || !actionable || st.busy ? "disabled" : ""}>Lancer le dry run</button>
        </div>
        <p class="small muted" id="${id}_progress">${plan.errors ? "Corrigez d'abord les erreurs du contrôle." : !actionable ? "Rien à faire : aucune ligne à modifier ou à créer." : `${actionable} ligne(s) seront vérifiées dans OneStream.`}</p>
        ${st.lastDry ? runBlock(st.lastDry, plan, "dry") : ""}
      </div>

      <div class="step"><span class="num">4</span><h2>Appliquer dans OneStream</h2></div>
      <div class="card">
        <p class="small">${dryOk ? "✅ Le dry run est réussi pour exactement ces lignes. Vous pouvez appliquer." :
          st.lastDry && st.lastDry.planHash !== plan.hash ? "⚠️ Les lignes ont changé depuis le dry run : relancez-le." :
          st.lastDry && st.lastDry.failed ? "❌ Le dry run a signalé des problèmes : corrigez puis relancez-le." : "L'application est possible seulement après un dry run réussi."}</p>
        <button id="${id}_apply" class="${c.isProd && mode === "real" ? "danger" : "primary"}" ${dryOk && !st.busy ? "" : "disabled"}>Appliquer ${actionable} modification(s)</button>
        ${st.lastRun ? runBlock(st.lastRun, plan, "apply") : ""}
      </div>`;
    bindProcess(id);
  }

  function kpis(plan) {
    const n = (s) => plan.summary[s] || 0;
    const w = plan.items.reduce((a, it) => a + it.issues.filter((x) => x[0] === "warning").length, 0);
    return [[plan.items.length, "lignes"], [n("would_update") + n("would_create"), "à traiter"], [n("unchanged"), "inchangées"],
      [n("error"), "en erreur"], [w, "avertissements"]].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("");
  }

  function runBlock(run, plan, kind) {
    const rows = run.entries.filter((e) => e.status !== "unchanged" || kind === "apply");
    return `<h3 style="margin-top:14px">${kind === "dry" ? "Résultat du dry run" : "Résultat de l'application"} · ${new Date(run.ts).toLocaleString("fr-FR")}</h3>
      <div class="kpis">${Object.entries(run.counts).map(([s, n]) => `<div class="kpi"><b>${esc(n)}</b><span>${pill(s)}</span></div>`).join("")}</div>
      ${run.failed ? `<div class="callout err small">${run.failed} ligne(s) en anomalie : lire la colonne « Message ».</div>` : `<div class="callout ok small">Aucune anomalie.</div>`}
      <div class="tablebox" style="max-height:320px"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant (lu dans OneStream)</th><th>Après</th><th>Résultat</th><th>Message</th></tr></thead><tbody>
      ${rows.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td>
        <td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td></tr>`).join("")}</tbody></table></div>
      <div class="row"><button data-dl="${esc(run.runId)}" data-fmt="csv">Journal CSV</button><button data-dl="${esc(run.runId)}" data-fmt="jsonl">Journal JSONL</button>
      <span class="small muted">${run.savedTo ? "Enregistré dans " + esc(run.savedTo) : ""}</span></div>`;
  }

  function modeKey() { return mode === "demo" ? "demo" : "real:" + (cfg().name || ""); }

  function bindProcess(id) {
    const def = C.PROCESSES[id], st = P(id);
    const g = (s) => $(`${id}_${s}`);
    const rerender = () => renderProcess(id);
    $(`${id}_rows`).addEventListener("input", (e) => {
      const t = e.target; if (t.dataset.i === undefined) return;
      st.rows[+t.dataset.i][t.dataset.k] = t.value; saveDraft(id);
    });
    $(`${id}_rows`).addEventListener("change", rerender);
    $(`${id}_rows`).addEventListener("click", (e) => { if (e.target.dataset.del !== undefined) { st.rows.splice(+e.target.dataset.del, 1); saveDraft(id); rerender(); } });
    g("add").onclick = () => { st.rows.push(Object.fromEntries(def.columns.map((c) => [c.key, ""]))); saveDraft(id); rerender(); };
    g("clear").onclick = async () => { if (st.rows.length && !(await modal("Tout effacer", "<p>Effacer toutes les lignes saisies ?</p>"))) return; st.rows = []; saveDraft(id); rerender(); };
    g("template").onclick = () => download(`modele-${id}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), def.template));
    g("exportRows").onclick = () => download(`${id}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), st.rows.map((r) => def.columns.map((c) => r[c.key]))));
    g("reason").oninput = (e) => (st.reason = e.target.value);
    g("actor").oninput = (e) => { actor = e.target.value.trim(); LS.set("osoutil.actor", actor); };

    g("file").onchange = async (e) => {
      const p = C.CSV.parse(await readFileText(e.target.files[0]));
      const missing = def.columns.filter((c) => c.required && !p.header.includes(c.key)).map((c) => c.key);
      if (missing.length) { toast("Colonnes manquantes dans le fichier : " + missing.join(", ") + ". Partez du modèle."); return; }
      if (p.records.some((r) => r._extra)) toast("Attention : des lignes ont plus de colonnes que l'en-tête (point-virgule dans une valeur ?).");
      st.rows = p.records.map((r) => Object.fromEntries(def.columns.map((c) => [c.key, r[c.key] ?? ""])));
      saveDraft(id); rerender(); toast(`${st.rows.length} ligne(s) importée(s).`);
    };
    g("pasteAdd").onclick = () => {
      const text = g("paste").value; if (!text.trim()) return;
      const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
      const delim = C.CSV.delimiter(lines[0]);
      const first = def.columns[0];
      const add = lines.map((l) => l.split(delim))
        .filter((cells) => ![first.key, first.label.toLowerCase()].includes(String(cells[0] || "").trim().toLowerCase()))
        .map((cells) => Object.fromEntries(def.columns.map((c, i) => [c.key, cells[i] ?? ""])));
      st.rows = g("pasteReplace").checked ? add : st.rows.concat(add);
      saveDraft(id); rerender(); toast(`${add.length} ligne(s) ajoutée(s).`);
    };
    g("snapFile").onchange = async (e) => {
      const f = e.target.files[0];
      const p = C.CSV.parse(await readFileText(f));
      if (!p.header.includes("name")) { toast("Le fichier doit avoir une colonne « name » (et « description »)."); return; }
      st.snapshot = C.snapshotFromRows(p.records); st.snapshotInfo = `${st.snapshot.size} membres importés depuis ${f.name}`; rerender();
    };
    g("extract").onclick = async () => {
      const btn = g("extract"); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Lecture…';
      try {
        const rows = await C.extract(client(), cfg(), def.dimKey);
        if (!rows.length) throw new C.OneStreamError("OneStream n'a renvoyé aucun membre : vérifier le nom de dimension et le filtre.");
        st.snapshot = C.snapshotFromRows(rows); st.snapshotRows = rows;
        st.snapshotInfo = `${rows.length} membres lus dans OneStream le ${new Date().toLocaleString("fr-FR")}`;
        toast("Liste actuelle chargée.");
      } catch (err) { toast(err.message); }
      rerender();
    };
    if (g("snapDl")) g("snapDl").onclick = () => {
      const rows = [...st.snapshot.values()].map((m) => [m.name, m.description, m.parent]);
      download(`liste-${def.dimKey}.csv`, C.CSV.stringify(["name", "description", "parent"], rows));
    };
    g("dry").onclick = () => execute(id, "dry-run");
    g("apply").onclick = () => execute(id, "apply");
    document.querySelector(`section[data-panel="${id}"]`).addEventListener("click", (e) => {
      const rid = e.target.dataset.dl; if (!rid) return;
      const run = history.find((h) => h.runId === rid) || [st.lastDry, st.lastRun].find((r) => r && r.runId === rid);
      if (run) downloadRun(run, e.target.dataset.fmt);
    });
  }

  async function execute(id, runMode) {
    const st = P(id), c = cfg(), plan = st.plan;
    if (!actor) { toast("Indiquez votre nom : il est inscrit au journal."); $(`${id}_actor`).focus(); return; }
    if (!st.reason.trim()) { toast("Indiquez un motif : il est inscrit au journal."); $(`${id}_reason`).focus(); return; }
    if (runMode === "apply") {
      const n = plan.items.filter((i) => C.ACTIONABLE.includes(i.status)).length;
      const prod = mode === "real" && c.isProd;
      const ok = await modal(prod ? "Appliquer en PRODUCTION" : "Appliquer les modifications",
        `<p>${n} modification(s) vont être appliquées sur <b>${esc(mode === "demo" ? "la démonstration" : c.name)}</b>, dimension <code>${esc(plan.dimName)}</code>.</p>
         <p class="small">Motif : ${esc(st.reason)}</p>
         ${prod ? `<p>Pour confirmer, tapez le nom de l'environnement : <b>${esc(c.name)}</b></p><input id="confirmName" style="width:100%">` : ""}`,
        { okLabel: "Appliquer", danger: prod, check: prod ? () => ($("confirmName")?.value || "") === c.name : null });
      if (!ok) return;
    }
    st.busy = true; renderProcess(id);
    const progress = (m) => { const el = $(`${id}_progress`); if (el) el.innerHTML = '<span class="spinner"></span> ' + esc(m); };
    try {
      const run = await C.runPlan(plan, client(), c, runMode, { actor, reason: st.reason, envName: mode === "demo" ? "Démonstration" : c.name, onProgress: progress });
      run.modeKey = modeKey();
      run.savedTo = await persistRun(run);
      history.unshift(run); history = history.slice(0, 40); LS.set(K.history, history);
      if (runMode === "dry-run") { st.lastDry = run; st.lastRun = null; }
      else {
        st.lastRun = run; st.lastDry = null;
        if (!run.savedTo && mode === "real") downloadRun(run, "csv"); // trace garantie sur disque
        // la liste actuelle n'est plus a jour apres une application
        if (st.snapshot) { st.snapshot = null; st.snapshotInfo = ""; toast("Application terminée. Relisez la liste actuelle avant un nouveau changement."); }
      }
    } catch (err) {
      toast(err.message);
      progress(""); 
    }
    st.busy = false; renderProcess(id);
  }

  async function persistRun(run) {
    const month = run.ts.slice(0, 7);
    const name = `${month}/${run.runId}`;
    const a = await writeLocalFile(`${name}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    await writeLocalFile(`${name}.csv`, C.entriesToCsv(run.entries));
    const sumHeader = "date;environnement;mode;processus;dimension;run;motif;resultats;anomalies\r\n";
    const sum = [run.ts, run.env, run.mode, run.process, run.dimension, run.runId, run.reason,
      Object.entries(run.counts).map(([k, v]) => `${k}=${v}`).join(" "), run.failed].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";") + "\r\n";
    await writeLocalFile("historique.csv", sum, "\uFEFF" + sumHeader);
    return a ? `journaux/${name}.jsonl` : "";
  }
  function downloadRun(run, fmt) {
    if (fmt === "jsonl") download(`${run.runId}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n", "application/x-ndjson");
    else download(`${run.runId}.csv`, C.entriesToCsv(run.entries));
  }

  // ------------------------------------------------------------------ journal
  function renderJournal(detailId) {
    $("journalRuns").innerHTML = history.map((r) => `<tr>
      <td class="small">${esc(new Date(r.ts).toLocaleString("fr-FR"))}</td><td class="small">${esc(r.env)}</td>
      <td>${r.mode === "apply" ? '<span class="pill warn">application</span>' : '<span class="pill info">dry run</span>'}</td>
      <td class="small">${esc((C.PROCESSES[r.process] || {}).label || r.process)}<br><span class="muted">${esc(r.dimension)}</span></td>
      <td class="small">${esc(r.reason)}<br><span class="muted">${esc(r.actor || "")}</span></td>
      <td>${Object.entries(r.counts).map(([s, n]) => `${pill(s)} ${esc(n)}`).join(" ")}</td>
      <td><button data-show="${esc(r.runId)}">Détail</button> <button data-dl="${esc(r.runId)}" data-fmt="csv">CSV</button></td></tr>`).join("") ||
      `<tr><td colspan="7" class="muted">Aucune exécution pour l'instant.</td></tr>`;
    const run = detailId && history.find((h) => h.runId === detailId);
    $("journalDetail").innerHTML = run ? `<h2>Détail : ${esc(run.runId)}</h2><div class="tablebox"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant</th><th>Après</th><th>Résultat</th><th>Message</th><th>Utilisateur OneStream</th></tr></thead><tbody>
      ${run.entries.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td><td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td><td class="small">${esc(e.onestream_user || "")}</td></tr>`).join("")}
      </tbody></table></div>` : "";
  }
  $("journalRuns").addEventListener("click", (e) => {
    if (e.target.dataset.show) renderJournal(e.target.dataset.show);
    if (e.target.dataset.dl) { const r = history.find((h) => h.runId === e.target.dataset.dl); if (r) downloadRun(r, "csv"); }
  });
  $("journalImport").onchange = async (e) => {
    for (const f of e.target.files) {
      let entries;
      try { entries = (await f.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l)); }
      catch (err) { toast(`${f.name} : fichier illisible.`); continue; }
      // schema minimal : evite d'injecter n'importe quoi dans l'historique
      const okEntry = (x) => x && typeof x === "object" && Number.isInteger(x.line) && typeof x.run_id === "string" && typeof x.status === "string";
      if (!entries.every(okEntry)) { toast(`${f.name} : ce n'est pas un journal de l'outil.`); continue; }
      if (!entries.length || history.some((h) => h.runId === entries[0].run_id)) continue;
      const counts = {}; entries.forEach((x) => (counts[x.status] = (counts[x.status] || 0) + 1));
      const e0 = entries[0];
      history.push({ runId: e0.run_id, ts: e0.ts, mode: e0.mode, env: e0.env, actor: e0.actor, reason: e0.reason, process: e0.process, dimension: e0.dimension,
        counts, failed: entries.filter((x) => !C.FINAL_OK.includes(x.status)).length, entries, imported: true });
    }
    history.sort((a, b) => b.ts.localeCompare(a.ts)); LS.set(K.history, history); renderJournal(); e.target.value = "";
  };
  $("journalExportAll").onclick = () => download("journal-complet.csv", C.entriesToCsv(history.flatMap((h) => h.entries)));
  $("journalClear").onclick = async () => {
    if (!(await modal("Vider l'historique", "<p>Effacer l'historique conservé dans ce navigateur ? Les fichiers déjà téléchargés ou écrits dans « journaux » ne sont pas touchés.</p>"))) return;
    history = []; LS.set(K.history, history); renderJournal();
  };

  // ------------------------------------------------------------------ demarrage
  $("startDemo").onclick = () => { mode = "demo"; LS.set(K.mode, mode); resetProcessState(); renderHeader(); showTab("rename"); };
  $("startReal").onclick = () => { if (isPublicDemo) { toast("En ligne, seule la démonstration est disponible."); return; } mode = "real"; LS.set(K.mode, mode); renderHeader(); showTab("connexion"); };
  renderHeader();
  const initial = location.hash.slice(1);
  showTab(document.querySelector(`section[data-panel="${initial}"]`) ? initial : "start");
})();
