/* Onglet « Lot multi-dimensions » : un seul fichier avec une colonne « dimension », decoupe en un lot par dimension,
 * avec un dry run commun et une confirmation commune. Les lignes vivent dans les brouillons de chaque dimension
 * (memes tableaux que dans les onglets Renommage / Ajout) : rien n'est duplique, tout reste modifiable la-bas. */
(function () {
  "use strict";
  const A = window.OSApp, C = A.C, $ = A.$, esc = A.esc;
  const PROCS = ["rename", "add_entity", "add_account", "add_member"];
  const panel = () => document.querySelector('section[data-panel="multi"]');
  const K = "osoutil.multi.process";
  let busy = false, last = null; // last : derniere synthese commune {mode, at, items:[{dim, run}]}
  let processId = A.LS.get(K, "rename");
  let notes = []; // messages du dernier import

  /** Dimensions de ce processus ayant des lignes en brouillon, avec leur plan courant. */
  function groups() {
    const c = A.cfg();
    return A.dimsFor(processId).map((dim) => {
      const st = A.W(processId, dim.key);
      if (!st.rows.length) return null;
      const snap = A.getSnapshot(dim.key);
      const plan = C.buildPlan(processId, st.rows, snap ? snap.map : null, c, dim.key);
      const actionable = plan.items.filter((i) => C.ACTIONABLE.includes(i.status)).length;
      const dryOk = !!st.lastDry && st.lastDry.planHash === plan.hash && st.lastDry.failed === 0 && st.lastDry.modeKey === A.modeKey();
      return { dim, st, snap, plan, actionable, dryOk };
    }).filter(Boolean);
  }
  const findDim = (txt) => { const f = C.fold(txt); return A.dimsFor(processId).find((d) => [d.dimName, d.label, d.key].some((x) => C.fold(x) === f)); };

  function render() {
    const def = C.PROCESSES[processId], p = panel(), gs = groups(), c = A.cfg(), id = A.identity();
    const noApply = id && id.canApply === false;
    const blockers = gs.filter((g) => g.plan.errors || !g.snap).length;
    const total = gs.reduce((n, g) => n + g.actionable, 0);
    const allDry = gs.length > 0 && gs.every((g) => g.dryOk && g.actionable);
    const actor = A.actor();
    p.innerHTML = `${A.crumbs("Lot multi-dimensions")}<h1>Lot multi-dimensions</h1>
      <p class="lead">Un seul fichier pour plusieurs dimensions : l'outil le découpe en un lot par dimension, puis fait <b>un dry run commun</b> et <b>une confirmation commune</b>. Les lignes arrivent dans les mêmes brouillons que les onglets habituels, où chaque dimension reste consultable et modifiable.</p>
      <div class="step"><span class="num">1</span><h2>Choisir le processus et importer le fichier</h2></div>
      <div class="card"><div class="row">
        <label>Processus <select id="mdProc">${PROCS.map((x) => `<option value="${x}" ${x === processId ? "selected" : ""}>${esc(C.PROCESSES[x].label)}</option>`).join("")}</select></label>
        <label class="btn">Importer le fichier (CSV) <input type="file" id="mdFile" accept=".csv,.txt" hidden></label>
        <button id="mdTemplate">Modèle de fichier</button>
      </div>
      <p class="small muted">Colonnes : <code>dimension</code> (nom OneStream, libellé ou clé), puis ${def.columns.map((x) => `<code>${esc(x.key)}</code>${x.required ? "*" : ""}`).join(", ")}. Dimensions disponibles : ${A.dimsFor(processId).map((d) => `<code>${esc(d.dimName)}</code>`).join(", ") || "<i>aucune : connectez-vous</i>"}.</p>
      ${notes.map(([l, m]) => `<div class="callout ${l === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}</div>

      <div class="step"><span class="num">2</span><h2>Lots par dimension</h2></div>
      <div class="card">${gs.length ? `<div class="tablebox" style="max-height:none"><table><thead><tr><th>Dimension</th><th>Lignes</th><th>À traiter</th><th>Erreurs</th><th>Liste lue</th><th>Dry run</th><th></th></tr></thead><tbody>
        ${gs.map((g) => `<tr><td>${esc(g.dim.label)} <code>${esc(g.dim.dimName)}</code></td><td>${g.st.rows.length}</td><td>${g.actionable}</td>
          <td>${g.plan.errors ? `<span class="pill err">${g.plan.errors}</span>` : '<span class="pill ok">0</span>'}</td>
          <td>${g.snap ? '<span class="pill ok">oui</span>' : '<span class="pill warn">non</span>'}</td>
          <td>${g.dryOk ? '<span class="pill ok">réussi</span>' : g.st.lastDry && g.st.lastDry.planHash !== g.plan.hash ? '<span class="pill warn">à refaire</span>' : g.st.lastDry && g.st.lastDry.failed ? '<span class="pill err">échec</span>' : '<span class="pill info">—</span>'}</td>
          <td class="nowrap"><button data-open="${esc(g.dim.key)}">Ouvrir</button> <button data-drop="${esc(g.dim.key)}" aria-label="Retirer ${esc(g.dim.label)} du lot" title="Vider les lignes de cette dimension">✕</button></td></tr>`).join("")}</tbody></table></div>
        <div class="row" style="margin-top:8px"><span class="small muted">${gs.length} dimension(s), ${total} ligne(s) à traiter.</span>
          ${gs.some((g) => !g.snap) ? '<button id="mdReadLists">Lire les listes manquantes</button>' : ""}</div>`
        : '<p class="small muted">Aucune ligne en brouillon pour ce processus. Importez un fichier.</p>'}</div>

      <div class="step"><span class="num">3</span><h2>Dry run commun</h2></div>
      <div class="card"><div class="row">
        <label>Votre nom (journal) <input id="mdActor" value="${esc(actor)}" placeholder="Prénom Nom"></label>
        <label>Motif fréquent <select id="mdPreset"><option value="">— choisir —</option>${A.REASONS.map((r) => `<option>${esc(r)}</option>`).join("")}</select></label>
        <label style="flex:1">Motif / référence (obligatoire, inscrit au journal de chaque dimension)<input id="mdReason" value="${esc(gs.map((g) => g.st.reason).find(Boolean) || "")}" placeholder="ex. Demande DAF, ticket 123"></label>
        <button class="primary" id="mdDry" ${busy || !gs.length || blockers || !total ? "disabled" : ""}>Lancer le dry run commun…</button></div>
        <p class="small muted" id="mdProgress" role="status">${!gs.length ? "" : blockers ? "Corrigez les erreurs et lisez les listes manquantes avant le dry run." : !total ? "Rien à faire." : `${total} ligne(s) dans ${gs.length} dimension(s) seront vérifiées par OneStream, sans rien modifier.`}</p></div>

      <div class="step"><span class="num">4</span><h2>Appliquer</h2></div>
      <div class="card"><p class="small">${noApply ? "⛔ Votre compte OneStream n'est pas autorisé à appliquer." : allDry ? "✅ Le dry run est réussi, pour exactement ces lignes, dans toutes les dimensions." : "L'application est possible seulement après un dry run commun réussi sur toutes les dimensions."}</p>
        <button id="mdApply" class="${A.isProdReal() ? "danger" : "primary"}" ${allDry && !busy && !noApply ? "" : "disabled"}>Appliquer ${total} modification(s) dans ${gs.length} dimension(s)…</button>
        ${last ? synthesis(last) : ""}</div>`;
    bind(gs);
  }

  function synthesis(l) {
    return `<h3 style="margin-top:14px">Dernière exécution commune : ${l.mode === "apply" ? "application" : "dry run"} du ${esc(A.fmtDate(l.at))}</h3>
      <div class="tablebox" style="max-height:none"><table><thead><tr><th>Dimension</th><th>Résultats</th><th>Lot</th></tr></thead><tbody>
      ${l.items.map((x) => `<tr><td>${esc(x.dim.label)} <code>${esc(x.dim.dimName)}</code></td><td>${x.run ? Object.entries(x.run.counts).map(([s, n]) => `${A.pill(s)} ${esc(n)}`).join(" ") + (x.run.failed ? ` <b class="issue-error">${x.run.failed} anomalie(s)</b>` : "") + (x.run.verification ? ` · vérification : ${x.run.verification.issues.length ? x.run.verification.issues.length + " écart(s)" : "0 écart"}` : "") : '<span class="muted">non exécuté</span>'}</td>
        <td class="small mono">${x.run ? esc(x.run.runId) : "—"}</td></tr>`).join("")}</tbody></table></div>
      ${l.note ? `<div class="callout warn small">${esc(l.note)}</div>` : ""}
      <p class="small muted">Chaque dimension a son propre journal et son compte rendu (onglet Journal).</p>`;
  }

  function templateCsv() {
    const def = C.PROCESSES[processId];
    const dims = A.dimsFor(processId), d0 = dims[0] ? dims[0].dimName : "NomDeLaDimension";
    const samples = { rename: ["MEMBRE", "Nouvelle description", ""], add_entity: ["ENT_NEW", "Description", "PARENT", "EUR", "100", "100", "FullConsolidation", "non", ""], add_account: ["CPT_NEW", "Description", "PARENT", "Expense", "non", ""], add_member: ["MBR_NEW", "Description", "PARENT", ""] };
    return C.CSV.stringify(["dimension", ...def.columns.map((x) => x.key)], [[d0, ...(samples[processId] || [])]]);
  }

  async function importFile(file) {
    const def = C.PROCESSES[processId];
    const parsed = C.CSV.parse(await A.readFileText(file));
    notes = [];
    if (!parsed.header.includes("dimension")) { notes.push(["error", "Colonne « dimension » absente : partez du modèle de fichier."]); render(); return; }
    const need = def.columns.filter((x) => x.required).map((x) => x.key).filter((k) => !parsed.header.includes(k));
    if (need.length) { notes.push(["error", "Colonnes manquantes : " + need.join(", ") + "."]); render(); return; }
    const by = new Map(), unknown = new Map();
    parsed.records.forEach((r) => {
      const d = findDim(r.dimension);
      if (!d) { unknown.set(r.dimension, (unknown.get(r.dimension) || 0) + 1); return; }
      if (!by.has(d.key)) by.set(d.key, { dim: d, rows: [] });
      by.get(d.key).rows.push(Object.fromEntries(def.columns.map((x) => [x.key, r[x.key] ?? x.default ?? ""])));
    });
    if (unknown.size) notes.push(["error", `Dimension(s) inconnue(s) ou d'un autre type, lignes ignorées : ${[...unknown].map(([n, k]) => `« ${n || "(vide)"} » (${k})`).join(", ")}.`]);
    if (!by.size) { notes.push(["error", "Aucune ligne n'a pu être rattachée à une dimension."]); render(); return; }
    const existing = [...by.values()].filter((g) => A.W(processId, g.dim.key).rows.length);
    if (existing.length && !(await A.modal("Remplacer des lignes ?", `<p>Ces dimensions ont déjà des lignes en brouillon : <b>${esc(existing.map((g) => g.dim.label).join(", "))}</b>. Les remplacer par celles du fichier ? (Ctrl+Z les rétablit dans l'onglet de la dimension.)</p>`))) return;
    for (const { dim, rows } of by.values()) {
      const st = A.W(processId, dim.key); st.rows = rows; st.lastDry = null; st.lastRun = null; A.saveDraft(processId, dim.key);
    }
    last = null;
    A.toast(`${[...by.values()].reduce((n, g) => n + g.rows.length, 0)} ligne(s) réparties dans ${by.size} dimension(s).`);
    render();
  }

  function setReason(gs, reason, actor) { gs.forEach((g) => { g.st.reason = reason; }); if (actor) A.setActor(actor); }

  async function commonRun(mode) {
    const gs = groups(), apply = mode === "apply", c = A.cfg(), prod = A.isProdReal();
    const actor = $("mdActor").value.trim(), reason = $("mdReason").value.trim();
    if (!actor) { A.toast("Indiquez votre nom : il est inscrit au journal."); $("mdActor").focus(); return; }
    if (!reason) { A.toast("Indiquez un motif : il est inscrit au journal."); $("mdReason").focus(); return; }
    setReason(gs, reason, actor);
    if (!(await A.recheckIdentity())) { render(); return; }
    const warns = C.identityWarnings(A.identity(), A.warnCtx());
    const blocking = apply && warns.some((w) => w[0] === "error");
    const create = C.PROCESSES[processId].op === "AddMember";
    const total = gs.reduce((n, g) => n + g.actionable, 0);
    const html = `<div class="recap">
        <div><span>Environnement</span><b class="${prod ? "issue-error" : ""}">${esc(A.envLabel())}</b></div>
        <div><span>Action</span><b>${apply ? '<span class="issue-error">APPLICATION : modification réelle de OneStream</span>' : "Dry run commun : rien n'est modifié"}</b></div>
        <div><span>Processus</span><b>${esc(C.PROCESSES[processId].label)}</b></div>
        <div><span>Auteur et motif</span><b>${esc(actor)} · ${esc(reason)}</b></div>
        <div><span>Utilisateur OneStream</span><b>${A.identity() && !A.identity().error ? esc(A.identity().user) : '<span class="issue-warning">non vérifié</span>'}</b></div></div>
      ${warns.filter((w) => w[0] !== "info").map(([l, m]) => `<div class="callout ${l === "error" ? "err" : "warn"} small">${esc(m)}</div>`).join("")}
      <h3>${gs.length} dimension(s), ${total} ligne(s)</h3>
      <div class="tablebox" style="max-height:260px"><table><thead><tr><th>Dimension</th><th>À traiter</th><th>Exclues</th><th>Empreinte</th></tr></thead><tbody>
        ${gs.map((g) => `<tr><td>${esc(g.dim.label)} <code>${esc(g.dim.dimName)}</code></td><td>${g.actionable}</td><td>${g.plan.items.length - g.actionable}</td><td class="mono small">${esc(g.plan.hash.slice(0, 12))}</td></tr>`).join("")}</tbody></table></div>
      <p class="small">${apply ? `Les dimensions sont appliquées <b>l'une après l'autre</b>. Si l'une échoue, l'outil s'arrête : les précédentes restent appliquées (chacune est réversible depuis le journal${create ? ", sauf les créations, à supprimer dans OneStream" : ""}).` : "Chaque dimension est vérifiée par OneStream, l'une après l'autre. Un compte rendu commun s'affiche à la fin."}</p>
      ${apply ? `<label class="check"><input type="checkbox" id="mdRead"> J'ai relu ce récapitulatif et je confirme l'application.</label>` : ""}
      ${apply && prod ? `<p>Production : tapez le nom de l'environnement <b>${esc(c.name)}</b> pour confirmer.</p><input id="mdName" style="width:100%" autocomplete="off" aria-label="Nom de l'environnement">` : ""}
      ${blocking ? '<div class="callout err small">Application bloquée : la clé ne correspond pas à l\'environnement du profil.</div>' : ""}`;
    const ok = await A.modal(apply ? (prod ? "Appliquer en PRODUCTION ?" : "Appliquer le lot multi-dimensions ?") : "Lancer le dry run commun ?", html, {
      okLabel: apply ? `Appliquer ${total} ligne(s)` : "Lancer le dry run commun", danger: apply && prod, wide: true,
      check: apply ? () => !blocking && $("mdRead")?.checked && (!prod || ($("mdName")?.value || "") === c.name) : null });
    if (!ok) return;
    busy = true; render();
    const out = { mode, at: new Date().toISOString(), items: [], note: "" };
    const prog = (m) => { const el = $("mdProgress"); if (el) el.innerHTML = '<span class="spinner"></span> ' + esc(m); };
    for (const [i, g] of gs.entries()) {
      if (!g.actionable) { out.items.push({ dim: g.dim, run: null }); continue; }
      const run = await A.runOne(processId, g.dim, mode, { quiet: true, replan: true, onProgress: (m) => prog(`${i + 1} / ${gs.length} · ${g.dim.label} : ${m}`) });
      out.items.push({ dim: g.dim, run });
      if (apply && (!run || run.failed)) {
        const rest = gs.slice(i + 1).map((x) => x.dim.label);
        out.note = `Arrêt après ${g.dim.label} : ${run ? run.failed + " anomalie(s)" : "exécution impossible"}. ${rest.length ? "Non appliquées : " + rest.join(", ") + "." : ""} Les dimensions précédentes sont appliquées.`;
        rest.forEach((l) => out.items.push({ dim: gs.find((x) => x.dim.label === l).dim, run: null }));
        break;
      }
    }
    busy = false; last = out; render();
    const failed = out.items.filter((x) => x.run && x.run.failed).length;
    A.toast(failed || out.note ? out.note || `${failed} dimension(s) avec anomalies : voir le tableau.` : apply ? "Lot multi-dimensions appliqué." : "Dry run commun réussi : vous pouvez appliquer.");
  }

  function bind(gs) {
    $("mdProc").onchange = (e) => { processId = e.target.value; A.LS.set(K, processId); notes = []; last = null; render(); };
    $("mdFile").onchange = async (e) => { try { await importFile(e.target.files[0]); } catch (err) { A.toast("Fichier illisible."); } e.target.value = ""; };
    $("mdTemplate").onclick = () => A.download(`modele-multi-${processId}.csv`, templateCsv());
    $("mdPreset").onchange = (e) => { if (e.target.value) $("mdReason").value = e.target.value; };
    $("mdActor").oninput = (e) => A.setActor(e.target.value);
    $("mdDry").onclick = () => commonRun("dry-run");
    $("mdApply").onclick = () => commonRun("apply");
    panel().querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { A.LS.set("osoutil.dim." + processId, b.dataset.open); A.showTab(processId); }));
    panel().querySelectorAll("[data-drop]").forEach((b) => (b.onclick = () => {
      const g = gs.find((x) => x.dim.key === b.dataset.drop); if (!g) return;
      g.st.rows = []; g.st.lastDry = null; A.saveDraft(processId, g.dim.key); render();
    }));
    if ($("mdReadLists")) $("mdReadLists").onclick = async () => {
      busy = true; $("mdReadLists").disabled = true;
      try {
        const cl = A.client(), c = A.cfg();
        for (const g of gs.filter((x) => !x.snap)) {
          const el = $("mdProgress"); if (el) el.textContent = `Lecture de ${g.dim.label}…`;
          const rows = await C.extract(cl, c, g.dim.key);
          if (rows.length) A.storeSnapshot(g.dim.key, rows, "lus dans OneStream");
        }
      } catch (e) { A.toast(e.message); }
      busy = false; render();
    };
  }

  A.registerPanel("multi", render);
})();
