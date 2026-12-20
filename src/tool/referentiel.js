/* Onglet Referentiel : tout le parametrage lu dans OneStream (cubes, dimensions, scenarios) et tous
 * les membres, a consulter, comparer et telecharger. Lecture seule : rien n'est modifie ici. */
(function () {
  "use strict";
  const A = window.OSApp, C = A.C, $ = A.$, esc = A.esc;
  const panel = () => document.querySelector('section[data-panel="referentiel"]');
  let busy = false, diff = null, diffLabel = "", diffDim = null; // diffDim : dimension visee par une comparaison a un fichier Excel

  /** Toutes les listes chargees pour le profil courant, avec le nom OneStream de la dimension. */
  const split = (v) => String(v || "").split("|").map((x) => x.trim()).filter(Boolean);
  function loadedRows() {
    return A.cfg().dims.flatMap((d) => {
      const s = A.getSnapshot(d.key);
      return s ? s.rows.map((r) => ({ dimType: d.dimType, dimension: d.dimName, label: d.label, name: r.name, description: r.description || "", parent: r.parent || "", others: r.others || [] })) : [];
    });
  }
  /** Listes d'un autre profil (memorisees par ce navigateur), pour comparer deux environnements. */
  function rowsOfProfile(mk) {
    const disc = A.discoveryOf(mk);
    const dims = disc ? C.normalizeConfig({ dims: C.dimsFromDiscovery(disc) }).dims : [];
    const prefix = A.snapPrefix(mk);
    return Object.keys(localStorage).filter((k) => k.startsWith(prefix)).flatMap((k) => {
      const key = k.slice(prefix.length), d = dims.find((x) => x.key === key);
      const saved = A.LS.get(k, null);
      return saved && Array.isArray(saved.rows) ? saved.rows.map((r) => ({ dimension: d ? d.dimName : key, name: r.name, description: r.description || "", parent: r.parent || "", others: r.others || [] })) : [];
    });
  }

  function render() {
    const disc = A.discovery(), c = A.cfg(), p = panel();
    const head = `${A.crumbs("Référentiel")}<h1>Référentiel</h1>
      <p class="lead">Ce que OneStream contient vraiment, relu à chaque connexion : cubes, dimensions affectées à chaque cube, scénarios et membres.
      Rien n'est saisi en dur : si quelqu'un ajoute ou renomme une dimension dans OneStream, elle apparaît ici à la prochaine lecture.</p>`;
    if (!disc) {
      p.innerHTML = head + `<div class="callout warn">Le paramétrage n'a pas encore été lu pour ${esc(A.envLabel())}.</div><button class="primary" id="refConnect">Se connecter et tout récupérer</button>`;
      $("refConnect").onclick = () => { A.showTab("connexion"); A.connect({ readMembers: true }); };
      return;
    }
    const types = C.DIM_ORDER.filter((t) => disc.mapping.some((m) => m.dimType === t));
    const dimDesc = (n) => (disc.dims.find((d) => C.fold(d.name) === C.fold(n)) || {}).description || "";
    const rows = loadedRows();
    const loadedCount = c.dims.filter((d) => A.getSnapshot(d.key)).length;
    p.innerHTML = head + `
      <div class="card"><div class="row">
        <button class="primary" id="refAll" ${busy ? "disabled" : ""}>Tout relire (paramétrage et membres)</button>
        <button id="refCsvAll" ${rows.length ? "" : "disabled"}>Télécharger tous les membres (CSV)</button>
        <button id="refCsvMap">Télécharger le paramétrage (CSV)</button>
        <span class="small muted" id="refProgress">Paramétrage lu le ${esc(A.fmtDate(disc.at))} · ${loadedCount} / ${c.dims.length} liste(s) de membres chargée(s) · ${rows.length} membres.</span>
      </div>
      ${disc.warnings.map((w) => `<div class="callout warn small">${esc(w)}</div>`).join("")}</div>

      <h2>Dimensions de chaque cube</h2>
      <p class="small muted">Correspondance propre à votre application : par exemple, quelle dimension se cache derrière UD1 dans chaque cube.</p>
      ${disc.cubes.length && types.length ? `<div class="tablebox" style="max-height:none"><table class="matrix"><thead><tr><th>Type</th>${disc.cubes.map((cu) => `<th>${esc(cu.name)}<div class="small muted" style="text-transform:none;letter-spacing:0">${esc(cu.description)}</div></th>`).join("")}</tr></thead><tbody>
        ${types.map((t) => `<tr><td><b>${esc(t)}</b></td>${disc.cubes.map((cu) => {
          const m = disc.mapping.filter((x) => x.cube === cu.name && x.dimType === t);
          return `<td>${m.map((x) => `<span class="mono">${esc(x.dimName)}</span><div class="small muted">${esc(dimDesc(x.dimName))}</div>`).join("") || '<span class="muted">—</span>'}</td>`;
        }).join("")}</tr>`).join("")}</tbody></table></div>` : '<p class="small muted">Correspondance cubes / dimensions non disponible (voir l\'avertissement ci-dessus).</p>'}

      <h2>Dimensions modifiables par l'outil</h2>
      <div class="tablebox" style="max-height:none"><table><thead><tr><th>Type</th><th>Nom OneStream</th><th>Libellé</th><th>Cubes</th><th>Membres (OneStream)</th><th>Liste chargée</th><th></th></tr></thead><tbody>
        ${c.dims.map((d) => { const s = A.getSnapshot(d.key); return `<tr><td>${esc(d.dimType)}</td><td class="mono">${esc(d.dimName)}</td><td>${esc(d.label)}</td>
          <td class="small">${esc(d.cubes.join(", ") || "—")}</td><td>${esc(d.memberCount ?? "—")}</td>
          <td class="small">${s ? esc(s.info) : '<span class="muted">non chargée</span>'}</td>
          <td class="nowrap"><button data-read="${esc(d.key)}">${s ? "Relire" : "Lire"}</button> ${s ? `<button data-tree="${esc(d.key)}">Arborescence</button> <button data-csv="${esc(d.key)}">CSV</button>` : ""}</td></tr>`; }).join("")}
      </tbody></table></div>

      <h2>Scénarios</h2>
      <p class="small">${disc.scenarios.map((s) => `<code>${esc(s.name)}</code> ${esc(s.description)}`).join(" · ") || '<span class="muted">aucun scénario lu</span>'}</p>

      <h2>Comparer</h2>
      <div class="card">
        <p class="small muted">Compare les listes chargées ici (${esc(A.envLabel())}) à une référence : un export CSV précédent (pour voir ce qui a changé depuis), ou les listes d'un autre profil chargées dans ce navigateur (par exemple TEST contre PRODUCTION).</p>
        <div class="row">
          <label class="btn">Comparer à un fichier CSV <input type="file" id="refDiffFile" accept=".csv,.txt" hidden></label>
          <label class="row" style="flex-direction:row;align-items:center;gap:6px">ou à un autre profil
            <select id="refDiffProfile"><option value="">— choisir —</option>${A.profilesList().map((n) => "real:" + n).concat(["demo"]).filter((mk) => mk !== A.modeKey())
              .map((mk) => `<option value="${esc(mk)}">${esc(mk === "demo" ? "Démonstration" : mk.slice(5))}</option>`).join("")}</select></label>
        </div>
        <div id="refDiff">${diffHtml()}</div>
      </div>

      <h2>Comparer à un référentiel Excel</h2>
      <div class="card">
        <p class="small muted">Importez le référentiel de la DAF (CSV exporté d'Excel, colonnes <code>name</code>, <code>description</code> et si possible <code>parent</code>) pour une dimension : l'outil compare à la liste chargée ici, puis prépare les lignes de renommage et d'ajout nécessaires. Rien n'est envoyé à OneStream : les lignes arrivent dans les onglets habituels, avec contrôle et dry run.</p>
        <div class="row">
          <label>Dimension <select id="refXlsDim">${c.dims.map((d) => `<option value="${esc(d.key)}" ${diffDim === d.key ? "selected" : ""} ${A.getSnapshot(d.key) ? "" : "disabled"}>${esc(d.dimType)} · ${esc(d.label)}${A.getSnapshot(d.key) ? "" : " (liste non chargée)"}</option>`).join("")}</select></label>
          <label class="btn">Choisir le fichier du référentiel <input type="file" id="refXlsFile" accept=".csv,.txt" hidden></label>
        </div>
      </div>`;
    bind();
  }

  function diffHtml() {
    if (!diff) return "";
    const n = (k) => diff.filter((x) => x.change === k).length;
    const LBL = { added: ["ok", "ajouté"], removed: ["err", "supprimé"], description: ["warn", "description"], parent: ["warn", "parent"] };
    return `<h3 style="margin-top:14px">Écarts : ${esc(diffLabel)} → ${esc(A.envLabel())}</h3>
      <div class="kpis">${[["added", "ajoutés"], ["removed", "supprimés"], ["description", "descriptions modifiées"], ["parent", "parents modifiés"]].map(([k, l]) => `<div class="kpi"><b>${n(k)}</b><span>${l}</span></div>`).join("")}</div>
      ${alignHtml()}
      ${diff.length ? `<div class="tablebox"><table><thead><tr><th>Dimension</th><th>Membre</th><th>Écart</th><th>Référence</th><th>Actuel</th></tr></thead><tbody>
        ${diff.slice(0, 1000).map((x) => `<tr><td class="mono small">${esc(x.dimension)}</td><td class="mono">${esc(x.name)}</td><td><span class="pill ${LBL[x.change][0]}">${LBL[x.change][1]}</span></td><td class="small old">${esc(x.before)}</td><td class="small new">${esc(x.after)}</td></tr>`).join("")}
      </tbody></table></div><button id="refDiffCsv">Télécharger les écarts (CSV)</button>` : '<div class="callout ok small">Aucun écart.</div>'}`;
  }

  /** Lignes de renommage et de creation qui alignent l'environnement courant sur la reference (descriptions et membres manquants). */
  function alignRows() {
    const out = { rename: new Map(), create: new Map(), parents: 0, extra: 0 };
    const dims = A.cfg().dims;
    for (const x of diff || []) {
      const d = dims.find((y) => C.fold(y.dimName) === C.fold(x.dimension));
      if (!d) continue;
      if (x.change === "parent") { out.parents++; continue; }
      if (x.change === "added") { out.extra++; continue; } // present ici seulement : jamais supprime par l'outil
      if (x.change === "description") { const r = out.rename.get(d.key) || { dim: d, rows: [] }; r.rows.push({ member: x.name, new_description: x.before, comment: "Alignement sur " + diffLabel }); out.rename.set(d.key, r); }
      if (x.change === "removed") {
        const proc = d.dimType === "Entity" ? "add_entity" : d.dimType === "Account" ? "add_account" : "add_member";
        const k = proc + "|" + d.key, r = out.create.get(k) || { dim: d, proc, rows: [] };
        r.rows.push({ name: x.name, description: x.before, parent: x.parent || "", comment: "Alignement sur " + diffLabel }); out.create.set(k, r);
      }
    }
    return out;
  }
  function alignHtml() {
    if (!diff || !diff.length) return "";
    const a = alignRows(), nRen = [...a.rename.values()].reduce((n, r) => n + r.rows.length, 0), nCre = [...a.create.values()].reduce((n, r) => n + r.rows.length, 0);
    if (!nRen && !nCre) return `<p class="small muted">Rien à préparer automatiquement (${a.parents} parent(s) différent(s), ${a.extra} membre(s) présent(s) ici seulement : l'outil ne les modifie ni ne les supprime).</p>`;
    return `<div class="callout small"><b>Aligner l'environnement actuel (${esc(A.envLabel())}) sur la référence « ${esc(diffLabel)} »</b> :
      ${nRen} renommage(s) de description, ${nCre} création(s) de membre manquant.<br>
      <span class="muted">Non traités : ${a.parents} parent(s) différent(s) (déplacement de membre, voir FN-09), ${a.extra} membre(s) présent(s) ici seulement (jamais supprimés).</span>
      <div class="row" style="margin-top:8px"><button class="primary" id="refAlign">Préparer ces lignes dans les onglets</button></div></div>`;
  }
  function doAlign() {
    const a = alignRows();
    const parts = [];
    a.rename.forEach(({ dim, rows }) => { const n = A.addDraftRows("rename", dim, rows, "Alignement sur " + diffLabel); if (n) parts.push(`${n} renommage(s) · ${dim.label}`); });
    a.create.forEach(({ dim, proc, rows }) => { const n = A.addDraftRows(proc, dim, rows, "Alignement sur " + diffLabel); if (n) parts.push(`${n} création(s) · ${dim.label}`); });
    if (!parts.length) { A.toast("Ces lignes sont déjà dans les tableaux."); return; }
    A.toast("Lignes préparées : " + parts.join(" ; ") + ". Contrôlez-les, puis dry run.");
    const first = a.rename.size ? "rename" : [...a.create.values()][0].proc;
    A.showTab(first);
  }

  function bind() {
    $("refAll").onclick = readAll;
    $("refCsvAll").onclick = () => download("membres", loadedRows().map((r) => [r.dimType, r.dimension, r.label, r.name, r.description, r.parent, (r.others || []).join("|")]),
      ["dim_type", "dimension", "libelle_dimension", "name", "description", "parent", "autres_parents"]);
    $("refCsvMap").onclick = () => {
      const d = A.discovery();
      download("parametrage", d.mapping.map((m) => [m.cube, m.dimType, m.dimName, (d.dims.find((x) => x.name === m.dimName) || {}).description || ""])
        .concat(d.dims.filter((x) => !d.mapping.some((m) => m.dimName === x.name)).map((x) => ["", x.dimType, x.name, x.description])),
        ["cube", "type", "dimension", "description"]);
    };
    const p = panel();
    p.querySelectorAll("[data-read]").forEach((b) => (b.onclick = () => readDims([b.dataset.read])));
    p.querySelectorAll("[data-tree]").forEach((b) => (b.onclick = () => {
      const d = A.cfg().dims.find((x) => x.key === b.dataset.tree);
      A.treeModal(`Arborescence : ${d.label} (${d.dimName})`, A.getSnapshot(d.key).rows);
    }));
    p.querySelectorAll("[data-csv]").forEach((b) => (b.onclick = () => {
      const d = A.cfg().dims.find((x) => x.key === b.dataset.csv);
      download("liste-" + d.key, A.getSnapshot(d.key).rows.map((r) => [r.name, r.description, r.parent, (r.others || []).join("|")]), ["name", "description", "parent", "autres_parents"]);
    }));
    $("refDiffFile").onchange = async (e) => {
      const f = e.target.files[0];
      const parsed = C.CSV.parse(await A.readFileText(f));
      if (!parsed.header.includes("name") || !parsed.header.includes("dimension")) { A.toast("Fichier attendu : export « tous les membres » (colonnes dimension, name, description, parent)."); return; }
      diff = C.diffMembers(C.mergeParents(parsed.records.map((r) => ({ dimension: r.dimension, name: r.name, description: r.description || "", parent: r.parent || "", others: split(r.autres_parents) }))), loadedRows());
      diffLabel = f.name; render();
    };
    $("refDiffProfile").onchange = (e) => {
      const mk = e.target.value; if (!mk) return;
      const ref = rowsOfProfile(mk);
      if (!ref.length) { A.toast("Aucune liste chargée pour ce profil dans ce navigateur : connectez-vous d'abord à ce profil."); return; }
      const dimsHere = new Set(loadedRows().map((r) => C.fold(r.dimension)));
      diff = C.diffMembers(ref.filter((r) => dimsHere.has(C.fold(r.dimension))), loadedRows());
      diffLabel = mk === "demo" ? "Démonstration" : mk.slice(5); render();
    };
    if ($("refAlign")) $("refAlign").onclick = doAlign;
    $("refXlsFile").onchange = async (e) => {
      const f = e.target.files[0], key = $("refXlsDim").value, d = A.cfg().dims.find((x) => x.key === key), snap = d && A.getSnapshot(key);
      if (!d || !snap) { A.toast("Chargez d'abord la liste de cette dimension."); return; }
      const parsed = C.CSV.parse(await A.readFileText(f));
      if (!parsed.header.includes("name")) { A.toast("Le fichier doit avoir une colonne « name » (et « description », « parent »)."); return; }
      const ref = parsed.records.filter((r) => (r.name || "").trim()).map((r) => ({ dimension: d.dimName, name: r.name.trim(), description: r.description ?? "", parent: (r.parent ?? "").trim(), others: split(r.autres_parents) }));
      const hasDesc = parsed.header.includes("description"), hasParent = parsed.header.includes("parent");
      const here = snap.rows.map((r) => ({ dimension: d.dimName, name: r.name, description: r.description || "", parent: r.parent || "", others: r.others || [] }));
      diff = C.diffMembers(ref, here).filter((x) => (hasDesc || x.change !== "description") && (hasParent || x.change !== "parent"));
      diffLabel = f.name; diffDim = key; render();
      A.toast(`${ref.length} membre(s) dans le fichier, ${diff.length} écart(s) avec ${d.label}.`);
    };
    if ($("refDiffCsv")) $("refDiffCsv").onclick = () => download("ecarts", diff.map((x) => [x.dimension, x.name, x.change, x.before, x.after]), ["dimension", "name", "ecart", "reference", "actuel"]);
  }

  function download(name, rows, header) {
    const env = A.envLabel().replace(/[^\w-]+/g, "_");
    A.download(`${name}-${env}-${new Date().toISOString().slice(0, 10)}.csv`, C.CSV.stringify(header, rows));
  }

  async function readDims(keys) {
    if (busy) return;
    busy = true;
    const prog = (m) => { const el = $("refProgress"); if (el) el.innerHTML = '<span class="spinner"></span> ' + esc(m); };
    try {
      const cl = A.client(), c = A.cfg();
      for (const [i, key] of keys.entries()) {
        const d = c.dims.find((x) => x.key === key);
        prog(`Lecture ${i + 1} / ${keys.length} : ${d.label} (${d.dimName})…`);
        try {
          const rows = await C.extract(cl, c, key);
          if (rows.length) A.storeSnapshot(key, rows, "lus dans OneStream");
        } catch (e) { A.toast(`${d.label} : ${e.message}`); }
      }
    } catch (e) { A.toast(e.message); }
    busy = false; render();
  }
  async function readAll() {
    if (busy) return;
    busy = true; $("refAll").disabled = true;
    try {
      const cl = A.client();
      const prog = (m) => { const el = $("refProgress"); if (el) el.innerHTML = '<span class="spinner"></span> ' + esc(m); };
      A.setDiscovery(await C.discover(cl, A.cfg(), prog));
    } catch (e) { A.toast(e.message); busy = false; render(); return; }
    busy = false;
    await readDims(A.cfg().dims.map((d) => d.key));
    A.toast("Référentiel relu.");
  }

  A.registerPanel("referentiel", render);
})();
