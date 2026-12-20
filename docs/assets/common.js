// Navigation commune du site de presentation.
(function () {
  const me = document.currentScript;
  const base = (me && me.dataset.base) || "";
  const pages = [
    ["index.html", "Accueil"],
    ["outil.html", "Démo"],
    ["processus/index.html", "Processus"],
    ["api.html", "API"],
    ["guide.html", "Guide"],
    ["securite.html", "Sécurité"],
    ["installation.html", "Installation"],
    ["automatisation.html", "Automatisation"],
    ["feuille-de-route.html", "Feuille de route"],
  ];
  const path = location.pathname;
  const isActive = (href) => {
    const target = href.replace(/index\.html$/, "");
    if (href === "index.html") return /\/(index\.html)?$/.test(path) && !/processus\//.test(path);
    return path.endsWith(href) || (target.endsWith("/") && path.includes("/" + target));
  };
  const header = document.createElement("header");
  header.className = "top";
  const wrap = document.createElement("div");
  wrap.className = "wrap";
  const brand = document.createElement("div");
  brand.className = "brand";
  brand.textContent = "Outil OneStream";
  const nav = document.createElement("nav");
  pages.forEach(([href, label]) => {
    const a = document.createElement("a");
    a.href = base + href;
    a.textContent = label;
    if (isActive(href)) a.className = "active";
    nav.appendChild(a);
  });
  const dl = document.createElement("a");
  dl.href = base + "telechargement/OneStream-Outil.zip";
  dl.className = "dl";
  dl.textContent = "Télécharger l'outil";
  wrap.append(brand, nav, dl);
  header.appendChild(wrap);
  document.body.prepend(header);

  const footer = document.createElement("footer");
  footer.textContent = "Site de présentation : aucune clé ni donnée OneStream n'y transite. L'outil s'utilise sur votre poste.";
  document.body.appendChild(footer);
})();
