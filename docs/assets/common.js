// Elements communs : navigation, lien vers le depot, utilitaires CSV.
(function () {
  const pages = [
    ["index.html", "Accueil"],
    ["ud7.html", "Renommage UD7"],
    ["journal.html", "Journal"],
    ["automatisations.html", "Automatisations"],
    ["architecture.html", "Sécurité & API"],
  ];
  const here = location.pathname.split("/").pop() || "index.html";
  const header = document.createElement("header");
  header.className = "top";
  header.innerHTML = `<div class="wrap"><div class="brand">Conso · OneStream</div><nav>${pages
    .map(([href, label]) => `<a href="${href}" class="${href === here ? "active" : ""}">${label}</a>`)
    .join("")}</nav></div>`;
  document.body.prepend(header);
})();

// Depot GitHub deduit de l'URL Pages (<proprietaire>.github.io/<depot>/), sinon valeur par defaut.
window.REPO = (function () {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split("/").filter(Boolean)[0];
  if (m && repo) return `https://github.com/${m[1]}/${repo}`;
  return "https://github.com/mfaurel/conso";
})();
document.querySelectorAll("[data-repo-href]").forEach((a) => (a.href = window.REPO + a.dataset.repoHref));

// ---- CSV : decodage UTF-8 puis Windows-1252, separateur ; , ou tabulation, guillemets RFC 4180
window.CSV = {
  decode(buffer) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, ""); }
    catch { return new TextDecoder("windows-1252").decode(buffer); }
  },
  delimiter(firstLine) {
    const c = { ";": 0, ",": 0, "\t": 0 };
    for (const ch of firstLine) if (ch in c) c[ch]++;
    const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    return best[1] ? best[0] : ";";
  },
  parse(text) {
    text = text.replace(/^\uFEFF/, "");
    const delim = this.delimiter(text.split(/\r?\n/)[0] || "");
    const rows = []; let row = [], field = "", q = false, line = 1, rowLine = 1;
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
        row.push(field); rows.push({ cells: row, line: rowLine }); row = []; field = ""; line++; rowLine = line;
      } else field += ch;
    }
    if (field !== "" || row.length) { row.push(field); rows.push({ cells: row, line: rowLine }); }
    const nonEmpty = rows.filter((r) => r.cells.some((c) => c.trim() !== ""));
    if (!nonEmpty.length) return { header: [], records: [], delim };
    const header = nonEmpty[0].cells.map((h) => h.trim().toLowerCase());
    const records = nonEmpty.slice(1).map((r) => {
      const o = { _line: r.line, _extra: r.cells.length > header.length };
      header.forEach((h, i) => (o[h] = r.cells[i] ?? ""));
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

window.download = function (name, content, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

window.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
