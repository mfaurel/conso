/* Interface de l'outil OneStream. Toute la logique metier est dans core.js (OSCore). */
(function () {
  "use strict";
  const C = window.OSCore;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* rien */ } },
  };
  const K = { profiles: "osoutil.profiles", current: "osoutil.currentProfile", mode: "osoutil.mode", demo: "osoutil.demoState",
    history: "osoutil.history", actor: "osoutil.actor", dimChoice: (p) => "osoutil.dim." + p,
    draft: (p, d) => `osoutil.draft.${p}.${d}`, snap: (k) => "osoutil.snap." + k };

  // ------------------------------------------------------------------ relais local
  const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
  const relayKey = meta("relay-key");
  const relayAvailable = location.protocol.startsWith("http") && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && relayKey && !relayKey.startsWith("__");
  const isPublicDemo = /github\.io$/.test(location.hostname);
  const relayUser = meta("relay-user");

  // ------------------------------------------------------------------ etat
  let profiles = LS.get(K.profiles, []).map((p) => C.normalizeConfig(p));
  let currentProfile = LS.get(K.current, null);
  let mode = isPublicDemo ? "demo" : LS.get(K.mode, "demo");
  let secret = sessionStorage.getItem("osoutil.secret") || "";
  let demo = C.createDemoBackend(LS.get(K.demo, null) || undefined);
  let runs = LS.get(K.history, []);
  let actor = LS.get(K.actor, "") || (relayUser.startsWith("__") ? "" : relayUser);
  const work = {}; // `${process}|${dimKey}` -> {rows, lastDry, lastRun, reason, busy, plan}
  const snaps = {}; // `${modeKey}|${dimKey}` -> {map, rows, info}

  function cfg() {
    if (mode === "demo") return C.normalizeConfig({ name: "Démonstration", baseUrl: "https://demo.invalid", appName: "Demo", dims: C.DEMO_DIMS });
    return C.normalizeConfig(profiles.find((x) => x.name === currentProfile) || {});
  }
  const modeKey = () => (mode === "demo" ? "demo" : "real:" + (cfg().name || ""));
  const saveDemo = () => LS.set(K.demo, demo.state);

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

  // ------------------------------------------------------------------ selecteur de membres (liste avec recherche)
  // items : [{value, label, parent, disabled, note}] ; options : {multi, current, allowClear, onPick(values)}
  const Picker = (function () {
    let items = [], opts = {}, selected = new Set(), focusIdx = 0, shown = [];
    const MAX = 300;
    function render() {
      const q = C.fold($("pickerSearch").value);
      shown = items.filter((it) => !q || C.fold(it.value).includes(q) || C.fold(it.label).includes(q));
      const visible = shown.slice(0, MAX);
      if (focusIdx >= visible.length) focusIdx = Math.max(0, visible.length - 1);
      $("pickerInfo").textContent = `${shown.length} membre(s)${shown.length > MAX ? ` : ${MAX} affichés, précisez la recherche` : ""}${opts.multi ? ` · ${selected.size} sélectionné(s)` : ""}`;
      $("pickerList").innerHTML = visible.map((it, i) => `<div class="picker-item ${it.disabled ? "used" : ""} ${i === focusIdx ? "focus" : ""}" data-i="${i}" role="option">
        ${opts.multi ? `<input type="checkbox" ${selected.has(it.value) ? "checked" : ""} ${it.disabled ? "disabled" : ""} tabindex="-1">` : ""}
        <span class="v">${esc(it.value)}</span><span class="d">${esc(it.label)}</span>
        <span class="p">${it.note ? esc(it.note) : it.parent ? "↳ " + esc(it.parent) : ""}</span></div>`).join("") ||
        `<div class="picker-item used"><span class="d">Aucun membre ne correspond.</span></div>`;
      $("pickerFoot").innerHTML = opts.multi
        ? `<button id="pickAll">Tout cocher (filtre)</button><button id="pickNone">Tout décocher</button><span style="flex:1"></span><button id="pickCancel">Annuler</button><button id="pickOk" class="primary" ${selected.size ? "" : "disabled"}>Ajouter ${selected.size} ligne(s)</button>`
        : `<span class="small muted">Entrée pour choisir · Échap pour fermer</span><span style="flex:1"></span>${opts.allowClear ? '<button id="pickClear">Vider</button>' : ""}<button id="pickCancel">Fermer</button>`;
      const el = $("pickerList").querySelector(".focus"); if (el) el.scrollIntoView({ block: "nearest" });
    }
    function choose(it) {
      if (!it || it.disabled) return;
      if (opts.multi) { selected.has(it.value) ? selected.delete(it.value) : selected.add(it.value); render(); return; }
      close(); opts.onPick([it.value]);
    }
    function close() { $("picker").hidden = true; document.removeEventListener("mousedown", outside, true); }
    function outside(e) { if (!$("picker").contains(e.target)) close(); }
    $("pickerSearch").addEventListener("input", () => { focusIdx = 0; render(); });
    $("pickerSearch").addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { focusIdx = Math.min(focusIdx + 1, Math.min(shown.length, MAX) - 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { focusIdx = Math.max(focusIdx - 1, 0); render(); e.preventDefault(); }
      else if (e.key === "Enter") { choose(shown[focusIdx]); e.preventDefault(); }
      else if (e.key === "Escape") close();
    });
    $("pickerList").addEventListener("click", (e) => { const row = e.target.closest(".picker-item"); if (row && row.dataset.i) choose(shown[+row.dataset.i]); });
    $("pickerFoot").addEventListener("click", (e) => {
      const id = e.target.id;
      if (id === "pickCancel") close();
      if (id === "pickClear") { close(); opts.onPick([""]); }
      if (id === "pickAll") { shown.forEach((it) => !it.disabled && selected.add(it.value)); render(); }
      if (id === "pickNone") { selected.clear(); render(); }
      if (id === "pickOk") { const v = items.filter((it) => selected.has(it.value)).map((it) => it.value); close(); opts.onPick(v); }
    });
    return {
      open(anchor, list, options) {
        items = list; opts = options || {}; selected = new Set(); focusIdx = 0;
        const box = $("picker"); box.hidden = false;
        const r = anchor.getBoundingClientRect();
        const left = Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - box.offsetWidth - 8);
        box.style.left = Math.max(8, left) + "px";
        box.style.top = r.bottom + window.scrollY + 4 + "px";
        $("pickerSearch").value = "";
        const cur = list.findIndex((it) => it.value === opts.current);
        if (cur >= 0) focusIdx = cur;
        render();
        $("pickerSearch").focus();
        setTimeout(() => document.addEventListener("mousedown", outside, true), 0);
      },
    };
  })();

  // ------------------------------------------------------------------ onglets et bandeau
  function showTab(name) {
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll("section[data-panel]").forEach((s) => s.classList.toggle("active", s.dataset.panel === name));
    if (C.PROCESSES[name]) renderProcess(name);
    if (name === "journal") renderJournal();
    if (name === "connexion") fillConfigForm();
    try { window.history.replaceState(null, "", "#" + name); } catch (e) { /* file:// selon navigateur */ }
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
    pat: "Créé dans OneStream (menu de votre profil › Personal Access Tokens), ou fourni par l'administrateur.",
    bearer: "Jeton OAuth obtenu auprès du fournisseur d'identité (Entra ID…). Il expire en général au bout d'une heure.",
    cookie: "Valeur d'en-tête Cookie d'une session OneStream. Non garanti : l'API REST attend normalement un jeton. À n'utiliser que sur avis de l'administrateur.",
  };
  let dimsDraft = [];
  function renderDimsEditor() {
    const ro = mode === "demo";
    const types = Object.keys(C.DIM_TYPES);
    $("dimsEditor").innerHTML = `<div class="tablebox" style="max-height:none"><table>
      <thead><tr><th>Libellé affiché</th><th style="width:130px">Type</th><th>Nom dans OneStream</th><th>Filtre des membres</th><th></th></tr></thead>
      <tbody>${dimsDraft.map((d, i) => `<tr>
        <td><input data-di="${i}" data-dk="label" value="${esc(d.label)}" ${ro ? "disabled" : ""}></td>
        <td><select data-di="${i}" data-dk="dimType" ${ro ? "disabled" : ""}>${types.map((t) => `<option ${t === d.dimType ? "selected" : ""}>${t}</option>`).join("")}</select></td>
        <td><input data-di="${i}" data-dk="dimName" value="${esc(d.dimName)}" ${ro ? "disabled" : ""}></td>
        <td><input data-di="${i}" data-dk="filter" value="${esc(d.filter)}" ${ro ? "disabled" : ""}></td>
        <td>${ro ? "" : `<button data-ddel="${i}" title="Retirer">✕</button>`}</td></tr>`).join("")}</tbody></table></div>
      ${ro ? '<p class="small muted">Dimensions de la démonstration (non modifiables).</p>' : '<button id="dimAdd">+ Ajouter une dimension</button>'}`;
    if (!ro) $("dimAdd").onclick = () => { dimsDraft.push({ label: "", dimType: "UD1", dimName: "", filter: C.defaultFilter("UD1") }); renderDimsEditor(); };
  }
  $("dimsEditor").addEventListener("input", (e) => {
    const t = e.target; if (t.dataset.di === undefined) return;
    const d = dimsDraft[+t.dataset.di];
    if (t.dataset.dk === "dimType" && (!d.filter || d.filter === C.defaultFilter(d.dimType))) d.filter = C.defaultFilter(t.value);
    d[t.dataset.dk] = t.value;
    if (t.dataset.dk === "dimType") renderDimsEditor();
  });
  $("dimsEditor").addEventListener("click", (e) => { if (e.target.dataset.ddel !== undefined) { dimsDraft.splice(+e.target.dataset.ddel, 1); renderDimsEditor(); } });

  function fillConfigForm() {
    $("cfgMode").value = mode;
    $("realConfig").hidden = mode === "demo";
    $("cfgMode").disabled = isPublicDemo;
    $("profileSelect").innerHTML = profiles.length ? profiles.map((p) => `<option ${p.name === currentProfile ? "selected" : ""}>${esc(p.name)}</option>`).join("") : "<option value=''>(aucun)</option>";
    const c = cfg();
    FIELDS.forEach((f) => { const el = $("f_" + f); if (el) el.value = mode === "demo" && f === "name" ? "" : c[f] ?? ""; });
    $("f_isProd").value = String(!!c.isProd);
    dimsDraft = c.dims.map((d) => Object.assign({}, d));
    renderDimsEditor();
    $("secret").value = secret;
    $("rememberSecret").checked = !!sessionStorage.getItem("osoutil.secret");
    $("authHelp").textContent = AUTH_HELP[$("f_authType").value];
  }
  function readConfigForm() {
    const c = C.normalizeConfig({});
    FIELDS.forEach((f) => { const v = $("f_" + f).value.trim(); if (v !== "") c[f] = ["chunkSize", "maxDescriptionLength"].includes(f) ? Number(v) : v; });
    c.baseUrl = c.baseUrl.replace(/\/+$/, "").replace(/\/OneStreamWeb$/i, "");
    c.isProd = $("f_isProd").value === "true";
    c.dims = dimsDraft.map((d) => ({ label: d.label.trim(), dimType: d.dimType, dimName: d.dimName.trim(), filter: d.filter.trim(), key: d.key }));
    return C.normalizeConfig(c);
  }
  $("f_authType").onchange = () => ($("authHelp").textContent = AUTH_HELP[$("f_authType").value]);
  $("cfgMode").onchange = () => { mode = $("cfgMode").value; LS.set(K.mode, mode); fillConfigForm(); renderHeader(); };
  $("profileSelect").onchange = () => { currentProfile = $("profileSelect").value; LS.set(K.current, currentProfile); fillConfigForm(); renderHeader(); };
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

  function saveProfile(silent) {
    if (mode === "demo") { if (!silent) toast("Mode démonstration : rien à enregistrer."); return true; }
    const c = readConfigForm();
    if (!c.name) { toast("Donnez un nom au profil."); return false; }
    const ignored = dimsDraft.filter((d) => !d.dimName.trim()).length;
    profiles = profiles.filter((p) => p.name !== c.name && p.name !== currentProfile).concat([c]);
    currentProfile = c.name; LS.set(K.profiles, profiles); LS.set(K.current, currentProfile);
    fillConfigForm(); renderHeader();
    if (!silent) toast(ignored ? `Profil enregistré. ${ignored} dimension(s) sans nom ont été ignorées.` : "Profil enregistré (sans la clé).");
    return true;
  }
  $("saveCfg").onclick = () => saveProfile(false);
  $("exportCfg").onclick = () => download(`config-${(cfg().name || "onestream").replace(/[^\w-]+/g, "_")}.json`, JSON.stringify(cfg(), null, 2), "application/json");
  $("importCfg").onchange = async (e) => {
    try {
      const c = C.normalizeConfig(JSON.parse(await e.target.files[0].text()));
      delete c.secret;
      profiles = profiles.filter((p) => p.name !== c.name).concat([c]); currentProfile = c.name; mode = "real";
      LS.set(K.profiles, profiles); LS.set(K.current, currentProfile); LS.set(K.mode, mode);
      fillConfigForm(); renderHeader(); toast(`Profil « ${c.name} » importé.`);
    } catch (err) { toast("Fichier de configuration illisible."); }
    e.target.value = "";
  };
  $("resetDemo").onclick = () => {
    demo = C.createDemoBackend(); saveDemo();
    C.DEMO_DIMS.forEach((d) => { delete snaps["demo|" + d.key]; LS.del(K.snap("demo|" + d.key)); });
    toast("Démonstration remise à zéro.");
  };

  $("testCfg").onclick = async () => {
    if (mode === "real" && !saveProfile(true)) return;
    const ul = $("testResult");
    const line = (state, text) => { const li = document.createElement("li"); li.innerHTML = `${state === "ok" ? "✅" : state === "ko" ? "❌" : '<span class="spinner"></span>'} ${text}`; ul.appendChild(li); return li; };
    ul.innerHTML = "";
    const c = cfg();
    let cl;
    try { cl = client(); line("ok", "Configuration complète."); }
    catch (e) { line("ko", esc(e.message)); return; }
    if (!c.dims.length) line("ko", "Aucune dimension configurée : ajoutez-en dans « Dimensions proposées ».");
    let li = line("wait", "Connexion à OneStream et vérification de la clé…");
    try {
      await cl.sqlQuery(`SELECT TOP 1 LogId FROM ${c.logTable}`);
      li.innerHTML = "✅ OneStream joignable, clé acceptée, table de journal présente.";
    } catch (e) { li.innerHTML = "❌ " + esc(e.message); return; }
    li = line("wait", "Vérification de la règle et de la séquence…");
    try {
      const p = await C.ping(cl, c);
      li.innerHTML = p.ok ? `✅ La règle répond (utilisateur OneStream : <b>${esc(p.rows[0].UserName || "?")}</b>).`
        : "❌ La séquence s'exécute mais la règle n'a rien écrit : vérifier la règle OS_MetadataSync avec l'administrateur.";
      if (!p.ok) return;
    } catch (e) { li.innerHTML = "❌ " + esc(e.message) + " <br><small>Vérifier que la séquence « " + esc(c.sequenceName) + " » existe et que vous y avez accès.</small>"; return; }
    for (const d of c.dims) {
      li = line("wait", `Lecture de la dimension « ${esc(d.label)} » (${esc(d.dimName)})…`);
      try {
        const rows = await C.extract(cl, c, d.key);
        if (rows.length) storeSnapshot(d.key, rows, "lus lors du test de connexion");
        li.innerHTML = rows.length ? `✅ ${esc(d.label)} : ${rows.length} membres lus (listes prêtes dans les formulaires).`
          : `❌ ${esc(d.label)} : aucun membre. Vérifier le nom « ${esc(d.dimName)} » et le filtre « ${esc(d.filter)} ».`;
      } catch (e) { li.innerHTML = `❌ ${esc(d.label)} : ${esc(e.message)}`; }
    }
  };

  // ------------------------------------------------------------------ listes de membres (partagees entre formulaires)
  const snapKey = (dimKey) => modeKey() + "|" + dimKey;
  function getSnapshot(dimKey) {
    const k = snapKey(dimKey);
    if (!snaps[k]) {
      const saved = LS.get(K.snap(k), null);
      if (saved && Array.isArray(saved.rows)) snaps[k] = { rows: saved.rows, map: C.snapshotFromRows(saved.rows), info: saved.info };
    }
    return snaps[k] || null;
  }
  function storeSnapshot(dimKey, rows, how) {
    const k = snapKey(dimKey);
    const info = `${rows.length} membres ${how} le ${new Date().toLocaleString("fr-FR")}`;
    snaps[k] = { rows, map: C.snapshotFromRows(rows), info };
    if (!LS.set(K.snap(k), { rows, info })) LS.del(K.snap(k)); // trop gros pour le navigateur : gardee en memoire seulement
  }
  function dropSnapshot(dimKey) { const k = snapKey(dimKey); delete snaps[k]; LS.del(K.snap(k)); }
  function memberItems(snap, used, extra) {
    const list = [...snap.map.values()].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((m) => {
      const isUsed = !!(used && used.has(C.fold(m.name)));
      return { value: m.name, label: m.description, parent: m.parent, disabled: isUsed, note: isUsed ? "déjà dans le tableau" : "" };
    });
    return (extra || []).concat(list);
  }

  // ------------------------------------------------------------------ processus
  const PROC_TEXT = {
    rename: "Changer la description de membres existants, dans la dimension de votre choix. Une fois la liste lue, les membres se choisissent dans une liste : aucun code à taper.",
    add_entity: "Créer de nouvelles entités sous un parent existant. Pour un périmètre détenu à 100 %, l'outil signale tout pourcentage différent de 100.",
    add_account: "Créer de nouveaux comptes sous un parent existant.",
    add_member: "Créer de nouveaux membres dans une dimension Flow ou UD1 à UD8, sous un parent existant.",
  };
  const CREATE_NOTE = "Le dry run des créations est opérationnel. L'application réelle doit d'abord être activée par l'administrateur OneStream, après validation en test.";

  function currentDim(id) {
    const dims = C.dimsFor(id, cfg());
    const saved = LS.get(K.dimChoice(id), null);
    return dims.find((d) => d.key === saved) || dims[0] || null;
  }
  function W(id, dimKey) {
    const k = id + "|" + dimKey;
    if (!work[k]) work[k] = { rows: LS.get(K.draft(id, dimKey), []), lastDry: null, lastRun: null, reason: "", busy: false, plan: null };
    return work[k];
  }
  const saveDraft = (id, dimKey) => LS.set(K.draft(id, dimKey), W(id, dimKey).rows);
  const emptyRow = (def) => Object.fromEntries(def.columns.map((c) => [c.key, c.default || ""]));

  function cellHtml(def, col, rows, i, it, snap, c) {
    const v = rows[i][col.key] ?? "";
    if ((col.kind === "member" || col.kind === "parent") && snap) {
      const m = v ? snap.map.get(C.fold(v)) : null;
      const createdAbove = col.kind === "parent" && v && rows.slice(0, i).some((r) => C.fold(r.name) === C.fold(v));
      const bad = v && !m && !createdAbove;
      return `<button class="pick ${v ? "" : "empty"} ${bad ? "bad" : ""}" data-pick="${col.kind}" data-i="${i}" data-k="${col.key}" type="button">
        <span class="v">${v ? esc(v) : "— choisir —"}</span>${m ? `<span class="d">${esc(m.description)}</span>` : createdAbove ? '<span class="d">créé plus haut</span>' : bad ? '<span class="d">inconnu dans la liste</span>' : ""}</button>`;
    }
    if (col.kind === "select") {
      const opts = col.options(c);
      const known = opts.includes(v);
      return `<select data-i="${i}" data-k="${col.key}" class="${v && !known ? "bad" : ""}">
        ${v ? "" : '<option value="" selected>— choisir —</option>'}
        ${!known && v ? `<option selected value="${esc(v)}">⚠ ${esc(v)}</option>` : ""}
        ${opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    }
    return `<input data-i="${i}" data-k="${col.key}" value="${esc(v)}" placeholder="${esc(col.placeholder || "")}"
      class="${def.id === "rename" && col.key === "new_description" && it.status === "would_update" ? "new" : ""}">`;
  }

  function renderProcess(id) {
    const def = C.PROCESSES[id], c = cfg(), panel = document.querySelector(`section[data-panel="${id}"]`);
    const dims = C.dimsFor(id, c), dim = currentDim(id);
    if (!dim) {
      panel.innerHTML = `<h1>${esc(def.label)}</h1><p class="lead">${esc(PROC_TEXT[id])}</p>
        <div class="callout warn">Aucune dimension de type ${esc(def.dimTypes.length > 4 ? "Flow ou UD1 à UD8" : def.dimTypes.join(" / "))} n'est configurée pour ce profil.
        Ajoutez-la dans <a href="#connexion" data-goto="connexion">Connexion › Dimensions proposées</a>.</div>`;
      panel.querySelector("[data-goto]").onclick = (e) => { e.preventDefault(); showTab("connexion"); };
      return;
    }
    const st = W(id, dim.key), snap = getSnapshot(dim.key);
    const plan = C.buildPlan(id, st.rows, snap ? snap.map : null, c, dim.key);
    st.plan = plan;
    const actionable = plan.items.filter((i) => C.ACTIONABLE.includes(i.status)).length;
    const dryOk = st.lastDry && st.lastDry.planHash === plan.hash && st.lastDry.failed === 0 && st.lastDry.modeKey === modeKey();
    const isRename = id === "rename";

    panel.innerHTML = `
      <h1>${esc(def.label)}</h1>
      <p class="lead">${esc(PROC_TEXT[id])}</p>
      ${def.op === "AddMember" ? `<div class="callout warn small">${esc(CREATE_NOTE)}</div>` : ""}
      <div class="dimbar">
        <label class="row" style="flex-direction:row;align-items:center;gap:8px">Dimension
          <select id="${id}_dim">${dims.map((d) => `<option value="${esc(d.key)}" ${d.key === dim.key ? "selected" : ""}>${esc(d.label)} (${esc(d.dimType)})</option>`).join("")}</select></label>
        <span class="small muted">OneStream : <code>${esc(dim.dimName)}</code> · filtre <code>${esc(dim.filter)}</code> · ${mode === "demo" ? "démonstration" : esc(c.name)}</span>
      </div>

      <div class="step"><span class="num">1</span><h2>Liste actuelle des membres</h2></div>
      <div class="card"><div class="row">
        <button id="${id}_extract" class="${snap ? "" : "primary"}">${snap ? "Relire depuis OneStream" : "Lire depuis OneStream"}</button>
        <label class="btn">ou importer un CSV <input type="file" id="${id}_snapFile" accept=".csv,.txt" hidden></label>
        <span class="small ${snap ? "" : "muted"}">${snap ? "✅ " + esc(snap.info) : "Pas encore chargée. Une fois chargée, les membres et parents se choisissent dans une liste."}</span>
        ${snap ? `<button id="${id}_snapDl">Télécharger la liste</button>` : ""}
      </div></div>

      <div class="step"><span class="num">2</span><h2>Vos lignes</h2></div>
      <div class="card">
        <div class="row">
          ${isRename ? `<button id="${id}_bulk" class="${snap ? "primary" : ""}" ${snap ? "" : "disabled title=\"Chargez d'abord la liste\""}>+ Ajouter des membres depuis la liste</button>` : ""}
          <button id="${id}_add">+ Ajouter une ligne</button>
          <label class="btn">Importer un CSV <input type="file" id="${id}_file" accept=".csv,.txt" hidden></label>
          <button id="${id}_template">Modèle Excel (CSV)</button>
          <button id="${id}_clear">Tout effacer</button>
        </div>
        <details style="margin-top:10px"><summary class="small">Coller depuis Excel</summary>
          <p class="small muted">Colonnes dans cet ordre : ${def.columns.map((x) => esc(x.label)).join(" · ")}. Une ligne d'en-tête est ignorée.</p>
          <textarea id="${id}_paste"></textarea>
          <div class="row" style="margin-top:6px"><button id="${id}_pasteAdd">Ajouter ces lignes</button>
            <label class="check small"><input type="checkbox" id="${id}_pasteReplace"> remplacer les lignes existantes</label></div>
        </details>
        ${isRename ? `<details style="margin-top:6px"><summary class="small">Outils de masse sur les nouvelles descriptions</summary>
          <div class="row" style="margin-top:8px">
            <input id="${id}_find" placeholder="Rechercher" style="width:180px"><input id="${id}_repl" placeholder="Remplacer par" style="width:180px">
            <button id="${id}_doRepl">Remplacer partout</button>
            <button id="${id}_doTrim">Supprimer les espaces en trop</button>
            <button id="${id}_doFill">Reprendre la description actuelle si vide</button>
          </div></details>` : ""}
        <div class="kpis">${kpis(plan)}</div>
        ${plan.general.map(([lvl, m]) => `<div class="callout ${lvl === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}
        <div class="tablebox"><table>
          <thead><tr><th style="width:46px">Ligne</th>${def.columns.map((col, i) =>
            (isRename && i === 1 ? "<th>Description actuelle</th>" : "") + `<th style="${col.width ? "width:" + col.width : ""}">${esc(col.label)}${col.required ? " *" : ""}</th>`).join("")}
            <th style="width:100px">Contrôle</th><th style="width:22%">Remarques</th><th></th></tr></thead>
          <tbody id="${id}_rows">${plan.items.map((it, i) => `<tr>
            <td class="mono">${esc(it.line)}</td>
            ${def.columns.map((col, j) => (isRename && j === 1 ? `<td class="small">${it.before == null ? '<span class="muted">—</span>' : `<span class="${it.status === "would_update" ? "old" : ""}">${esc(it.before)}</span>`}</td>` : "") +
              `<td>${cellHtml(def, col, st.rows, i, it, snap, c)}</td>`).join("")}
            <td>${pill(it.status)}</td>
            <td class="small">${it.issues.map(([l, m]) => `<div class="issue-${l}">${esc(m)}</div>`).join("")}</td>
            <td><button data-del="${i}" title="Supprimer la ligne">✕</button></td></tr>`).join("") ||
            `<tr><td colspan="${def.columns.length + 5}" class="muted">Aucune ligne pour l'instant. ${isRename && snap ? "Cliquez sur « Ajouter des membres depuis la liste »." : snap ? "Cliquez sur « Ajouter une ligne »." : "Commencez par lire la liste actuelle."}</td></tr>`}</tbody>
        </table></div>
        <div class="row"><button id="${id}_exportRows">Télécharger mes lignes (CSV)</button><button id="${id}_exportPlan">Télécharger le contrôle avant/après (CSV)</button></div>
      </div>

      <div class="step"><span class="num">3</span><h2>Dry run : OneStream vérifie sans rien modifier</h2></div>
      <div class="card">
        <div class="row">
          <label>Votre nom (journal) <input id="${id}_actor" value="${esc(actor)}" placeholder="Prénom Nom"></label>
          <label style="flex:1">Motif / référence (obligatoire, inscrit au journal)
            <input id="${id}_reason" value="${esc(st.reason)}" placeholder="ex. Demande DAF du 12/01, ticket 123"></label>
          <button id="${id}_dry" class="primary" ${plan.errors || !actionable || st.busy ? "disabled" : ""}>Lancer le dry run</button>
        </div>
        <p class="small muted" id="${id}_progress">${plan.errors ? "Corrigez d'abord les erreurs du contrôle." : !actionable ? "Rien à faire : aucune ligne à modifier ou à créer." : `${actionable} ligne(s) seront vérifiées dans OneStream.`}</p>
        ${st.lastDry ? runBlock(st.lastDry, "dry") : ""}
      </div>

      <div class="step"><span class="num">4</span><h2>Appliquer dans OneStream</h2></div>
      <div class="card">
        <p class="small">${dryOk ? "✅ Le dry run est réussi pour exactement ces lignes. Vous pouvez appliquer." :
          st.lastDry && st.lastDry.planHash !== plan.hash ? "⚠️ Les lignes ont changé depuis le dry run : relancez-le." :
          st.lastDry && st.lastDry.failed ? "❌ Le dry run a signalé des problèmes : corrigez puis relancez-le." : "L'application est possible seulement après un dry run réussi."}</p>
        <button id="${id}_apply" class="${c.isProd && mode === "real" ? "danger" : "primary"}" ${dryOk && !st.busy ? "" : "disabled"}>Appliquer ${actionable} modification(s)</button>
        ${st.lastRun ? runBlock(st.lastRun, "apply") : ""}
      </div>`;
    bindProcess(id, dim, st, snap);
  }

  function kpis(plan) {
    const n = (s) => plan.summary[s] || 0;
    const w = plan.items.reduce((a, it) => a + it.issues.filter((x) => x[0] === "warning").length, 0);
    return [[plan.items.length, "lignes"], [n("would_update") + n("would_create"), "à traiter"], [n("unchanged"), "inchangées"],
      [n("error"), "en erreur"], [w, "avertissements"]].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("");
  }

  function runBlock(run, kind) {
    const rows = run.entries.filter((e) => e.status !== "unchanged" || kind === "apply");
    return `<h3 style="margin-top:14px">${kind === "dry" ? "Résultat du dry run" : "Résultat de l'application"} · ${esc(new Date(run.ts).toLocaleString("fr-FR"))}</h3>
      <div class="kpis">${Object.entries(run.counts).map(([s, n]) => `<div class="kpi"><b>${esc(n)}</b><span>${pill(s)}</span></div>`).join("")}</div>
      ${run.failed ? `<div class="callout err small">${esc(run.failed)} ligne(s) en anomalie : lire la colonne « Message ».</div>` : `<div class="callout ok small">Aucune anomalie.</div>`}
      <div class="tablebox" style="max-height:320px"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant (lu dans OneStream)</th><th>Après</th><th>Résultat</th><th>Message</th></tr></thead><tbody>
      ${rows.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td>
        <td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td></tr>`).join("")}</tbody></table></div>
      <div class="row"><button data-dl="${esc(run.runId)}" data-fmt="csv">Journal CSV</button><button data-dl="${esc(run.runId)}" data-fmt="jsonl">Journal JSONL</button>
      ${kind === "apply" && run.process === "rename" && run.counts.updated ? `<button data-undo="${esc(run.runId)}">Préparer le retour arrière</button>` : ""}
      <span class="small muted">${run.savedTo ? "Enregistré dans " + esc(run.savedTo) : ""}</span></div>`;
  }

  function bindProcess(id, dim, st, snap) {
    const def = C.PROCESSES[id];
    const g = (s) => $(`${id}_${s}`);
    const rerender = () => renderProcess(id);
    const save = () => saveDraft(id, dim.key);
    const panel = document.querySelector(`section[data-panel="${id}"]`);

    g("dim").onchange = (e) => { LS.set(K.dimChoice(id), e.target.value); rerender(); };
    const tbody = g("rows");
    tbody.addEventListener("input", (e) => {
      const t = e.target; if (t.dataset.i === undefined || t.tagName !== "INPUT") return;
      st.rows[+t.dataset.i][t.dataset.k] = t.value; save();
    });
    tbody.addEventListener("change", (e) => {
      const t = e.target;
      if (t.tagName === "SELECT" && t.dataset.i !== undefined) { st.rows[+t.dataset.i][t.dataset.k] = t.value; save(); }
      rerender();
    });
    tbody.addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) { st.rows.splice(+del.dataset.del, 1); save(); rerender(); return; }
      const pick = e.target.closest("[data-pick]");
      if (!pick) return;
      const i = +pick.dataset.i, key = pick.dataset.k;
      let items;
      if (pick.dataset.pick === "member") {
        items = memberItems(snap, new Set(st.rows.filter((_, j) => j !== i).map((r) => C.fold(r.member))));
      } else {
        const above = st.rows.slice(0, i).map((r, j) => ({ r, j })).filter(({ r }) => r.name)
          .map(({ r, j }) => ({ value: r.name, label: r.description || "", note: `créé plus haut (ligne ${j + 2})` }));
        items = memberItems(snap, null, above);
      }
      Picker.open(pick, items, { current: st.rows[i][key], allowClear: true, onPick: ([v]) => {
        st.rows[i][key] = v;
        if (id === "rename" && key === "member" && v && !st.rows[i].new_description) {
          const m = snap.map.get(C.fold(v)); if (m) st.rows[i].new_description = m.description; // point de depart a modifier
        }
        save(); rerender();
        const next = g("rows").querySelector(`input[data-i="${i}"][data-k="new_description"], input[data-i="${i}"][data-k="description"]`);
        if (next) { next.focus(); next.select(); }
      } });
    });
    if (g("bulk")) g("bulk").onclick = (e) => {
      Picker.open(e.target, memberItems(snap, new Set(st.rows.map((r) => C.fold(r.member)))), { multi: true, onPick: (values) => {
        values.forEach((v) => { const m = snap.map.get(C.fold(v)); st.rows.push({ member: v, new_description: m ? m.description : "", comment: "" }); });
        save(); rerender(); toast(`${values.length} membre(s) ajouté(s) : saisissez maintenant leurs nouvelles descriptions.`);
      } });
    };
    g("add").onclick = () => {
      st.rows.push(emptyRow(def)); save(); rerender();
      const last = g("rows").querySelector(`[data-i="${st.rows.length - 1}"]`); if (last) last.focus();
    };
    g("clear").onclick = async () => { if (st.rows.length && !(await modal("Tout effacer", "<p>Effacer toutes les lignes saisies ?</p>"))) return; st.rows = []; save(); rerender(); };
    g("template").onclick = () => download(`modele-${id}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), def.template));
    g("exportRows").onclick = () => download(`${id}-${dim.key}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), st.rows.map((r) => def.columns.map((c) => r[c.key]))));
    g("exportPlan").onclick = () => download(`controle-${id}-${dim.key}.csv`, C.CSV.stringify(["ligne", "membre", "avant", "apres", "parent", "statut", "remarques"],
      st.plan.items.map((it) => [it.line, it.member, it.before ?? "", it.after, it.parent ?? "", it.status, it.issues.map((x) => x[1]).join(" ")])));
    g("reason").oninput = (e) => (st.reason = e.target.value);
    g("actor").oninput = (e) => { actor = e.target.value.trim(); LS.set(K.actor, actor); };

    if (g("doRepl")) {
      g("doRepl").onclick = () => {
        const f = g("find").value, r = g("repl").value; if (!f) return;
        let n = 0; st.rows.forEach((row) => { if ((row.new_description || "").includes(f)) { row.new_description = row.new_description.split(f).join(r); n++; } });
        save(); rerender(); toast(`${n} description(s) modifiée(s).`);
      };
      g("doTrim").onclick = () => {
        let n = 0; st.rows.forEach((row) => { const v = (row.new_description || "").replace(/\s+/g, " ").trim(); if (v !== row.new_description) { row.new_description = v; n++; } });
        save(); rerender(); toast(`${n} description(s) nettoyée(s).`);
      };
      g("doFill").onclick = () => {
        let n = 0; st.rows.forEach((row) => { const m = snap && snap.map.get(C.fold(row.member)); if (!row.new_description && m) { row.new_description = m.description; n++; } });
        save(); rerender(); toast(n ? `${n} ligne(s) complétée(s).` : "Rien à compléter (liste chargée ?).");
      };
    }

    g("file").onchange = async (e) => {
      const p = C.CSV.parse(await readFileText(e.target.files[0]));
      const missing = def.columns.filter((c) => c.required && !p.header.includes(c.key)).map((c) => c.key);
      if (missing.length) { toast("Colonnes manquantes dans le fichier : " + missing.join(", ") + ". Partez du modèle."); return; }
      if (p.records.some((r) => r._extra)) toast("Attention : des lignes ont plus de colonnes que l'en-tête (point-virgule dans une valeur ?).");
      st.rows = p.records.map((r) => Object.fromEntries(def.columns.map((c) => [c.key, r[c.key] ?? ""])));
      save(); rerender(); toast(`${st.rows.length} ligne(s) importée(s).`);
    };
    g("pasteAdd").onclick = () => {
      const text = g("paste").value; if (!text.trim()) return;
      const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
      const delim = C.CSV.delimiter(lines[0]);
      const first = def.columns[0];
      const add = lines.map((l) => l.split(delim))
        .filter((cells) => ![first.key, first.label.toLowerCase()].includes(String(cells[0] || "").trim().toLowerCase()))
        .map((cells) => Object.fromEntries(def.columns.map((c, i) => [c.key, cells[i] ?? c.default ?? ""])));
      st.rows = g("pasteReplace").checked ? add : st.rows.concat(add);
      save(); rerender(); toast(`${add.length} ligne(s) ajoutée(s).`);
    };
    g("snapFile").onchange = async (e) => {
      const f = e.target.files[0];
      const p = C.CSV.parse(await readFileText(f));
      if (!p.header.includes("name")) { toast("Le fichier doit avoir une colonne « name » (et « description », « parent »)."); return; }
      storeSnapshot(dim.key, p.records.map((r) => ({ name: r.name.trim(), description: r.description ?? "", parent: r.parent ?? "" })).filter((r) => r.name), `importés depuis ${f.name}`);
      rerender();
    };
    g("extract").onclick = async () => {
      const btn = g("extract"); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Lecture…';
      try {
        const rows = await C.extract(client(), cfg(), dim.key);
        if (!rows.length) throw new C.OneStreamError("OneStream n'a renvoyé aucun membre : vérifier le nom de dimension et le filtre (onglet Connexion).");
        storeSnapshot(dim.key, rows, "lus dans OneStream");
        toast("Liste actuelle chargée : les membres se choisissent maintenant dans une liste.");
      } catch (err) { toast(err.message); }
      rerender();
    };
    if (g("snapDl")) g("snapDl").onclick = () => download(`liste-${dim.key}-${new Date().toISOString().slice(0, 10)}.csv`,
      C.CSV.stringify(["name", "description", "parent"], snap.rows.map((m) => [m.name, m.description, m.parent])));
    g("dry").onclick = () => execute(id, dim, "dry-run");
    g("apply").onclick = () => execute(id, dim, "apply");
    panel.querySelectorAll("[data-dl],[data-undo]").forEach((b) => (b.onclick = () => {
      const rid = b.dataset.dl || b.dataset.undo;
      const run = runs.find((h) => h.runId === rid) || [st.lastDry, st.lastRun].find((r) => r && r.runId === rid);
      if (!run) return;
      if (b.dataset.undo) prepareUndo(run); else downloadRun(run, b.dataset.fmt);
    }));
  }

  async function execute(id, dim, runMode) {
    const st = W(id, dim.key), c = cfg(), plan = st.plan;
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
      const cl = client();
      const run = await C.runPlan(plan, cl, c, runMode, { actor, reason: st.reason, envName: mode === "demo" ? "Démonstration" : c.name, onProgress: progress });
      run.modeKey = modeKey();
      run.savedTo = await persistRun(run);
      runs.unshift(run); runs = runs.slice(0, 40);
      if (!LS.set(K.history, runs)) { runs = runs.slice(0, 10); LS.set(K.history, runs); }
      if (runMode === "dry-run") { st.lastDry = run; st.lastRun = null; }
      else {
        st.lastRun = run; st.lastDry = null;
        if (!run.savedTo && mode === "real") downloadRun(run, "csv"); // trace garantie sur disque
        // la liste n'est plus a jour : on la relit pour enchainer proprement
        try { progress("Relecture de la liste à jour…"); storeSnapshot(dim.key, await C.extract(cl, c, dim.key), "relus après application"); }
        catch (e) { dropSnapshot(dim.key); }
        st.rows = []; saveDraft(id, dim.key);
        toast("Application terminée. Les lignes traitées ont été retirées ; le détail reste ci-dessous et dans le journal.");
      }
    } catch (err) { toast(err.message); }
    st.busy = false; renderProcess(id);
  }

  async function persistRun(run) {
    const name = `${run.ts.slice(0, 7)}/${run.runId}`;
    const a = await writeLocalFile(`${name}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    await writeLocalFile(`${name}.csv`, C.entriesToCsv(run.entries));
    const sumHeader = "date;environnement;mode;processus;dimension;run;auteur;motif;resultats;anomalies\r\n";
    const sum = [run.ts, run.env, run.mode, run.process, run.dimension, run.runId, run.actor, run.reason,
      Object.entries(run.counts).map(([k, v]) => `${k}=${v}`).join(" "), run.failed].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";") + "\r\n";
    await writeLocalFile("historique.csv", sum, "\uFEFF" + sumHeader);
    return a ? `journaux/${name}.jsonl` : "";
  }
  function downloadRun(run, fmt) {
    if (fmt === "jsonl") download(`${run.runId}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n", "application/x-ndjson");
    else download(`${run.runId}.csv`, C.entriesToCsv(run.entries));
  }
  async function prepareUndo(run) {
    const d = C.dimsFor("rename", cfg()).find((x) => x.key === run.dimKey || x.dimName === run.dimension);
    if (!d) { toast("La dimension de ce journal n'est pas configurée dans ce profil."); return; }
    const rows = run.entries.filter((e) => e.status === "updated" && e.before_onestream != null)
      .map((e) => ({ member: e.member, new_description: e.before_onestream, comment: "Retour arrière de " + run.runId }));
    const st = W("rename", d.key);
    if (st.rows.length && !(await modal("Préparer le retour arrière", `<p>Remplacer les ${st.rows.length} ligne(s) en cours dans « Renommage / ${esc(d.label)} » par ${rows.length} ligne(s) de retour arrière ?</p>`))) return;
    st.rows = rows; st.reason = "Retour arrière de " + run.runId; st.lastDry = null; st.lastRun = null; saveDraft("rename", d.key);
    LS.set(K.dimChoice("rename"), d.key);
    showTab("rename");
    toast("Retour arrière préparé : vérifiez, puis dry run et application comme d'habitude.");
  }

  // ------------------------------------------------------------------ journal
  function renderJournal(detailId) {
    $("journalRuns").innerHTML = runs.map((r) => `<tr>
      <td class="small">${esc(new Date(r.ts).toLocaleString("fr-FR"))}</td><td class="small">${esc(r.env)}</td>
      <td>${r.mode === "apply" ? '<span class="pill warn">application</span>' : '<span class="pill info">dry run</span>'}</td>
      <td class="small">${esc((C.PROCESSES[r.process] || {}).label || r.process)}<br><span class="muted">${esc(r.dimension)}</span></td>
      <td class="small">${esc(r.reason)}<br><span class="muted">${esc(r.actor || "")}</span></td>
      <td>${Object.entries(r.counts || {}).map(([s, n]) => `${pill(s)} ${esc(n)}`).join(" ")}</td>
      <td><button data-show="${esc(r.runId)}">Détail</button> <button data-dl="${esc(r.runId)}">CSV</button>
        ${r.mode === "apply" && r.process === "rename" && (r.counts || {}).updated ? `<button data-undo="${esc(r.runId)}">Retour arrière</button>` : ""}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="muted">Aucune exécution pour l'instant.</td></tr>`;
    const run = detailId && runs.find((h) => h.runId === detailId);
    $("journalDetail").innerHTML = run ? `<h2>Détail : ${esc(run.runId)}</h2><div class="tablebox"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant</th><th>Après</th><th>Résultat</th><th>Message</th><th>Utilisateur OneStream</th></tr></thead><tbody>
      ${run.entries.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td><td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td><td class="small">${esc(e.onestream_user || "")}</td></tr>`).join("")}
      </tbody></table></div>` : "";
  }
  $("journalRuns").addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.show) renderJournal(t.dataset.show);
    const r = runs.find((h) => h.runId === (t.dataset.dl || t.dataset.undo));
    if (r && t.dataset.dl) downloadRun(r, "csv");
    if (r && t.dataset.undo) prepareUndo(r);
  });
  $("journalImport").onchange = async (e) => {
    for (const f of e.target.files) {
      let entries;
      try { entries = (await f.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l)); }
      catch (err) { toast(`${f.name} : fichier illisible.`); continue; }
      // schema minimal : evite d'injecter n'importe quoi dans l'historique
      const okEntry = (x) => x && typeof x === "object" && Number.isInteger(x.line) && typeof x.run_id === "string" && typeof x.status === "string";
      if (!entries.every(okEntry)) { toast(`${f.name} : ce n'est pas un journal de l'outil.`); continue; }
      if (!entries.length || runs.some((h) => h.runId === entries[0].run_id)) continue;
      const counts = {}; entries.forEach((x) => (counts[x.status] = (counts[x.status] || 0) + 1));
      const e0 = entries[0];
      runs.push({ runId: e0.run_id, ts: e0.ts, mode: e0.mode, env: e0.env, actor: e0.actor, reason: e0.reason, process: e0.process,
        dimension: e0.dimension, counts, failed: entries.filter((x) => !C.FINAL_OK.includes(x.status)).length, entries, imported: true });
    }
    runs.sort((a, b) => String(b.ts).localeCompare(String(a.ts))); LS.set(K.history, runs); renderJournal(); e.target.value = "";
  };
  $("journalExportAll").onclick = () => download("journal-complet.csv", C.entriesToCsv(runs.flatMap((h) => h.entries)));
  $("journalClear").onclick = async () => {
    if (!(await modal("Vider l'historique", "<p>Effacer l'historique conservé dans ce navigateur ? Les fichiers déjà téléchargés ou écrits dans « journaux » ne sont pas touchés.</p>"))) return;
    runs = []; LS.set(K.history, runs); renderJournal();
  };

  // ------------------------------------------------------------------ demarrage
  $("startDemo").onclick = () => { mode = "demo"; LS.set(K.mode, mode); renderHeader(); showTab("rename"); };
  $("startReal").onclick = () => { if (isPublicDemo) { toast("En ligne, seule la démonstration est disponible."); return; } mode = "real"; LS.set(K.mode, mode); renderHeader(); showTab("connexion"); };
  renderHeader();
  const initial = location.hash.slice(1);
  showTab(document.querySelector(`section[data-panel="${initial}"]`) ? initial : "start");
})();
