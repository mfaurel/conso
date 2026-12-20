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
    // Dimensions proposees dans les formulaires. key : identifiant interne stable.
    dims: [
      { key: "ud7", label: "UD7 principale", dimType: "UD7", dimName: "UD7_Principal", filter: "U7#Root.Descendants" },
      { key: "entity", label: "Entités", dimType: "Entity", dimName: "Entites", filter: "E#Root.Descendants" },
      { key: "account", label: "Comptes", dimType: "Account", dimName: "Comptes", filter: "A#Root.Descendants" },
    ],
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
    const out = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), c || {});
    if (out.dims && !Array.isArray(out.dims)) {
      out.dims = Object.entries(out.dims).map(([k, d]) => ({ key: k.toLowerCase(), label: k, dimType: d.dimType, dimName: d.dimName, filter: d.filter }));
    }
    const seen = new Set();
    out.dims = (out.dims || []).filter((d) => d && DIM_TYPES[d.dimType] && d.dimName).map((d, i) => {
      let key = String(d.key || d.dimName).toLowerCase().replace(/[^a-z0-9_-]+/g, "_") || "dim" + i;
      while (seen.has(key)) key += "_";
      seen.add(key);
      return { key, label: d.label || d.dimName, dimType: d.dimType, dimName: d.dimName, filter: d.filter || defaultFilter(d.dimType) };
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
          const clash = [];
          for (const [sk, s] of snapshot) if (sk !== k && fold(s.description) === nk) clash.push(s.name);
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
      if (name) m.set(fold(name), { name, description: r.description ?? r.beforevalue ?? "", parent: r.parent ?? r.aftervalue ?? "" });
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
      async executeSequence(subst) {
        const pairs = Object.entries(subst).map(([k, v]) => {
          const s = String(v ?? "");
          if (/[,=]/.test(s)) throw new OneStreamError(`Valeur interdite pour ${k}`);
          return `${k}=${s}`;
        }).join(", ");
        return post("DataManagement/ExecuteSequence", Object.assign(baseBody(),
          { SequenceName: cfg.sequenceName, CustomSubstVarsAsCommaSeparatedPairs: pairs }));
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
      `FROM ${cfg.logTable} WHERE RunId = '${runId}' AND Mode = '${mode}' ORDER BY LogId`;
    return client.sqlQuery(sql);
  }

  /** Test de bout en bout : la regle repond "pong" dans la table de journal. */
  async function ping(client, cfg) {
    const runId = newRunId("ping");
    const d = (cfg.dims || [])[0] || { dimType: "UD7", dimName: "-" };
    await client.executeSequence({ RunId: runId, Mode: "Ping", ChangeType: "ping", DimType: d.dimType, DimName: d.dimName, Chunk: 0, Payload: "" });
    const rows = await readLog(client, cfg, runId, "Ping");
    return { ok: rows.length > 0, rows, runId };
  }

  async function extract(client, cfg, dimKey) {
    const dim = findDim(cfg, dimKey);
    if (!dim) throw new OneStreamError("Dimension inconnue : " + dimKey);
    const runId = newRunId("extract");
    await client.executeSequence({ RunId: runId, Mode: "Extract", ChangeType: "extract", DimType: dim.dimType,
      DimName: dim.dimName, Chunk: 0, MemberFilter: dim.filter, Payload: "" });
    const rows = await readLog(client, cfg, runId, "Extract");
    return rows.map((r) => ({ name: r.MemberName, description: r.BeforeValue ?? "", parent: r.AfterValue ?? "" }));
  }

  /** mode : "dry-run" | "apply". meta : {actor, reason, envName, onProgress} */
  async function runPlan(plan, client, cfg, mode, meta) {
    if (planHash(plan) !== plan.hash) throw new OneStreamError("Le plan a changé depuis son calcul : relancer le contrôle.");
    if (plan.errors) throw new OneStreamError(`Le plan contient ${plan.errors} erreur(s) : corriger avant toute exécution.`);
    const osMode = mode === "apply" ? "Apply" : "DryRun";
    const runId = newRunId(mode === "apply" ? "apply" : "dry");
    const actionable = plan.items.filter((it) => ACTIONABLE.includes(it.status));
    const size = cfg.chunkSize || 100;
    for (let i = 0, c = 0; i < actionable.length; i += size, c++) {
      const chunk = actionable.slice(i, i + size).map((it) => ({ Line: it.line, Op: it.op, Member: it.member,
        Before: it.before, After: it.after, Parent: it.parent, Props: it.props }));
      if (meta.onProgress) meta.onProgress(`Envoi du lot ${c + 1} / ${Math.ceil(actionable.length / size)}…`);
      await client.executeSequence({ RunId: runId, Mode: osMode, ChangeType: plan.process, DimType: plan.dimType,
        DimName: plan.dimName, Chunk: c, Payload: b64urlEncode(JSON.stringify(chunk)) });
    }
    if (meta.onProgress) meta.onProgress("Lecture des résultats dans OneStream…");
    const remote = new Map();
    if (actionable.length) (await readLog(client, cfg, runId, osMode)).forEach((r) => remote.set(Number(r.LineNo), r));
    const ts = new Date().toISOString();
    const entries = plan.items.map((it) => {
      const e = { run_id: runId, ts, mode, env: meta.envName || "", actor: meta.actor || "", reason: meta.reason || "",
        process: plan.process, dimension: plan.dimName, line: it.line, member: it.member, field: it.field,
        before_planned: it.before, after: it.after, plan_hash: plan.hash };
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
      process: plan.process, dimKey: plan.dimKey, dimType: plan.dimType, dimension: plan.dimName, planHash: plan.hash, counts, failed, entries };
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
    const log = [];
    function handle(req) {
      const body = JSON.parse(req.body || "{}");
      if (req.url.includes("ExecuteSequence")) {
        const vars = {};
        String(body.CustomSubstVarsAsCommaSeparatedPairs || "").split(", ").forEach((p) => {
          const i = p.indexOf("="); if (i > 0) vars[p.slice(0, i)] = p.slice(i + 1);
        });
        const dim = state.dims[vars.DimName] || state.dims[vars.DimType];
        const add = (o) => log.push(Object.assign({ LogId: log.length + 1, RunId: vars.RunId, Mode: vars.Mode, UserName: "demo_user", LoggedAt: new Date().toISOString() }, o));
        if (vars.Mode === "Ping") { add({ LineNo: 0, MemberName: "", Status: "pong", Message: "Démonstration : règle joignable." }); return ok({ Success: true }); }
        if (!dim) return { status: 500, text: `Dimension inconnue dans la démonstration : ${vars.DimName}` };
        if (vars.Mode === "Extract") {
          Object.values(dim).forEach((m) => add({ LineNo: 0, MemberName: m.name, BeforeValue: m.description, AfterValue: m.parent, Status: "snapshot" }));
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
        const m = /RunId = '([^']+)' AND Mode = '([^']+)'/.exec(body.SqlQuery || "");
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

  // Dimensions de la demonstration (OneStream fictif)
  const DEMO_DIMS = [
    { key: "ud7", label: "UD7 principale", dimType: "UD7", dimName: "UD7_Principal", filter: "U7#Root.Descendants" },
    { key: "ud1", label: "UD1 activités", dimType: "UD1", dimName: "UD1_Activites", filter: "U1#Root.Descendants" },
    { key: "flow", label: "Flux", dimType: "Flow", dimName: "Flux", filter: "F#Root.Descendants" },
    { key: "entity", label: "Entités", dimType: "Entity", dimName: "Entites", filter: "E#Root.Descendants" },
    { key: "account", label: "Comptes", dimType: "Account", dimName: "Comptes", filter: "A#Root.Descendants" },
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
        UD1_Activites: mk([
          ["Root", "Racine activités", ""], ["ACT_TOTAL", "Total activités", "Root"], ["ACT_IND", "Industrie", "ACT_TOTAL"],
          ["ACT_SERV", "Services", "ACT_TOTAL"], ["ACT_DIST", "Distribution", "ACT_TOTAL"], ["ACT_NONE", "Non affecté", "Root"],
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

  return { DEFAULT_CONFIG, DIM_TYPES, DEMO_DIMS, CURRENCIES, defaultFilter, normalizeConfig, findDim, dimsFor, CSV, sha256,
    b64urlEncode, b64urlDecode, checkText, PROCESSES, buildPlan, planHash, snapshotFromRows, makeClient, OneStreamError,
    ping, extract, runPlan, entriesToCsv, createDemoBackend, demoInitialState, ACTIONABLE, FINAL_OK, fold, newRunId };
});
