/* Onglet Consolidation : lancement a la demande ou a des creneaux planifies (ex. 7h, 13h, 18h, 22h),
 * suivi jusqu'au rapport, controles, notifications du navigateur et journal.
 * La planification tourne dans cette page : elle doit rester ouverte, ordinateur allume. */
(function () {
  "use strict";
  const A = window.OSApp, C = A.C, $ = A.$, esc = A.esc, LS = A.LS;
  const TAB_ID = Math.random().toString(36).slice(2);
  const DAYS = [[1, "Lu"], [2, "Ma"], [3, "Me"], [4, "Je"], [5, "Ve"], [6, "Sa"], [0, "Di"]];
  const CALC_TYPES = [["Consolidate", "Consolider"], ["ForceConsolidate", "Forcer la consolidation"], ["Calculate", "Calculer"], ["ForceCalculate", "Forcer le calcul"]];
  const PERIODS = [["M-1", "Mois précédent"], ["M", "Mois en cours"], ["Y", "Année en cours"], ["Y-1", "Année précédente"]];
  const key = (k) => `osoutil.conso.${k}.${A.modeKey()}`;
  const panel = () => document.querySelector('section[data-panel="conso"]');
  let draft = null; // reglages en cours de saisie
  let running = null; // consolidation suivie par cet onglet
  let wakeLock = null;
  let sched = { runs: null, error: "", loading: false, at: null, mk: "" }; // consolidations lancees par le Task Scheduler de OneStream

  const settings = () => A.cfg().conso;
  const history = () => LS.get(key("history"), []);
  const saveHistory = (h) => LS.set(key("history"), h.slice(0, 200));
  const fired = () => LS.get(key("fired"), {});
  const prefs = () => LS.get("osoutil.conso.prefs", { sound: true, wake: false });
  function upsert(job) {
    const h = history(), i = h.findIndex((x) => x.runId === job.runId);
    if (i >= 0) h[i] = job; else h.unshift(job);
    saveHistory(h);
  }

  // ------------------------------------------------------------------ notifications
  function beep() {
    if (!prefs().sound) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
      o.start(); setTimeout(() => { o.stop(); ctx.close(); }, 250);
    } catch (e) { /* pas de son */ }
  }
  function notify(title, body) {
    A.toast(`${title} : ${body}`);
    beep();
    const base = document.title.replace(/^● /, "");
    document.title = "● " + title;
    setTimeout(() => (document.title = base), 15000);
    try { if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body, tag: "osoutil-conso" }); } catch (e) { /* refusees */ }
  }
  const notifState = () => (!("Notification" in window) ? "indisponibles" : Notification.permission === "granted" ? "autorisées" : Notification.permission === "denied" ? "bloquées" : "non demandées");

  async function keepAwake(on) {
    try {
      if (on && !wakeLock && "wakeLock" in navigator) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); }
      if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { wakeLock = null; }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && prefs().wake && settings().schedule.enabled) keepAwake(true); });

  // ------------------------------------------------------------------ lancement et suivi
  function jobFrom(s, slotKey, actor) {
    const now = new Date();
    return { runId: C.newRunId("conso"), slot: slotKey || "manuel", env: A.envLabel(), actor, sequenceName: s.sequenceName,
      cube: s.cube, entity: s.entity, scenario: s.scenario, time: C.resolvePeriod(s.period, now), period: s.period, calcType: s.calcType,
      checks: s.checks, requestedAt: now.toISOString(), status: "running", step: "requested", startedAt: null, finishedAt: null, report: null, error: null, user: null };
  }

  async function launch(slotKey) {
    if (running) { if (slotKey) markSlot(slotKey, { status: "failed", error: "Une consolidation était déjà en cours." }); return; }
    const s = settings(), id = A.identity();
    let job;
    try { job = jobFrom(s, slotKey, A.actor() || (id && id.fullName) || "planificateur"); }
    catch (e) { if (slotKey) markSlot(slotKey, { status: "failed", error: e.message }); A.toast(e.message); return; }
    running = job; upsert(job); render();
    let cl;
    try {
      cl = A.client();
      if (slotKey) { // lancement automatique : la cle est-elle toujours valide ? (revérification)
        const p = await C.ping(cl, A.cfg());
        if (!p.ok) throw new C.OneStreamError("La règle OneStream ne répond pas.");
        job.user = p.identity.user;
      }
    } catch (e) { return finish(job, "failed", "Lancement impossible : " + e.message); }
    notify("Consolidation demandée", `${job.cube} / ${job.entity} / ${job.scenario} / ${job.time}`);
    writeJob(job);
    let requestError = null, requestDone = false;
    // l'appel peut durer toute la consolidation : il tourne pendant que l'outil surveille le journal
    C.consoLaunch(cl, A.cfg(), job, job.runId).then(() => (requestDone = true), (e) => { requestError = e.message; requestDone = true; });
    const pollMs = (A.isDemo() ? 2 : Math.max(10, s.pollSec || 30)) * 1000, limit = Date.now() + (s.timeoutMin || 180) * 60000;
    let errorSeen = 0;
    while (running === job) {
      await new Promise((r) => setTimeout(r, pollMs));
      let st;
      try { st = await C.consoStatus(cl, A.cfg(), job.runId); }
      catch (e) { if (Date.now() > limit) return finish(job, "timeout", e.message); continue; }
      if (st.started && !job.startedAt) {
        job.startedAt = st.startedAt || new Date().toISOString(); job.step = "started"; job.user = job.user || st.user;
        upsert(job); render(); notify("Consolidation lancée", `OneStream a bien reçu la demande (${job.entity}, ${job.time}).`);
      }
      if (st.report) {
        job.report = st.report; job.step = "finished";
        return finish(job, st.report.ko ? "finished_with_issues" : "finished", null);
      }
      if (requestError) {
        const transient = /injoignable|relais|ne répond plus|délai|timeout/i.test(requestError);
        if (!job.startedAt && /refus|CONSO_USERS/i.test(requestError)) return finish(job, "refused", requestError);
        if (!transient && ++errorSeen >= 2) return finish(job, "failed", requestError);
      }
      if (Date.now() > limit) return finish(job, "timeout", `Pas de rapport après ${s.timeoutMin} min : vérifier l'activité des tâches (Task Activity) dans OneStream.`);
      if (requestDone && !requestError && job.startedAt) { job.step = "running"; upsert(job); }
      renderStatus();
    }
  }
  function finish(job, status, error) {
    job.status = status; job.error = error; job.finishedAt = new Date().toISOString();
    upsert(job); writeJob(job);
    if (running === job) running = null;
    const r = job.report;
    if (status === "finished") notify("Consolidation terminée", `${job.entity} ${job.time} : ${r ? r.checks.length : 0} contrôle(s) conforme(s).`);
    else if (status === "finished_with_issues") notify("Consolidation terminée avec écarts", `${r.ko} contrôle(s) en écart sur ${r.checks.length}.`);
    else notify("Consolidation en échec", error || status);
    render();
  }
  async function writeJob(job) {
    const name = `conso/${job.requestedAt.slice(0, 7)}/${job.runId}.json`;
    await A.writeLocalFile(name, JSON.stringify(job, null, 2) + "\n");
    if (job.finishedAt) {
      const head = "demande;creneau;environnement;sequence;cube;entite;scenario;periode;type;recue;terminee;statut;controles;ecarts;utilisateur_onestream;message\r\n";
      const line = [job.requestedAt, job.slot, job.env, job.sequenceName, job.cube, job.entity, job.scenario, job.time, job.calcType, job.startedAt, job.finishedAt,
        job.status, job.report ? job.report.checks.length : "", job.report ? job.report.ko : "", job.user, job.error || (job.report ? job.report.message : "")]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";") + "\r\n";
      await A.writeLocalFile("conso/historique.csv", line, "\uFEFF" + head);
    }
  }
  function markSlot(slotKey, extra) {
    const f = fired(); f[slotKey] = extra.status; LS.set(key("fired"), f);
    const s = settings();
    const job = Object.assign({ runId: C.newRunId("conso"), slot: slotKey, env: A.envLabel(), sequenceName: s.sequenceName, cube: s.cube, entity: s.entity,
      scenario: s.scenario, time: "", calcType: s.calcType, requestedAt: new Date().toISOString(), finishedAt: new Date().toISOString() }, extra);
    upsert(job);
    if (extra.status !== "missed") notify("Créneau non lancé", `${slotKey} : ${extra.error}`);
  }

  // ------------------------------------------------------------------ planificateur (toutes les 15 s)
  function tick() {
    const s = settings(), now = new Date();
    const last = LS.get(key("lastTick"), null);
    if (s.schedule.enabled && last) {
      C.missedSlots(s.schedule, new Date(last), now, fired()).forEach((m) =>
        markSlot(m.key, { status: "missed", error: "Page fermée ou ordinateur en veille à l'heure prévue." }));
    }
    LS.set(key("lastTick"), now.toISOString());
    const due = C.dueSlot(s.schedule, now, fired());
    if (due && !running) {
      const lock = LS.get("osoutil.conso.lock", null); // un seul onglet lance le creneau
      if (!lock || lock.tab === TAB_ID || lock.until < Date.now()) {
        LS.set("osoutil.conso.lock", { tab: TAB_ID, until: Date.now() + 60000 });
        const f = fired(); f[due.key] = "launched"; LS.set(key("fired"), f);
        launch(due.key);
      }
    }
    renderStatus();
  }
  setInterval(tick, 15000);
  setTimeout(tick, 1500);
  A.addLeaveGuard(() => (running ? "consolidation en cours" : settings().schedule.enabled ? "planification de consolidation active" : ""));

  // ------------------------------------------------------------------ ecran
  function statusHtml() {
    const s = settings(), now = new Date(), next = s.schedule.enabled ? C.nextSlot(s.schedule, now) : null;
    const until = (d) => { const m = Math.round((d - now) / 60000); return m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
    const steps = running ? [["requested", "Demandée"], ["started", "Reçue par OneStream"], ["finished", "Terminée, rapport lu"]] : [];
    const reached = (k) => ["requested", "started", "running", "finished"].indexOf(running.step) >= ["requested", "started", "running", "finished"].indexOf(k);
    return `<div class="conso-status ${s.schedule.enabled ? "on" : ""}">
      <div><span class="small muted">Planification</span><b>${s.schedule.enabled ? "ACTIVE" : "inactive"}</b>
        <span class="small">${s.schedule.enabled ? `${esc(s.schedule.slots.join(" · "))} · ${esc(DAYS.filter(([d]) => s.schedule.days.includes(d)).map(([, l]) => l).join(" "))}` : "Aucun lancement automatique."}</span></div>
      <div><span class="small muted">Prochain lancement</span><b>${next ? esc(next.at.toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" })) : "—"}</b>
        <span class="small">${next ? esc(until(next.at)) : ""}</span></div>
      <div><span class="small muted">En cours</span>${running ? `<b>${esc(running.entity)} · ${esc(running.time)}</b>
        <span class="small">${steps.map(([k, l]) => `${reached(k) ? "✅" : '<span class="spinner"></span>'} ${esc(l)}`).join(" → ")}</span>` : "<b>—</b>"}</div>
    </div>`;
  }
  function renderStatus() { const el = $("consoStatus"); if (el) el.innerHTML = statusHtml(); }

  function render() {
    const s = settings(), disc = A.discovery(), id = A.identity(), p = panel();
    if (!draft || draft._mk !== A.modeKey()) draft = Object.assign(JSON.parse(JSON.stringify(s)), { _mk: A.modeKey() });
    const d = draft, pr = prefs();
    const entityDim = A.cfg().dims.find((x) => x.dimType === "Entity");
    const entities = entityDim && A.getSnapshot(entityDim.key) ? A.getSnapshot(entityDim.key).rows : [];
    let periodNow = ""; try { periodNow = C.resolvePeriod(d.period, new Date()); } catch (e) { periodNow = "période illisible"; }
    const noRight = id && id.canConso === false;
    const sel = (idName, list, val, allowFree) => `<select id="${idName}">${!list.some(([v]) => v === val) ? `<option value="${esc(val)}" selected>${esc(val || "— choisir —")}</option>` : ""}${list.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const h = history();
    p.innerHTML = `${A.crumbs("Consolidation automatique")}
      <h1>Consolidation automatique</h1>
      <p class="lead">Lance une consolidation OneStream à la demande ou à heures fixes (par exemple 7 h, 13 h, 18 h et 22 h en jours ouvrés), suit son déroulement, lit le rapport de contrôle et vous prévient dans le navigateur au lancement puis à la fin.</p>
      <div class="callout warn small">La planification fonctionne <b>tant que cette page et la fenêtre du relais restent ouvertes</b> et que l'ordinateur ne se met pas en veille. Un créneau manqué est signalé, jamais rattrapé en silence.
        Pour une planification qui ne dépend d'aucun poste, OneStream dispose de son propre planificateur de tâches (Task Scheduler) : l'outil sert alors à suivre les rapports.</div>
      ${noRight ? '<div class="callout err small">Votre compte OneStream n\'est pas autorisé à lancer une consolidation (règle OS_ConsoAuto, liste CONSO_USERS).</div>' : ""}
      <div id="consoStatus">${statusHtml()}</div>
      <div class="row" style="margin:12px 0">
        <button class="primary" id="cLaunch" ${running || noRight ? "disabled" : ""}>Lancer maintenant…</button>
        <button id="cWall" title="Plein écran : état des consolidations du jour, pour un écran de suivi">Écran de surveillance</button>
        <button id="cToggle" ${noRight && !s.schedule.enabled ? "disabled" : ""}>${s.schedule.enabled ? "Désactiver la planification" : "Activer la planification…"}</button>
        <button id="cNotif">Notifications : ${esc(notifState())}</button>
        <label class="check small"><input type="checkbox" id="cSound" ${pr.sound ? "checked" : ""}> signal sonore</label>
        <label class="check small"><input type="checkbox" id="cWake" ${pr.wake ? "checked" : ""}> garder l'écran allumé pendant la planification</label>
      </div>

      <h2>Ce qui est consolidé</h2>
      <div class="card"><div class="form">
        <label>Séquence Data Management <input id="cSeq" value="${esc(d.sequenceName)}"><small>Fournie par l'administrateur (par défaut OS_ConsoAuto).</small></label>
        <label>Cube ${disc && disc.cubes.length ? sel("cCube", disc.cubes.map((c) => [c.name, `${c.name}${c.description ? " · " + c.description : ""}`]), d.cube) : `<input id="cCube" value="${esc(d.cube)}">`}</label>
        <label>Entité (sommet consolidé) <input id="cEntity" list="cEntities" value="${esc(d.entity)}" placeholder="ex. GROUPE">
          <datalist id="cEntities">${entities.map((e) => `<option value="${esc(e.name)}">${esc(e.description)}</option>`).join("")}</datalist>
          <small>${entities.length ? `${entities.length} entités proposées (liste lue).` : "Lisez la dimension des entités pour avoir la liste."}</small></label>
        <label>Scénario ${disc && disc.scenarios.length ? sel("cScenario", disc.scenarios.map((x) => [x.name, `${x.name}${x.description ? " · " + x.description : ""}`]), d.scenario) : `<input id="cScenario" value="${esc(d.scenario)}">`}</label>
        <label>Période ${sel("cPeriod", PERIODS.concat([[d.period, d.period]]).filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i), d.period)}
          <input id="cPeriodFree" placeholder="ou une période précise : 2026M11" value=""><small>Aujourd'hui : <b>${esc(periodNow)}</b>. Recalculée à chaque lancement.</small></label>
        <label>Type de calcul ${sel("cCalc", CALC_TYPES, d.calcType)}</label>
      </div></div>

      <h2>Créneaux</h2>
      <div class="card"><div class="form">
        <label>Heures de lancement <input id="cSlots" value="${esc(d.schedule.slots.join(", "))}"><small>Ex. 07:00, 13:00, 18:00, 22:00</small></label>
        <label>Jours <span class="row" style="gap:10px">${DAYS.map(([v, l]) => `<label class="check"><input type="checkbox" data-day="${v}" ${d.schedule.days.includes(v) ? "checked" : ""}> ${l}</label>`).join("")}</span></label>
        <label>Délai de grâce (minutes) <input id="cGrace" type="number" min="1" max="120" value="${esc(d.schedule.graceMin)}"><small>Au-delà, le créneau est déclaré manqué.</small></label>
        <label>Jours sans lancement <input id="cSkip" value="${esc((d.schedule.skipDates || []).join(", "))}" placeholder="2026-12-25, 2027-01-01"></label>
        <label>Surveillance : interroger OneStream toutes les (s) <input id="cPoll" type="number" min="10" value="${esc(d.pollSec)}"></label>
        <label>Abandonner sans rapport après (min) <input id="cTimeout" type="number" min="5" value="${esc(d.timeoutMin)}"></label>
      </div>
      <div class="row"><button id="cTestSlot">Ajouter un créneau de test (dans 2 min)</button></div></div>

      <h2>Contrôles du rapport</h2>
      <div class="card">
        <p class="small muted">Lus par OneStream à la fin de la consolidation, sur le cube, l'entité, le scénario et la période ci-dessus. Indiquez la fin du member script (ex. <code>A#EcartBilan:C#Local:V#YTD:F#Top:O#Top:I#Top</code>), la valeur attendue et la tolérance. Sans valeur attendue, le montant est simplement affiché.</p>
        <div class="tablebox" style="max-height:none"><table><thead><tr><th>Contrôle</th><th>Member script (fin)</th><th style="width:110px">Attendu</th><th style="width:110px">Tolérance</th><th></th></tr></thead><tbody>
          ${d.checks.map((c, i) => `<tr><td><input data-ck="${i}" data-f="label" aria-label="Contrôle ${i + 1} : libellé" value="${esc(c.label)}"></td><td><input data-ck="${i}" data-f="script" aria-label="Contrôle ${i + 1} : script" value="${esc(c.script)}" class="mono"></td>
            <td><input data-ck="${i}" data-f="expected" aria-label="Contrôle ${i + 1} : valeur attendue" value="${esc(c.expected)}"></td><td><input data-ck="${i}" data-f="tolerance" aria-label="Contrôle ${i + 1} : tolérance" value="${esc(c.tolerance)}"></td><td><button data-ckdel="${i}" aria-label="Supprimer le contrôle ${i + 1}" title="Supprimer ce contrôle">✕</button></td></tr>`).join("")}
        </tbody></table></div>
        <button id="cCheckAdd">+ Ajouter un contrôle</button>
      </div>
      <div class="row"><button class="primary" id="cSave">Enregistrer les réglages</button><span class="small muted">Enregistrés avec le profil ${esc(A.envLabel())} (et dans « Exporter la configuration »).</span></div>

      <h2>Lancées par OneStream (Task Scheduler)</h2>
      <p class="small muted">Consolidations planifiées côté serveur : elles tournent même poste éteint. L'outil relit leurs rapports dans la table de journal et vous prévient des nouveaux rapports tant qu'il est ouvert.
        <a href="https://mfaurel.github.io/conso/automatisation.html" target="_blank" rel="noopener">Comment les planifier ?</a></p>
      <div class="row"><button id="cSchedRefresh" ${sched.loading ? "disabled" : ""}>${sched.loading ? "Lecture…" : "Actualiser"}</button>
        <span class="small muted">${sched.at ? "Lu " + esc(A.ago(sched.at)) : ""}</span></div>
      <div id="cSched">${schedHtml()}</div>

      <h2>Historique</h2>
      <div class="row"><button id="cCsv" ${h.length ? "" : "disabled"}>Télécharger (CSV)</button><button id="cClear" ${h.length ? "" : "disabled"}>Vider</button></div>
      <div class="tablebox"><table id="cHist"><thead><tr><th>Demandée</th><th>Créneau</th><th>Périmètre</th><th>Statut</th><th>Durée</th><th>Contrôles</th><th></th></tr></thead><tbody>
        ${h.map((j) => `<tr><td class="small">${esc(A.fmtDate(j.requestedAt))}</td><td class="small">${esc(j.slot)}</td>
          <td class="small">${esc(j.cube)} / ${esc(j.entity)} / ${esc(j.scenario)} / ${esc(j.time)}</td><td>${A.pill(j.status)}</td>
          <td class="small">${j.finishedAt && j.startedAt ? esc(Math.max(1, Math.round((Date.parse(j.finishedAt) - Date.parse(j.requestedAt)) / 1000))) + " s" : "—"}</td>
          <td class="small">${j.report ? `${j.report.checks.length - j.report.ko} ✓ · ${j.report.ko} ✗` : esc(j.error || "")}</td>
          <td>${j.report || j.error ? `<button data-rep="${esc(j.runId)}">Rapport</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted">Aucune consolidation lancée depuis cet outil.</td></tr>'}
      </tbody></table></div>`;
    bind();
  }

  function readForm() {
    if (!draft) draft = Object.assign(JSON.parse(JSON.stringify(settings())), { _mk: A.modeKey() });
    const d = draft, v = (i) => ($(i) ? $(i).value.trim() : "");
    d.sequenceName = v("cSeq") || "OS_ConsoAuto"; d.cube = v("cCube"); d.entity = v("cEntity"); d.scenario = v("cScenario");
    d.period = v("cPeriodFree") || v("cPeriod"); d.calcType = v("cCalc");
    const slots = C.parseSlots(v("cSlots"));
    d.schedule.slots = slots.slots;
    d.schedule.days = [...panel().querySelectorAll("[data-day]")].filter((x) => x.checked).map((x) => Number(x.dataset.day));
    d.schedule.graceMin = Math.max(1, Number(v("cGrace")) || 20);
    d.schedule.skipDates = v("cSkip").split(/[\s,;]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
    d.pollSec = Math.max(10, Number(v("cPoll")) || 30); d.timeoutMin = Math.max(5, Number(v("cTimeout")) || 180);
    return slots.bad;
  }
  function save(extra) {
    const bad = readForm();
    try { C.resolvePeriod(draft.period, new Date()); } catch (e) { A.toast(e.message); return false; }
    if (bad.length) { A.toast("Heures illisibles ignorées : " + bad.join(", ")); }
    const out = JSON.parse(JSON.stringify(draft)); delete out._mk;
    Object.assign(out.schedule, extra || {});
    A.saveConso(out);
    draft = Object.assign(JSON.parse(JSON.stringify(out)), { _mk: A.modeKey() });
    return true;
  }

  function recap(s, what) {
    const id = A.identity(), row = (k, v) => `<div><span>${esc(k)}</span><b>${v}</b></div>`;
    let t = ""; try { t = C.resolvePeriod(s.period, new Date()); } catch (e) { t = "?"; }
    return `<div class="recap">
      ${row("Environnement", `<span class="${A.isProdReal() ? "issue-error" : ""}">${esc(A.envLabel())}</span>`)}
      ${row("Utilisateur OneStream", id && !id.error ? esc(id.user + (id.fullName ? " (" + id.fullName + ")" : "")) : '<span class="issue-warning">non vérifié : connectez-vous d\'abord</span>')}
      ${row("Action", esc(what))}
      ${row("Séquence", `<code>${esc(s.sequenceName)}</code>`)}
      ${row("Périmètre", `Cube <b>${esc(s.cube || "?")}</b> · entité <b>${esc(s.entity || "?")}</b> · scénario <b>${esc(s.scenario || "?")}</b> · période <b>${esc(t)}</b> (${esc(s.period)})`)}
      ${row("Type", esc((CALC_TYPES.find((c) => c[0] === s.calcType) || [0, s.calcType])[1]))}
      ${row("Contrôles du rapport", `${s.checks.filter((c) => c.label && c.script).length} contrôle(s) renseigné(s)`)}
    </div>`;
  }
  const prodCheck = () => !A.isProdReal() || ($("confirmName")?.value || "") === A.cfg().name;
  const prodField = () => (A.isProdReal() ? `<p>Production : tapez <b>${esc(A.cfg().name)}</b> pour confirmer.</p><input id="confirmName" style="width:100%" autocomplete="off">` : "");

  function bind() {
    $("cLaunch").onclick = async () => {
      if (!save()) return;
      const s = settings();
      if (!s.cube || !s.entity || !s.scenario) { A.toast("Renseignez le cube, l'entité et le scénario."); render(); return; }
      const ok = await A.modal("Lancer la consolidation maintenant ?", recap(s, "Consolidation immédiate") +
        `<h3>Résultat prévu</h3><p class="small">OneStream recalcule les données consolidées de ce périmètre, puis lit les contrôles. Vous serez prévenu à la réception par OneStream, puis à la fin, avec le rapport.</p>
         <h3>Réversibilité</h3><p class="small">Une consolidation ne modifie pas les données saisies : elle recalcule les montants consolidés et peut être relancée.</p>${prodField()}`,
        { okLabel: "Lancer la consolidation", danger: A.isProdReal(), wide: true, check: prodCheck });
      render();
      if (ok) launch(null);
    };
    $("cWall").onclick = openWall;
    $("cToggle").onclick = async () => {
      const s0 = settings();
      if (s0.schedule.enabled) { save({ enabled: false }); keepAwake(false); A.toast("Planification désactivée."); render(); return; }
      if (!save()) return;
      const s = settings();
      if (!s.cube || !s.entity || !s.scenario || !s.schedule.slots.length || !s.schedule.days.length) { A.toast("Renseignez le périmètre, au moins une heure et un jour."); render(); return; }
      const ok = await A.modal("Activer la planification ?", recap(s, "Consolidations automatiques") +
        `<h3>Quand</h3><p class="small"><b>${esc(s.schedule.slots.join(", "))}</b> · ${esc(DAYS.filter(([d]) => s.schedule.days.includes(d)).map(([, l]) => l).join(" "))}
          ${s.schedule.skipDates.length ? " · sauf " + esc(s.schedule.skipDates.join(", ")) : ""} · délai de grâce ${esc(s.schedule.graceMin)} min.</p>
         <p class="small">Chaque lancement revérifie la clé, journalise la demande, la réception par OneStream et le rapport. Cette page doit rester ouverte.</p>${prodField()}`,
        { okLabel: "Activer", danger: A.isProdReal(), wide: true, check: prodCheck });
      if (ok) {
        save({ enabled: true });
        LS.set(key("lastTick"), new Date().toISOString());
        if (prefs().wake) keepAwake(true);
        if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().then(render);
        A.toast("Planification active.");
      }
      render();
    };
    $("cNotif").onclick = async () => {
      if (!("Notification" in window)) { A.toast("Notifications indisponibles ici : ouvrez l'outil avec Lancer-Outil.cmd (adresse http://localhost)."); return; }
      await Notification.requestPermission(); render();
      if (Notification.permission === "granted") notify("Notifications actives", "Vous serez prévenu au lancement et à la fin de chaque consolidation.");
    };
    $("cSound").onchange = (e) => LS.set("osoutil.conso.prefs", Object.assign(prefs(), { sound: e.target.checked }));
    $("cWake").onchange = (e) => { LS.set("osoutil.conso.prefs", Object.assign(prefs(), { wake: e.target.checked })); keepAwake(e.target.checked && settings().schedule.enabled); };
    $("cTestSlot").onclick = () => {
      readForm();
      const t = new Date(Date.now() + 2 * 60000), slot = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
      draft.schedule.slots = C.parseSlots(draft.schedule.slots.concat([slot]).join(" ")).slots;
      if (!draft.schedule.days.includes(t.getDay())) draft.schedule.days.push(t.getDay());
      render(); A.toast(`Créneau ${slot} ajouté : enregistrez puis activez la planification pour l'essayer.`);
    };
    $("cCheckAdd").onclick = () => { readForm(); draft.checks.push({ label: "", script: "", expected: "0", tolerance: "1" }); render(); };
    panel().querySelectorAll("[data-ck]").forEach((inp) => (inp.oninput = () => (draft.checks[+inp.dataset.ck][inp.dataset.f] = inp.value)));
    panel().querySelectorAll("[data-ckdel]").forEach((b) => (b.onclick = () => { readForm(); draft.checks.splice(+b.dataset.ckdel, 1); render(); }));
    $("cSchedRefresh").onclick = () => loadSched(false);
    panel().querySelectorAll("[data-srep]").forEach((b) => (b.onclick = () => showSchedReport(b.dataset.srep)));
    $("cSave").onclick = () => { if (save()) { A.toast("Réglages de consolidation enregistrés."); render(); } };
    $("cCsv").onclick = () => A.download(`consolidations-${new Date().toISOString().slice(0, 10)}.csv`, C.CSV.stringify(
      ["demande", "creneau", "environnement", "cube", "entite", "scenario", "periode", "type", "recue", "terminee", "statut", "controles", "ecarts", "message"],
      history().map((j) => [j.requestedAt, j.slot, j.env, j.cube, j.entity, j.scenario, j.time, j.calcType, j.startedAt, j.finishedAt, j.status,
        j.report ? j.report.checks.length : "", j.report ? j.report.ko : "", j.error || (j.report ? j.report.message : "")])));
    $("cClear").onclick = async () => { if (await A.modal("Vider l'historique", "<p>Effacer l'historique des consolidations de ce navigateur ? Les fichiers du dossier « journaux\\conso » ne sont pas touchés.</p>")) { saveHistory([]); render(); } };
    panel().querySelectorAll("[data-rep]").forEach((b) => (b.onclick = () => showReport(history().find((j) => j.runId === b.dataset.rep))));
  }

  // ------------------------------------------------------------------ consolidations lancees par OneStream
  function schedHtml() {
    if (sched.error) return `<div class="callout warn small">${esc(sched.error)}</div>`;
    if (!sched.runs) return '<p class="small muted">Pas encore lu : connectez-vous, puis cliquez sur Actualiser.</p>';
    if (!sched.runs.length) return '<p class="small muted">Aucune consolidation planifiée par OneStream sur les 14 derniers jours (identifiant « sched-… » dans la table de journal).</p>';
    return `<div class="tablebox" style="max-height:300px"><table><thead><tr><th>Démarrée</th><th>Périmètre</th><th>Statut</th><th>Terminée</th><th></th></tr></thead><tbody>
      ${sched.runs.map((r) => `<tr><td class="small">${esc(A.fmtDate(r.startedAt))}</td><td class="small">${esc(r.pov || r.cube)} / ${esc(r.entity)}</td><td>${A.pill(r.status)}</td>
        <td class="small">${r.finishedAt ? esc(A.fmtDate(r.finishedAt)) : "—"}</td><td>${r.finishedAt ? `<button data-srep="${esc(r.runId)}">Rapport</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
  }
  async function loadSched(quiet) {
    if (sched.loading) return;
    if (sched.mk !== A.modeKey()) sched = { runs: null, error: "", loading: false, at: null, mk: A.modeKey() }; // autre profil : on repart de zero
    const id = A.identity();
    if (quiet && (!id || id.error)) return;
    sched.loading = true; if (!quiet && currentIsConso()) render();
    try {
      const runs = await C.consoScheduledRuns(A.client(), A.cfg(), 14);
      const k = key("schedSeen"), first = LS.get(k, null) === null, seen = new Set(LS.get(k, []));
      runs.filter((r) => r.finishedAt && !seen.has(r.runId)).forEach((r) => {
        seen.add(r.runId);
        if (!first) notify(r.status === "finished" ? "Consolidation OneStream terminée" : "Consolidation OneStream : écarts", `${r.pov || r.cube} / ${r.entity} (${r.status === "finished" ? "tous les contrôles conformes" : r.message || r.status}).`);
      });
      LS.set(k, [...seen].slice(-300));
      sched.runs = runs; sched.error = ""; sched.at = new Date().toISOString();
    } catch (e) { if (!quiet) sched.error = e.message; }
    sched.loading = false;
    if (currentIsConso()) render();
  }
  const currentIsConso = () => { const s = document.querySelector("section[data-panel].active"); return s && s.dataset.panel === "conso"; };
  async function showSchedReport(runId) {
    const r = (sched.runs || []).find((x) => x.runId === runId);
    let st;
    try { st = await C.consoStatus(A.client(), A.cfg(), runId); } catch (e) { A.toast(e.message); return; }
    if (!st.report || !r) { A.toast("Rapport introuvable."); return; }
    showReport({ runId, slot: "OneStream (Task Scheduler)", env: A.envLabel(), cube: r.cube, entity: r.entity, scenario: (r.pov.split(" / ")[1] || ""), time: (r.pov.split(" / ")[2] || ""),
      calcType: st.report.calcStatus || "", requestedAt: r.startedAt, startedAt: r.startedAt, finishedAt: r.finishedAt, status: r.status, user: r.user, report: st.report, error: null });
  }
  setInterval(() => loadSched(true), 5 * 60000);
  setTimeout(() => loadSched(true), 4000);

  function summary(j) {
    const r = j.report;
    return [`Consolidation ${j.slot === "manuel" ? "manuelle" : "planifiée (" + j.slot + ")"} – ${j.env}`,
      `Périmètre : ${j.cube} / ${j.entity} / ${j.scenario} / ${j.time} · ${j.calcType}`,
      `Demandée : ${A.fmtDate(j.requestedAt)} · reçue par OneStream : ${A.fmtDate(j.startedAt)} · terminée : ${A.fmtDate(j.finishedAt)}`,
      `Utilisateur OneStream : ${j.user || "—"} · lot ${j.runId}`,
      `Statut : ${j.status}${j.error ? " – " + j.error : ""}`,
      r ? `Contrôles : ${r.checks.length - r.ko} conforme(s), ${r.ko} en écart` : "",
      ...(r ? r.checks.map((c) => `  - ${c.label} : ${c.value ?? "?"} (attendu ${c.expected || "—"}) ${c.status}`) : [])].filter(Boolean).join("\n");
  }
  function showReport(j) {
    if (!j) return;
    const r = j.report;
    A.modal("Rapport de consolidation", `<pre class="summary">${esc(summary(j))}</pre>
      ${r ? `<div class="tablebox" style="max-height:300px"><table><thead><tr><th>Contrôle</th><th>Valeur</th><th>Attendu</th><th>Résultat</th><th>Détail</th></tr></thead><tbody>
        ${r.checks.map((c) => `<tr><td>${esc(c.label)}</td><td class="mono">${esc(c.value == null ? "—" : c.value.toLocaleString("fr-FR"))}</td><td class="mono">${esc(c.expected || "—")}</td><td>${A.pill(c.status)}</td><td class="small mono">${esc(c.message)}</td></tr>`).join("")}
      </tbody></table></div><p class="small">${esc(r.message)}</p>` : ""}
      <div class="row"><button id="crCopy">Copier le résumé</button><button id="crPrint">Imprimer / PDF</button></div>`,
      { okLabel: "Fermer", hideCancel: true, wide: true, onOpen: (box) => {
        box.querySelector("#crCopy").onclick = async () => A.toast((await A.copyText(summary(j))) ? "Résumé copié." : "Copie impossible.");
        box.querySelector("#crPrint").onclick = A.printModal;
      } });
  }

  A.registerPanel("conso", () => { draft = null; render(); if (!sched.runs && !sched.loading) loadSched(true); });
  // ------------------------------------------------------------------ ecran de surveillance (AUTO-08)
  let wall = null;
  /** Creneaux du jour (planifies par l'outil) et executions du jour (outil + Task Scheduler OneStream), du plus recent au plus ancien. */
  function wallData() {
    const s = settings(), now = new Date(), today = now.toDateString();
    const mine = history().filter((j) => new Date(j.requestedAt).toDateString() === today);
    const slots = (s.schedule.enabled ? s.schedule.slots : []).map((slot) => {
      const at = new Date(now); const [h, m] = slot.split(":").map(Number); at.setHours(h, m, 0, 0);
      const job = mine.find((j) => j.slot && j.slot.endsWith(slot));
      return { slot, at, job, state: job ? job.status : at > now ? "upcoming" : "late" };
    });
    const server = (sched.runs || []).filter((r) => new Date(r.startedAt || r.finishedAt || 0).toDateString() === today);
    return { s, now, slots, mine, server };
  }
  const WALL_LABEL = { upcoming: ["info", "à venir"], late: ["warn", "en attente"], running: ["warn", "en cours"], finished: ["ok", "terminée"], finished_with_issues: ["warn", "écarts"], failed: ["err", "échec"], timeout: ["err", "sans rapport"], missed: ["err", "manquée"], refused: ["err", "refusée"], started: ["warn", "en cours"] };
  function wallHtml() {
    const { s, now, slots, mine, server } = wallData();
    const lbl = (st) => { const [c, l] = WALL_LABEL[st] || ["info", st]; return `<span class="pill ${c}">${esc(l)}</span>`; };
    const rows = [
      ...mine.map((j) => ({ t: j.requestedAt, who: "Outil · " + (j.slot === "manuel" ? "manuel" : "créneau " + j.slot.split(" ").pop()), what: `${j.entity} / ${j.time || ""}`, st: j.status, ok: j.report ? `${j.report.passed ?? ""}` : "" })),
      ...server.map((r) => ({ t: r.startedAt || r.finishedAt, who: "OneStream (Task Scheduler)", what: `${r.pov || r.cube} / ${r.entity}`, st: r.status })),
    ].sort((a, b) => String(b.t).localeCompare(String(a.t)));
    const worst = [...slots.map((x) => x.state), ...rows.map((r) => r.st)];
    const level = worst.some((x) => ["failed", "timeout", "missed", "refused"].includes(x)) ? "err" : worst.some((x) => ["finished_with_issues", "running", "started", "late"].includes(x)) ? "warn" : "ok";
    return `<div class="wall-head ${level}"><div class="wall-clock">${esc(now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }))}</div>
      <div><b>${esc(A.envLabel())}</b><div>${esc(now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }))}</div></div>
      <div class="wall-state">${level === "ok" ? "Tout est conforme" : level === "warn" ? "À surveiller" : "Anomalie"}</div>
      <button id="wallClose" aria-label="Quitter l'écran de surveillance">Quitter (Échap)</button></div>
      ${running ? `<div class="wall-running"><span class="spinner"></span> Consolidation en cours : ${esc(running.entity)} · ${esc(running.time)}</div>` : ""}
      <h2>Créneaux du jour</h2>
      ${slots.length ? `<div class="wall-slots">${slots.map((x) => `<div class="wall-slot ${x.state}"><b>${esc(x.slot)}</b>${lbl(x.state)}</div>`).join("")}</div>` : `<p class="muted">${s.schedule.enabled ? "Aucun créneau aujourd'hui." : "Planification de l'outil inactive."}</p>`}
      <h2>Exécutions du jour</h2>
      ${rows.length ? `<table class="wall-table"><tbody>${rows.map((r) => `<tr><td>${esc(new Date(r.t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }))}</td><td>${esc(r.who)}</td><td>${esc(r.what)}</td><td>${lbl(r.st)}</td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aucune exécution aujourd\'hui.</p>'}
      <p class="small muted">Actualisé à ${esc(now.toLocaleTimeString("fr-FR"))} · relecture de OneStream toutes les 2 minutes${sched.error ? " · " + esc(sched.error) : ""}</p>`;
  }
  function openWall() {
    if (wall) return;
    wall = document.createElement("div"); wall.className = "wall"; wall.setAttribute("role", "dialog"); wall.setAttribute("aria-label", "Écran de surveillance des consolidations");
    document.body.appendChild(wall);
    const el = wall;
    const draw = () => { if (wall !== el) return; el.innerHTML = wallHtml(); const b = el.querySelector("#wallClose"); if (b) b.onclick = closeWall; };
    const onKey = (e) => { if (e.key === "Escape") closeWall(); };
    document.addEventListener("keydown", onKey);
    wall._timers = [setInterval(draw, 15000), setInterval(() => loadSched(true).then(draw), 120000)];
    wall._onKey = onKey;
    draw(); loadSched(true).then(draw);
    keepAwake(true);
    if (wall.requestFullscreen) wall.requestFullscreen().catch(() => {});
  }
  function closeWall() {
    if (!wall) return;
    wall._timers.forEach(clearInterval); document.removeEventListener("keydown", wall._onKey);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    wall.remove(); wall = null;
    if (!prefs().wake) keepAwake(false);
  }
  document.addEventListener("fullscreenchange", () => { if (wall && !document.fullscreenElement && wall._wasFull) closeWall(); if (wall && document.fullscreenElement) wall._wasFull = true; });

  window.OSConso = { tick, launch, openWall, closeWall }; // pour les tests
})();
