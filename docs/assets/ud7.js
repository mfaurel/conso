// Outil de renommage UD7 : memes regles que osctl/changes.py (validate_ud7_rename).
(function () {
  const MAX_LEN = 500; // = max_description_length de config/settings.json
  const KEY = "conso.ud7.draft.v1";
  const $ = (id) => document.getElementById(id);

  let snapshot = null; // Map casefold -> {name, description}
  let rows = load();   // [{member, after, comment}]

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(rows)); }
  const fold = (s) => (s || "").trim().toLocaleLowerCase("fr");

  // ------------------------------------------------------------------ regles
  function checkText(v, field, required = true, max = MAX_LEN) {
    const out = [];
    if (v === "") { if (required) out.push(["error", `${field} vide.`]); return out; }
    if (v !== v.trim()) out.push(["error", `${field} : espace en début ou fin.`]);
    if (/[\u0000-\u001f\u007f-\u009f]/.test(v)) out.push(["error", `${field} : caractère de contrôle (retour ligne, tabulation…).`]);
    if (v.includes("  ")) out.push(["warning", `${field} : double espace.`]);
    if (v.length > max) out.push(["error", `${field} : ${v.length} caractères (max ${max}).`]);
    if (v.normalize("NFC") !== v) out.push(["warning", `${field} : accents en forme décomposée.`]);
    return out;
  }

  function evaluate() {
    const seen = new Map(), newOwner = new Map();
    return rows.map((r, i) => {
      const line = i + 2;
      const issues = [...checkText(r.member, "Membre", true, 100), ...checkText(r.after, "Nouvelle description")];
      const k = fold(r.member);
      if (k && seen.has(k)) issues.push(["error", `Membre déjà présent ligne ${seen.get(k)}.`]);
      else if (k) seen.set(k, line);
      let before = null;
      if (snapshot && k) {
        const s = snapshot.get(k);
        if (!s) issues.push(["error", "Membre absent du snapshot UD7."]);
        else {
          before = s.description;
          if (s.name !== r.member) issues.push(["warning", `Casse différente du nom OneStream : ${s.name}.`]);
        }
      }
      const nk = fold(r.after);
      if (nk) {
        if (newOwner.has(nk) && newOwner.get(nk) !== k) issues.push(["warning", `Même nouvelle description que ${newOwner.get(nk)}.`]);
        if (!newOwner.has(nk)) newOwner.set(nk, r.member);
        if (snapshot) {
          const clash = [];
          for (const [sk, s] of snapshot) if (sk !== k && fold(s.description) === nk) clash.push(s.name);
          if (clash.length) issues.push(["warning", `Description déjà portée par : ${clash.slice(0, 5).join(", ")}.`]);
        }
      }
      const hasErr = issues.some((x) => x[0] === "error");
      const status = hasErr ? "error" : before !== null && before === r.after ? "unchanged" : "would_update";
      return { line, member: r.member, before, after: r.after, comment: r.comment, status, issues };
    });
  }

  // ------------------------------------------------------------------ rendu
  const PILL = { would_update: ["ok", "à modifier"], unchanged: ["info", "inchangé"], error: ["err", "erreur"] };

  function render() {
    const ev = evaluate();
    const tb = $("rows");
    tb.innerHTML = "";
    ev.forEach((e, i) => {
      const tr = document.createElement("tr");
      const [cls, label] = PILL[e.status];
      const warn = e.issues.some((x) => x[0] === "warning");
      tr.innerHTML = `
        <td class="mono">${e.line}</td>
        <td><input data-i="${i}" data-f="member" value="${esc(rows[i].member)}"></td>
        <td class="small">${e.before === null ? '<span class="muted">—</span>' : `<span class="${e.status === "would_update" ? "diff-old" : ""}">${esc(e.before)}</span>`}</td>
        <td><input data-i="${i}" data-f="after" value="${esc(rows[i].after)}" class="${e.status === "would_update" ? "diff-new" : ""}"></td>
        <td><input data-i="${i}" data-f="comment" value="${esc(rows[i].comment)}"></td>
        <td><span class="pill ${cls}">${label}</span>${warn ? ' <span class="pill warn">!</span>' : ""}</td>
        <td class="small">${e.issues.map(([lvl, m]) => `<div style="color:var(--${lvl === "error" ? "err" : "warn"})">${esc(m)}</div>`).join("")}</td>
        <td><button data-del="${i}" title="Supprimer la ligne">✕</button></td>`;
      tb.appendChild(tr);
    });
    if (!ev.length) tb.innerHTML = `<tr><td colspan="8" class="muted">Aucune ligne. Importez un CSV, collez depuis Excel ou ajoutez une ligne.</td></tr>`;

    const count = (s) => ev.filter((e) => e.status === s).length;
    const nWarn = ev.reduce((n, e) => n + e.issues.filter((x) => x[0] === "warning").length, 0);
    $("kpis").innerHTML = [
      [ev.length, "lignes"], [count("would_update"), "à modifier"], [count("unchanged"), "inchangées"],
      [count("error"), "en erreur"], [nWarn, "avertissements"],
    ].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("");
    $("globalIssues").innerHTML = snapshot ? "" :
      `<div class="callout warn small">Pas de snapshot chargé : l'existence des membres et les valeurs actuelles seront vérifiées au dry run OneStream.</div>`;
    const blocked = count("error") > 0 || !ev.length;
    $("exportCsv").disabled = blocked;
    $("exportMsg").textContent = count("error") ? "Corriger les erreurs avant export." : "";
    return ev;
  }

  // ------------------------------------------------------------------ evenements
  $("rows").addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.i === undefined) return;
    rows[+t.dataset.i][t.dataset.f] = t.value;
    save();
  });
  $("rows").addEventListener("change", () => { render(); });
  $("rows").addEventListener("click", (e) => {
    const d = e.target.dataset.del;
    if (d !== undefined) { rows.splice(+d, 1); save(); render(); }
  });
  $("addRow").onclick = () => { rows.push({ member: "", after: "", comment: "" }); save(); render(); };
  $("clearAll").onclick = () => { if (rows.length && !window.confirm("Effacer toutes les lignes ?")) return; rows = []; save(); render(); };

  async function readFile(input) {
    const f = input.files[0];
    if (!f) return null;
    return CSV.parse(CSV.decode(await f.arrayBuffer()));
  }

  $("snapFile").onchange = async (e) => {
    const p = await readFile(e.target);
    if (!p) return;
    if (!p.header.includes("name") || !p.header.includes("description")) {
      $("snapInfo").className = "pill err"; $("snapInfo").textContent = "colonnes name;description attendues"; return;
    }
    snapshot = new Map();
    p.records.forEach((r) => r.name.trim() && snapshot.set(fold(r.name), { name: r.name.trim(), description: r.description }));
    $("snapInfo").className = "pill ok";
    $("snapInfo").textContent = `${snapshot.size} membres chargés`;
    render();
  };

  $("chgFile").onchange = async (e) => {
    const p = await readFile(e.target);
    if (!p) return;
    if (!p.header.includes("member") || !p.header.includes("new_description")) {
      alert("Colonnes attendues : member;new_description[;comment]"); return;
    }
    if (p.records.some((r) => r._extra)) alert("Attention : certaines lignes ont plus de colonnes que l'en-tête (séparateur dans une valeur ?).");
    rows = p.records.map((r) => ({ member: r.member, after: r.new_description, comment: r.comment || "" }));
    e.target.value = "";
    save(); render();
  };

  $("pasteAdd").onclick = () => {
    const text = $("paste").value;
    if (!text.trim()) return;
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
    const delim = CSV.delimiter(lines[0]);
    const add = lines
      .map((l) => l.split(delim))
      .filter((c) => !/^member$/i.test((c[0] || "").trim()))
      .map((c) => ({ member: c[0] ?? "", after: c[1] ?? "", comment: c.slice(2).join(" ") }));
    rows = $("pasteReplace").checked ? add : rows.concat(add);
    $("paste").value = "";
    save(); render();
  };

  $("exportCsv").onclick = () => {
    download("renames.csv", CSV.stringify(["member", "new_description", "comment"], rows.map((r) => [r.member, r.after, r.comment])));
  };
  $("exportPlan").onclick = () => {
    const ev = evaluate();
    const plan = {
      schema: "osctl.plan-preview/1", created_at: new Date().toISOString(), change_type: "ud7_rename",
      snapshot_used: !!snapshot, note: "Aperçu navigateur : le plan de référence est celui produit par le workflow.",
      items: ev.map((e) => ({ ...e, issues: e.issues.map(([level, message]) => ({ level, message })) })),
    };
    download("plan-apercu.json", JSON.stringify(plan, null, 2), "application/json");
  };
  $("copyMd").onclick = async () => {
    const ev = evaluate();
    const md = ["| Ligne | Membre | Avant | Après | Statut |", "|---|---|---|---|---|",
      ...ev.map((e) => `| ${e.line} | ${e.member} | ${e.before ?? "-"} | ${e.after} | ${e.status} |`)].join("\n");
    await navigator.clipboard.writeText(md);
    $("exportMsg").textContent = "Récapitulatif copié.";
  };

  $("lnkUpload").href = REPO + "/upload/main/data/ud7";
  $("lnkAction").href = REPO + "/actions/workflows/onestream-change.yml";
  render();
})();
