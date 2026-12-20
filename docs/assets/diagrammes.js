// Diagrammes des pages : la bibliotheque Mermaid est servie par le site lui-meme (assets/vendor/mermaid.min.js),
// verrouillee par une somme SHA-384 (SRI) : aucun CDN externe. Voir assets/vendor/LISEZ-MOI.md pour la mise a jour.
(function () {
  if (!document.querySelector(".mermaid")) return;
  const me = document.currentScript, base = (me && me.dataset.base) || "";
  const s = document.createElement("script");
  s.src = base + "assets/vendor/mermaid.min.js";
  s.integrity = "sha384-rbtjAdnIQE/aQJGEgXrVUlMibdfTSa4PQju4HDhN3sR2PmaKFzhEafuePsl9H/9I";
  s.crossOrigin = "anonymous";
  s.onload = () => globalThis.mermaid.initialize(Object.assign({ startOnLoad: true, theme: "base", themeVariables: { fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif", primaryColor: "#faf8f5", primaryBorderColor: "#8a5a3b", primaryTextColor: "#141414", lineColor: "#6f675f", secondaryColor: "#f4ede6", tertiaryColor: "#ffffff", actorBkg: "#ffffff", actorBorder: "#141414", actorTextColor: "#141414", signalColor: "#141414", signalTextColor: "#141414", noteBkgColor: "#f4ede6", noteBorderColor: "#8a5a3b", labelBoxBkgColor: "#faf8f5", sequenceNumberColor: "#ffffff" }, securityLevel: "strict" }, { startOnLoad: false })) || globalThis.mermaid.run();
  s.onerror = () => console.warn("Diagrammes indisponibles : bibliotheque non chargee.");
  document.head.appendChild(s);
})();
