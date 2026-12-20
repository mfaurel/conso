// Demonstration animee du circuit complet : six scenes (maquettes fictives), lecture automatique, pause, precedent / suivant.
// Aucune dependance, aucun appel reseau. Sans animation si le systeme demande de reduire les mouvements.
(function () {
  const host = document.getElementById("demo-anim");
  if (!host) return;
  const pill = (c, t) => `<span class="pill ${c}">${t}</span>`;
  const scenes = [
    { t: "1. Se connecter", c: "Un clic : la clé est vérifiée, votre identité OneStream et tout le paramétrage sont lus.", h: `
      <div class="da-badge da-in"><span class="da-dot"></span><b>Jeanne Martin</b><small>j.martin · CONSO_TEST · vérifié à l'instant</small></div>
      <ul class="da-list"><li class="da-in" style="--d:.3s">✅ OneStream joignable, clé acceptée</li><li class="da-in" style="--d:.9s">✅ Connecté en tant que <b>j.martin</b> sur <b>CONSO_TEST</b></li>
      <li class="da-in" style="--d:1.5s">✅ 6 dimensions, 2 cubes, 4 scénarios lus</li><li class="da-in" style="--d:2.1s">✅ 1 240 membres lus</li></ul>` },
    { t: "2. Choisir les membres", c: "Les membres se cochent dans l'arborescence : aucun code à retaper.", h: `
      <div class="da-search da-in">Rechercher : <b>prod</b></div>
      <ul class="da-tree"><li class="da-in" style="--d:.3s">▾ Total fonctions</li><li class="da-in da-pick" style="--d:.8s">☑ <b>FCT_PROD</b> Production</li>
      <li class="da-in" style="--d:1.2s">☐ <b>FCT_COM</b> Commercial</li><li class="da-in da-pick" style="--d:1.8s">☑ <b>FCT_PRODX</b> Production export</li></ul>` },
    { t: "3. Contrôler", c: "Avant tout envoi, l'outil signale doublons, fautes de frappe, descriptions trop longues.", h: `
      <table class="da-table"><tr><th>Membre</th><th>Avant</th><th>Après</th><th>Contrôle</th></tr>
      <tr class="da-in" style="--d:.2s"><td>FCT_PROD</td><td>Production</td><td><b>Production industrielle</b></td><td>${pill("ok", "à modifier")}</td></tr>
      <tr class="da-in" style="--d:.9s"><td>FCT_COM</td><td>Commercial</td><td>Commercial</td><td>${pill("info", "inchangé")}</td></tr>
      <tr class="da-in" style="--d:1.6s"><td>FCT_XYZ</td><td>—</td><td>Test</td><td>${pill("err", "introuvable")}</td></tr></table>` },
    { t: "4. Dry run", c: "OneStream vérifie chaque ligne et dit ce qu'il ferait. Rien n'est modifié.", h: `
      <div class="da-modal da-in"><b>Lancer le dry run ?</b><div class="small">CONSO_TEST · UD1_Fonctions · 1 ligne à modifier<br><b>Dry run : rien n'est modifié</b></div>
      <div class="da-bar"><i></i></div><div class="small da-in" style="--d:2s">${pill("ok", "à modifier")} 1 · ${pill("info", "inchangé")} 1 · aucune erreur</div></div>` },
    { t: "5. Appliquer", c: "Un récapitulatif, une case « J'ai relu », et en production la saisie du nom de l'environnement.", h: `
      <div class="da-modal da-in"><b>Appliquer ces modifications ?</b><div class="small">Résultat prévu : 1 modification, 1 ligne inchangée ignorée, 0 erreur.<br>Réversible : retour arrière depuis le journal.</div>
      <label class="da-in" style="--d:.8s">☑ J'ai relu ce récapitulatif</label><div class="da-in" style="--d:1.4s"><span class="da-btn">Appliquer 1 modification</span></div></div>` },
    { t: "6. Garder la trace", c: "Compte rendu à copier dans un ticket, vérification après application, journal en CSV.", h: `
      <div class="da-modal da-in"><b>Compte rendu : application</b><div class="small">Lot <code>apply-20261220-104512</code> · 6 s · j.martin<br>${pill("ok", "modifié")} 1 · ${pill("info", "inchangé")} 1</div>
      <div class="callout ok small da-in" style="--d:.8s">Vérification après application : <b>0 écart</b></div>
      <div class="da-in" style="--d:1.4s"><span class="da-btn">Copier le résumé</span> <span class="da-btn">Journal CSV</span></div></div>` },
  ];
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let i = 0, playing = !reduce, timer = null;
  host.innerHTML = `<div class="da-head"><b id="da-title"></b><span class="da-ctl"><button type="button" id="da-prev" aria-label="Scène précédente">◀</button><button type="button" id="da-play" aria-label="Pause">❚❚</button><button type="button" id="da-next" aria-label="Scène suivante">▶</button></span></div>
    <div class="da-stage" id="da-stage" aria-live="polite"></div><p class="small muted" id="da-cap"></p><div class="da-dots" id="da-dots"></div>`;
  const $ = (id) => document.getElementById(id);
  function show(n) {
    i = (n + scenes.length) % scenes.length;
    const s = scenes[i];
    $("da-title").textContent = s.t; $("da-cap").textContent = s.c;
    $("da-stage").innerHTML = s.h; $("da-stage").classList.toggle("da-static", reduce);
    $("da-dots").innerHTML = scenes.map((_, k) => `<button type="button" class="${k === i ? "on" : ""}" data-k="${k}" aria-label="Scène ${k + 1}"></button>`).join("");
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => show(i + 1), 6500);
  }
  $("da-prev").onclick = () => show(i - 1);
  $("da-next").onclick = () => show(i + 1);
  $("da-play").onclick = () => { playing = !playing; $("da-play").textContent = playing ? "❚❚" : "▶"; $("da-play").setAttribute("aria-label", playing ? "Pause" : "Lecture"); show(i); };
  $("da-dots").onclick = (e) => { if (e.target.dataset.k) show(+e.target.dataset.k); };
  $("da-play").textContent = playing ? "❚❚" : "▶";
  show(0);
})();
