/* =====================================================================================
 * OSCore : logique de l'outil OneStream (sans interface).
 * - lecture / ecriture CSV (Excel francais : ; et Windows-1252 acceptes)
 * - controles de chaque processus (renommage, ajout d'entites, ajout de comptes)
 * - plan avant / apres avec empreinte SHA-256
 * - dialogue avec OneStream : via le relais local, en direct, ou en demonstration
 * - journal de chaque execution
 * Ce fichier est teste par tests/core.test.mjs (node --test).
 * ===================================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OSCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ------------------------------------------------------------------ parametres par defaut
  const DEFAULT_CONFIG = {
    name: "Test",
    isProd: false,
    baseUrl: "",
    appName: "",
    apiPath: "/OneStreamApi",
    webServerUrl: "",
    apiVersion: "7.2.0",
    authType: "pat", // pat | bearer | cookie
    transport: "relay", // relay | direct
    sequenceName: "OS_MetadataSync",
    logTable: "XFC_MetadataSyncLog",
    chunkSize: 100,
    maxDescriptionLength: 500,
    // Origine des dimensions proposees dans les formulaires :
    //   auto   : lues dans OneStream a chaque connexion (rien n'est saisi en dur) ;
    //   manual : liste ci-dessous, en secours si la lecture automatique n'est pas possible.
    dimSource: "auto",
    dims: [],
    // Requetes de lecture du parametrage (base Application, lecture seule). Les noms de tables et de
    // colonnes sont ceux de OneStream 8.x / 9.x : a valider avec l'administrateur, modifiables ici.
    discoverySql: {
      dims: "SELECT d.DimTypeId, d.Name, d.Description, (SELECT COUNT(*) FROM Member m WHERE m.DimId = d.DimId) AS MemberCount FROM Dim d ORDER BY d.DimTypeId, d.Name",
      cubes: "SELECT c.Name, c.Description FROM Cube c ORDER BY c.Name",
      cubeDims: "SELECT c.Name AS CubeName, cd.ScenarioTypeId, cd.DimTypeId, d.Name AS DimName FROM CubeDim cd JOIN Cube c ON c.CubeId = cd.CubeId JOIN Dim d ON d.DimId = cd.DimId",
      scenarios: "SELECT m.Name, m.Description FROM Member m JOIN Dim d ON d.DimId = m.DimId WHERE d.DimTypeId = 3 ORDER BY m.Name",
    },
    // Consolidation automatique : sequence Data Management a lancer et ce qu'elle consolide.
    conso: {
      sequenceName: "OS_ConsoAuto",
      cube: "", entity: "", scenario: "", period: "M-1", calcType: "Consolidate",
      checks: [
        { label: "Bilan équilibré (actif - passif)", script: "", expected: "0", tolerance: "1" },
        { label: "Écarts interco résiduels", script: "", expected: "0", tolerance: "1" },
      ],
      schedule: { enabled: false, slots: ["07:00", "13:00", "18:00", "22:00"], days: [1, 2, 3, 4, 5], graceMin: 20, skipDates: [] },
      pollSec: 30, timeoutMin: 180,
    },
    consolidationMethods: ["FullConsolidation", "Holding", "Equity", "Proportional", "Custom"],
    accountTypes: ["Asset", "Liability", "Equity", "Revenue", "Expense", "Flow", "Balance",
      "BalanceRecurring", "NonFinancial", "DynamicCalc", "Group"],
  };

  // Types de dimensions geres par la regle OneStream, et prefixe de filtre de membres
  const DIM_TYPES = { Entity: "E", Account: "A", Flow: "F", UD1: "U1", UD2: "U2", UD3: "U3", UD4: "U4",
    UD5: "U5", UD6: "U6", UD7: "U7", UD8: "U8" };
  const defaultFilter = (dimType) => `${DIM_TYPES[dimType] || "U7"}#Root.Descendants`;
  const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CNY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF",
    "RON", "BGN", "TRY", "MAD", "TND", "DZD", "XOF", "XAF", "ZAR", "BRL", "MXN", "ARS", "CLP", "COP", "INR", "SGD",
    "HKD", "KRW", "TWD", "THB", "MYR", "IDR", "PHP", "VND", "AED", "SAR", "QAR", "ILS", "EGP", "NZD", "RUB", "UAH"];

  /** Met a niveau une configuration (anciennes versions : dims en objet) et complete les valeurs manquantes. */
  function normalizeConfig(c) {
    c = c || {};
    const def = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    const out = Object.assign(def, c);
    out.discoverySql = Object.assign({}, def.discoverySql, c.discoverySql || {});
    out.conso = Object.assign({}, DEFAULT_CONFIG.conso, JSON.parse(JSON.stringify(c.conso || {})));
    out.conso.schedule = Object.assign({}, DEFAULT_CONFIG.conso.schedule, (c.conso || {}).schedule || {});
    if (!Array.isArray(out.conso.checks)) out.conso.checks = [];
    // anciens profils : dimensions saisies a la main, sans choix de source
    if (c.dimSource === undefined && Array.isArray(c.dims) && c.dims.length) out.dimSource = "manual";
    if (c.dimSource === undefined && c.dims && !Array.isArray(c.dims)) out.dimSource = "manual";
    if (out.dims && !Array.isArray(out.dims)) {
      out.dims = Object.entries(out.dims).map(([k, d]) => ({ key: k.toLowerCase(), label: k, dimType: d.dimType, dimName: d.dimName, filter: d.filter }));
    }
    const seen = new Set();
    out.dims = (out.dims || []).filter((d) => d && DIM_TYPES[d.dimType] && d.dimName).map((d, i) => {
      let key = String(d.key || d.dimName).toLowerCase().replace(/[^a-z0-9_-]+/g, "_") || "dim" + i;
      while (seen.has(key)) key += "_";
      seen.add(key);
      return { key, label: d.label || d.dimName, dimType: d.dimType, dimName: d.dimName, filter: d.filter || defaultFilter(d.dimType),
        description: d.description || "", cubes: Array.isArray(d.cubes) ? d.cubes : [], memberCount: d.memberCount ?? null };
    });
    return out;
  }
  const findDim = (cfg, key) => (cfg.dims || []).find((d) => d.key === key) || null;
  /** Dimensions utilisables par un processus (selon son type de dimension). */
  const dimsFor = (processId, cfg) => (cfg.dims || []).filter((d) => PROCESSES[processId].dimTypes.includes(d.dimType));

  // ------------------------------------------------------------------ CSV
  const CSV = {
    decode(buffer) {
      try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, ""); }
      catch (e) { return new TextDecoder("windows-1252").decode(buffer); }
    },
    delimiter(firstLine) {
      const c = { ";": 0, ",": 0, "\t": 0 };
      for (const ch of firstLine || "") if (ch in c) c[ch]++;
      const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
      return best[1] ? best[0] : ";";
    },
    /** Retourne { header: [...minuscules], records: [{_line, _extra, col: val}] } */
    parse(text) {
      text = String(text || "").replace(/^\uFEFF/, "");
      const delim = this.delimiter(text.split(/\r?\n/)[0]);
      const rows = [];
      let row = [], field = "", q = false, line = 1, rowLine = 1;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (q) {
          if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
          else if (ch === '"') q = false;
          else { if (ch === "\n") line++; field += ch; }
        } else if (ch === '"') q = true;
        else if (ch === delim) { row.push(field); field = ""; }
        else if (ch === "\n" || ch === "\r") {
          if (ch === "\r" && text[i + 1] === "\n") i++;
          row.push(field); rows.push({ cells: row, line: rowLine });
          row = []; field = ""; line++; rowLine = line;
        } else field += ch;
      }
      if (field !== "" || row.length) { row.push(field); rows.push({ cells: row, line: rowLine }); }
      const nonEmpty = rows.filter((r) => r.cells.some((c) => c.trim() !== ""));
      if (!nonEmpty.length) return { header: [], records: [], delim };
      const header = nonEmpty[0].cells.map((h) => h.trim().toLowerCase());
      const records = nonEmpty.slice(1).map((r) => {
        const o = { _line: r.line, _extra: r.cells.length > header.length };
        header.forEach((h, i) => (o[h] = r.cells[i] == null ? "" : r.cells[i]));
        return o;
      });
      return { header, records, delim };
    },
    stringify(header, rows, delim = ";") {
      const esc = (v) => {
        v = v == null ? "" : String(v);
        return /[";,\t\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      };
      return "\uFEFF" + [header, ...rows].map((r) => r.map(esc).join(delim)).join("\r\n") + "\r\n";
    },
  };

  // ------------------------------------------------------------------ SHA-256 (pur JS : fonctionne aussi en file://)
  function sha256(str) {
    const bytes = new TextEncoder().encode(str);
    const K = [], H = [];
    let n = 2, found = 0;
    const isPrime = (x) => { for (let d = 2; d * d <= x; d++) if (x % d === 0) return false; return true; };
    while (found < 64) {
      if (isPrime(n)) {
        if (found < 8) H[found] = (Math.pow(n, 1 / 2) * 4294967296) | 0;
        K[found] = (Math.pow(n, 1 / 3) * 4294967296) | 0;
        found++;
      }
      n++;
    }
    const l = bytes.length, withPad = ((l + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(withPad);
    buf.set(bytes); buf[l] = 0x80;
    const bits = l * 8;
    const dv = new DataView(buf.buffer);
    dv.setUint32(withPad - 4, bits >>> 0);
    dv.setUint32(withPad - 8, Math.floor(bits / 4294967296));
    const W = new Int32Array(64);
    const rotr = (x, r) => (x >>> r) | (x << (32 - r));
    for (let off = 0; off < withPad; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getInt32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  }

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // ------------------------------------------------------------------ controles unitaires
  const fold = (s) => String(s || "").trim().toLocaleLowerCase("fr");
  const NEW_NAME_RE = /^[A-Za-z0-9_.\-]{1,100}$/;
  const CURRENCY_RE = /^[A-Z]{3}$/;
  const TRUE_V = ["true", "vrai", "oui", "yes", "1", "o", "y"];
  const FALSE_V = ["false", "faux", "non", "no", "0", "n", ""];

  function checkText(v, label, opts) {
    const o = Object.assign({ required: true, max: 500 }, opts);
    const out = [];
    v = v == null ? "" : String(v);
    if (v === "") { if (o.required) out.push(["error", `${label} vide.`]); return out; }
    if (v !== v.trim()) out.push(["error", `${label} : espace en début ou en fin (rien n'est corrigé automatiquement).`]);
    if (/[\u0000-\u001f\u007f-\u009f]/.test(v)) out.push(["error", `${label} : caractère invisible (retour à la ligne, tabulation…).`]);
    if (v.includes("  ")) out.push(["warning", `${label} : double espace.`]);
    if (v.length > o.max) out.push(["error", `${label} : ${v.length} caractères (maximum ${o.max}).`]);
    if (v.normalize("NFC") !== v) out.push(["warning", `${label} : accents mal encodés (copier-coller depuis un PDF ?).`]);
    return out;
  }
  function parseBool(v) {
    v = String(v || "").trim().toLowerCase();
    if (TRUE_V.includes(v)) return true;
    if (FALSE_V.includes(v)) return false;
    return null;
  }
  function parsePct(v) {
    v = String(v || "").trim().replace(",", ".").replace(/%$/, "").trim();
    if (v === "") return 100;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // ------------------------------------------------------------------ processus
  // Chaque processus decrit ses colonnes (= modele CSV) et sa fonction de controle.
  const PROCESSES = {
    rename: {
      id: "rename",
      label: "Renommage de descriptions",
      dimTypes: Object.keys(DIM_TYPES),
      op: "UpdateDescription",
      columns: [
        { key: "member", label: "Membre", required: true, width: "20%", kind: "member" },
        { key: "new_description", label: "Nouvelle description", required: true },
        { key: "comment", label: "Commentaire", width: "14%" },
      ],
      validate: validateRename,
      template: [["UD7_CAPEX", "Investissements (CAPEX)", "Harmonisation des libellés"]],
    },
    add_entity: {
      id: "add_entity",
      label: "Ajout d'entités",
      dimTypes: ["Entity"],
      op: "AddMember",
      columns: [
        { key: "name", label: "Code entité", required: true },
        { key: "description", label: "Description", required: true },
        { key: "parent", label: "Parent", required: true, kind: "parent" },
        { key: "currency", label: "Devise", required: true, width: "90px", kind: "select", options: () => CURRENCIES, default: "EUR" },
        { key: "ownership_pct", label: "% détention", width: "80px", placeholder: "100" },
        { key: "consolidation_pct", label: "% conso", width: "80px", placeholder: "100" },
        { key: "method", label: "Méthode", kind: "select", options: (cfg) => cfg.consolidationMethods, default: "FullConsolidation" },
        { key: "is_ic", label: "IC", width: "80px", kind: "select", options: () => ["oui", "non"], default: "non" },
        { key: "comment", label: "Commentaire" },
      ],
      validate: (rows, snap, cfg) => validateNewMembers(rows, snap, cfg, entityChecks),
      template: [["FR_NEWCO", "NewCo SAS", "FR_HOLDING", "EUR", "100", "100", "FullConsolidation", "oui", "Création filiale"]],
    },
    add_account: {
      id: "add_account",
      label: "Ajout de comptes",
      dimTypes: ["Account"],
      op: "AddMember",
      columns: [
        { key: "name", label: "Code compte", required: true },
        { key: "description", label: "Description", required: true },
        { key: "parent", label: "Parent", required: true, kind: "parent" },
        { key: "account_type", label: "Type", required: true, kind: "select", options: (cfg) => cfg.accountTypes },
        { key: "is_ic", label: "IC", width: "80px", kind: "select", options: () => ["oui", "non"], default: "non" },
        { key: "comment", label: "Commentaire" },
      ],
      validate: (rows, snap, cfg) => validateNewMembers(rows, snap, cfg, accountChecks),
      template: [["6015000", "Achats de prestations intragroupe", "60_ACHATS", "Expense", "oui", "Nouveau compte IC"]],
    },
    add_member: {
      id: "add_member",
      label: "Ajout de membres (autres dimensions)",
      dimTypes: ["Flow", "UD1", "UD2", "UD3", "UD4", "UD5", "UD6", "UD7", "UD8"],
      op: "AddMember",
      columns: [
        { key: "name", label: "Code membre", required: true },
        { key: "description", label: "Description", required: true },
        { key: "parent", label: "Parent", required: true, kind: "parent" },
        { key: "comment", label: "Commentaire" },
      ],
      validate: (rows, snap, cfg) => validateNewMembers(rows, snap, cfg, () => ({ props: {}, issues: [] })),
      template: [["UD7_PROJ01", "Projet de transformation 01", "Root", "Nouveau projet"]],
    },
  };

  /** rows : [{...colonnes}] ; numero de ligne CSV = index + 2 (ligne 1 = en-tete) */
  /** Index « description repliee -> membres » d'une liste : calcule une fois par liste (une liste lue ne change plus). */
  const descCache = new WeakMap();
  function descIndex(snapshot) {
    let idx = descCache.get(snapshot);
    if (!idx) {
      idx = new Map();
      for (const [key, m] of snapshot) { const d = fold(m.description); if (!d) continue; if (!idx.has(d)) idx.set(d, []); idx.get(d).push({ key, name: m.name }); }
      descCache.set(snapshot, idx);
    }
    return idx;
  }
  function validateRename(rows, snapshot, cfg) {
    const max = cfg.maxDescriptionLength;
    const seen = new Map(), newOwner = new Map();
    return rows.map((r, i) => {
      const line = i + 2, member = r.member || "", after = r.new_description || "";
      const issues = [...checkText(member, "Membre", { max: 100 }), ...checkText(after, "Nouvelle description", { max })];
      const k = fold(member);
      if (k && seen.has(k)) issues.push(["error", `Membre déjà présent ligne ${seen.get(k)}.`]);
      else if (k) seen.set(k, line);
      let before = null, canonical = member;
      if (snapshot && k) {
        const s = snapshot.get(k);
        if (!s) issues.push(["error", "Membre introuvable dans la liste actuelle (faute de frappe ? liste à relire ?)."]);
        else {
          before = s.description; canonical = s.name;
          if (s.name !== member) issues.push(["warning", `Majuscules/minuscules différentes du nom OneStream : ${s.name}.`]);
        }
      }
      const nk = fold(after);
      if (nk) {
        if (newOwner.has(nk) && newOwner.get(nk) !== k) issues.push(["warning", `Même nouvelle description qu'une autre ligne.`]);
        if (!newOwner.has(nk)) newOwner.set(nk, k);
        if (snapshot) {
          const clash = (descIndex(snapshot).get(nk) || []).filter((x) => x.key !== k).map((x) => x.name);
          if (clash.length) issues.push(["warning", `Description déjà portée par : ${clash.slice(0, 5).join(", ")}.`]);
        }
      }
      const hasErr = issues.some((x) => x[0] === "error");
      const status = hasErr ? "error" : before !== null && before === after ? "unchanged" : "would_update";
      return { line, op: "UpdateDescription", member: canonical, field: "Description", before, after,
        parent: null, props: null, comment: r.comment || "", status, issues };
    });
  }

  function entityChecks(r, cfg) {
    const out = [];
    const currency = String(r.currency || "").trim().toUpperCase();
    if (!CURRENCY_RE.test(currency)) out.push(["error", "Devise : 3 lettres ISO attendues (EUR, USD…)."]);
    const own = parsePct(r.ownership_pct), cons = parsePct(r.consolidation_pct);
    [["% détention", own], ["% consolidation", cons]].forEach(([label, v]) => {
      if (v === null || v < 0 || v > 100) out.push(["error", `${label} : nombre entre 0 et 100 attendu.`]);
      else if (v !== 100) out.push(["warning", `${label} = ${v} : hors périmètre « détenu à 100 % », vérifier les minoritaires.`]);
    });
    const method = String(r.method || "").trim() || "FullConsolidation";
    if (!cfg.consolidationMethods.includes(method)) out.push(["error", `Méthode inconnue : ${method}.`]);
    const ic = parseBool(r.is_ic);
    if (ic === null) out.push(["error", "IC : oui ou non attendu."]);
    return { props: { Currency: currency, OwnershipPct: own, ConsolidationPct: cons, Method: method, IsIC: !!ic }, issues: out };
  }
  function accountChecks(r, cfg) {
    const out = [];
    const t = String(r.account_type || "").trim();
    if (!cfg.accountTypes.includes(t)) out.push(["error", `Type de compte inconnu « ${t} ». Attendus : ${cfg.accountTypes.join(", ")}.`]);
    const ic = parseBool(r.is_ic);
    if (ic === null) out.push(["error", "IC : oui ou non attendu."]);
    return { props: { AccountType: t, IsIC: !!ic }, issues: out };
  }

  function validateNewMembers(rows, snapshot, cfg, extra) {
    const created = new Map();
    return rows.map((r, i) => {
      const line = i + 2, name = r.name || "", parent = r.parent || "";
      const issues = [...checkText(name, "Code", { max: 100 }), ...checkText(r.description || "", "Description", { max: cfg.maxDescriptionLength }),
        ...checkText(parent, "Parent", { max: 100 })];
      if (name && !NEW_NAME_RE.test(name)) issues.push(["error", "Code : lettres sans accent, chiffres, _ . - uniquement (100 max)."]);
      const k = fold(name), pk = fold(parent);
      if (k && created.has(k)) issues.push(["error", `Code déjà créé ligne ${created.get(k)}.`]);
      if (snapshot && k && snapshot.has(k)) issues.push(["error", "Ce membre existe déjà dans OneStream."]);
      if (snapshot && pk && !snapshot.has(pk) && !created.has(pk)) issues.push(["error", "Parent introuvable (ni dans OneStream, ni créé plus haut dans la liste)."]);
      const ex = extra(r, cfg);
      issues.push(...ex.issues);
      if (k && !created.has(k)) created.set(k, line);
      const hasErr = issues.some((x) => x[0] === "error");
      return { line, op: "AddMember", member: name, field: "Membre", before: null, after: r.description || "",
        parent, props: ex.props, comment: r.comment || "", status: hasErr ? "error" : "would_create", issues };
    });
  }

  /** Construit le plan d'un processus. snapshot : Map(fold(nom) -> {name, description, parent}) ou null */
  function buildPlan(processId, rows, snapshot, cfg, dimKey) {
    const proc = PROCESSES[processId];
    const dim = findDim(cfg, dimKey) || dimsFor(processId, cfg)[0];
    if (!dim) throw new Error(`Aucune dimension configurée pour « ${proc.label} ».`);
    const items = proc.validate(rows, snapshot, cfg);
    const general = [];
    if (!rows.length) general.push(["error", "Aucune ligne."]);
    if (!snapshot) general.push(["warning", "Liste actuelle non chargée : existence et valeurs actuelles seront vérifiées seulement au dry run OneStream."]);
    const summary = {};
    items.forEach((it) => (summary[it.status] = (summary[it.status] || 0) + 1));
    const all = items.flatMap((it) => it.issues).concat(general);
    const plan = {
      schema: "osoutil.plan/1", createdAt: new Date().toISOString(), process: processId,
      dimKey: dim.key, dimType: dim.dimType, dimName: dim.dimName, snapshotUsed: !!snapshot,
      items, general, summary,
      errors: all.filter((x) => x[0] === "error").length,
      warnings: all.filter((x) => x[0] === "warning").length,
    };
    plan.hash = planHash(plan);
    return plan;
  }
  function planHash(plan) {
    const core = { process: plan.process, dimType: plan.dimType, dimName: plan.dimName,
      items: plan.items.map((it) => [it.line, it.op, it.member, it.before, it.after, it.parent, it.props, it.status]) };
    return sha256(JSON.stringify(core));
  }
  const ACTIONABLE = ["would_update", "would_create"];
  const FINAL_OK = ["would_update", "would_create", "updated", "created", "unchanged"];

  function snapshotFromRows(rows) {
    const m = new Map();
    rows.forEach((r) => {
      const name = String(r.name || r.member || r.membername || "").trim();
      if (name) m.set(fold(name), { name, description: r.description ?? r.beforevalue ?? "", parent: r.parent ?? r.aftervalue ?? "", others: Array.isArray(r.others) ? r.others : [] });
    });
    return m;
  }

  // ------------------------------------------------------------------ client OneStream
  class OneStreamError extends Error {}

  function explainHttp(status, text) {
    if (status === 401) return "Clé refusée (401) : jeton expiré, mal copié, ou mauvais type d'authentification.";
    if (status === 403) return "Accès refusé (403) : l'utilisateur n'a pas les droits nécessaires dans OneStream.";
    if (status === 404) return "Adresse introuvable (404) : vérifier l'URL, le chemin API et la version d'API.";
    if (status === 400 && /api-version/i.test(text || "")) return "Version d'API refusée : essayer 7.2.0 puis 5.2.0.";
    return `Erreur HTTP ${status} : ${String(text || "").slice(0, 300)}`;
  }

  /**
   * transportFn(request) -> Promise<{status, text}> ; request = {url, method, headers, body}
   * Le secret n'est jamais journalise.
   */
  function makeClient(cfg, secret, transportFn) {
    const base = cfg.baseUrl.replace(/\/+$/, "");
    const webServerUrl = cfg.webServerUrl || base + "/OneStreamWeb";
    function headers() {
      const h = { "Content-Type": "application/json", Accept: "application/json" };
      if (cfg.authType === "cookie") h["Cookie"] = secret;
      else h["Authorization"] = "Bearer " + secret;
      return h;
    }
    async function post(endpoint, body) {
      const url = `${base}${cfg.apiPath}/api/${endpoint}?api-version=${encodeURIComponent(cfg.apiVersion)}`;
      const res = await transportFn({ url, method: "POST", headers: headers(), body: JSON.stringify(body) });
      if (res.status >= 400 || res.status === 0) throw new OneStreamError(res.status === 0 ? res.text : explainHttp(res.status, res.text));
      try { return JSON.parse(res.text); } catch (e) { return res.text; }
    }
    const baseBody = () => ({ BaseWebServerUrl: webServerUrl, ApplicationName: cfg.appName });
    return {
      async executeSequence(subst, sequenceName) {
        const pairs = Object.entries(subst).map(([k, v]) => {
          const s = String(v ?? "");
          if (/[,=]/.test(s)) throw new OneStreamError(`Valeur interdite pour ${k}`);
          return `${k}=${s}`;
        }).join(", ");
        return post("DataManagement/ExecuteSequence", Object.assign(baseBody(),
          { SequenceName: sequenceName || cfg.sequenceName, CustomSubstVarsAsCommaSeparatedPairs: pairs }));
      },
      async sqlQuery(sql) {
        const data = await post("DataProvider/GetAdoDataSetForSqlCommand", Object.assign(baseBody(),
          { SqlQuery: sql, DbLocation: "Application", CustomSubstVarsAsCommaSeparatedPairs: "" }));
        if (Array.isArray(data)) return data;
        if (data && typeof data === "object") for (const v of Object.values(data)) if (Array.isArray(v)) return v;
        return [];
      },
    };
  }

  function newRunId(prefix) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    const rnd = Math.random().toString(36).slice(2, 6);
    return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${rnd}`;
  }

  async function readLog(client, cfg, runId, mode) {
    const sql = `SELECT RunId, Mode, LineNo, MemberName, BeforeValue, AfterValue, Status, Message, UserName, LoggedAt ` +
      `FROM ${safeIdent(cfg.logTable)} WHERE RunId = '${String(runId).replace(/[^\w-]/g, "")}' AND Mode = '${String(mode).replace(/\W/g, "")}' ORDER BY LogId`;
    return client.sqlQuery(sql);
  }

  /** Test de bout en bout : la regle repond "pong" dans la table de journal. */
  async function ping(client, cfg) {
    const runId = newRunId("ping");
    const d = (cfg.dims || [])[0] || { dimType: "UD7", dimName: "-" };
    await client.executeSequence({ RunId: runId, Mode: "Ping", ChangeType: "ping", DimType: d.dimType, DimName: d.dimName, Chunk: 0, Payload: "" });
    const rows = await readLog(client, cfg, runId, "Ping");
    return { ok: rows.some((r) => r.Status === "pong"), rows, runId, identity: identityFromPing(rows) };
  }

  /** Identite renvoyee par la regle (mode Ping) : une ligne "info" par propriete. */
  function identityFromPing(rows) {
    const info = {};
    (rows || []).forEach((r) => { if (r.Status === "info" && r.MemberName) info[r.MemberName] = r.AfterValue == null ? "" : String(r.AfterValue); });
    const pong = (rows || []).find((r) => r.Status === "pong") || {};
    const bool = (v) => (v == null || v === "" ? null : /^(true|vrai|oui|1)$/i.test(v));
    return {
      user: info.UserName || pong.UserName || "",
      fullName: info.FullName || "",
      email: info.Email || "",
      app: info.AppName || "",
      groups: (info.Groups || "").split(/\s*;\s*/).filter(Boolean),
      canApply: bool(info.CanApply),
      canConso: bool(info.CanConso),
      server: info.ServerVersion || "",
      ruleVersion: info.RuleVersion || "",
    };
  }

  /** Incoherences entre la cle utilisee et le contexte (profil, poste, nom saisi). */
  function identityWarnings(id, ctx) {
    const w = [];
    if (!id) return w;
    const norm = (x) => fold(x).replace(/[^a-z0-9]/g, "");
    if (id.app && ctx.appName && norm(id.app) !== norm(ctx.appName))
      w.push(["error", `OneStream répond pour l'application « ${id.app} » alors que le profil vise « ${ctx.appName} » : la clé ne correspond pas à cet environnement.`]);
    const login = String(id.user || "").split("\\").pop().split("@")[0];
    if (ctx.windowsUser && login) {
      const a = norm(login), b = norm(ctx.windowsUser);
      if (a && b && !a.includes(b) && !b.includes(a))
        w.push(["warning", `Utilisateur OneStream « ${id.user} » différent de la session Windows « ${ctx.windowsUser} » : vérifiez que la clé est bien la vôtre.`]);
    }
    if (ctx.actor && (id.fullName || id.user)) {
      const hay = fold([id.fullName, id.user, id.email].join(" "));
      const tokens = fold(ctx.actor).split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
      if (tokens.length && !tokens.every((t) => hay.includes(t)))
        w.push(["warning", `Le nom saisi pour le journal (« ${ctx.actor} ») ne correspond pas à l'utilisateur OneStream (${id.fullName || id.user}).`]);
    }
    if (id.canApply === false) w.push(["info", "Ce compte peut lire et faire des dry runs, mais pas appliquer (droits définis dans la règle OneStream)."]);
    return w;
  }

  // ------------------------------------------------------------------ decouverte du parametrage
  // Identifiants des types de dimension dans la base Application (colonne DimTypeId). A valider.
  const DIM_TYPE_BY_ID = { 0: "Entity", 1: "Parent", 2: "Consolidation", 3: "Scenario", 4: "Time", 5: "View", 6: "Account",
    7: "Flow", 8: "Origin", 9: "IC", 10: "UD1", 11: "UD2", 12: "UD3", 13: "UD4", 14: "UD5", 15: "UD6", 16: "UD7", 17: "UD8" };
  const DIM_ORDER = ["Entity", "Account", "Flow", "UD1", "UD2", "UD3", "UD4", "UD5", "UD6", "UD7", "UD8"];
  const SYSTEM_DIM_RE = /^Root.*Dim$/i;
  function dimTypeOf(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (/^\d+$/.test(s)) return DIM_TYPE_BY_ID[s] || null;
    return Object.values(DIM_TYPE_BY_ID).find((t) => t.toLowerCase() === s.toLowerCase()) || null;
  }
  const col = (r, ...names) => {
    for (const n of names) for (const k of Object.keys(r || {})) if (k.toLowerCase() === n.toLowerCase()) return r[k];
    return undefined;
  };

  /** Les requetes de lecture viennent d'une configuration importable : une seule instruction SELECT, rien d'autre. */
  const FORBIDDEN_SQL = /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|GRANT|REVOKE|DENY|INTO|OPENROWSET|OPENQUERY|OPENDATASOURCE|BULK|SHUTDOWN|BACKUP|RESTORE|WAITFOR|DBCC)\b|xp_|sp_/i;
  function safeSelect(sql, label) {
    const s = String(sql || "").trim();
    if (!/^SELECT\s/i.test(s) || s.includes(";") || s.includes("--") || s.includes("/*") || FORBIDDEN_SQL.test(s))
      throw new OneStreamError(`Requête « ${label} » refusée : une seule instruction SELECT est permise (pas de « ; », de commentaire ni de mot-clé de modification).`);
    return s;
  }
  /** Nom de table utilise dans les requetes : identifiant simple (ex. XFC_MetadataSyncLog ou dbo.XFC_MetadataSyncLog). */
  function safeIdent(name) {
    if (!/^[A-Za-z_]\w{0,127}(\.[A-Za-z_]\w{0,127})?$/.test(String(name || "")))
      throw new OneStreamError(`Nom de table de journal invalide : « ${name} ». Lettres, chiffres et _ seulement.`);
    return name;
  }

  /** Lit dimensions, cubes, affectations cube / dimension et scenarios. Rien n'est enregistre en dur. */
  async function discover(client, cfg, onProgress) {
    const q = cfg.discoverySql || {};
    const out = { at: new Date().toISOString(), dims: [], cubes: [], mapping: [], scenarios: [], warnings: [] };
    const run = async (label, sql) => {
      if (!sql) return [];
      if (onProgress) onProgress(`Lecture : ${label}…`);
      try { return await client.sqlQuery(safeSelect(sql, label)); } catch (e) { out.warnings.push(`${label} : ${e.message}`); return null; }
    };
    const dims = await run("dimensions", q.dims);
    if (dims === null) throw new OneStreamError("Impossible de lire la liste des dimensions. " + out.warnings[0] +
      " Vérifiez avec l'administrateur la requête « dimensions » des paramètres avancés.");
    out.dims = dims.map((r) => ({ dimType: dimTypeOf(col(r, "DimTypeId", "DimType")), name: String(col(r, "Name", "DimName") ?? "").trim(),
      description: String(col(r, "Description") ?? "").trim(), memberCount: col(r, "MemberCount") == null ? null : Number(col(r, "MemberCount")), cubes: [] }))
      .filter((d) => d.name && d.dimType);
    out.cubes = ((await run("cubes", q.cubes)) || []).map((r) => ({ name: String(col(r, "Name", "CubeName") ?? "").trim(), description: String(col(r, "Description") ?? "").trim() })).filter((c) => c.name);
    const seen = new Set();
    out.mapping = ((await run("dimensions de chaque cube", q.cubeDims)) || []).map((r) => ({ cube: String(col(r, "CubeName", "Cube") ?? "").trim(),
      dimType: dimTypeOf(col(r, "DimTypeId", "DimType")), dimName: String(col(r, "DimName") ?? "").trim(), scenarioType: String(col(r, "ScenarioTypeId", "ScenarioType") ?? "") }))
      .filter((m) => { const k = `${m.cube}|${m.dimType}|${m.dimName}`; if (!m.cube || !m.dimType || !m.dimName || seen.has(k)) return false; seen.add(k); return true; });
    out.mapping.forEach((m) => { const d = out.dims.find((x) => fold(x.name) === fold(m.dimName)); if (d && !d.cubes.includes(m.cube)) d.cubes.push(m.cube); });
    out.scenarios = ((await run("scénarios", q.scenarios)) || []).map((r) => ({ name: String(col(r, "Name") ?? "").trim(), description: String(col(r, "Description") ?? "").trim() })).filter((x) => x.name);
    return out;
  }

  /** Dimensions modifiables par l'outil, deduites de la lecture : libelle = description OneStream. */
  function dimsFromDiscovery(disc) {
    if (!disc || !Array.isArray(disc.dims)) return [];
    return disc.dims.filter((d) => DIM_TYPES[d.dimType] && !SYSTEM_DIM_RE.test(d.name))
      .sort((a, b) => DIM_ORDER.indexOf(a.dimType) - DIM_ORDER.indexOf(b.dimType) || a.name.localeCompare(b.name))
      .map((d) => ({ label: d.description && fold(d.description) !== fold(d.name) ? d.description : d.name, description: d.description,
        dimType: d.dimType, dimName: d.name, filter: defaultFilter(d.dimType), cubes: d.cubes || [], memberCount: d.memberCount }));
  }

  // ------------------------------------------------------------------ arbre et comparaison
  /** Ordre hierarchique (parents puis enfants, ordre d'origine conserve) avec profondeur et chemin. */
  function buildTree(rows) {
    const byName = new Map(), kids = new Map(), alias = new Map(), roots = [], out = [], seen = new Set();
    (rows || []).forEach((r) => byName.set(fold(r.name), r));
    (rows || []).forEach((r) => (r.others || []).forEach((o) => { const k = fold(o); if (byName.has(k) && k !== fold(r.name)) { if (!alias.has(k)) alias.set(k, []); alias.get(k).push(r); } }));
    (rows || []).forEach((r) => {
      const p = fold(r.parent || "");
      if (p && byName.has(p) && p !== fold(r.name)) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r); } else roots.push(r);
    });
    const walk = (r, depth, path) => {
      const k = fold(r.name);
      if (seen.has(k)) return;
      seen.add(k);
      const p = path.concat(r.name);
      out.push(Object.assign({}, r, { depth, path: p, childCount: (kids.get(k) || []).length }));
      (kids.get(k) || []).forEach((c) => walk(c, depth + 1, p));
      // hierarchie alternative : le membre apparait aussi sous ses autres parents, comme simple lien (sans ses enfants)
      (alias.get(k) || []).forEach((a) => out.push(Object.assign({}, a, { depth: depth + 1, path: p.concat(a.name), childCount: 0, alt: true })));
    };
    roots.forEach((r) => walk(r, 0, []));
    (rows || []).forEach((r) => walk(r, 0, [])); // membres pris dans un cycle
    return out;
  }

  /** Ecarts entre deux extractions (rows : {dimension, name, description, parent}). a = reference, b = compare. */
  function diffMembers(a, b) {
    const key = (r) => fold(r.dimension || "") + "|" + fold(r.name);
    const A = new Map((a || []).map((r) => [key(r), r])), B = new Map((b || []).map((r) => [key(r), r]));
    const out = [];
    B.forEach((r, k) => {
      const o = A.get(k);
      if (!o) { out.push({ dimension: r.dimension, name: r.name, change: "added", before: "", after: r.description || "", parent: r.parent || "" }); return; }
      if ((o.description || "") !== (r.description || "")) out.push({ dimension: r.dimension, name: r.name, change: "description", before: o.description || "", after: r.description || "", parent: r.parent || "" });
      const po = parentsOf(o).map(fold).sort().join("|"), pr = parentsOf(r).map(fold).sort().join("|");
      if (po !== pr) out.push({ dimension: r.dimension, name: r.name, change: "parent", before: parentsOf(o).join(" | "), after: parentsOf(r).join(" | ") });
    });
    A.forEach((o, k) => { if (!B.has(k)) out.push({ dimension: o.dimension, name: o.name, change: "removed", before: o.description || "", after: "", parent: o.parent || "" }); });
    const order = { removed: 0, added: 1, parent: 2, description: 3 };
    return out.sort((x, y) => String(x.dimension).localeCompare(String(y.dimension)) || order[x.change] - order[y.change] || x.name.localeCompare(y.name));
  }

  // ------------------------------------------------------------------ consolidation automatique
  const SLOT_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  /** "7h, 13:00 ; 18h30" -> ["07:00", "13:00", "18:30"] ; les valeurs illisibles sont renvoyees dans bad. */
  function parseSlots(text) {
    const ok = new Set(), bad = [];
    String(text || "").split(/[\s,;]+/).filter(Boolean).forEach((t) => {
      const m = SLOT_RE.exec(t.replace(/h$/i, ":00").replace(/h/i, ":"));
      if (m) ok.add(`${m[1].padStart(2, "0")}:${m[2]}`); else bad.push(t);
    });
    return { slots: [...ok].sort(), bad };
  }
  const pad2 = (n) => String(n).padStart(2, "0");
  const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const slotKey = (d, slot) => `${dateKey(d)} ${slot}`;
  const atSlot = (d, slot) => { const [h, m] = slot.split(":").map(Number); const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  const dayEnabled = (s, d) => (s.days || []).includes(d.getDay()) && !(s.skipDates || []).includes(dateKey(d));

  /** Creneau a lancer maintenant (dans le delai de grace et pas encore lance), sinon null. */
  function dueSlot(s, now, fired) {
    if (!s || !s.enabled || !dayEnabled(s, now)) return null;
    for (const slot of s.slots || []) {
      const at = atSlot(now, slot), key = slotKey(now, slot);
      if (now >= at && now - at <= (s.graceMin ?? 20) * 60000 && !(fired || {})[key]) return { slot, key, at };
    }
    return null;
  }
  /** Prochain creneau strictement apres "now" (14 jours max). */
  function nextSlot(s, now) {
    if (!s || !(s.slots || []).length) return null;
    for (let i = 0; i < 15; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      if (!dayEnabled(s, d)) continue;
      for (const slot of s.slots) { const at = atSlot(d, slot); if (at > now) return { slot, key: slotKey(d, slot), at }; }
    }
    return null;
  }
  /** Creneaux passes entre deux instants, depasses du delai de grace et jamais lances (page fermee, veille). */
  function missedSlots(s, from, to, fired) {
    const out = [];
    if (!s || !s.enabled || !(from < to)) return out;
    const d = new Date(from); d.setHours(0, 0, 0, 0);
    for (; d <= to; d.setDate(d.getDate() + 1)) {
      if (!dayEnabled(s, d)) continue;
      for (const slot of s.slots || []) {
        const at = atSlot(d, slot), key = slotKey(d, slot);
        if (at > from && at.getTime() + (s.graceMin ?? 20) * 60000 < to.getTime() && !(fired || {})[key]) out.push({ slot, key, at });
      }
    }
    return out;
  }
  /** "M" mois en cours, "M-1" mois precedent, "Y" annee en cours, sinon periode OneStream telle quelle (2026M11). */
  function resolvePeriod(spec, now) {
    const s = String(spec || "").trim().toUpperCase();
    const m = /^M(?:-(\d{1,2}))?$/.exec(s);
    if (m) { const d = new Date(now.getFullYear(), now.getMonth() - Number(m[1] || 0), 1); return `${d.getFullYear()}M${d.getMonth() + 1}`; }
    if (s === "Y") return String(now.getFullYear());
    if (s === "Y-1") return String(now.getFullYear() - 1);
    if (/^\d{4}(M([1-9]|1[0-2])|Q[1-4]|H[12])?$/.test(s)) return s;
    throw new OneStreamError(`Période illisible : « ${spec} ». Exemples : M, M-1, 2026M11, 2026.`);
  }
  /** Lance la sequence de consolidation (elle ecrit ConsoStart, consolide, puis ConsoReport). */
  async function consoLaunch(client, cfg, job, runId) {
    const c = job;
    if (!c.cube || !c.entity || !c.scenario) throw new OneStreamError("Consolidation : cube, entité et scénario sont obligatoires.");
    const checks = (c.checks || []).filter((x) => x.label && x.script).map((x) => ({ Label: x.label, Script: x.script, Expected: x.expected ?? "", Tolerance: x.tolerance ?? "" }));
    return client.executeSequence({ RunId: runId, Mode: "Conso", Cube: c.cube, Entity: c.entity, Scenario: c.scenario, Time: c.time,
      CalcType: c.calcType || "Consolidate", Payload: b64urlEncode(JSON.stringify(checks)) }, c.sequenceName);
  }
  /** Etat d'une consolidation d'apres la table de journal. */
  async function consoStatus(client, cfg, runId) {
    const started = await readLog(client, cfg, runId, "ConsoStart");
    const report = started.length ? await readLog(client, cfg, runId, "ConsoReport") : [];
    return { started: started.length > 0, startedAt: started[0] ? started[0].LoggedAt : null, user: started[0] ? started[0].UserName : null, report: consoReport(report) };
  }
  /** Consolidations lancees par le Task Scheduler de OneStream (RunId "sched-...") sur les derniers jours. */
  async function consoScheduledRuns(client, cfg, days) {
    const n = Math.max(1, Math.min(90, Number(days) || 14));
    const rows = await client.sqlQuery(`SELECT RunId, Mode, LineNo, DimName, MemberName, BeforeValue, Status, Message, UserName, LoggedAt ` +
      `FROM ${safeIdent(cfg.logTable)} WHERE RunId LIKE 'sched-%' AND LineNo = 0 AND Mode IN ('ConsoStart', 'ConsoReport') ` +
      `AND LoggedAt >= DATEADD(day, -${n}, GETDATE()) ORDER BY LogId DESC`);
    const by = new Map();
    rows.forEach((r) => {
      const o = by.get(r.RunId) || { runId: r.RunId, cube: "", entity: "", pov: "", startedAt: null, finishedAt: null, status: "running", message: "", user: "" };
      if (r.Mode === "ConsoStart") {
        o.cube = r.DimName || ""; o.entity = r.MemberName || ""; o.pov = r.BeforeValue || ""; o.startedAt = r.LoggedAt; o.user = r.UserName || "";
        if (r.Status === "refused") { o.status = "refused"; o.message = r.Message || ""; }
      } else { o.finishedAt = r.LoggedAt; o.status = r.Status; o.message = r.Message || ""; if (!o.entity) o.entity = r.MemberName || ""; }
      by.set(r.RunId, o);
    });
    return [...by.values()].sort((a, b) => String(b.startedAt || b.finishedAt).localeCompare(String(a.startedAt || a.finishedAt)));
  }
  function consoReport(rows) {
    const head = (rows || []).find((r) => Number(r.LineNo) === 0);
    if (!head) return null;
    const num = (v) => (v == null || v === "" ? null : Number(String(v).replace(/\s/g, "").replace(",", ".")));
    const checks = rows.filter((r) => Number(r.LineNo) > 0).sort((a, b) => a.LineNo - b.LineNo)
      .map((r) => ({ label: r.MemberName, value: num(r.BeforeValue), expected: r.AfterValue ?? "", status: r.Status, message: r.Message || "" }));
    return { finishedAt: head.LoggedAt, status: head.Status, calcStatus: head.BeforeValue || "", message: head.Message || "",
      checks, ko: checks.filter((x) => x.status === "ko" || x.status === "error").length };
  }

  async function extract(client, cfg, dimKey) {
    const dim = findDim(cfg, dimKey);
    if (!dim) throw new OneStreamError("Dimension inconnue : " + dimKey);
    const runId = newRunId("extract");
    await client.executeSequence({ RunId: runId, Mode: "Extract", ChangeType: "extract", DimType: dim.dimType,
      DimName: dim.dimName, Chunk: 0, MemberFilter: dim.filter, Payload: "" });
    const rows = await readLog(client, cfg, runId, "Extract");
    return mergeParents(rows.map((r) => ({ name: r.MemberName, description: r.BeforeValue ?? "", parent: r.AfterValue ?? "" })));
  }
  /** Parents multiples (hierarchies alternatives) : la regle ecrit une ligne par couple membre / parent ; on garde un membre par ligne,
   *  `parent` = premier parent, `others` = les autres. Sans parent multiple, les lignes sont inchangees. */
  function mergeParents(rows) {
    const byName = new Map(), out = [];
    for (const r of rows) {
      const k = fold(r.name), seen = byName.get(k);
      if (!seen) { byName.set(k, r); out.push(r); continue; }
      const known = [seen.parent, ...(seen.others || [])].map(fold);
      if (r.parent && !known.includes(fold(r.parent))) seen.others = (seen.others || []).concat(r.parent);
    }
    return out;
  }
  const parentsOf = (r) => [r.parent, ...(r.others || [])].filter(Boolean);

  /** mode : "dry-run" | "apply". meta : {actor, reason, envName, onProgress} */
  async function runPlan(plan, client, cfg, mode, meta) {
    if (planHash(plan) !== plan.hash) throw new OneStreamError("Le plan a changé depuis son calcul : relancer le contrôle.");
    if (plan.errors) throw new OneStreamError(`Le plan contient ${plan.errors} erreur(s) : corriger avant toute exécution.`);
    const osMode = mode === "apply" ? "Apply" : "DryRun";
    const runId = newRunId(mode === "apply" ? "apply" : "dry");
    const actionable = plan.items.filter((it) => ACTIONABLE.includes(it.status));
    const size = cfg.chunkSize || 100;
    const total = Math.ceil(actionable.length / size), sent = new Set();
    let stopped = false;
    for (let i = 0, c = 0; i < actionable.length; i += size, c++) {
      if (c > 0 && meta.shouldStop && meta.shouldStop()) { stopped = true; break; }
      const chunk = actionable.slice(i, i + size).map((it) => ({ Line: it.line, Op: it.op, Member: it.member,
        Before: it.before, After: it.after, Parent: it.parent, Props: it.props }));
      if (meta.onProgress) meta.onProgress(`Envoi du lot ${c + 1} / ${total}…`, c, total);
      await client.executeSequence({ RunId: runId, Mode: osMode, ChangeType: plan.process, DimType: plan.dimType,
        DimName: plan.dimName, Chunk: c, Payload: b64urlEncode(JSON.stringify(chunk)) });
      actionable.slice(i, i + size).forEach((it) => sent.add(it.line));
    }
    if (meta.onProgress) meta.onProgress("Lecture des résultats dans OneStream…", total, total);
    const remote = new Map();
    if (actionable.length) (await readLog(client, cfg, runId, osMode)).forEach((r) => remote.set(Number(r.LineNo), r));
    const ts = new Date().toISOString();
    const entries = plan.items.map((it) => {
      const e = { run_id: runId, ts, mode, env: meta.envName || "", actor: meta.actor || "", reason: meta.reason || "",
        process: plan.process, dimension: plan.dimName, line: it.line, member: it.member, field: it.field,
        before_planned: it.before, after: it.after, plan_hash: plan.hash };
      e.parent = it.parent || ""; e.props = it.props || null;
      if (ACTIONABLE.includes(it.status) && !sent.has(it.line)) return Object.assign(e, { status: "not_sent", message: "Arrêt demandé : ce paquet n'a pas été envoyé à OneStream.", before_onestream: null, onestream_user: null });
      if (ACTIONABLE.includes(it.status)) {
        const r = remote.get(it.line);
        if (!r) return Object.assign(e, { status: "missing_result", message: "Pas de réponse OneStream pour cette ligne.", before_onestream: null, onestream_user: null });
        return Object.assign(e, { status: r.Status, message: r.Message || "", before_onestream: r.BeforeValue ?? null, onestream_user: r.UserName || null });
      }
      if (it.status === "unchanged") return Object.assign(e, { status: "unchanged", message: "Valeur identique : rien à faire.", before_onestream: null, onestream_user: null });
      return Object.assign(e, { status: "error", message: it.issues.map((x) => x[1]).join(" "), before_onestream: null, onestream_user: null });
    });
    const counts = {};
    entries.forEach((e) => (counts[e.status] = (counts[e.status] || 0) + 1));
    const failed = entries.filter((e) => !FINAL_OK.includes(e.status)).length;
    return { runId, mode, ts, env: meta.envName || "", actor: meta.actor || "", reason: meta.reason || "",
      process: plan.process, dimKey: plan.dimKey, dimType: plan.dimType, dimension: plan.dimName, planHash: plan.hash, counts, failed, entries, stopped, packets: { sent: Math.ceil(sent.size / size), total } };
  }

  function entriesToCsv(entries) {
    const cols = ["run_id", "ts", "mode", "env", "actor", "reason", "process", "dimension", "line", "member", "field",
      "before_planned", "before_onestream", "after", "status", "message", "onestream_user", "plan_hash"];
    return CSV.stringify(cols, entries.map((e) => cols.map((c) => e[c])));
  }

  // ------------------------------------------------------------------ OneStream de demonstration
  /** Simule la regle OS_MetadataSync et la table de journal, a partir d'un etat en memoire. */
  function createDemoBackend(state) {
    state = state || demoInitialState();
    if (!state.dims.UD1_Fonctions) state = demoInitialState(); // etat d'une ancienne version
    const log = [], pendingConso = [];
    // deux consolidations "lancees par OneStream" deja passees, pour montrer le suivi des taches planifiees
    [["sched-demo-1", 20, "finished", "OK", "Consolidation Groupe / Actual / 2026M11 terminée : 2 contrôle(s), 0 anomalie(s)."],
     ["sched-demo-2", 14, "finished_with_issues", "OK", "Consolidation Groupe / Actual / 2026M11 terminée : 2 contrôle(s), 1 anomalie(s)."]].forEach(([id, hAgo, st, calc, msg]) => {
      const t = (m) => new Date(Date.now() - hAgo * 3600000 + m * 60000).toISOString();
      const add = (o) => log.push(Object.assign({ LogId: log.length + 1, RunId: id, UserName: "svc_planif", ChangeType: "conso" }, o));
      add({ Mode: "ConsoStart", LineNo: 0, DimName: "Groupe", MemberName: "GROUPE", BeforeValue: "Groupe / Actual / 2026M11", Status: "started", Message: "Consolidation reçue par OneStream.", LoggedAt: t(0) });
      add({ Mode: "ConsoReport", LineNo: 1, DimName: "Groupe", MemberName: "Bilan équilibré (actif - passif)", BeforeValue: "0", AfterValue: "0", Status: "ok", Message: "A#EcartBilan:C#Local", LoggedAt: t(7) });
      add({ Mode: "ConsoReport", LineNo: 2, DimName: "Groupe", MemberName: "Écarts interco résiduels", BeforeValue: st === "finished" ? "0" : "12840.5", AfterValue: "0", Status: st === "finished" ? "ok" : "ko", Message: "A#EcartIC:C#Elimination", LoggedAt: t(7) });
      add({ Mode: "ConsoReport", LineNo: 0, DimName: "Groupe", MemberName: "GROUPE", BeforeValue: calc, AfterValue: "Consolidate", Status: st, Message: msg, LoggedAt: t(7) });
    });
    function handle(req) {
      const body = JSON.parse(req.body || "{}");
      if (req.url.includes("ExecuteSequence")) {
        const vars = {};
        String(body.CustomSubstVarsAsCommaSeparatedPairs || "").split(", ").forEach((p) => {
          const i = p.indexOf("="); if (i > 0) vars[p.slice(0, i)] = p.slice(i + 1);
        });
        const dim = state.dims[vars.DimName] || state.dims[vars.DimType];
        const add = (o, mode) => log.push(Object.assign({ LogId: log.length + 1, RunId: vars.RunId, Mode: mode || vars.Mode, UserName: DEMO_USER.UserName, LoggedAt: new Date().toISOString() }, o));
        if (vars.Mode === "Ping") {
          add({ LineNo: 0, MemberName: "", Status: "pong", Message: "Démonstration : règle joignable." });
          Object.entries(DEMO_USER).forEach(([k, v], i) => add({ LineNo: i + 1, MemberName: k, AfterValue: v, Status: "info" }));
          return ok({ Success: true });
        }
        if (vars.Mode === "Conso") {
          add({ LineNo: 0, MemberName: vars.Entity, BeforeValue: `${vars.Cube} / ${vars.Scenario} / ${vars.Time}`, AfterValue: vars.CalcType, Status: "started", Message: "Consolidation reçue par OneStream." }, "ConsoStart");
          pendingConso.push({ vars, at: Date.now() + (state.consoDelayMs ?? 6000) });
          return ok({ Success: true });
        }
        if (!dim) return { status: 500, text: `Dimension inconnue dans la démonstration : ${vars.DimName}` };
        if (vars.Mode === "Extract") {
          Object.values(dim).forEach((m) => String(m.parent || "").split("|").forEach((p) => add({ LineNo: 0, MemberName: m.name, BeforeValue: m.description, AfterValue: p, Status: "snapshot" })));
          return ok({ Success: true });
        }
        const items = JSON.parse(b64urlDecode(vars.Payload || ""));
        items.forEach((it) => {
          const k = fold(it.Member), cur = dim[k];
          const base = { LineNo: it.Line, MemberName: it.Member, AfterValue: it.After };
          if (it.Op === "UpdateDescription") {
            if (!cur) return add(Object.assign(base, { Status: "not_found", Message: "Membre introuvable." }));
            if (cur.description === it.After) return add(Object.assign(base, { BeforeValue: cur.description, Status: "unchanged", Message: "Déjà à jour." }));
            if (it.Before != null && cur.description !== it.Before)
              return add(Object.assign(base, { BeforeValue: cur.description, Status: "conflict", Message: "Valeur modifiée dans OneStream depuis la lecture de la liste." }));
            if (vars.Mode === "DryRun") return add(Object.assign(base, { BeforeValue: cur.description, Status: "would_update", Message: "Dry run : rien n'est sauvegardé." }));
            const old = cur.description; cur.description = it.After;
            return add(Object.assign(base, { BeforeValue: old, Status: "updated", Message: "Description mise à jour et relue." }));
          }
          if (it.Op === "AddMember") {
            if (cur) return add(Object.assign(base, { Status: "exists", Message: "Le membre existe déjà." }));
            const parentOk = !!dim[fold(it.Parent)];
            if (vars.Mode === "DryRun") return add(Object.assign(base, { Status: "would_create", Message: parentOk ? `Création possible sous ${it.Parent}.` : `Parent ${it.Parent} absent (OK s'il est créé plus haut).` }));
            if (!parentOk) return add(Object.assign(base, { Status: "error", Message: "Parent introuvable." }));
            dim[k] = { name: it.Member, description: it.After, parent: it.Parent };
            return add(Object.assign(base, { Status: "created", Message: `Membre créé sous ${it.Parent}.` }));
          }
          add(Object.assign(base, { Status: "error", Message: "Opération inconnue." }));
        });
        return ok({ Success: true });
      }
      if (req.url.includes("GetAdoDataSetForSqlCommand")) {
        const sql = body.SqlQuery || "";
        // lecture du parametrage (requetes de decouverte)
        if (/FROM\s+CubeDim/i.test(sql)) return ok({ Table: DEMO_CUBES.flatMap((c) => c.dims.map(([t, n]) => ({ CubeName: c.name, ScenarioTypeId: -1, DimTypeId: t, DimName: n }))) });
        if (/FROM\s+Cube\b/i.test(sql)) return ok({ Table: DEMO_CUBES.map((c) => ({ Name: c.name, Description: c.description })) });
        if (/DimTypeId\s*=\s*3/i.test(sql)) return ok({ Table: DEMO_SCENARIOS.map(([n, d]) => ({ Name: n, Description: d })) });
        if (/FROM\s+Dim\b/i.test(sql)) return ok({ Table: DEMO_DIM_DEFS.map(([t, n, d]) => ({ DimTypeId: t, Name: n, Description: d, MemberCount: Object.keys(state.dims[n] || {}).length })) });
        // fin des consolidations simulees
        for (let i = pendingConso.length - 1; i >= 0; i--) {
          const job = pendingConso[i];
          if (job.at > Date.now()) continue;
          pendingConso.splice(i, 1);
          const v = job.vars, at = (o) => log.push(Object.assign({ LogId: log.length + 1, RunId: v.RunId, Mode: "ConsoReport", UserName: DEMO_USER.UserName, LoggedAt: new Date().toISOString() }, o));
          let checks = [];
          try { checks = JSON.parse(b64urlDecode(v.Payload || "")) || []; } catch (e) { checks = []; }
          let ko = 0;
          checks.forEach((c, i2) => {
            const exp = c.Expected === "" ? null : Number(c.Expected), tol = Number(c.Tolerance || 0);
            const val = exp == null ? 1254300.55 : exp + (/interco|ic\b/i.test(c.Label) ? 0.42 : 0);
            const st = exp == null ? "info" : Math.abs(val - exp) <= tol ? "ok" : "ko";
            if (st === "ko") ko++;
            at({ LineNo: i2 + 1, MemberName: c.Label, BeforeValue: String(val), AfterValue: c.Expected, Status: st, Message: c.Script });
          });
          at({ LineNo: 0, MemberName: v.Entity, BeforeValue: "OK", AfterValue: v.CalcType, Status: ko ? "finished_with_issues" : "finished",
            Message: `Consolidation ${v.Cube} / ${v.Entity} / ${v.Scenario} / ${v.Time} terminée (démonstration).` });
        }
        if (/RunId LIKE 'sched-%'/i.test(sql)) return ok({ Table: log.filter((r) => r.RunId.startsWith("sched-") && r.LineNo === 0).reverse() });
        const m = /RunId = '([^']+)' AND Mode = '([^']+)'/.exec(sql);
        return ok({ Table: m ? log.filter((r) => r.RunId === m[1] && r.Mode === m[2]) : [] });
      }
      return { status: 404, text: "not found" };
    }
    function ok(o) { return { status: 200, text: JSON.stringify(o) }; }
    return {
      state,
      transport: (req) => new Promise((res) => setTimeout(() => res(handle(req)), 250)),
    };
  }

  // OneStream fictif de la demonstration : un parametrage propre a "l'entreprise" (UD1 = Fonctions…)
  const DEMO_USER = { UserName: "j.martin", FullName: "Jeanne Martin (démo)", AppName: "Demo", CanApply: "true", CanConso: "true", ServerVersion: "9.1 (démonstration)", RuleVersion: "2" };
  const DEMO_DIM_DEFS = [ // [DimTypeId, nom, description]
    [0, "Entites", "Entités du groupe"], [6, "Comptes", "Plan de comptes groupe"], [7, "Flux", "Flux de variation"],
    [10, "UD1_Fonctions", "Fonctions"], [11, "UD2_Produits", "Lignes de produits"], [16, "UD7_Principal", "Analyses complémentaires"],
    [3, "Scenarios", "Scénarios"], [0, "RootEntityDim", ""],
  ];
  const DEMO_CUBES = [
    { name: "Groupe", description: "Consolidation statutaire", dims: [[0, "Entites"], [6, "Comptes"], [7, "Flux"], [10, "UD1_Fonctions"], [11, "UD2_Produits"], [16, "UD7_Principal"]] },
    { name: "Budget", description: "Budget et reprévisions", dims: [[0, "Entites"], [6, "Comptes"], [7, "Flux"], [10, "UD1_Fonctions"]] },
  ];
  const DEMO_SCENARIOS = [["Actual", "Réel"], ["Budget", "Budget"], ["Forecast", "Reprévision"]];
  // Liste de secours (mode manuel) ; en mode automatique les dimensions viennent de la lecture.
  const DEMO_DIMS = [
    { label: "Analyses complémentaires", dimType: "UD7", dimName: "UD7_Principal" },
    { label: "Fonctions", dimType: "UD1", dimName: "UD1_Fonctions" },
    { label: "Flux de variation", dimType: "Flow", dimName: "Flux" },
    { label: "Entités du groupe", dimType: "Entity", dimName: "Entites" },
    { label: "Plan de comptes groupe", dimType: "Account", dimName: "Comptes" },
  ];

  function demoInitialState() {
    const mk = (list) => {
      const d = {};
      list.forEach(([name, description, parent]) => (d[fold(name)] = { name, description, parent }));
      return d;
    };
    return {
      dims: {
        UD7_Principal: mk([
          ["Root", "Racine UD7", ""], ["UD7_TOP", "Total analyses", "Root"],
          ["UD7_CAPEX", "Capex", "UD7_TOP"], ["UD7_OPEX", "Opex", "UD7_TOP"], ["UD7_RESTR", "Restructuration", "UD7_TOP"],
          ["UD7_ACQ", "Acquisitions", "UD7_TOP"], ["UD7_CESS", "Cessions", "UD7_TOP"], ["UD7_LITIG", "Litiges", "UD7_TOP"],
          ["UD7_DEPREC", "Depreciations", "UD7_TOP"], ["UD7_PROV", "Provisions risques", "UD7_TOP"],
          ["UD7_SUBV", "Subventions", "UD7_TOP"], ["UD7_NONE", "Aucun", "Root"],
        ]),
        UD1_Fonctions: mk([
          ["Root", "Racine fonctions", ""], ["FCT_TOTAL", "Total fonctions", "Root"], ["FCT_PROD", "Production", "FCT_TOTAL"],
          ["FCT_COM", "Commercial", "FCT_TOTAL"], ["FCT_ADM", "Administration", "FCT_TOTAL"], ["FCT_RD", "Recherche et développement", "FCT_TOTAL"],
          ["FCT_NONE", "Non affecté", "Root"],
        ]),
        UD2_Produits: mk([
          ["Root", "Racine produits", ""], ["PRD_TOTAL", "Total produits", "Root"], ["PRD_MAROQ", "Maroquinerie", "PRD_TOTAL"],
          ["PRD_PAP", "Prêt-à-porter", "PRD_TOTAL"], ["PRD_ACC", "Accessoires", "PRD_TOTAL"], ["PRD_COLLAB", "Collaborations (hors collection)", "PRD_PAP|PRD_ACC"], ["PRD_NONE", "Non affecté", "Root"],
        ]),
        Flux: mk([
          ["Root", "Racine flux", ""], ["F_TOP", "Variation totale", "Root"], ["F_OUV", "Ouverture", "F_TOP"],
          ["F_AUG", "Augmentations", "F_TOP"], ["F_DIM", "Diminutions", "F_TOP"], ["F_ECART", "Écart de conversion", "F_TOP"],
          ["F_VARPER", "Variation de périmètre", "F_TOP"], ["F_CLO", "Clôture", "Root"],
        ]),
        Entites: mk([
          ["Root", "Racine entités", ""], ["GROUPE", "Groupe consolidé", "Root"], ["FR_HOLDING", "Holding SA", "GROUPE"],
          ["FR_SUB1", "Filiale 1 SAS", "FR_HOLDING"], ["DE_SUB2", "Tochter GmbH", "FR_HOLDING"],
          ["ES_SUB3", "Filial España SL", "FR_HOLDING"], ["UK_SUB4", "Subsidiary UK Ltd", "FR_HOLDING"],
        ]),
        Comptes: mk([
          ["Root", "Racine comptes", ""], ["BILAN", "Bilan", "Root"], ["RESULTAT", "Compte de résultat", "Root"],
          ["60_ACHATS", "Achats", "RESULTAT"], ["6011000", "Achats de marchandises", "60_ACHATS"],
          ["62_SERV_EXT", "Services extérieurs", "RESULTAT"], ["70_VENTES", "Ventes", "RESULTAT"],
          ["7061000", "Prestations de services", "70_VENTES"], ["26_TITRES", "Titres de participation", "BILAN"],
          ["10_CAPITAL", "Capital", "BILAN"],
        ]),
      },
    };
  }

  /** Expiration d'un jeton OAuth au format JWT, lue localement (rien n'est envoye). null si le jeton n'est pas un JWT (PAT opaque). */
  function jwtExpiry(token) {
    const parts = String(token || "").trim().replace(/^Bearer\s+/i, "").split(".");
    if (parts.length !== 3) return null;
    try {
      const payload = JSON.parse(b64urlDecode(parts[1]));
      return typeof payload.exp === "number" ? new Date(payload.exp * 1000) : null;
    } catch (e) { return null; }
  }

  return { jwtExpiry, DEFAULT_CONFIG, DIM_TYPES, DEMO_DIMS, DEMO_USER, CURRENCIES, safeSelect, safeIdent, consoScheduledRuns, defaultFilter, normalizeConfig, findDim, dimsFor, CSV, sha256,
    b64urlEncode, b64urlDecode, checkText, PROCESSES, buildPlan, planHash, snapshotFromRows, makeClient, OneStreamError,
    ping, extract, runPlan, entriesToCsv, createDemoBackend, demoInitialState, ACTIONABLE, FINAL_OK, fold, newRunId,
    identityFromPing, identityWarnings, discover, dimsFromDiscovery, dimTypeOf, DIM_ORDER, buildTree, diffMembers,
    mergeParents, parentsOf, parseSlots, dueSlot, nextSlot, missedSlots, resolvePeriod, consoLaunch, consoStatus, consoReport, dateKey };
});
