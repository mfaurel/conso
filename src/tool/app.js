/* Interface de l'outil OneStream : socle commun (connexion, identite, formulaires, journal).
 * Les onglets Referentiel (referentiel.js) et Consolidation (conso.js) s'appuient sur window.OSApp.
 * Toute la logique metier est dans core.js (OSCore). */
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
    history: "osoutil.history", actor: "osoutil.actor", dimChoice: (p) => "osoutil.dim." + p, demoConso: "osoutil.demoConso",
    draft: (p, d) => `osoutil.draft.${p}.${d}`, snap: (k) => "osoutil.snap." + k, discovery: (m) => "osoutil.discovery." + m };
  const fmtDate = (d) => (d ? new Date(d).toLocaleString("fr-FR") : "—");
  const ago = (d) => {
    const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
    return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : fmtDate(d);
  };

  // ------------------------------------------------------------------ relais local
  const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
  const relayKey = meta("relay-key");
  const relayAvailable = location.protocol.startsWith("http") && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && relayKey && !relayKey.startsWith("__");
  const isPublicDemo = /github\.io$/.test(location.hostname);
  const relayUser = meta("relay-user").startsWith("__") ? "" : meta("relay-user");
  let relayInfo = null;

  // ------------------------------------------------------------------ etat
  let profiles = LS.get(K.profiles, []).map((p) => C.normalizeConfig(p));
  let currentProfile = LS.get(K.current, null);
  let mode = isPublicDemo ? "demo" : LS.get(K.mode, "demo");
  let secret = sessionStorage.getItem("osoutil.secret") || "";
  let demo = C.createDemoBackend(LS.get(K.demo, null) || undefined);
  let runs = LS.get(K.history, []);
  let actor = LS.get(K.actor, "") || relayUser;
  let identity = null; // verifiee a chaque connexion, jamais enregistree
  let discovery = null; // parametrage lu dans OneStream (enregistre par profil, sans donnee sensible)
  const work = {}; // `${process}|${dimKey}` -> {rows, lastDry, lastRun, reason, busy, plan, filter}
  const snaps = {}; // `${modeKey}|${dimKey}` -> {map, rows, info, at}
  const panels = {}; // onglets fournis par les autres scripts
  const leaveGuards = [];

  function baseCfg() {
    if (mode === "demo") return C.normalizeConfig({ name: "Démonstration", baseUrl: "https://demo.invalid", appName: "Demo", dimSource: "auto", dims: C.DEMO_DIMS, conso: LS.get(K.demoConso, {}) });
    return C.normalizeConfig(profiles.find((x) => x.name === currentProfile) || {});
  }
  const modeKey = () => (mode === "demo" ? "demo" : "real:" + (baseCfg().name || ""));
  /** Configuration effective : en mode automatique, les dimensions sont celles lues dans OneStream. */
  function cfg() {
    const c = baseCfg();
    if (c.dimSource !== "manual") c.dims = C.normalizeConfig({ dims: C.dimsFromDiscovery(discovery) }).dims;
    return c;
  }
  const loadDiscovery = () => (discovery = LS.get(K.discovery(modeKey()), null));
  const saveDemo = () => LS.set(K.demo, demo.state);
  const envLabel = () => (mode === "demo" ? "Démonstration" : (cfg().name || "profil ?") + (cfg().isProd ? " · PRODUCTION" : " · test"));
  const isProdReal = () => mode === "real" && cfg().isProd;
  function saveConso(conso) {
    if (mode === "demo") { LS.set(K.demoConso, conso); return; }
    const p = profiles.find((x) => x.name === currentProfile);
    if (!p) return;
    p.conso = conso; LS.set(K.profiles, profiles);
  }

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
    C.safeIdent(c.logTable);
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
  async function loadRelayInfo() {
    if (!relayAvailable) return;
    try { relayInfo = await (await fetch("/__info", { headers: { "X-Relay-Key": relayKey } })).json(); } catch (e) { relayInfo = null; }
  }

  // ------------------------------------------------------------------ utilitaires UI
  function toast(msg) {
    const t = $("toast"); t.setAttribute("role", "status"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 6000);
  }
  function download(name, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: type || "text/csv;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  /** Fenetre modale. Renvoie true si l'utilisateur confirme. */
  function modal(title, bodyHtml, { okLabel = "Confirmer", danger = false, check, cancelLabel = "Annuler", hideCancel = false, wide = false, onOpen } = {}) {
    return new Promise((resolve) => {
      $("modalTitle").textContent = title;
      $("modalBody").innerHTML = bodyHtml;
      $("modalBox").classList.toggle("wide", wide);
      const ok = $("modalOk"), cancel = $("modalCancel");
      const back = document.activeElement;
      ok.textContent = okLabel; ok.className = danger ? "danger" : "primary";
      cancel.textContent = cancelLabel; cancel.hidden = hideCancel;
      const refresh = () => (ok.disabled = check ? !check() : false);
      $("modalBody").oninput = refresh; $("modalBody").onchange = refresh; refresh();
      $("modal").hidden = false;
      const close = (v) => { $("modal").hidden = true; ok.onclick = cancel.onclick = null; document.removeEventListener("keydown", onKey); if (back && back.focus && document.contains(back)) back.focus(); resolve(v); };
      const onKey = (e) => {
        if (e.key === "Escape") close(false);
        if (e.key === "Tab") { // le focus reste dans la fenetre
          const f = [...$("modalBox").querySelectorAll("button, input, select, textarea, summary, a[href]")].filter((x) => !x.disabled && x.offsetParent !== null);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && (document.activeElement === first || !$("modalBox").contains(document.activeElement))) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && (document.activeElement === last || !$("modalBox").contains(document.activeElement))) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener("keydown", onKey);
      ok.onclick = () => close(true);
      cancel.onclick = () => close(false);
      if (onOpen) onOpen($("modalBody"));
      (hideCancel ? ok : cancel).focus();
    });
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove(); return ok;
    }
  }
  function printModal() {
    document.body.classList.add("print-modal");
    window.print();
    setTimeout(() => document.body.classList.remove("print-modal"), 500);
  }
  async function readFileText(file) { return C.CSV.decode(await file.arrayBuffer()); }
  const STATUS = {
    would_update: ["ok", "à modifier"], would_create: ["ok", "à créer"], updated: ["ok", "modifié"], created: ["ok", "créé"],
    unchanged: ["info", "inchangé"], error: ["err", "erreur"], conflict: ["warn", "conflit"], not_found: ["err", "introuvable"],
    exists: ["err", "existe déjà"], missing_result: ["warn", "sans réponse"],
    ok: ["ok", "conforme"], ko: ["err", "écart"], info: ["info", "information"], started: ["info", "lancée"], running: ["warn", "en cours"],
    finished: ["ok", "terminée"], finished_with_issues: ["warn", "terminée avec écarts"], failed: ["err", "échec"], timeout: ["err", "sans rapport"],
    not_sent: ["warn", "non envoyée"], refused: ["err", "refusée"], missed: ["warn", "manquée"],
  };
  const pill = (s) => { const [c, l] = STATUS[s] || ["err", s]; return `<span class="pill ${c}">${esc(l)}</span>`; };

  /** Fil d'Ariane : environnement › application › ... ; toujours visible au-dessus des formulaires. */
  function crumbs(...parts) {
    const c = cfg();
    const who = identity && !identity.error ? `connecté : ${identity.fullName || identity.user}` : "non connecté";
    return `<nav class="crumbs" aria-label="Contexte"><span class="${isProdReal() ? "prod" : ""}">${esc(envLabel())}</span><span>${esc(mode === "demo" ? "Demo" : c.appName || "application ?")}</span>${parts.filter(Boolean).map((p) => `<span>${p}</span>`).join("")}<em>${esc(who)}</em></nav>`;
  }

  // ------------------------------------------------------------------ arbre
  function treeHtml(rows, { open = 1 } = {}) {
    const t = C.buildTree(rows);
    let html = "", depth = -1;
    const close = (to) => { while (depth > to) { html += "</ul></details></li>"; depth--; } };
    t.forEach((r, i) => {
      close(r.depth - 1);
      const label = `<span class="v">${esc(r.name)}</span> <span class="d">${esc(r.description)}</span>${r.alt ? ' <span class="pill info" title="Ce membre a plusieurs parents : il apparaît ici comme lien">lien · parent alternatif</span>' : ""}${!r.alt && r.others && r.others.length ? ` <span class="muted small" title="Autres parents">+${r.others.length} parent(s)</span>` : ""}`;
      const hasKids = t[i + 1] && t[i + 1].depth > r.depth;
      if (hasKids) { html += `<li><details ${r.depth < open ? "open" : ""}><summary>${label} <span class="muted small">(${r.childCount})</span></summary><ul>`; depth = r.depth; }
      else html += `<li class="leaf">${label}</li>`;
    });
    close(-1);
    return `<ul class="tree">${html}</ul>`;
  }
  function treeModal(title, rows) {
    return modal(title, `<input type="search" id="treeSearch" placeholder="Rechercher un code ou une description…" style="width:100%">
      <div id="treeBox" class="tree-box">${treeHtml(rows)}</div>`, { okLabel: "Fermer", hideCancel: true, wide: true, onOpen: (box) => {
      const all = C.buildTree(rows);
      box.querySelector("#treeSearch").oninput = (e) => {
        const q = C.fold(e.target.value);
        box.querySelector("#treeBox").innerHTML = !q ? treeHtml(rows) : `<ul class="tree flat">${all.filter((r) => !r.alt).filter((r) => C.fold(r.name).includes(q) || C.fold(r.description).includes(q))
          .slice(0, 300).map((r) => `<li class="leaf"><span class="v">${esc(r.name)}</span> <span class="d">${esc(r.description)}</span><div class="small muted">${esc(r.path.join(" › "))}</div></li>`).join("") || "<li>Aucun résultat.</li>"}</ul>`;
      };
    } });
  }

  // ------------------------------------------------------------------ fiche membre au survol
  let cardSnap = null;
  const kidsCache = new WeakMap();
  function memberCard(snap, name, anchor) {
    const m = snap && name ? snap.map.get(C.fold(name)) : null;
    let el = $("memberCard");
    if (!m) { if (el) el.hidden = true; return; }
    let kids = kidsCache.get(snap);
    if (!kids) { kids = new Map(); snap.map.forEach((x) => { const p = C.fold(x.parent || ""); if (p) kids.set(p, (kids.get(p) || 0) + 1); }); kidsCache.set(snap, kids); }
    if (!el) { el = document.createElement("div"); el.id = "memberCard"; el.className = "member-card"; el.setAttribute("role", "tooltip"); document.body.appendChild(el); }
    const path = pathOf(snap, m.name);
    el.innerHTML = `<b>${esc(m.name)}</b><div>${esc(m.description || "(sans description)")}</div>
      <div class="small muted">Parent : ${esc(m.parent || "— (racine)")}${m.others && m.others.length ? ` · <b>autres parents :</b> ${esc(m.others.join(", "))}` : ""} · ${kids.get(C.fold(m.name)) || 0} enfant(s)</div>${path.length ? `<div class="small muted">${esc(path.join(" › "))}</div>` : ""}`;
    el.hidden = false;
    const r = anchor.getBoundingClientRect();
    el.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - 320)) + "px";
    el.style.top = r.bottom + window.scrollY + 6 + "px";
  }
  const hideCard = () => { const el = $("memberCard"); if (el) el.hidden = true; };
  document.addEventListener("mouseover", (e) => {
    const pick = e.target.closest && e.target.closest("button.pick");
    if (pick && cardSnap) { const v = pick.querySelector(".v"); if (v && !pick.classList.contains("empty")) { memberCard(cardSnap, v.textContent, pick); return; } }
    const row = e.target.closest && e.target.closest(".picker-item[data-i]");
    if (row && cardSnap) { const v = row.querySelector(".v"); if (v) { memberCard(cardSnap, v.textContent, row); return; } }
    hideCard();
  });
  document.addEventListener("scroll", hideCard, true);

  // ------------------------------------------------------------------ selecteur de membres (liste avec recherche, ordre de l'arbre)
  // items : [{value, label, parent, depth, path, disabled, note}] ; options : {multi, current, allowClear, onPick(values)}
  const Picker = (function () {
    let items = [], opts = {}, selected = new Set(), focusIdx = 0, shown = [];
    const STEP = 400; let MAX = STEP;
    function render() {
      const q = C.fold($("pickerSearch").value);
      shown = items.filter((it) => !q || C.fold(it.value).includes(q) || C.fold(it.label).includes(q));
      const visible = shown.slice(0, MAX);
      if (focusIdx >= visible.length) focusIdx = Math.max(0, visible.length - 1);
      $("pickerInfo").textContent = `${shown.length} membre(s)${shown.length > MAX ? ` : ${MAX} affichés, précisez la recherche` : ""}${opts.multi ? ` · ${selected.size} sélectionné(s)` : ""}${q ? "" : " · ordre de l'arborescence"}`;
      $("pickerList").innerHTML = visible.map((it, i) => `<div class="picker-item ${it.disabled ? "used" : ""} ${i === focusIdx ? "focus" : ""}" data-i="${i}" role="option"
        style="padding-left:${10 + (q ? 0 : (it.depth || 0) * 16)}px" title="${esc((it.path || []).join(" › "))}">
        ${opts.multi ? `<input type="checkbox" ${selected.has(it.value) ? "checked" : ""} ${it.disabled ? "disabled" : ""} tabindex="-1">` : ""}
        <span class="v">${esc(it.value)}</span><span class="d">${esc(it.label)}</span>
        <span class="p">${it.note ? esc(it.note) : q && it.parent ? "↳ " + esc(it.parent) : ""}</span></div>`).join("") ||
        `<div class="picker-item used"><span class="d">Aucun membre ne correspond.</span></div>`;
      if (shown.length > visible.length) $("pickerList").insertAdjacentHTML("beforeend", `<button type="button" class="picker-more" id="pickMore">Afficher ${Math.min(STEP, shown.length - visible.length)} de plus (${shown.length - visible.length} masqués)</button>`);
      $("pickerFoot").innerHTML = opts.multi
        ? `<button id="pickAll">Tout cocher (filtre)</button><button id="pickNone">Tout décocher</button><span style="flex:1"></span><button id="pickCancel">Annuler</button><button id="pickOk" class="primary" ${selected.size ? "" : "disabled"}>Ajouter ${selected.size} ligne(s)</button>`
        : `<span class="small muted">Entrée pour choisir · Échap pour fermer</span><span style="flex:1"></span>${opts.allowClear ? '<button id="pickClear">Vider</button>' : ""}<button id="pickCancel">Fermer</button>`;
      const el = $("pickerList").querySelector(".focus"); if (el) el.scrollIntoView({ block: "nearest" });
      showPath(visible[focusIdx]);
    }
    function showPath(it) { $("pickerPath").textContent = it && it.path && it.path.length ? "Chemin : " + it.path.join(" › ") : ""; }
    function choose(it) {
      if (!it || it.disabled) return;
      if (opts.multi) { selected.has(it.value) ? selected.delete(it.value) : selected.add(it.value); render(); return; }
      close(); opts.onPick([it.value]);
    }
    function close() { $("picker").hidden = true; document.removeEventListener("mousedown", outside, true); }
    function outside(e) { if (!$("picker").contains(e.target)) close(); }
    $("pickerSearch").addEventListener("input", () => { focusIdx = 0; MAX = STEP; render(); });
    $("pickerList").addEventListener("click", (e) => { if (e.target.id === "pickMore") { MAX += STEP; render(); } });
    $("pickerSearch").addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { focusIdx = Math.min(focusIdx + 1, Math.min(shown.length, MAX) - 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { focusIdx = Math.max(focusIdx - 1, 0); render(); e.preventDefault(); }
      else if (e.key === "Enter") { choose(shown[focusIdx]); e.preventDefault(); }
      else if (e.key === "Escape") close();
    });
    $("pickerList").addEventListener("mouseover", (e) => { const row = e.target.closest(".picker-item"); if (row && row.dataset.i) showPath(shown[+row.dataset.i]); });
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
        items = list; opts = options || {}; selected = new Set(); focusIdx = 0; MAX = STEP;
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
    document.querySelectorAll("#tabs button").forEach((b) => { b.classList.toggle("active", b.dataset.tab === name); if (b.dataset.tab === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    document.querySelectorAll("section[data-panel]").forEach((s) => s.classList.toggle("active", s.dataset.panel === name));
    if (C.PROCESSES[name]) renderProcess(name);
    if (panels[name]) panels[name]();
    if (name === "journal") renderJournal();
    if (name === "connexion") fillConfigForm();
    try { window.history.replaceState(null, "", "#" + name); } catch (e) { /* file:// selon navigateur */ }
  }
  const currentTab = () => (document.querySelector("section[data-panel].active") || {}).dataset?.panel;
  const refreshCurrent = () => { const t = currentTab(); if (t && t !== "connexion") showTab(t); };
  $("tabs").addEventListener("click", (e) => e.target.dataset.tab && showTab(e.target.dataset.tab));

  function identityState() {
    if (!identity) return { cls: "off", title: "Non connecté", sub: mode === "demo" ? "démonstration : cliquez pour vous connecter" : "cliquez sur « Se connecter »" };
    if (identity.error) return { cls: "err", title: "Connexion refusée", sub: identity.error };
    const errors = C.identityWarnings(identity, warnCtx()).filter((w) => w[0] === "error");
    const age = (Date.now() - Date.parse(identity.checkedAt)) / 60000;
    return { cls: errors.length ? "err" : age > 30 ? "old" : "ok", title: identity.fullName || identity.user || "utilisateur ?",
      sub: `${identity.user && identity.fullName ? identity.user + " · " : ""}${identity.app || cfg().appName || ""} · vérifié ${ago(identity.checkedAt)}${tokenExpiry() && tokenExpiry().min < 15 ? " · " + tokenExpiry().text : ""}` };
  }
  /** Jeton OAuth au format JWT : expiration lue localement. null pour un PAT (opaque). */
  function tokenExpiry() {
    if (mode === "demo" || !secret || cfg().authType !== "bearer") return null;
    const d = C.jwtExpiry(secret);
    if (!d) return null;
    const min = Math.round((d.getTime() - Date.now()) / 60000);
    return { date: d, min, text: min <= 0 ? "jeton expiré" : min < 60 ? `jeton valable encore ${min} min` : `jeton valable jusqu'à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` };
  }
  const warnCtx = () => ({ appName: mode === "demo" ? "Demo" : cfg().appName, windowsUser: relayUser, actor });
  function renderHeader() {
    const c = cfg();
    $("modeBadge").className = "badge " + (mode === "demo" ? "demo" : "");
    $("modeBadge").textContent = mode === "demo" ? "DÉMONSTRATION" : "OneStream réel";
    $("envBadge").className = "badge " + (mode === "demo" ? "" : c.isProd ? "prod" : "test");
    $("envBadge").textContent = mode === "demo" ? "aucune donnée réelle" : (c.name || "profil ?") + (c.isProd ? " · PRODUCTION" : " · test");
    $("prodBanner").hidden = !isProdReal();
    document.body.classList.toggle("is-prod", isProdReal());
    const s = identityState();
    $("idBadge").className = "id-badge " + s.cls;
    $("idBadge").innerHTML = `<span class="dot"></span><span class="txt"><b>${esc(s.title)}</b><small>${esc(s.sub)}</small></span>`;
    const rs = $("relayStatus");
    if (isPublicDemo) { rs.className = "callout warn small"; rs.innerHTML = "Version de présentation en ligne : seul le <b>mode démonstration</b> est utilisable ici. Pour travailler sur votre OneStream, téléchargez l'outil et lancez-le sur votre poste."; }
    else if (relayAvailable) { rs.className = "callout ok small"; rs.textContent = "Relais local actif : les appels à OneStream passent par lui, et les journaux sont écrits dans le dossier « journaux »."; }
    else { rs.className = "callout small"; rs.innerHTML = "Page ouverte directement, sans relais local. Pour OneStream réel, double-cliquez plutôt sur <code>Lancer-Outil.cmd</code>."; }
  }
  setInterval(renderHeader, 60000); // l'anciennete de la verification evolue

  /** Panneau « Ou suis-je ? » : tout le contexte en un clic. */
  async function whereAmI() {
    await loadRelayInfo();
    const c = cfg(), id = identity;
    const warns = C.identityWarnings(id, warnCtx());
    const row = (k, v) => `<div><span>${esc(k)}</span><b>${v}</b></div>`;
    const tab = currentTab(), proc = C.PROCESSES[tab], dim = proc ? currentDim(tab) : null, snap = dim ? getSnapshot(dim.key) : null;
    const yes = (b) => (b === true ? "oui" : b === false ? "non" : "inconnu (règle à mettre à jour)");
    const html = `
      ${warns.map(([l, m]) => `<div class="callout ${l === "error" ? "err" : l === "warning" ? "warn" : ""} small">${esc(m)}</div>`).join("")}
      <h3>Qui suis-je (selon OneStream)</h3>
      <div class="recap">${id && !id.error ? [
        row("Utilisateur", esc(id.user)), row("Nom", esc(id.fullName || "—")), row("Peut appliquer", yes(id.canApply)), row("Peut lancer une consolidation", yes(id.canConso)),
        row("Vérifié", `${esc(fmtDate(id.checkedAt))} (${esc(ago(id.checkedAt))})`)].join("")
        : row("État", id && id.error ? esc(id.error) : "pas encore vérifié : cliquez sur « Se connecter »")}</div>
      <h3>Où suis-je</h3>
      <div class="recap">
        ${row("Environnement", esc(envLabel()))}
        ${row("Serveur", esc(mode === "demo" ? "OneStream fictif (aucun appel réseau)" : c.baseUrl || "—"))}
        ${row("Application", esc(mode === "demo" ? "Demo" : c.appName || "—") + (id && id.app ? ` <span class="muted">(OneStream confirme : ${esc(id.app)})</span>` : ""))}
        ${row("Type de clé", esc({ pat: "Personal Access Token", bearer: "Jeton OAuth", cookie: "Cookie de session" }[c.authType]) + (mode !== "demo" ? (secret ? " · saisie" : " · <span class=\"issue-error\">absente</span>") : ""))}
        ${tokenExpiry() ? row("Expiration du jeton", `<span class="${tokenExpiry().min < 15 ? "issue-warning" : ""}">${esc(tokenExpiry().text)}</span> (${esc(fmtDate(tokenExpiry().date))})`) : ""}
        ${row("Passage par", esc(c.transport === "relay" ? "relais local" : "appel direct"))}
        ${row("API", `<code>${esc(c.apiPath)}</code> version ${esc(c.apiVersion)}${id && id.server ? " · serveur " + esc(id.server) : ""}`)}
        ${row("Séquences", `<code>${esc(c.sequenceName)}</code> (métadonnées) · <code>${esc(c.conso.sequenceName)}</code> (consolidation)`)}
        ${row("Table de journal", `<code>${esc(c.logTable)}</code>${id && id.ruleVersion ? " · règle v" + esc(id.ruleVersion) : ""}`)}
      </div>
      <h3>Données chargées</h3>
      <div class="recap">
        ${row("Paramétrage lu", discovery ? `${esc(fmtDate(discovery.at))} : ${discovery.dims.length} dimensions, ${discovery.cubes.length} cubes, ${discovery.scenarios.length} scénarios` : "pas encore lu")}
        ${row("Source des dimensions", c.dimSource === "manual" ? "liste manuelle du profil" : "lecture automatique de OneStream")}
        ${dim ? row("Onglet en cours", `${esc(proc.label)} · <b>${esc(dim.label)}</b> <code>${esc(dim.dimName)}</code> (${esc(dim.dimType)}) · filtre <code>${esc(dim.filter)}</code>`) : ""}
        ${dim ? row("Liste des membres", snap ? esc(snap.info) : "non chargée") : ""}
      </div>
      <h3>Ce poste</h3>
      <div class="recap">
        ${row("Session Windows", esc(relayUser || "inconnue (page ouverte sans relais)"))}
        ${row("Relais local", relayAvailable ? "actif" + (relayInfo ? (relayInfo.allowFile ? ` · serveurs autorisés : <code>${esc((relayInfo.allow || []).join(", "))}</code>` : " · <span class=\"issue-warning\">tout serveur https accepté (fichier serveurs-autorises.txt absent)</span>") : "") : "non utilisé")}
        ${row("Nom inscrit au journal", esc(actor || "—"))}
        ${row("Version de l'outil", esc(document.querySelector(".bar .brand .muted").textContent.replace(/[·\s]/g, "")))}
      </div>`;
    const again = await modal("Où suis-je ?", html, { okLabel: identity ? "Revérifier maintenant" : "Se connecter", cancelLabel: "Fermer", wide: true });
    if (again) { showTab("connexion"); connect({ readMembers: false }); }
  }
  $("idBadge").onclick = whereAmI;

  /** Reverification silencieuse de l'identite : avant chaque execution et toutes les 10 minutes. Renvoie false si la cle est refusee. */
  let rechecking = false;
  async function recheckIdentity() {
    if (mode === "demo" || !identity || identity.error || !secret || rechecking) return true;
    const exp = tokenExpiry();
    if (exp && exp.min <= 0) { identity = { error: "Jeton OAuth expiré : générez-en un nouveau et recollez-le dans l'onglet Connexion." }; toast(identity.error); renderHeader(); return false; }
    rechecking = true;
    try {
      const c = cfg(), p = await C.ping(client(), c);
      if (!p.ok) throw new C.OneStreamError("La règle OneStream ne répond plus : vérifier avec l'administrateur.");
      const prev = identity;
      identity = Object.assign(p.identity, { checkedAt: new Date().toISOString() });
      if (prev.user && identity.user && prev.user !== identity.user) toast(`Attention : l'utilisateur OneStream est passé de ${prev.user} à ${identity.user}.`);
      return true;
    } catch (e) {
      const refused = /^Clé refusée/.test(e.message);
      identity = { error: refused ? "Clé expirée ou refusée : recollez-la dans l'onglet Connexion." : e.message };
      toast(identity.error);
      return false;
    } finally { rechecking = false; renderHeader(); }
  }
  setInterval(() => { if (!document.hidden && !Object.values(work).some((w) => w.busy)) recheckIdentity(); }, 10 * 60000);

  // ------------------------------------------------------------------ connexion
  const FIELDS = ["name", "baseUrl", "appName", "apiPath", "webServerUrl", "apiVersion", "sequenceName", "logTable", "chunkSize", "maxDescriptionLength", "authType", "transport"];
  const SQL_FIELDS = ["dims", "cubes", "cubeDims", "scenarios"];
  const AUTH_HELP = {
    pat: "Créé dans OneStream (menu de votre profil › Personal Access Tokens), ou fourni par l'administrateur.",
    bearer: "Jeton OAuth obtenu auprès du fournisseur d'identité (Entra ID…). Il expire en général au bout d'une heure.",
    cookie: "Valeur d'en-tête Cookie d'une session OneStream. Non garanti : l'API REST attend normalement un jeton. À n'utiliser que sur avis de l'administrateur.",
  };
  let dimsDraft = [], dimSourceDraft = "auto";
  function renderDimsEditor() {
    const ro = mode === "demo";
    document.querySelectorAll('input[name="dimSource"]').forEach((r) => { r.checked = r.value === dimSourceDraft; r.disabled = ro; });
    if (dimSourceDraft === "auto") {
      const list = C.dimsFromDiscovery(discovery);
      $("dimsEditor").innerHTML = discovery ? `<p class="small muted">Lues dans OneStream le ${esc(fmtDate(discovery.at))}. Elles sont relues à chaque connexion : une dimension ajoutée ou renommée dans OneStream apparaît ici sans rien saisir.</p>
        <div class="tablebox" style="max-height:320px"><table><thead><tr><th>Type</th><th>Nom OneStream</th><th>Libellé affiché</th><th>Cubes</th><th>Membres</th></tr></thead><tbody>
        ${list.map((d) => `<tr><td>${esc(d.dimType)}</td><td class="mono">${esc(d.dimName)}</td><td>${esc(d.label)}</td><td class="small">${esc(d.cubes.join(", ") || "—")}</td><td>${esc(d.memberCount ?? "—")}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="small muted">Pas encore lues : cliquez sur « Se connecter et tout récupérer ».</p>`;
      return;
    }
    const types = Object.keys(C.DIM_TYPES);
    $("dimsEditor").innerHTML = `<p class="small muted">Secours si la lecture automatique n'est pas possible. Le nom doit être exactement celui de la dimension dans OneStream.</p>
      <div class="tablebox" style="max-height:none"><table>
      <thead><tr><th>Libellé affiché</th><th style="width:130px">Type</th><th>Nom dans OneStream</th><th>Filtre des membres</th><th></th></tr></thead>
      <tbody>${dimsDraft.map((d, i) => `<tr>
        <td><input data-di="${i}" data-dk="label" value="${esc(d.label)}" ${ro ? "disabled" : ""}></td>
        <td><select data-di="${i}" data-dk="dimType" ${ro ? "disabled" : ""}>${types.map((t) => `<option ${t === d.dimType ? "selected" : ""}>${t}</option>`).join("")}</select></td>
        <td><input data-di="${i}" data-dk="dimName" value="${esc(d.dimName)}" ${ro ? "disabled" : ""}></td>
        <td><input data-di="${i}" data-dk="filter" value="${esc(d.filter)}" ${ro ? "disabled" : ""}></td>
        <td>${ro ? "" : `<button data-ddel="${i}" title="Retirer">✕</button>`}</td></tr>`).join("")}</tbody></table></div>
      ${ro ? "" : '<button id="dimAdd">+ Ajouter une dimension</button>'}`;
    if (!ro) $("dimAdd").onclick = () => { dimsDraft.push({ label: "", dimType: "UD1", dimName: "", filter: C.defaultFilter("UD1") }); renderDimsEditor(); };
  }
  document.querySelectorAll('input[name="dimSource"]').forEach((r) => (r.onchange = () => { dimSourceDraft = r.value; renderDimsEditor(); }));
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
    const c = baseCfg();
    FIELDS.forEach((f) => { const el = $("f_" + f); if (el) el.value = mode === "demo" && f === "name" ? "" : c[f] ?? ""; });
    SQL_FIELDS.forEach((f) => ($("f_sql_" + f).value = c.discoverySql[f] || ""));
    $("f_isProd").value = String(!!c.isProd);
    dimsDraft = c.dims.map((d) => Object.assign({}, d));
    dimSourceDraft = c.dimSource;
    renderDimsEditor();
    $("secret").value = secret;
    $("rememberSecret").checked = !!sessionStorage.getItem("osoutil.secret");
    $("authHelp").textContent = AUTH_HELP[$("f_authType").value];
  }
  function readConfigForm() {
    const prev = baseCfg();
    const c = C.normalizeConfig({});
    FIELDS.forEach((f) => { const v = $("f_" + f).value.trim(); if (v !== "") c[f] = ["chunkSize", "maxDescriptionLength"].includes(f) ? Number(v) : v; });
    SQL_FIELDS.forEach((f) => { const v = $("f_sql_" + f).value.trim(); if (v) c.discoverySql[f] = v; });
    c.baseUrl = c.baseUrl.replace(/\/+$/, "").replace(/\/OneStreamWeb$/i, "");
    c.isProd = $("f_isProd").value === "true";
    c.dimSource = dimSourceDraft;
    c.dims = dimsDraft.map((d) => ({ label: (d.label || "").trim(), dimType: d.dimType, dimName: (d.dimName || "").trim(), filter: (d.filter || "").trim(), key: d.key }));
    c.conso = prev.conso; // reglages de consolidation conserves
    return C.normalizeConfig(c);
  }
  /** Changer de profil ou de mode = se deconnecter : la cle et l'identite ne suivent jamais. */
  function logout(reason) {
    const had = !!(secret || identity);
    secret = ""; sessionStorage.removeItem("osoutil.secret"); identity = null;
    loadDiscovery();
    if (had && reason) toast(reason);
  }
  $("f_authType").onchange = () => ($("authHelp").textContent = AUTH_HELP[$("f_authType").value]);
  $("cfgMode").onchange = () => { mode = $("cfgMode").value; LS.set(K.mode, mode); logout("Changement de mode : clé effacée, reconnectez-vous."); fillConfigForm(); renderHeader(); };
  $("profileSelect").onchange = () => { currentProfile = $("profileSelect").value; LS.set(K.current, currentProfile); logout("Changement de profil : clé et identité effacées, reconnectez-vous."); fillConfigForm(); renderHeader(); };
  $("profileNew").onclick = () => { currentProfile = null; mode = "real"; LS.set(K.mode, mode); logout(); fillConfigForm(); $("f_name").value = ""; $("f_name").focus(); renderHeader(); };
  $("profileDelete").onclick = async () => {
    if (!currentProfile) return;
    if (!(await modal("Supprimer le profil", `<p>Supprimer le profil <b>${esc(currentProfile)}</b> ? (La clé n'est jamais enregistrée.)</p>`))) return;
    profiles = profiles.filter((p) => p.name !== currentProfile); LS.set(K.profiles, profiles);
    currentProfile = profiles[0]?.name || null; LS.set(K.current, currentProfile); logout(); fillConfigForm(); renderHeader();
  };
  $("toggleSecret").onclick = () => { const s = $("secret"); s.type = s.type === "password" ? "text" : "password"; $("toggleSecret").textContent = s.type === "password" ? "Afficher" : "Masquer"; };
  $("secret").oninput = () => { secret = $("secret").value.trim(); identity = null; renderHeader(); if ($("rememberSecret").checked) sessionStorage.setItem("osoutil.secret", secret); };
  $("rememberSecret").onchange = () => { if ($("rememberSecret").checked) sessionStorage.setItem("osoutil.secret", secret); else sessionStorage.removeItem("osoutil.secret"); };

  function saveProfile(silent) {
    if (mode === "demo") { if (!silent) toast("Mode démonstration : rien à enregistrer."); return true; }
    const c = readConfigForm();
    if (!c.name) { toast("Donnez un nom au profil."); return false; }
    const ignored = c.dimSource === "manual" ? dimsDraft.filter((d) => !(d.dimName || "").trim()).length : 0;
    const renamed = currentProfile && currentProfile !== c.name;
    profiles = profiles.filter((p) => p.name !== c.name && p.name !== currentProfile).concat([c]);
    currentProfile = c.name; LS.set(K.profiles, profiles); LS.set(K.current, currentProfile);
    if (renamed) loadDiscovery();
    fillConfigForm(); renderHeader();
    if (!silent) toast(ignored ? `Profil enregistré. ${ignored} dimension(s) sans nom ont été ignorées.` : "Profil enregistré (sans la clé).");
    return true;
  }
  $("saveCfg").onclick = () => saveProfile(false);
  $("exportCfg").onclick = () => download(`config-${(baseCfg().name || "onestream").replace(/[^\w-]+/g, "_")}.json`, JSON.stringify(baseCfg(), null, 2), "application/json");
  /** Tous les profils dans un seul fichier, sans cle, ni jeton, ni cookie : pour transmettre la configuration a un collegue. */
  $("exportAllCfg").onclick = () => {
    if (!profiles.length) { toast("Aucun profil enregistré à exporter."); return; }
    const clean = profiles.map((p) => { const q = JSON.parse(JSON.stringify(p)); delete q.secret; delete q.conso?.lastRuns; return q; });
    download(`profils-onestream-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ format: "osoutil-profils", version: 1, profiles: clean }, null, 2), "application/json");
    toast(`${clean.length} profil(s) exporté(s), sans aucune clé.`);
  };
  $("importCfg").onchange = async (e) => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      const list = (data && data.format === "osoutil-profils" ? data.profiles : [data]).map((x) => { const c = C.normalizeConfig(x); delete c.secret; return c; }).filter((c) => c.name);
      if (!list.length) throw new Error("vide");
      const existing = list.filter((c) => profiles.some((p) => p.name === c.name)).map((c) => c.name);
      if (list.length > 1 || existing.length) {
        const ok = await modal("Importer des profils", `<p>${list.length} profil(s) à importer : <b>${esc(list.map((c) => c.name).join(", "))}</b>.</p>
          ${existing.length ? `<p class="issue-warning">Ces profils existent déjà et seront remplacés : ${esc(existing.join(", "))}.</p>` : ""}<p class="small muted">Aucune clé n'est importée : chacun devra saisir la sienne.</p>`, { okLabel: "Importer" });
        if (!ok) { e.target.value = ""; return; }
      }
      profiles = profiles.filter((p) => !list.some((c) => c.name === p.name)).concat(list); currentProfile = list[0].name; mode = "real";
      LS.set(K.profiles, profiles); LS.set(K.current, currentProfile); LS.set(K.mode, mode);
      logout(); fillConfigForm(); renderHeader(); toast(list.length > 1 ? `${list.length} profils importés.` : `Profil « ${list[0].name} » importé.`);
    } catch (err) { toast("Fichier de configuration illisible."); }
    e.target.value = "";
  };
  $("resetDemo").onclick = () => {
    demo = C.createDemoBackend(); saveDemo();
    Object.keys(localStorage).filter((k) => k.startsWith("osoutil.snap.demo|")).forEach((k) => LS.del(k));
    Object.keys(snaps).filter((k) => k.startsWith("demo|")).forEach((k) => delete snaps[k]);
    toast("Démonstration remise à zéro.");
  };

  /** Connexion : verifie la cle, l'identite, lit tout le parametrage et (option) tous les membres. */
  async function connect({ readMembers = true } = {}) {
    if (mode === "real" && !saveProfile(true)) return false;
    const ul = $("testResult");
    const line = (state, text) => { const li = document.createElement("li"); li.innerHTML = `${state === "ok" ? "✅" : state === "ko" ? "❌" : state === "warn" ? "⚠️" : '<span class="spinner"></span>'} ${text}`; ul.appendChild(li); return li; };
    ul.innerHTML = "";
    $("connectBtn").disabled = true;
    try {
      const c = cfg();
      let cl;
      try { cl = client(); line("ok", `Configuration complète : <b>${esc(envLabel())}</b>.`); }
      catch (e) { line("ko", esc(e.message)); return false; }
      let li = line("wait", "Vérification de la clé et de la table de journal…");
      try {
        await cl.sqlQuery(`SELECT TOP 1 LogId FROM ${c.logTable}`);
        li.innerHTML = "✅ OneStream joignable, clé acceptée, table de journal présente.";
      } catch (e) { identity = { error: e.message }; renderHeader(); li.innerHTML = "❌ " + esc(e.message); return false; }
      li = line("wait", "Qui suis-je ? Interrogation de la règle OneStream…");
      try {
        const p = await C.ping(cl, c);
        if (!p.ok) throw new C.OneStreamError("La séquence s'exécute mais la règle n'a rien écrit : vérifier la règle OS_MetadataSync avec l'administrateur.");
        identity = Object.assign(p.identity, { checkedAt: new Date().toISOString() });
        if (!actor && identity.fullName) setActor(identity.fullName.replace(/\s*\(.*\)\s*$/, ""));
        li.innerHTML = `✅ Connecté en tant que <b>${esc(identity.user || "?")}</b>${identity.fullName ? ` (${esc(identity.fullName)})` : ""}${identity.app ? ` sur l'application <b>${esc(identity.app)}</b>` : ""}.`;
        C.identityWarnings(identity, warnCtx()).forEach(([l, m]) => line(l === "error" ? "ko" : "warn", esc(m)));
      } catch (e) {
        identity = { error: e.message }; renderHeader();
        li.innerHTML = "❌ " + esc(e.message) + " <br><small>Vérifier que la séquence « " + esc(c.sequenceName) + " » existe et que vous y avez accès.</small>"; return false;
      }
      renderHeader();
      li = line("wait", "Lecture du paramétrage : dimensions, cubes, scénarios…");
      try {
        discovery = await C.discover(cl, c, (m) => (li.innerHTML = '<span class="spinner"></span> ' + esc(m)));
        LS.set(K.discovery(modeKey()), discovery);
        const usable = C.dimsFromDiscovery(discovery);
        li.innerHTML = `✅ Paramétrage lu : ${discovery.dims.length} dimensions (dont ${usable.length} modifiables par l'outil), ${discovery.cubes.length} cubes, ${discovery.scenarios.length} scénarios.`;
        discovery.warnings.forEach((w) => line("warn", esc(w)));
      } catch (e) {
        li.innerHTML = "❌ " + esc(e.message) + (c.dimSource === "auto" ? " En attendant, vous pouvez choisir « Manuelle » dans « Dimensions proposées »." : "");
      }
      if (readMembers) {
        const fresh = cfg(), dims = fresh.dims; // dimensions issues de la lecture qui vient d'avoir lieu
        for (const [i, d] of dims.entries()) {
          li = line("wait", `Lecture des membres ${i + 1} / ${dims.length} : ${esc(d.label)} (${esc(d.dimName)})…`);
          try {
            const rows = await C.extract(cl, fresh, d.key);
            if (rows.length) storeSnapshot(d.key, rows, "lus à la connexion");
            li.innerHTML = rows.length ? `✅ ${esc(d.label)} : ${rows.length} membres.` : `❌ ${esc(d.label)} : aucun membre. Vérifier le filtre « ${esc(d.filter)} ».`;
          } catch (e) { li.innerHTML = `❌ ${esc(d.label)} : ${esc(e.message)}`; }
        }
      }
      line("ok", "<b>Prêt.</b> Les formulaires proposent maintenant vos dimensions et leurs membres.");
      return true;
    } finally {
      $("connectBtn").disabled = false;
      renderHeader();
      if (currentTab() === "connexion") renderDimsEditor();
    }
  }
  $("connectBtn").onclick = () => connect({ readMembers: $("readAllMembers").checked });

  // ------------------------------------------------------------------ listes de membres (partagees entre formulaires)
  const snapKey = (dimKey) => modeKey() + "|" + dimKey;
  function getSnapshot(dimKey) {
    const k = snapKey(dimKey);
    if (!snaps[k]) {
      const saved = LS.get(K.snap(k), null) || idb.cache.get(k) || null;
      if (saved && Array.isArray(saved.rows)) snaps[k] = { rows: saved.rows, map: C.snapshotFromRows(saved.rows), info: saved.info, at: saved.at };
    }
    return snaps[k] || null;
  }
  function storeSnapshot(dimKey, rows, how) {
    const k = snapKey(dimKey), at = new Date().toISOString();
    const info = `${rows.length} membres ${how} le ${fmtDate(at)}`;
    snaps[k] = { rows, map: C.snapshotFromRows(rows), info, at };
    if (LS.set(K.snap(k), { rows, info, at })) idb.del(k);
    else { LS.del(K.snap(k)); idb.put(k, { rows, info, at }); } // trop grosse pour localStorage : IndexedDB (plusieurs centaines de Mo)
  }
  function dropSnapshot(dimKey) { const k = snapKey(dimKey); delete snaps[k]; LS.del(K.snap(k)); idb.del(k); }
  /** Stockage des grandes listes (au-dela des ~5 Mo de localStorage). Chargement en memoire au demarrage, ecriture asynchrone. */
  const idb = (function () {
    const cache = new Map();
    let db = null;
    const open = () => db ? Promise.resolve(db) : new Promise((resolve) => {
      try {
        const r = indexedDB.open("osoutil", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("snaps");
        r.onsuccess = () => { db = r.result; resolve(db); };
        r.onerror = r.onblocked = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    const run = (mode, f) => open().then((d) => d && new Promise((res) => { try { const t = d.transaction("snaps", mode); f(t.objectStore("snaps")); t.oncomplete = () => res(true); t.onerror = t.onabort = () => res(false); } catch (e) { res(false); } }));
    return {
      cache,
      put(k, v) { cache.set(k, v); return run("readwrite", (s) => s.put(v, k)); },
      del(k) { if (!cache.has(k) && !db) return; cache.delete(k); return run("readwrite", (s) => s.delete(k)); },
      load() { return open().then((d) => d && new Promise((res) => { try { const rq = d.transaction("snaps").objectStore("snaps").openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { cache.set(c.key, c.value); c.continue(); } else res(); }; rq.onerror = () => res(); } catch (e) { res(); } })); },
    };
  })();
  function memberItems(snap, used, extra) {
    const list = C.buildTree(snap.rows).filter((m) => !m.alt).map((m) => {
      const isUsed = !!(used && used.has(C.fold(m.name)));
      return { value: m.name, label: m.description, parent: m.parent, depth: m.depth, path: m.path, disabled: isUsed, note: isUsed ? "déjà dans le tableau" : "" };
    });
    return (extra || []).concat(list);
  }
  function setActor(v) { actor = v.trim(); LS.set(K.actor, actor); }

  // ------------------------------------------------------------------ processus
  const PROC_TEXT = {
    rename: "Changer la description de membres existants, dans la dimension de votre choix. Une fois la liste lue, les membres se choisissent dans une liste : aucun code à taper.",
    add_entity: "Créer de nouvelles entités sous un parent existant. Pour un périmètre détenu à 100 %, l'outil signale tout pourcentage différent de 100.",
    add_account: "Créer de nouveaux comptes sous un parent existant.",
    add_member: "Créer de nouveaux membres dans une dimension Flow ou UD1 à UD8, sous un parent existant.",
  };
  const CREATE_NOTE = "Le dry run des créations est opérationnel. L'application réelle doit d'abord être activée par l'administrateur OneStream, après validation en test.";
  const REASONS = ["Clôture mensuelle", "Demande de la DAF", "Correction d'un libellé", "Nouvelle entité ou acquisition", "Évolution du plan de comptes", "Alignement TEST / PRODUCTION"];
  const FILTERS = { "": "Toutes les lignes", todo: "À traiter", err: "En erreur", warn: "Avec avertissement", same: "Inchangées" };

  function currentDim(id) {
    const dims = C.dimsFor(id, cfg());
    const saved = LS.get(K.dimChoice(id), null);
    return dims.find((d) => d.key === saved) || dims[0] || null;
  }
  function W(id, dimKey) {
    const k = id + "|" + dimKey;
    if (!work[k]) work[k] = { rows: LS.get(K.draft(id, dimKey), []), lastDry: null, lastRun: null, reason: "", busy: false, plan: null, filter: "", q: "", preset: "", ticket: "", undo: [], redo: [], sort: null };
    if (!work[k]._last) work[k]._last = JSON.stringify(work[k].rows);
    return work[k];
  }
  const draftAt = (id, dimKey) => LS.get(`osoutil.draftAt.${id}.${dimKey}`, null);
  const draftHint = (id, dimKey) => { const t = draftAt(id, dimKey), n = W(id, dimKey).rows.length; return n && t ? `Brouillon enregistré à ${new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} (${n} ligne${n > 1 ? "s" : ""})` : n ? "" : "Brouillon vide"; };
  /** Historique d'annulation : une entree par modification, les frappes successives dans une cellule sont regroupees. */
  function recordUndo(st, typing) {
    const json = JSON.stringify(st.rows);
    if (json === st._last) return;
    const now = Date.now();
    if (!(typing && st._typingUntil > now)) { st.undo.push(st._last); if (st.undo.length > 60) st.undo.shift(); }
    st._typingUntil = typing ? now + 1500 : 0;
    st._last = json; st.redo = [];
  }
  function undoRows(id, dim, dir) {
    const st = W(id, dim.key), from = dir === "undo" ? st.undo : st.redo, to = dir === "undo" ? st.redo : st.undo;
    if (!from.length) { toast(dir === "undo" ? "Rien à annuler." : "Rien à rétablir."); return; }
    to.push(st._last); st._last = from.pop(); st.rows = JSON.parse(st._last); st._typingUntil = 0;
    saveDraft(id, dim.key, false, true); renderProcess(id);
    toast(dir === "undo" ? `Dernière saisie annulée (${st.undo.length} annulation(s) encore possible(s)).` : "Saisie rétablie.");
  }
  const saveDraft = (id, dimKey, typing, skipUndo) => {
    if (!skipUndo) recordUndo(W(id, dimKey), typing);
    const ok = LS.set(K.draft(id, dimKey), W(id, dimKey).rows);
    if (ok) LS.set(`osoutil.draftAt.${id}.${dimKey}`, new Date().toISOString());
    const el = $(`${id}_saved`); if (el) el.textContent = ok ? draftHint(id, dimKey) : "⚠ Brouillon non enregistré (stockage du navigateur plein)";
  };
  const emptyRow = (def) => Object.fromEntries(def.columns.map((c) => [c.key, c.default || ""]));
  const dimTitle = (d) => `<b>${esc(d.label)}</b> <code>${esc(d.dimName)}</code> (${esc(d.dimType)})`;

  /** Chemin complet d'un membre : Root › Groupe › Sous-groupe (sans le membre lui-meme). */
  function pathOf(snap, name) {
    const out = [], seen = new Set();
    let m = snap.map.get(C.fold(name));
    while (m && m.parent && !seen.has(C.fold(m.parent))) { seen.add(C.fold(m.parent)); out.unshift(m.parent); m = snap.map.get(C.fold(m.parent)); }
    return out;
  }
  function cellHtml(def, col, rows, i, it, snap, c) {
    const v = rows[i][col.key] ?? "";
    if ((col.kind === "member" || col.kind === "parent") && snap) {
      const m = v ? snap.map.get(C.fold(v)) : null;
      const createdAbove = col.kind === "parent" && v && rows.slice(0, i).some((r) => C.fold(r.name) === C.fold(v));
      const bad = v && !m && !createdAbove;
      const path = m ? pathOf(snap, v) : [];
      return `<button class="pick ${v ? "" : "empty"} ${bad ? "bad" : ""}" data-pick="${col.kind}" data-i="${i}" data-k="${col.key}" type="button" aria-label="${esc(col.label)}, ligne ${i + 2} : ${esc(v || "à choisir")}" ${path.length ? `title="${esc(path.join(" › ") + " › " + v)}"` : ""}>
        <span class="v">${v ? esc(v) : "— choisir —"}</span>${m ? `<span class="d">${esc(m.description)}</span>${path.length ? `<span class="d path">${esc(path.slice(-3).join(" › "))}</span>` : ""}` : createdAbove ? '<span class="d">créé plus haut</span>' : bad ? '<span class="d">inconnu dans la liste</span>' : ""}</button>`;
    }
    if (col.kind === "select") {
      const opts = col.options(c);
      const known = opts.includes(v);
      return `<select data-i="${i}" data-k="${col.key}" aria-label="${esc(col.label)}, ligne ${i + 2}" class="${v && !known ? "bad" : ""}">
        ${v ? "" : '<option value="" selected>— choisir —</option>'}
        ${!known && v ? `<option selected value="${esc(v)}">⚠ ${esc(v)}</option>` : ""}
        ${opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    }
    return `<input data-i="${i}" data-k="${col.key}" value="${esc(v)}" placeholder="${esc(col.placeholder || "")}" aria-label="${esc(col.label)}, ligne ${i + 2}"
      class="${def.id === "rename" && col.key === "new_description" && it.status === "would_update" ? "new" : ""}">`;
  }
  function rowMatches(it, f) {
    if (f === "todo") return C.ACTIONABLE.includes(it.status);
    if (f === "err") return it.status === "error" || it.issues.some((x) => x[0] === "error");
    if (f === "warn") return it.issues.some((x) => x[0] === "warning");
    if (f === "same") return it.status === "unchanged";
    return true;
  }

  function renderProcess(id) {
    const def = C.PROCESSES[id], c = cfg(), panel = document.querySelector(`section[data-panel="${id}"]`);
    const dims = C.dimsFor(id, c), dim = currentDim(id);
    if (!dim) {
      const auto = c.dimSource !== "manual";
      panel.innerHTML = `${crumbs(esc(def.label))}<h1>${esc(def.label)}</h1><p class="lead">${esc(PROC_TEXT[id])}</p>
        <div class="callout warn">${auto && !discovery ? "Les dimensions sont lues dans OneStream à la connexion. Connectez-vous d'abord."
          : `Aucune dimension de type ${esc(def.dimTypes.length > 4 ? "Flow ou UD1 à UD8" : def.dimTypes.join(" / "))} ${auto ? "n'a été trouvée dans OneStream" : "n'est configurée pour ce profil"}.`}</div>
        <button class="primary" id="${id}_goConnect">${auto && !discovery ? "Se connecter" : "Voir la connexion"}</button>`;
      $(`${id}_goConnect`).onclick = () => { showTab("connexion"); if (auto && !discovery) connect(); };
      return;
    }
    const st = W(id, dim.key), snap = getSnapshot(dim.key);
    cardSnap = snap;
    const plan = C.buildPlan(id, st.rows, snap ? snap.map : null, c, dim.key);
    st.plan = plan;
    const actionable = plan.items.filter((i) => C.ACTIONABLE.includes(i.status)).length;
    const dryOk = st.lastDry && st.lastDry.planHash === plan.hash && st.lastDry.failed === 0 && st.lastDry.modeKey === modeKey();
    const isRename = id === "rename";
    const noApply = identity && identity.canApply === false;

    panel.innerHTML = `
      ${crumbs(`${esc(dim.label)} (${esc(dim.dimType)})`, esc(def.label))}
      <h1>${esc(def.label)}</h1>
      <p class="lead">${esc(PROC_TEXT[id])}</p>
      ${def.op === "AddMember" ? `<div class="callout warn small">${esc(CREATE_NOTE)}</div>` : ""}
      <div class="dimbar">
        <label class="row" style="flex-direction:row;align-items:center;gap:8px">Dimension
          <select id="${id}_dim">${dims.map((d) => `<option value="${esc(d.key)}" ${d.key === dim.key ? "selected" : ""}>${esc(d.dimType)} · ${esc(d.label)}${d.label !== d.dimName ? ` (${esc(d.dimName)})` : ""}</option>`).join("")}</select></label>
        <span class="small muted">OneStream : <code>${esc(dim.dimName)}</code> · filtre <code>${esc(dim.filter)}</code>${dim.cubes.length ? ` · cubes : ${esc(dim.cubes.join(", "))}` : ""}</span>
      </div>

      <div class="step"><span class="num">1</span><h2>Liste actuelle des membres</h2></div>
      <div class="card"><div class="row">
        <button id="${id}_extract" class="${snap ? "" : "primary"}">${snap ? "Relire" : "Lire"} ${esc(dim.dimName)} sur ${esc(mode === "demo" ? "la démo" : c.name)}</button>
        <label class="btn">ou importer un CSV <input type="file" id="${id}_snapFile" accept=".csv,.txt" hidden></label>
        <span class="small ${snap ? "" : "muted"}" id="${id}_snapInfo">${snap ? "✅ " + esc(snap.info) : "Pas encore chargée. Une fois chargée, les membres et parents se choisissent dans une liste."}</span>
        ${snap ? `<button id="${id}_tree">Voir l'arborescence</button><button id="${id}_snapDl">Télécharger la liste</button>` : ""}
      </div></div>

      <div class="step"><span class="num">2</span><h2>Vos lignes</h2></div>
      <div class="card">
        <div class="row">
          ${isRename ? `<button id="${id}_bulk" class="${snap ? "primary" : ""}" ${snap ? "" : "disabled title=\"Chargez d'abord la liste\""}>+ Ajouter des membres depuis la liste</button>` : ""}
          <button id="${id}_add">+ Ajouter une ligne</button>
          <label class="btn">Importer un CSV <input type="file" id="${id}_file" accept=".csv,.txt" hidden></label>
          <button id="${id}_template">Modèle Excel (CSV)</button>
          <button id="${id}_clear">Tout effacer</button>
          <button id="${id}_undo" title="Ctrl+Z" ${st.undo.length ? "" : "disabled"}>↶ Annuler</button><button id="${id}_redo" title="Ctrl+Y" ${st.redo.length ? "" : "disabled"}>↷ Rétablir</button>
        </div>
        <details style="margin-top:10px"><summary class="small">Coller depuis Excel</summary>
          <p class="small muted">Colonnes dans cet ordre : ${def.columns.map((x) => esc(x.label)).join(" · ")}. Une ligne d'en-tête est ignorée.</p>
          <textarea id="${id}_paste" aria-label="Lignes collées depuis Excel"></textarea>
          <div class="row" style="margin-top:6px"><button id="${id}_pasteAdd">Ajouter ces lignes</button>
            <label class="check small"><input type="checkbox" id="${id}_pasteReplace"> remplacer les lignes existantes</label></div>
        </details>
        ${isRename ? `<details style="margin-top:6px"><summary class="small">Outils de masse sur les nouvelles descriptions</summary>
          <div class="row" style="margin-top:8px">
            <input id="${id}_find" aria-label="Texte à rechercher" placeholder="Rechercher" style="width:180px"><input id="${id}_repl" aria-label="Texte de remplacement" placeholder="Remplacer par" style="width:180px">
            <button id="${id}_doRepl">Remplacer partout</button>
            <button id="${id}_doTrim">Supprimer les espaces en trop</button>
            <button id="${id}_doFill">Reprendre la description actuelle si vide</button>
          </div></details>` : ""}
        <div class="kpis">${kpis(plan)}</div>
        ${plan.general.map(([lvl, m]) => `<div class="callout ${lvl === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}
        ${plan.items.length ? `<div class="row filterbar">
          <label class="row" style="flex-direction:row;align-items:center;gap:6px">Afficher <select id="${id}_filter">${Object.entries(FILTERS).map(([k, l]) => `<option value="${k}" ${st.filter === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
          <input id="${id}_q" type="search" aria-label="Rechercher dans le tableau" placeholder="Rechercher dans le tableau" value="${esc(st.q)}" style="width:240px">
          <span class="small muted" id="${id}_count"></span></div>` : ""}
        <div class="tablebox"><table>
          <thead><tr><th style="width:46px">Ligne</th>${def.columns.map((col, i) =>
            (isRename && i === 1 ? "<th>Description actuelle</th>" : "") + `<th class="sortable" data-sort="${esc(col.key)}" title="Cliquer pour trier" style="${col.width ? "width:" + col.width : ""}">${esc(col.label)}${col.required ? " *" : ""}${st.sort && st.sort.key === col.key ? (st.sort.dir === "asc" ? " ▲" : " ▼") : ""}</th>`).join("")}
            <th style="width:100px">Contrôle</th><th style="width:22%">Remarques</th><th></th></tr></thead>
          <tbody id="${id}_rows">${plan.items.map((it, i) => `<tr data-row="${i}">
            <td class="mono">${esc(it.line)}</td>
            ${def.columns.map((col, j) => (isRename && j === 1 ? `<td class="small">${it.before == null ? '<span class="muted">—</span>' : `<span class="${it.status === "would_update" ? "old" : ""}">${esc(it.before)}</span>`}</td>` : "") +
              `<td>${cellHtml(def, col, st.rows, i, it, snap, c)}</td>`).join("")}
            <td>${pill(it.status)}</td>
            <td class="small">${it.issues.map(([l, m]) => `<div class="issue-${l}">${esc(m)}</div>`).join("")}</td>
            <td><button data-del="${i}" title="Supprimer la ligne" aria-label="Supprimer la ligne ${i + 2}">✕</button></td></tr>`).join("") ||
            `<tr><td colspan="${def.columns.length + 5}" class="muted">Aucune ligne pour l'instant. ${isRename && snap ? "Cliquez sur « Ajouter des membres depuis la liste »." : snap ? "Cliquez sur « Ajouter une ligne »." : "Commencez par lire la liste actuelle."}</td></tr>`}</tbody>
        </table></div>
        <div class="row"><button id="${id}_exportRows">Télécharger mes lignes (CSV)</button><button id="${id}_exportPlan">Télécharger le contrôle avant/après (CSV)</button>
          <span class="saved-hint" id="${id}_saved" aria-live="polite">${esc(draftHint(id, dim.key))}</span></div>
      </div>

      <div class="step"><span class="num">3</span><h2>Dry run : OneStream vérifie sans rien modifier</h2></div>
      <div class="card">
        <div class="row">
          <label>Votre nom (journal) <input id="${id}_actor" value="${esc(actor)}" placeholder="Prénom Nom"></label>
          <label>Motif fréquent <select id="${id}_preset"><option value="">— choisir —</option>${REASONS.map((r) => `<option ${st.preset === r ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label>
          <label>N° de ticket <input id="${id}_ticket" value="${esc(st.ticket)}" placeholder="ex. INC123456" style="width:130px"></label>
          <label style="flex:1">Motif / référence (obligatoire, inscrit au journal)
            <input id="${id}_reason" value="${esc(st.reason)}" placeholder="ex. Demande DAF du 12/01, ticket 123"></label>
          <button id="${id}_dry" class="primary" ${plan.errors || !actionable || st.busy ? "disabled" : ""}>Lancer le dry run…</button>
        </div>
        ${st.busy ? `<div class="row"><progress id="${id}_bar" max="100" value="${st.pct || 0}" style="flex:1" aria-label="Avancement"></progress><button id="${id}_stop" class="danger" ${st.stopRequested ? "disabled" : ""}>${st.stopRequested ? "Arrêt demandé…" : "Arrêter après le paquet en cours"}</button></div>` : ""}
        <p class="small muted" id="${id}_progress" role="status">${plan.errors ? "Corrigez d'abord les erreurs du contrôle." : !actionable ? "Rien à faire : aucune ligne à modifier ou à créer." : `${actionable} ligne(s) seront vérifiées dans OneStream. Un récapitulatif s'affiche avant l'envoi.`}</p>
        ${st.lastDry ? runBlock(st.lastDry, "dry") : ""}
      </div>

      <div class="step"><span class="num">4</span><h2>Appliquer dans OneStream</h2></div>
      <div class="card">
        <p class="small">${noApply ? "⛔ Votre compte OneStream n'est pas autorisé à appliquer (droits définis dans la règle OneStream). Vous pouvez préparer et faire des dry runs ; l'application doit être faite par une personne autorisée." :
          dryOk ? "✅ Le dry run est réussi pour exactement ces lignes. Vous pouvez appliquer." :
          st.lastDry && st.lastDry.planHash !== plan.hash ? "⚠️ Les lignes ont changé depuis le dry run : relancez-le." :
          st.lastDry && st.lastDry.failed ? "❌ Le dry run a signalé des problèmes : corrigez puis relancez-le." : "L'application est possible seulement après un dry run réussi."}</p>
        <button id="${id}_apply" class="${isProdReal() ? "danger" : "primary"}" ${dryOk && !st.busy && !noApply ? "" : "disabled"}>Appliquer ${actionable} modification(s)…</button>
        ${st.lastRun ? runBlock(st.lastRun, "apply") : ""}
      </div>`;
    bindProcess(id, dim, st, snap);
    applyFilter(id, st);
  }
  function applyFilter(id, st) {
    const body = $(`${id}_rows`); if (!body || !st.plan) return;
    const q = C.fold(st.q);
    let n = 0;
    st.plan.items.forEach((it, i) => {
      const tr = body.querySelector(`tr[data-row="${i}"]`); if (!tr) return;
      const r = st.rows[i] || {};
      const ok = rowMatches(it, st.filter) && (!q || C.fold(Object.values(r).join(" ") + " " + (it.before || "")).includes(q));
      tr.hidden = !ok; if (ok) n++;
    });
    const cnt = $(`${id}_count`); if (cnt) cnt.textContent = st.filter || q ? `${n} ligne(s) affichée(s) sur ${st.plan.items.length}` : "";
  }

  function kpis(plan) {
    const n = (s) => plan.summary[s] || 0;
    const w = plan.items.reduce((a, it) => a + it.issues.filter((x) => x[0] === "warning").length, 0);
    return [[plan.items.length, "lignes"], [n("would_update") + n("would_create"), "à traiter"], [n("unchanged"), "inchangées"],
      [n("error"), "en erreur"], [w, "avertissements"]].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("");
  }

  function runBlock(run, kind) {
    const rows = run.entries.filter((e) => e.status !== "unchanged" || kind === "apply");
    return `<h3 style="margin-top:14px">${kind === "dry" ? "Résultat du dry run" : "Résultat de l'application"} · ${esc(fmtDate(run.ts))}</h3>
      <div class="kpis">${Object.entries(run.counts).map(([s, n]) => `<div class="kpi"><b>${esc(n)}</b><span>${pill(s)}</span></div>`).join("")}</div>
      ${run.failed ? `<div class="callout err small">${esc(run.failed)} ligne(s) en anomalie : lire la colonne « Message ».</div>` : `<div class="callout ok small">Aucune anomalie.</div>`}
      ${run.verification ? `<div class="callout ${run.verification.issues.length ? "err" : "ok"} small">Vérification après application : ${run.verification.issues.length ? `${run.verification.issues.length} écart(s)` : "0 écart"} sur ${run.verification.checked} ligne(s) relue(s).</div>` : ""}
      <div class="tablebox" style="max-height:320px"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant (lu dans OneStream)</th><th>Après</th><th>Résultat</th><th>Message</th></tr></thead><tbody>
      ${rows.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td>
        <td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td></tr>`).join("")}</tbody></table></div>
      <div class="row"><button data-report="${esc(run.runId)}">Compte rendu</button><button data-dl="${esc(run.runId)}" data-fmt="csv">Journal CSV</button><button data-dl="${esc(run.runId)}" data-fmt="jsonl">Journal JSONL</button>
      ${kind === "apply" && run.process === "rename" && run.counts.updated ? `<button data-undo="${esc(run.runId)}">Préparer le retour arrière</button>` : ""}
      <span class="small muted">${run.savedTo ? "Enregistré dans " + esc(run.savedTo) : ""}</span></div>`;
  }

  function bindProcess(id, dim, st, snap) {
    const def = C.PROCESSES[id];
    const g = (s) => $(`${id}_${s}`);
    const rerender = () => renderProcess(id);
    const save = (typing) => saveDraft(id, dim.key, typing === true);
    const panel = document.querySelector(`section[data-panel="${id}"]`);

    g("dim").onchange = (e) => { LS.set(K.dimChoice(id), e.target.value); rerender(); };
    if (g("filter")) {
      g("filter").onchange = (e) => { st.filter = e.target.value; applyFilter(id, st); };
      g("q").oninput = (e) => { st.q = e.target.value; applyFilter(id, st); };
    }
    const tbody = g("rows");
    tbody.addEventListener("input", (e) => {
      const t = e.target; if (t.dataset.i === undefined || t.tagName !== "INPUT") return;
      st.rows[+t.dataset.i][t.dataset.k] = t.value; st.sort = null; save(true);
    });
    // QOL-04 : coller un bloc Excel a partir de la cellule selectionnee
    tbody.addEventListener("paste", (e) => {
      const t = e.target; if (t.tagName !== "INPUT" || t.dataset.i === undefined) return;
      const text = (e.clipboardData || window.clipboardData).getData("text");
      if (!/[\t\n]/.test(text.replace(/[\r\n]+$/, ""))) return; // une seule valeur : collage normal
      e.preventDefault();
      const grid = text.replace(/[\r\n]+$/, "").split(/\r?\n/).map((l) => l.split("\t"));
      const c0 = def.columns.findIndex((c) => c.key === t.dataset.k), r0 = +t.dataset.i;
      let cells = 0;
      grid.forEach((line, dy) => {
        while (st.rows.length <= r0 + dy) st.rows.push(emptyRow(def));
        line.forEach((v, dx) => { const col = def.columns[c0 + dx]; if (col) { st.rows[r0 + dy][col.key] = v.trim(); cells++; } });
      });
      save(); rerender(); toast(`${cells} cellule(s) collée(s) à partir de la ligne ${r0 + 2}.`);
    });
    // QOL-05 : tri par clic sur un en-tete (l'ordre des lignes change ; annulable)
    panel.querySelectorAll("th[data-sort]").forEach((th) => (th.onclick = () => {
      const key = th.dataset.sort, dir = st.sort && st.sort.key === key && st.sort.dir === "asc" ? "desc" : "asc";
      const val = (r) => C.fold(r[key] ?? "");
      st.rows.sort((a, b) => (!val(a) - !val(b)) || val(a).localeCompare(val(b), "fr", { numeric: true }) * (dir === "asc" ? 1 : -1));
      st.sort = { key, dir }; save(); rerender();
      toast(`Lignes triées par « ${th.textContent.replace(/[▲▼*]/g, "").trim()} » (${dir === "asc" ? "croissant" : "décroissant"}). Ctrl+Z pour revenir à l'ordre précédent.${def.op === "AddMember" ? " Attention : un parent créé dans le lot doit rester au-dessus de ses enfants." : ""}`);
    }));
    if (g("undo")) g("undo").onclick = () => undoRows(id, dim, "undo");
    if (g("redo")) g("redo").onclick = () => undoRows(id, dim, "redo");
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
      st.rows.push(emptyRow(def)); st.filter = ""; st.q = ""; save(); rerender();
      const last = g("rows").querySelector(`[data-i="${st.rows.length - 1}"]`); if (last) last.focus();
    };
    g("clear").onclick = async () => { if (st.rows.length && !(await modal("Tout effacer", "<p>Effacer toutes les lignes saisies ?</p>"))) return; st.rows = []; save(); rerender(); };
    g("template").onclick = () => download(`modele-${id}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), def.template));
    g("exportRows").onclick = () => download(`${id}-${dim.key}.csv`, C.CSV.stringify(def.columns.map((c) => c.key), st.rows.map((r) => def.columns.map((c) => r[c.key]))));
    g("exportPlan").onclick = () => download(`controle-${id}-${dim.key}.csv`, C.CSV.stringify(["ligne", "membre", "avant", "apres", "parent", "statut", "remarques"],
      st.plan.items.map((it) => [it.line, it.member, it.before ?? "", it.after, it.parent ?? "", it.status, it.issues.map((x) => x[1]).join(" ")])));
    g("reason").oninput = (e) => (st.reason = e.target.value);
    const composeReason = () => { st.reason = st.preset ? st.preset + (st.ticket ? ` (ticket ${st.ticket})` : "") : st.ticket ? `Ticket ${st.ticket}` : st.reason; g("reason").value = st.reason; };
    g("preset").onchange = (e) => { st.preset = e.target.value; composeReason(); };
    g("ticket").oninput = (e) => { st.ticket = e.target.value.trim(); if (st.preset || !st.reason || /^Ticket /.test(st.reason)) composeReason(); };
    g("actor").oninput = (e) => setActor(e.target.value);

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

    const importRows = async (file) => {
      const p = C.CSV.parse(await readFileText(file));
      const missing = def.columns.filter((c) => c.required && !p.header.includes(c.key)).map((c) => c.key);
      if (missing.length) { toast("Colonnes manquantes dans le fichier : " + missing.join(", ") + ". Partez du modèle."); return; }
      if (p.records.some((r) => r._extra)) toast("Attention : des lignes ont plus de colonnes que l'en-tête (point-virgule dans une valeur ?).");
      st.rows = p.records.map((r) => Object.fromEntries(def.columns.map((c) => [c.key, r[c.key] ?? ""])));
      save(); rerender(); toast(`${st.rows.length} ligne(s) importée(s).`);
    };
    g("file").onchange = (e) => importRows(e.target.files[0]);
    // glisser-deposer : un CSV sur la zone « Vos lignes » (ou sur la liste actuelle pour la liste des membres)
    const dropZone = (card, handler, label) => {
      if (!card) return;
      const isFile = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
      card.addEventListener("dragover", (e) => { if (isFile(e)) { e.preventDefault(); card.classList.add("dropping"); } });
      card.addEventListener("dragleave", (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove("dropping"); });
      card.addEventListener("drop", async (e) => {
        if (!isFile(e)) return;
        e.preventDefault(); card.classList.remove("dropping");
        const f = e.dataTransfer.files[0];
        if (!f || !/\.(csv|txt)$/i.test(f.name)) { toast("Déposez un fichier .csv ou .txt (export Excel en CSV)."); return; }
        try { await handler(f); } catch (err) { toast(`${label} : fichier illisible.`); }
      });
    };
    dropZone(g("add").closest(".card"), importRows, "Vos lignes");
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
    const importSnapshot = async (f) => {
      const p = C.CSV.parse(await readFileText(f));
      if (!p.header.includes("name")) { toast("Le fichier doit avoir une colonne « name » (et « description », « parent »)."); return; }
      storeSnapshot(dim.key, C.mergeParents(p.records.map((r) => ({ name: r.name.trim(), description: r.description ?? "", parent: r.parent ?? "", others: (r.autres_parents || "").split("|").map((x) => x.trim()).filter(Boolean) }))).filter((r) => r.name), `importés depuis ${f.name}`);
      rerender();
    };
    g("snapFile").onchange = (e) => importSnapshot(e.target.files[0]);
    dropZone(g("snapFile").closest(".card"), importSnapshot, "Liste actuelle");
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
    if (g("tree")) g("tree").onclick = () => treeModal(`Arborescence : ${dim.label} (${dim.dimName})`, snap.rows);
    if (g("snapDl")) g("snapDl").onclick = () => download(`liste-${dim.key}-${new Date().toISOString().slice(0, 10)}.csv`,
      C.CSV.stringify(["name", "description", "parent", "autres_parents"], snap.rows.map((m) => [m.name, m.description, m.parent, (m.others || []).join("|")])));
    if (g("stop")) g("stop").onclick = () => { st.stopRequested = true; g("stop").disabled = true; g("stop").textContent = "Arrêt demandé…"; };
    g("dry").onclick = () => execute(id, dim, "dry-run");
    g("apply").onclick = () => execute(id, dim, "apply");
    panel.querySelectorAll("[data-dl],[data-undo],[data-report]").forEach((b) => (b.onclick = () => {
      const rid = b.dataset.dl || b.dataset.undo || b.dataset.report;
      const run = runs.find((h) => h.runId === rid) || [st.lastDry, st.lastRun].find((r) => r && r.runId === rid);
      if (!run) return;
      if (b.dataset.undo) prepareUndo(run); else if (b.dataset.report) showReport(run); else downloadRun(run, b.dataset.fmt);
    }));
  }

  /** Ce qui part reellement vers OneStream : adresse, sequence, parametres (jamais la cle), paquets, taille. */
  function techDetail(id, dim, plan, runMode, c) {
    const items = plan.items.filter((i) => C.ACTIONABLE.includes(i.status));
    const size = c.chunkSize || 100, chunks = Math.ceil(items.length / size);
    const bytes = JSON.stringify(items.map((it) => ({ Line: it.line, Op: it.op, Member: it.member, Before: it.before, After: it.after, Parent: it.parent, Props: it.props }))).length;
    const row = (k, v) => `<div><span>${esc(k)}</span><b>${v}</b></div>`;
    const auth = { pat: "jeton d'accès personnel", bearer: "jeton OAuth", cookie: "cookie de session" }[c.authType];
    return `<div class="recap">
      ${row("Appel", mode === "demo" ? "OneStream fictif, aucun appel réseau" : `<code>${esc(c.baseUrl + c.apiPath)}</code> (API ${esc(c.apiVersion)}), via ${c.transport === "relay" ? "le relais local" : "un appel direct"}`)}
      ${row("Séquence", `<code>${esc(c.sequenceName)}</code>, mode <code>${runMode === "apply" ? "Apply" : "DryRun"}</code>`)}
      ${row("Paramètres", `ChangeType <code>${esc(plan.process)}</code> · DimType <code>${esc(plan.dimType)}</code> · DimName <code>${esc(plan.dimName)}</code>`)}
      ${row("Données", `${items.length} ligne(s), ${chunks} paquet(s) de ${size} au plus, environ ${(bytes / 1024).toFixed(1)} Ko avant encodage`)}
      ${row("Authentification", `${esc(auth)} (la clé n'est jamais affichée ni journalisée)`)}
      ${row("Lecture du résultat", `table <code>${esc(c.logTable)}</code>`)}
    </div>`;
  }

  /** Recapitulatif avant execution : cible, action, resultat prevu, exclusions, reversibilite. */
  function confirmRun(id, dim, runMode, plan, st) {
    const def = C.PROCESSES[id], c = cfg(), apply = runMode === "apply", prod = isProdReal();
    const items = plan.items.filter((i) => C.ACTIONABLE.includes(i.status));
    const excluded = plan.items.filter((i) => !C.ACTIONABLE.includes(i.status));
    const warns = C.identityWarnings(identity, warnCtx());
    const blocking = apply && warns.some((w) => w[0] === "error");
    const dry = st.lastDry, dc = dry ? dry.counts : {};
    const row = (k, v) => `<div><span>${esc(k)}</span><b>${v}</b></div>`;
    const create = def.op === "AddMember";
    const html = `
      <div class="recap">
        ${row("Environnement", `<span class="${prod ? "issue-error" : ""}">${esc(envLabel())}</span> · ${esc(mode === "demo" ? "Demo" : c.appName)}`)}
        ${row("Utilisateur OneStream", identity && !identity.error ? `${esc(identity.user)}${identity.fullName ? " (" + esc(identity.fullName) + ")" : ""}` : '<span class="issue-warning">non vérifié : cliquez sur le badge en haut à droite</span>')}
        ${row("Action", apply ? "<span class=\"issue-error\">APPLICATION : modification réelle de OneStream</span>" : "Dry run : vérification par OneStream, <b>rien n'est modifié</b>")}
        ${row("Processus", esc(def.label))}
        ${row("Dimension", `${dimTitle(dim)} · filtre <code>${esc(dim.filter)}</code>`)}
        ${row("Auteur et motif", `${esc(actor)} · ${esc(st.reason)}`)}
        ${row("Empreinte du lot", `<code>${esc(plan.hash.slice(0, 16))}</code> (${items.length} ligne(s) envoyée(s))`)}
      </div>
      ${warns.filter((w) => w[0] !== "info").map(([l, m]) => `<div class="callout ${l === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}
      <details class="tech"><summary>Détail technique</summary>${techDetail(id, dim, plan, runMode, c)}</details>
      <h3>Résultat prévu</h3>
      <p class="small">${apply
        ? `Le dry run du ${esc(fmtDate(dry.ts))} a confirmé : <b>${esc((dc.would_update || 0) + (dc.would_create || 0))} ${create ? "création(s)" : "modification(s)"}</b>, ${esc(dc.unchanged || 0)} ligne(s) inchangée(s) ignorée(s), 0 erreur.`
        : `OneStream va relire chaque valeur actuelle et dire, ligne par ligne, ce qu'il ferait : ${items.length} ligne(s) ${create ? "à créer" : "à modifier"}.`}</p>
      <div class="tablebox" style="max-height:220px"><table><thead><tr><th>Membre</th><th>${create ? "Parent" : "Avant"}</th><th>Après</th></tr></thead><tbody>
        ${items.slice(0, 8).map((it) => `<tr><td class="mono">${esc(it.member)}</td><td class="small">${esc(create ? it.parent : it.before ?? "—")}</td><td class="small new">${esc(it.after)}</td></tr>`).join("")}
        ${items.length > 8 ? `<tr><td colspan="3" class="muted small">… et ${items.length - 8} autre(s) ligne(s), toutes visibles dans le tableau.</td></tr>` : ""}
      </tbody></table></div>
      <h3>Ce qui ne sera pas fait</h3>
      <p class="small">${excluded.length ? `${excluded.length} ligne(s) exclue(s) car déjà à la bonne valeur : ${esc(excluded.slice(0, 10).map((i) => i.member).join(", "))}${excluded.length > 10 ? "…" : ""}` : "Aucune ligne exclue."}</p>
      <h3>Réversibilité</h3>
      <p class="small">${!apply ? "Aucune modification : rien à défaire." : create ? "<b>Non réversible depuis l'outil</b> : un membre créé se supprime dans OneStream (administrateur)." : "Réversible : le journal garde chaque ancienne valeur, et « Préparer le retour arrière » refait le chemin inverse avec dry run et application."}</p>
      ${apply ? `<label class="check"><input type="checkbox" id="confirmRead"> J'ai relu ce récapitulatif et je confirme l'application.</label>` : ""}
      ${apply && prod ? `<p>Production : tapez le nom de l'environnement <b>${esc(c.name)}</b> pour confirmer.</p><input id="confirmName" style="width:100%" autocomplete="off">` : ""}
      ${blocking ? '<div class="callout err small">Application bloquée : la clé ne correspond pas à l\'environnement du profil.</div>' : ""}`;
    return modal(apply ? (prod ? "Appliquer en PRODUCTION ?" : "Appliquer ces modifications ?") : "Lancer le dry run ?", html, {
      okLabel: apply ? `Appliquer ${items.length} ${create ? "création(s)" : "modification(s)"}` : "Lancer le dry run", danger: apply && prod, wide: true,
      check: apply ? () => !blocking && $("confirmRead")?.checked && (!prod || ($("confirmName")?.value || "") === c.name) : null,
    });
  }

  async function execute(id, dim, runMode) {
    const st = W(id, dim.key), c = cfg(), plan = st.plan;
    if (!actor) { toast("Indiquez votre nom : il est inscrit au journal."); $(`${id}_actor`).focus(); return; }
    if (!st.reason.trim()) { toast("Indiquez un motif : il est inscrit au journal."); $(`${id}_reason`).focus(); return; }
    if (!(await recheckIdentity())) { renderProcess(id); return; }
    if (!(await confirmRun(id, dim, runMode, plan, st))) return;
    const run = await runOne(id, dim, runMode);
    if (run) showReport(run);
  }
  /** Execution d'un plan pour une dimension, sans confirmation (deja donnee) : renvoie le compte rendu ou null. */
  async function runOne(id, dim, runMode, opts = {}) {
    const st = W(id, dim.key), c = cfg();
    if (opts.replan) { const snap = getSnapshot(dim.key); st.plan = C.buildPlan(id, st.rows, snap ? snap.map : null, c, dim.key); }
    const plan = st.plan;
    st.busy = true; st.stopRequested = false; st.pct = 0; if (!opts.quiet) renderProcess(id);
    const progress = (m, done, total) => {
      if (opts.onProgress) opts.onProgress(m, done, total);
      const el = $(`${id}_progress`); if (el) el.innerHTML = '<span class="spinner"></span> ' + esc(m);
      if (total) { st.pct = Math.round((done / total) * 100); const bar = $(`${id}_bar`); if (bar) bar.value = st.pct; }
    };
    const t0 = Date.now();
    let run = null;
    try {
      const cl = client();
      run = await C.runPlan(plan, cl, c, runMode, { actor, reason: st.reason, envName: envLabel(), onProgress: progress, shouldStop: () => st.stopRequested });
      run.modeKey = modeKey();
      run.dimLabel = dim.label;
      run.identity = identity && !identity.error ? { user: identity.user, fullName: identity.fullName, app: identity.app } : null;
      if (run.stopped) toast(`Arrêt demandé : ${run.packets.sent} paquet(s) sur ${run.packets.total} envoyé(s). Relisez la liste avant de poursuivre.`);
      if (runMode === "apply") {
        // la liste n'est plus a jour : on la relit, puis on compare attendu / obtenu
        try {
          progress("Relecture de la liste et vérification…");
          const rows = await C.extract(cl, c, dim.key);
          storeSnapshot(dim.key, rows, "relus après application");
          run.verification = verify(run, C.snapshotFromRows(rows));
        } catch (e) { dropSnapshot(dim.key); run.verification = null; }
      }
      run.durationMs = Date.now() - t0;
      run.savedTo = await persistRun(run);
      runs.unshift(run); runs = runs.slice(0, 40);
      if (!LS.set(K.history, runs)) { runs = runs.slice(0, 10); LS.set(K.history, runs); }
      if (runMode === "dry-run") { st.lastDry = run; st.lastRun = null; }
      else {
        st.lastRun = run; st.lastDry = null;
        if (!run.savedTo && mode === "real") downloadRun(run, "csv"); // trace garantie sur disque
        st.rows = []; saveDraft(id, dim.key);
      }
    } catch (err) { toast(err.message); }
    st.busy = false; st.stopRequested = false; if (!opts.quiet) renderProcess(id);
    return run;
  }

  /** Apres application : chaque ligne modifiee ou creee est-elle bien dans OneStream ? */
  function verify(run, snap) {
    const issues = [];
    let checked = 0;
    run.entries.forEach((e) => {
      if (e.status === "updated") {
        checked++;
        const m = snap.get(C.fold(e.member));
        if (!m) issues.push({ member: e.member, expected: e.after, found: "membre introuvable" });
        else if (m.description !== e.after) issues.push({ member: e.member, expected: e.after, found: m.description });
      } else if (e.status === "created") {
        checked++;
        if (!snap.get(C.fold(e.member))) issues.push({ member: e.member, expected: "membre créé", found: "introuvable" });
      }
    });
    return { checked, issues };
  }

  function runSummary(run) {
    const p = C.PROCESSES[run.process];
    const who = run.identity ? `${run.identity.user}${run.identity.fullName ? " (" + run.identity.fullName + ")" : ""}` : [...new Set(run.entries.map((e) => e.onestream_user).filter(Boolean))].join(", ") || "non vérifié";
    return [
      `Outil OneStream – ${run.mode === "apply" ? "application" : "dry run"} du ${fmtDate(run.ts)}`,
      `Lot : ${run.runId}${run.durationMs ? ` (${Math.round(run.durationMs / 100) / 10} s)` : ""}`,
      `Environnement : ${run.env}`,
      `Utilisateur OneStream : ${who} · auteur : ${run.actor}`,
      `Processus : ${p ? p.label : run.process} · dimension ${run.dimLabel ? run.dimLabel + " / " : ""}${run.dimension}`,
      `Motif : ${run.reason}`,
      run.stopped ? `ARRÊT DEMANDÉ : ${run.packets.sent} paquet(s) envoyé(s) sur ${run.packets.total}. Les lignes non envoyées n'ont pas été traitées.` : "",
      `Résultats : ${Object.entries(run.counts).map(([s, n]) => `${(STATUS[s] || [0, s])[1]} ${n}`).join(", ")}`,
      run.verification ? `Vérification après application : ${run.verification.issues.length ? run.verification.issues.length + " écart(s)" : "0 écart"} sur ${run.verification.checked} ligne(s)` : "",
      run.savedTo ? `Journal : ${run.savedTo}` : "Journal : historique du navigateur (téléchargeable en CSV)",
      `Empreinte : ${run.planHash}`,
    ].filter(Boolean).join("\n");
  }
  /** Compte rendu d'audit, affiche apres chaque execution et depuis le journal. */
  async function showReport(run) {
    const bad = run.entries.filter((e) => !C.FINAL_OK.includes(e.status));
    const good = run.entries.filter((e) => C.FINAL_OK.includes(e.status));
    const table = (list) => `<div class="tablebox" style="max-height:240px"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant</th><th>Après</th><th>Résultat</th><th>Message</th></tr></thead><tbody>
      ${list.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td><td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td></tr>`).join("")}</tbody></table></div>`;
    const v = run.verification;
    const html = `<pre class="summary" id="reportText">${esc(runSummary(run))}</pre>
      <div class="kpis">${Object.entries(run.counts).map(([s, n]) => `<div class="kpi"><b>${esc(n)}</b><span>${pill(s)}</span></div>`).join("")}</div>
      ${v ? `<div class="callout ${v.issues.length ? "err" : "ok"} small">Vérification après application : ${v.issues.length ? `<b>${v.issues.length} écart(s)</b> : ${esc(v.issues.map((x) => `${x.member} (attendu « ${x.expected} », trouvé « ${x.found} »)`).join(" ; "))}` : `<b>0 écart</b> sur ${v.checked} ligne(s) relue(s) dans OneStream.`}</div>` : ""}
      ${bad.length ? `<h3>Anomalies (${bad.length})</h3>${table(bad)}` : '<div class="callout ok small">Aucune anomalie.</div>'}
      <details><summary class="small">Lignes sans anomalie (${good.length})</summary>${table(good)}</details>
      <div class="row" style="margin-top:12px"><button id="repCopy">Copier le résumé</button><button id="repPrint">Imprimer / PDF</button><button id="repCsv">Journal CSV</button></div>`;
    await modal(`Compte rendu : ${run.mode === "apply" ? "application" : "dry run"}`, html, { okLabel: "Fermer", hideCancel: true, wide: true, onOpen: (box) => {
      box.querySelector("#repCopy").onclick = async () => toast((await copyText(runSummary(run))) ? "Résumé copié : collez-le dans un ticket ou un e-mail." : "Copie impossible : sélectionnez le texte à la main.");
      box.querySelector("#repPrint").onclick = printModal;
      box.querySelector("#repCsv").onclick = () => downloadRun(run, "csv");
    } });
  }

  async function persistRun(run) {
    const name = `${run.ts.slice(0, 7)}/${run.runId}`;
    const a = await writeLocalFile(`${name}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    await writeLocalFile(`${name}.csv`, C.entriesToCsv(run.entries));
    await writeLocalFile(`${name}-compte-rendu.txt`, runSummary(run) + "\n");
    const sumHeader = "date;environnement;mode;processus;dimension;run;auteur;utilisateur_onestream;motif;resultats;anomalies;verification\r\n";
    const sum = [run.ts, run.env, run.mode, run.process, run.dimension, run.runId, run.actor, run.identity ? run.identity.user : "", run.reason,
      Object.entries(run.counts).map(([k, v]) => `${k}=${v}`).join(" "), run.failed,
      run.verification ? `${run.verification.issues.length} ecart(s)` : ""].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";") + "\r\n";
    await writeLocalFile("historique.csv", sum, "\uFEFF" + sumHeader);
    return a ? `journaux/${name}.jsonl` : "";
  }
  function downloadRun(run, fmt) {
    if (fmt === "jsonl") download(`${run.runId}.jsonl`, run.entries.map((e) => JSON.stringify(e)).join("\n") + "\n", "application/x-ndjson");
    else download(`${run.runId}.csv`, C.entriesToCsv(run.entries));
  }
  /** Ajoute des lignes au brouillon d'un processus (sans rien effacer ; annulable). Renvoie le nombre de lignes ajoutees. */
  function addDraftRows(processId, dim, rows, reason) {
    const st = W(processId, dim.key), key = processId === "rename" ? "member" : "name";
    const have = new Set(st.rows.map((r) => C.fold(r[key])));
    const fresh = rows.filter((r) => !have.has(C.fold(r[key])));
    st.rows = st.rows.concat(fresh);
    if (reason && !st.reason) st.reason = reason;
    st.lastDry = null; st.lastRun = null; saveDraft(processId, dim.key);
    LS.set(K.dimChoice(processId), dim.key);
    return fresh.length;
  }
  /** FN-13 : rejouer sur un autre profil un lot applique (dry run obligatoire sur la cible). */
  async function promoteRun(run) {
    const done = run.entries.filter((e) => e.status === "updated" || e.status === "created");
    if (!done.length) { toast("Ce lot n'a rien modifié : rien à rejouer."); return; }
    const targets = profiles.map((p) => p.name).filter((n) => !(mode === "real" && n === currentProfile && run.env.startsWith(n)));
    if (!targets.length) { toast("Aucun autre profil enregistré : créez d'abord le profil de destination (onglet Connexion)."); return; }
    let target = targets[0];
    const noParent = run.process !== "rename" && done.some((e) => !e.parent);
    const ok = await modal("Rejouer ce lot sur un autre environnement", `<p>Lot <code>${esc(run.runId)}</code> (${esc(run.env)}) : <b>${done.length}</b> ${run.process === "rename" ? "renommage(s)" : "création(s)"} appliqué(s).</p>
      <label>Profil de destination <select id="promoTarget">${targets.map((n) => `<option>${esc(n)}</option>`).join("")}</select></label>
      <div class="callout warn small">L'outil va <b>vous déconnecter</b> (la clé ne change jamais d'environnement), basculer sur le profil choisi et y préparer les lignes. Rien n'est envoyé : vous reconnecterez, relirez la liste, puis il faudra un <b>nouveau dry run</b> avant toute application.</div>
      ${noParent ? '<div class="callout warn small">Ce lot est ancien : le parent des créations n\'est pas dans le journal. Complétez-le dans le tableau.</div>' : ""}`,
      { okLabel: "Préparer sur ce profil", onOpen: (box) => { box.querySelector("#promoTarget").onchange = (e) => (target = e.target.value); } });
    if (!ok) return;
    currentProfile = target; mode = "real"; LS.set(K.current, currentProfile); LS.set(K.mode, mode);
    logout("Changement de profil : clé et identité effacées, reconnectez-vous.");
    const d = C.dimsFor(run.process, cfg()).find((x) => x.dimName === run.dimension);
    if (!d) { renderHeader(); showTab("connexion"); toast(`Profil « ${target} » : la dimension ${run.dimension} n'est pas encore connue. Connectez-vous (lecture du paramétrage), puis rejouez le lot depuis le journal.`); return; }
    const rows = done.map((e) => {
      if (run.process === "rename") return { member: e.member, new_description: e.after, comment: "Promotion de " + run.runId };
      const pr = e.props || {};
      return { name: e.member, description: e.after, parent: e.parent || "", currency: pr.Currency || "EUR", ownership_pct: pr.OwnershipPct ?? "", consolidation_pct: pr.ConsolidationPct ?? "",
        method: pr.Method || "FullConsolidation", is_ic: pr.IsIC ? "oui" : "non", account_type: pr.AccountType || "", comment: "Promotion de " + run.runId };
    }).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => C.PROCESSES[run.process].columns.some((c) => c.key === k))));
    const n = addDraftRows(run.process, d, rows, `Promotion du lot ${run.runId} (${run.env})`);
    renderHeader(); showTab(run.process);
    toast(`${n} ligne(s) préparée(s) sur « ${target} ». Connectez-vous, relisez la liste, puis dry run.`);
  }
  async function prepareUndo(run) {
    const d = C.dimsFor("rename", cfg()).find((x) => x.key === run.dimKey || x.dimName === run.dimension);
    if (!d) { toast("La dimension de ce journal n'est pas disponible dans ce profil."); return; }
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
      <td class="small">${esc(fmtDate(r.ts))}</td><td class="small">${esc(r.env)}</td>
      <td>${r.mode === "apply" ? '<span class="pill warn">application</span>' : '<span class="pill info">dry run</span>'}</td>
      <td class="small">${esc((C.PROCESSES[r.process] || {}).label || r.process)}<br><span class="muted">${esc(r.dimension)}</span></td>
      <td class="small">${esc(r.reason)}<br><span class="muted">${esc(r.actor || "")}${r.identity ? " · " + esc(r.identity.user) : ""}</span></td>
      <td>${Object.entries(r.counts || {}).map(([s, n]) => `${pill(s)} ${esc(n)}`).join(" ")}</td>
      <td><button data-report="${esc(r.runId)}">Compte rendu</button> <button data-show="${esc(r.runId)}">Détail</button> <button data-dl="${esc(r.runId)}">CSV</button>
        ${r.mode === "apply" && r.process === "rename" && (r.counts || {}).updated ? `<button data-undo="${esc(r.runId)}">Retour arrière</button>` : ""}
        ${r.mode === "apply" && ((r.counts || {}).updated || (r.counts || {}).created) ? `<button data-promote="${esc(r.runId)}" title="Rejouer ce lot sur un autre profil, avec un nouveau dry run">Rejouer ailleurs</button>` : ""}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="muted">Aucune exécution pour l'instant.</td></tr>`;
    const run = detailId && runs.find((h) => h.runId === detailId);
    $("journalDetail").innerHTML = run ? `<h2>Détail : ${esc(run.runId)}</h2><div class="tablebox"><table><thead><tr><th>Ligne</th><th>Membre</th><th>Avant</th><th>Après</th><th>Résultat</th><th>Message</th><th>Utilisateur OneStream</th></tr></thead><tbody>
      ${run.entries.map((e) => `<tr><td class="mono">${esc(e.line)}</td><td class="mono">${esc(e.member)}</td><td class="small">${esc(e.before_onestream ?? e.before_planned ?? "—")}</td><td class="small">${esc(e.after)}</td><td>${pill(e.status)}</td><td class="small">${esc(e.message)}</td><td class="small">${esc(e.onestream_user || "")}</td></tr>`).join("")}
      </tbody></table></div>` : "";
  }
  $("journalRuns").addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.show) renderJournal(t.dataset.show);
    const r = runs.find((h) => h.runId === (t.dataset.dl || t.dataset.undo || t.dataset.report || t.dataset.promote));
    if (r && t.dataset.promote) promoteRun(r);
    if (r && t.dataset.dl) downloadRun(r, "csv");
    if (r && t.dataset.undo) prepareUndo(r);
    if (r && t.dataset.report) showReport(r);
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
        dimension: e0.dimension, planHash: e0.plan_hash, counts, failed: entries.filter((x) => !C.FINAL_OK.includes(x.status)).length, entries, imported: true });
    }
    runs.sort((a, b) => String(b.ts).localeCompare(String(a.ts))); LS.set(K.history, runs); renderJournal(); e.target.value = "";
  };
  $("journalExportAll").onclick = () => download("journal-complet.csv", C.entriesToCsv(runs.flatMap((h) => h.entries)));
  $("journalClear").onclick = async () => {
    if (!(await modal("Vider l'historique", "<p>Effacer l'historique conservé dans ce navigateur ? Les fichiers déjà téléchargés ou écrits dans « journaux » ne sont pas touchés.</p>"))) return;
    runs = []; LS.set(K.history, runs); renderJournal();
  };

  // ------------------------------------------------------------------ aide contextuelle (« ? » a cote des champs de connexion)
  const HELP = {
    f_name: ["Nom du profil", "Un nom pour retrouver cet environnement dans la liste.", "Test, Recette, Production"],
    f_isProd: ["Type d'environnement", "Choisissez « Production » pour l'environnement réel : l'outil affiche alors un bandeau rouge et un filigrane, et demande de retaper le nom du profil avant d'appliquer.", "Production"],
    f_baseUrl: ["Adresse OneStream", "L'adresse que vous tapez dans le navigateur pour ouvrir OneStream, sans « /OneStreamWeb » à la fin et sans chemin.", "https://votre-societe.onestreamcloud.com"],
    f_appName: ["Nom de l'application", "Le nom de l'application tel qu'il est proposé dans OneStream au moment de choisir où vous connecter. L'outil le compare à celui que la clé renvoie, pour vous protéger d'une clé d'un autre environnement.", "GolfStream"],
    f_authType: ["Type de clé", "Le jeton d'accès personnel (PAT) est le plus simple : il se crée dans OneStream et se révoque à volonté. Le jeton OAuth expire vite (souvent une heure). Le cookie de session ne marche qu'avec le relais local.", "Personal Access Token"],
    secret: ["Clé", "Collez ici la clé. Elle n'est jamais écrite sur le disque et disparaît quand vous fermez l'onglet, sauf si vous cochez la case en dessous.", "(une longue suite de caractères)"],
    f_transport: ["Mode de connexion", "Le relais local (lancé par Lancer-Outil.cmd) évite les blocages du navigateur et écrit les journaux sur votre poste. L'appel direct n'est possible que si OneStream l'autorise.", "Le relais local"],
    f_apiVersion: ["Version d'API", "Si OneStream répond « version non prise en charge », essayez 7.2.0 puis 5.2.0 ou demandez à l'administrateur.", "7.2.0"],
    f_sequenceName: ["Séquence Data Management", "Le nom de la séquence créée par l'administrateur qui appelle la règle OS_MetadataSync.", "OS_MetadataSync"],
    f_logTable: ["Table de journal", "La table où la règle écrit son résultat et que l'outil relit. Fournie avec le dossier « pour-administrateur ».", "XFC_MetadataSyncLog"],
    f_chunkSize: ["Taille des lots", "Nombre de lignes envoyées à OneStream à chaque appel. Diminuez-la si OneStream coupe les appels trop longs.", "100"],
  };
  function installHelp() {
    Object.entries(HELP).forEach(([id, [title, text, example]]) => {
      const el = $(id), label = el && el.closest("label");
      if (!label || label.querySelector(".help")) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "help"; b.textContent = "?"; b.title = "Aide : " + title; b.setAttribute("aria-label", "Aide : " + title);
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); modal(title, `<p>${esc(text)}</p><p class="small muted">Exemple : <code>${esc(example)}</code></p>`, { okLabel: "Fermer", hideCancel: true }); };
      const first = [...label.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      first ? first.after(b) : label.prepend(b);
    });
  }

  // ------------------------------------------------------------------ raccourcis clavier
  const SHORTCUTS = [["Alt + N", "Ajouter une ligne"], ["Alt + L", "Lire la liste des membres de la dimension"], ["Alt + M", "Ouvrir le sélecteur de membres (ajout en série)"],
    ["Alt + D", "Lancer le dry run"], ["Alt + I", "Qui suis-je ? (badge)"], ["Alt + 1 … 9", "Aller à l'onglet numéro 1 … 9"], ["Ctrl + Z / Ctrl + Y", "Annuler / rétablir la dernière saisie du tableau (hors champ de texte)"], ["Clic sur un en-tête", "Trier le tableau par cette colonne"], ["?", "Afficher cette liste (hors saisie)"]];
  const shortcutsHtml = () => `<dl class="small">${SHORTCUTS.map(([k, d]) => `<dt><span class="kbd">${esc(k)}</span></dt><dd>${esc(d)}</dd>`).join("")}</dl>`;
  document.addEventListener("keydown", (e) => {
    if (!$("modal").hidden || !$("picker").hidden) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName);
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && (/^[zy]$/i.test(e.key)) && C.PROCESSES[currentTab()]) {
      const dim = currentDim(currentTab()); if (dim) { e.preventDefault(); undoRows(currentTab(), dim, e.key.toLowerCase() === "z" && !e.shiftKey ? "undo" : "redo"); }
      return;
    }
    if (e.key === "?" && !typing && !e.ctrlKey && !e.altKey) { e.preventDefault(); modal("Raccourcis clavier", shortcutsHtml(), { okLabel: "Fermer", hideCancel: true }); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const tab = currentTab(), click = (sfx) => { const b = tab && $(`${tab}_${sfx}`); if (b && !b.disabled) { e.preventDefault(); b.click(); } };
    const k = e.key.toLowerCase();
    if (k === "n") click("add");
    else if (k === "l") click("extract");
    else if (k === "m") click("bulk");
    else if (k === "d") click("dry");
    else if (k === "i") { e.preventDefault(); whereAmI(); }
    else if (/^[1-9]$/.test(k)) { const b = document.querySelectorAll("#tabs button")[+k - 1]; if (b) { e.preventDefault(); showTab(b.dataset.tab); } }
  });

  // ------------------------------------------------------------------ quitter la page
  window.addEventListener("beforeunload", (e) => {
    const reasons = Object.values(work).filter((w) => w.busy).map(() => "exécution en cours")
      .concat(leaveGuards.map((f) => f()).filter(Boolean));
    if (reasons.length) { e.preventDefault(); e.returnValue = reasons.join(", "); return reasons.join(", "); }
  });

  // ------------------------------------------------------------------ services pour les autres onglets
  window.OSApp = {
    C, $, esc, LS, toast, download, modal, copyText, printModal, pill, crumbs, treeModal, fmtDate, ago, readFileText,
    cfg, baseCfg, client, saveConso, modeKey, envLabel, isProdReal, isDemo: () => mode === "demo", connect,
    identity: () => identity, discovery: () => discovery, actor: () => actor, setActor,
    setDiscovery: (d) => { discovery = d; LS.set(K.discovery(modeKey()), d); },
    profilesList: () => profiles.map((p) => p.name), snapPrefix: (mk) => K.snap(mk + "|"), discoveryOf: (mk) => LS.get(K.discovery(mk), null),
    getSnapshot, storeSnapshot, addDraftRows, W, saveDraft, runOne, recheckIdentity, warnCtx, STATUS, REASONS, setActor, dimsFor: (id) => C.dimsFor(id, cfg()), writeLocalFile, relayAvailable, showTab, renderHeader,
    registerPanel: (name, fn) => (panels[name] = fn),
    addLeaveGuard: (fn) => leaveGuards.push(fn),
  };

  // ------------------------------------------------------------------ demarrage
  $("startDemo").onclick = async () => {
    mode = "demo"; LS.set(K.mode, mode); logout(); renderHeader(); showTab("connexion");
    if (await connect({ readMembers: true })) showTab("referentiel");
  };
  $("startReal").onclick = () => { if (isPublicDemo) { toast("En ligne, seule la démonstration est disponible."); return; } mode = "real"; LS.set(K.mode, mode); logout(); renderHeader(); showTab("connexion"); };
  loadDiscovery();
  document.addEventListener("DOMContentLoaded", async () => {
    await idb.load();
    $("shortcutList").innerHTML = shortcutsHtml();
    installHelp();
    renderHeader();
    loadRelayInfo();
    const initial = location.hash.slice(1);
    showTab(document.querySelector(`section[data-panel="${initial}"]`) ? initial : "start");
  });
})();
