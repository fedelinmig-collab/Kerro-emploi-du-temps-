/* ============================================================================
   AGENDA KERRO — BACKEND GOOGLE APPS SCRIPT (v3)
   ----------------------------------------------------------------------------
   Classeur : "Emploi du temps kerro air" (onglet "Etat" pour l'état JSON).
   Projet : "Projet sans titre" — ID 1lUo-6fadcqRmyz0ubUcLte9ZXeMUvacbkWyig64WuATVhBVkOvmERSwY
   Compte : fedelin.migaud@gmail.com — Déploiement web : AKfycbxsARfpNbruQR3k2qzGWQhOwSC3Qtk6IKQYCjemCFc_g7UKJuHuNr-LYIsdTP0yALfjJA

   Ce fichier reprend TOUT le code v2 (synchro d'état + sendMail) sans
   changer son comportement, et ajoute les fonctionnalités décrites dans
   DEPLOY_NOTES.md (récap du matin, rappels, synchro Google Agenda,
   bilan, archives, stats, sauvegardes, lots, modèles, météo, matériel,
   alertes, suggestions Gmail).

   RÈGLES ABSOLUES :
   - Aucun e-mail ne part jamais vers un prospect sans que Kerro ait
     appuyé sur Envoyer dans l'appli. Les e-mails automatiques (récap,
     rappels, bilan) vont uniquement à Kerro, à fedelin.mig@gmail.com.
   - Chaque fonctionnalité est entourée de try/catch : une panne d'une
     fonction ne doit jamais casser les autres ni la synchro d'état.
   - Quotas gratuits : MailApp 100 e-mails/jour, 6 minutes max par
     exécution. Pas de boucle lourde, pas d'appel en masse.
   ========================================================================== */

/* ---------- Constantes ---------- */
var SHEET_NAME = "Etat";                 // onglet qui stocke l'état JSON
var MY_EMAIL = "fedelin.mig@gmail.com";  // seul destinataire des e-mails automatiques
var TZ = "Europe/Paris";
var OBJECTIF_SPORT = 4;                  // séances de sport visées par semaine
var CAL_MARKER = "[Kerro Agenda]";       // marque dans la description des événements créés par l'appli

var JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
var MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/* Catégories : l'appli utilise les codes courts (prosp, prod), le serveur
   les normalise vers des noms lisibles. Les deux formes sont acceptées. */
var CATNAMES = {
  prospection: "Prospection", youtube: "YouTube", tournage: "Tournage / post-prod",
  dev: "Développement", contacts: "Contacts / collabs", sport: "Sport", pause: "Pause"
};
function normCat(cat) {
  if (cat === "prosp" || cat === "prospection") return "prospection";
  if (cat === "prod" || cat === "tournage") return "tournage";
  if (cat === "youtube") return "youtube";
  if (cat === "dev") return "dev";
  if (cat === "contacts") return "contacts";
  if (cat === "sport") return "sport";
  if (cat === "pause") return "pause";
  return "dev";
}
function catName(cat) { return CATNAMES[normCat(cat)] || "Divers"; }

/* Semaine type d'origine — COPIE de celle de l'appli (index.html, TEMPLATE).
   Elle ne sert que quand l'état ne contient pas de customTemplate.
   Si la semaine type change dans l'appli, recopier ici aussi. */
var DEFAULT_TEMPLATE = {
  1: [ // Lundi
    { s: "09:00", e: "09:30", t: "Plan de semaine", cat: "dev" },
    { s: "10:00", e: "11:00", t: "Prospection entreprises", cat: "prosp", lot: "ent" },
    { s: "11:00", e: "12:30", t: "Développement entreprise – offre, packs, tarifs", cat: "dev" },
    { s: "12:30", e: "14:00", t: "Pause vraie – déj sans écran + marche", cat: "pause" },
    { s: "14:00", e: "15:15", t: "Prépa productions", cat: "prod" },
    { s: "15:30", e: "16:15", t: "Prospection artistes", cat: "prosp", lot: "art" },
    { s: "18:00", e: "19:00", t: "Sport – Force / salle", cat: "sport" }
  ],
  2: [ // Mardi
    { s: "08:30", e: "09:00", t: "Check matériel", cat: "prod" },
    { s: "09:00", e: "12:30", t: "Tournage / Interview", cat: "prod" },
    { s: "12:30", e: "13:30", t: "Pause déj", cat: "pause" },
    { s: "13:30", e: "15:15", t: "Tournage suite / B-roll", cat: "prod" },
    { s: "15:30", e: "16:15", t: "Prospection artistes", cat: "prosp", lot: "art" },
    { s: "16:15", e: "17:30", t: "Sauvegarde & tri", cat: "prod" },
    { s: "18:00", e: "18:40", t: "Cardio léger / mobilité", cat: "sport" }
  ],
  3: [ // Mercredi
    { s: "09:00", e: "10:00", t: "YouTube – écriture", cat: "youtube" },
    { s: "10:00", e: "11:00", t: "Prospection entreprises", cat: "prosp", lot: "ent" },
    { s: "11:00", e: "12:30", t: "YouTube – tournage", cat: "youtube" },
    { s: "12:30", e: "14:00", t: "Pause vraie", cat: "pause" },
    { s: "14:00", e: "15:15", t: "YouTube – montage v1", cat: "youtube" },
    { s: "15:30", e: "17:00", t: "Nouveaux contacts / collabs", cat: "contacts" },
    { s: "18:00", e: "19:00", t: "Sport – séance principale", cat: "sport" }
  ],
  4: [ // Jeudi
    { s: "09:00", e: "12:30", t: "Tournage clip / client", cat: "prod" },
    { s: "12:30", e: "13:30", t: "Pause déj", cat: "pause" },
    { s: "13:30", e: "15:15", t: "Post-prod client", cat: "prod" },
    { s: "15:30", e: "16:15", t: "Prospection artistes", cat: "prosp", lot: "art" },
    { s: "16:15", e: "17:15", t: "Appel découverte", cat: "contacts" },
    { s: "18:00", e: "18:40", t: "Course / mobilité", cat: "sport" }
  ],
  5: [ // Vendredi
    { s: "09:00", e: "10:00", t: "Livraisons clients", cat: "prod" },
    { s: "10:00", e: "11:00", t: "Prospection entreprises", cat: "prosp", lot: "ent" },
    { s: "11:00", e: "12:30", t: "YouTube – finition & publication", cat: "youtube" },
    { s: "12:30", e: "14:00", t: "Pause vraie", cat: "pause" },
    { s: "14:00", e: "15:15", t: "Développement entreprise – portfolio, témoignages", cat: "dev" },
    { s: "15:30", e: "16:00", t: "Prospection artistes", cat: "prosp", lot: "art" },
    { s: "16:00", e: "17:30", t: "Bilan de semaine", cat: "dev" },
    { s: "18:00", e: "19:00", t: "Sport – séance du vendredi", cat: "sport" }
  ]
};

/* Matériel de base pour un tournage (voir getGearList plus bas). */
var GEAR_DEFAULT = [
  "Amaran 300", "Nanlite 150 x2", "Trépied girafe", "Trépieds lumières",
  "Softbox carrées", "Softbox ronde", "Fresnel", "Batterie 500 W"
];

/* Météo Open-Meteo pour Nantes, sans clé (gratuit). */
var METEO_URL = "https://api.open-meteo.com/v1/forecast?latitude=47.2184&longitude=-1.5536&daily=precipitation_probability_max,sunrise,sunset&timezone=Europe%2FParis&forecast_days=7";

/* ---------- Petits outils ---------- */

/* Exécute fn en attrapant toute erreur (loguée, jamais propagée). */
function safe(fn, label) {
  try { return fn(); } catch (e) { Logger.log("Erreur [" + label + "] : " + e); return null; }
}

function pad(n) { return (n < 10 ? "0" : "") + n; }
function fmtDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function fmtDateFR(d) { return JOURS[d.getDay()] + " " + d.getDate() + " " + MOIS[d.getMonth()]; }
function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
function mondayOf(d) { var x = new Date(d); var shift = (x.getDay() + 6) % 7; return addDays(x, -shift); }
function mins(hhmm) { var p = String(hhmm || "00:00").split(":"); return (+p[0]) * 60 + (+p[1] || 0); }
function durMin(b) { var d = mins(b.e) - mins(b.s); return d > 0 ? d : 0; }
function fmtHours(min) {
  if (min < 60) return min + " min";
  var h = Math.floor(min / 60), m = min % 60;
  return h + " h" + (m ? " " + pad(m) : "");
}
/* "2026-12-14T08:12" -> "08:12" */
function hhmm(iso) {
  if (!iso) return "";
  var parts = String(iso).split("T");
  if (parts.length < 2) return String(iso);
  return parts[1].substring(0, 5);
}
/* Semaine ISO 8601, ex. "2026-W51" (même calcul que dans l'appli). */
function isoWeekKey(d) {
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day + 3);
  var firstThu = new Date(x.getFullYear(), 0, 4);
  var fday = (firstThu.getDay() + 6) % 7;
  firstThu.setDate(firstThu.getDate() - fday + 3);
  var week = 1 + Math.round((x - firstThu) / (7 * 24 * 3600 * 1000));
  return x.getFullYear() + "-W" + pad(week);
}
/* Échappe une cellule CSV (séparateur point-virgule). */
function csvCell(v) {
  var s = String(v == null ? "" : v);
  if (s.indexOf(";") !== -1 || s.indexOf('"') !== -1 || s.indexOf("\n") !== -1) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

/* ---------- Accès aux onglets ---------- */

function getSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange("B1").setValue("État JSON (ne pas modifier à la main)");
    sheet.getRange("B2").setValue("Dernière synchronisation");
    sheet.getRange("B3").setValue("Semaine ISO");
    sheet.setColumnWidth(1, 420);
  }
  return sheet;
}

/* Récupère l'onglet ou le crée avec sa ligne d'en-têtes. */
function getOrCreateSheet(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (headers && sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* Lit l'état JSON de l'appli (onglet Etat, cellule A1). Renvoie null si vide. */
function getState() {
  var raw = getSheet().getRange("A1").getValue();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { Logger.log("État illisible : " + e); return null; }
}

/* Semaine type effective : customTemplate de l'état si elle existe,
   sinon la semaine type d'origine (copie dans ce fichier). */
function effectiveTemplate(state) {
  if (state && state.customTemplate) return state.customTemplate;
  return DEFAULT_TEMPLATE;
}

/* Blocs d'une journée, avec un identifiant stable.
   id = celui du bloc s'il existe, sinon "b{dow}-{index}" comme dans l'appli. */
function blocksForDay(state, date) {
  var dow = date.getDay();
  var tpl = effectiveTemplate(state);
  var arr = tpl[dow] || tpl[String(dow)] || [];
  return arr.map(function (b, i) {
    return {
      id: b.id || ("b" + dow + "-" + i),
      s: b.s || "", e: b.e || "", t: b.t || "(sans titre)",
      cat: b.cat || "dev", lot: b.lot || null, note: b.note || null
    };
  });
}

/* Les 5 jours ouvrés (lun.–ven.) de la semaine de la date donnée. */
function weekDays(refDate) {
  var mon = mondayOf(refDate || new Date());
  var out = [];
  for (var i = 0; i < 5; i++) out.push(addDays(mon, i));
  return out;
}

/* Un bloc est-il coché ? Les clés dans l'état sont "AAAA-MM-JJ|id"
   (ex. "2026-12-14|b1-0"). On accepte aussi la forme courte "b1-0". */
function isChecked(checked, dateStr, blockId) {
  if (!checked) return false;
  if (checked[dateStr + "|" + blockId]) return true;
  if (checked[blockId]) return true;
  return false;
}

/* Analyse la semaine en cours : totaux, temps par catégorie (blocs
   cochés), sport, et le détail par jour. Sert aux stats, au bilan
   et aux alertes, pour ne pas recalculer trois fois. */
function analyzeWeek(state) {
  var checked = state && state.checked ? state.checked : {};
  var total = 0, done = 0, sportDone = 0, sportPlanned = 0;
  var minutesByCat = {};
  var perDay = {};
  weekDays(new Date()).forEach(function (d) {
    var dateStr = fmtDate(d);
    var dayDone = 0, dayTotal = 0;
    blocksForDay(state, d).forEach(function (b) {
      total++; dayTotal++;
      var c = normCat(b.cat);
      if (c === "sport") sportPlanned++;
      if (isChecked(checked, dateStr, b.id)) {
        done++; dayDone++;
        minutesByCat[c] = (minutesByCat[c] || 0) + durMin(b);
        if (c === "sport") sportDone++;
      }
    });
    perDay[dateStr] = { done: dayDone, total: dayTotal };
  });
  return {
    total: total, done: done, minutesByCat: minutesByCat,
    sportDone: sportDone, sportPlanned: sportPlanned, perDay: perDay
  };
}

/* ============================================================================
   API WEB (comportement d'origine conservé)
   GET  : renvoie l'état + les enrichissements (stats, alertes, lots,
          modèles, météo, événements Agenda, matériel).
   POST : état complet (last-write-wins) ou action "sendMail".
   Chaque enrichissement est isolé : s'il plante, l'état part quand même.
   ========================================================================== */

function doGet() {
  var sheet = getSheet();
  var raw = sheet.getRange("A1").getValue();
  var state = null;
  if (raw) {
    try { state = JSON.parse(raw); } catch (e) {
      return jsonOutput({ ok: false, error: "État illisible dans la feuille Etat", state: null });
    }
  }
  var out = { ok: true, state: state };
  if (state) {
    safe(function () { out.stats = computeStats(state); }, "stats doGet");
    safe(function () { out.alerts = computeAlerts(state); }, "alertes doGet");
    safe(function () { out.gear = gearForWeek(state); }, "matériel doGet");
  }
  safe(function () { out.lots = readLots(); }, "lots doGet");
  safe(function () { out.templates = readTemplates(); }, "modèles doGet");
  safe(function () { out.meteo = readMeteo(); }, "météo doGet");
  safe(function () { out.calendarEvents = getCalendarEventsForApp(); }, "agenda doGet");
  safe(function () { out.suggestions = readSuggestions(); }, "suggestions doGet");
  return jsonOutput(out);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var savedState = null;
  var result;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      result = jsonOutput({ ok: false, error: "Corps de requête vide" });
    } else {
      var data = JSON.parse(e.postData.contents);
      if (data && data.action === "sendMail") {
        result = sendMailAction(data);
      } else {
        var state = data;
        if (!state || typeof state !== "object" || !state.checked) {
          result = jsonOutput({ ok: false, error: "État invalide" });
        } else {
          var sheet = getSheet();
          var currentRaw = sheet.getRange("A1").getValue();
          if (currentRaw) {
            try {
              var current = JSON.parse(currentRaw);
              if (current.updatedAt && state.updatedAt && current.updatedAt > state.updatedAt) {
                result = jsonOutput({ ok: true, ignored: "État plus ancien que celui stocké" });
              }
            } catch (ignored) {}
          }
          if (!result) {
            sheet.getRange("A1").setValue(JSON.stringify(state));
            sheet.getRange("A2").setValue(new Date());
            sheet.getRange("A3").setValue(state.week || "");
            savedState = state;
            result = jsonOutput({ ok: true, week: state.week || null, updatedAt: state.updatedAt || null });
          }
        }
      }
    }
  } catch (err) {
    result = jsonOutput({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
  /* Après chaque synchro réussie, on pousse les blocs vers Google Agenda.
     En dehors du verrou, et sans jamais faire échouer la réponse. */
  if (savedState) {
    safe(function () { syncCalendar(savedState); }, "synchro agenda après doPost");
  }
  return result;
}

/* ---------- 1. Envoi d'e-mail depuis l'appli (déjà en v2) ----------
   Appelé uniquement quand Kerro appuie sur Envoyer dans l'onglet
   Prospection. Rien ne part jamais tout seul vers un prospect.
   Chaque envoi réussi est consigné dans l'onglet "Envois". */
function sendMailAction(data) {
  if (!data.to || !data.subject || !data.body) {
    return jsonOutput({ ok: false, error: "Destinataire, objet ou message manquant" });
  }
  MailApp.sendEmail({
    to: data.to,
    subject: data.subject,
    body: data.body,
    name: "Kerro Air"
  });
  safe(function () {
    var sh = getOrCreateSheet("Envois", ["Date", "Destinataire", "Nom", "Objet"]);
    sh.appendRow([new Date(), data.to, data.name || "", data.subject]);
  }, "historique envois");
  return jsonOutput({ ok: true, sentTo: data.to, sentAt: data.sentAt || new Date().getTime() });
}

/* ============================================================================
   2. RÉCAP DU MATIN — déclencheur quotidien ~7h30 (sendMorningRecap)
   Envoie à Kerro seul la journée du jour : blocs, horaires, notes,
   lots de prospection. Le week-end, un petit message "journée off".
   ========================================================================== */
function sendMorningRecap() {
  safe(function () {
    var state = getState();
    var today = new Date();
    var dow = today.getDay();
    var subject = "Ta journée – " + fmtDateFR(today);
    var lines = [];
    lines.push("Salut Kerro,");
    lines.push("");
    if (dow === 0 || dow === 6) {
      lines.push("Aujourd'hui c'est " + (dow === 6 ? "samedi" : "dimanche") + " : journée off.");
      lines.push("Pas de prospection, pas de tournage, pas de montage.");
      lines.push("Recharge les batteries, la semaine reprend lundi.");
    } else {
      var dateStr = fmtDate(today);
      var checked = state && state.checked ? state.checked : {};
      var blocks = blocksForDay(state, today);
      lines.push("Ta journée du " + fmtDateFR(today) + " :");
      lines.push("");
      blocks.forEach(function (b) {
        var mark = isChecked(checked, dateStr, b.id) ? "[x]" : "[ ]";
        lines.push(mark + " " + b.s + " – " + b.e + " : " + b.t + " (" + catName(b.cat) + ")");
        if (b.note) lines.push("    Note : " + b.note);
      });
      /* Lots de prospection du jour, lus dans l'onglet "Lots". */
      var lots = readLots().filter(function (l) { return l.date === dateStr; });
      if (lots.length) {
        lines.push("");
        lines.push("Lots de prospection du jour :");
        lots.forEach(function (l) {
          lines.push("• " + l.nom + (l.handle ? " (" + l.handle + ")" : "") + (l.type ? " – " + l.type : ""));
        });
      }
      /* Météo du jour si elle est connue. */
      var meteo = readMeteo().filter(function (m) { return m.date === dateStr; })[0];
      if (meteo) {
        lines.push("");
        lines.push("Météo à Nantes : " + (meteo.pluie !== "" ? meteo.pluie + " % de pluie" : "pluie inconnue") +
          (meteo.lever ? ", soleil de " + meteo.lever + " à " + meteo.coucher : "") + ".");
      }
    }
    lines.push("");
    lines.push("Bonne journée !");
    lines.push("— Ton agenda Kerro Air");
    MailApp.sendEmail({ to: MY_EMAIL, subject: subject, body: lines.join("\n"), name: "Kerro Air – Agenda" });
  }, "récap du matin");
}

/* ============================================================================
   3. RAPPELS AVANT UN BLOC — déclencheur toutes les 15 minutes
   (sendReminders). Envoie un e-mail à Kerro pour le prochain bloc qui
   commence dans moins de 30 minutes, seulement pour les catégories
   tournage, contacts et prospection. Chaque rappel envoyé est noté
   dans l'onglet "Rappels" (date + heure + titre) pour ne pas le
   renvoyer deux fois.
   ========================================================================== */
function sendReminders() {
  safe(function () {
    var state = getState();
    var now = new Date();
    var dow = now.getDay();
    if (dow === 0 || dow === 6) return; // week-end off, pas de rappel
    var dateStr = fmtDate(now);
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var sh = getOrCreateSheet("Rappels", ["Date", "Heure", "Titre", "Envoyé le"]);
    var sent = {};
    sh.getDataRange().getValues().forEach(function (r, i) {
      if (i === 0) return;
      sent[r[0] + "|" + r[1] + "|" + r[2]] = true;
    });
    blocksForDay(state, now).forEach(function (b) {
      var c = normCat(b.cat);
      if (c !== "tournage" && c !== "contacts" && c !== "prospection") return;
      var delta = mins(b.s) - nowMin;
      if (delta <= 0 || delta > 30) return; // pas encore, ou déjà commencé
      var key = dateStr + "|" + b.s + "|" + b.t;
      if (sent[key]) return;
      var body = "Rappel : « " + b.t + " » commence à " + b.s + " (" + catName(b.cat) + ")." +
        (b.note ? "\nNote : " + b.note : "") +
        "\n\n— Ton agenda Kerro Air";
      MailApp.sendEmail({ to: MY_EMAIL, subject: "Rappel : " + b.t + " à " + b.s, body: body, name: "Kerro Air – Agenda" });
      sh.appendRow([dateStr, b.s, b.t, new Date()]);
    });
  }, "rappels");
}

/* ============================================================================
   4. SYNCHRO DEUX SENS AVEC GOOGLE AGENDA
   - syncCalendar(state) : pour chaque bloc de la semaine en cours, crée
     ou met à jour un événement dans l'agenda principal. La correspondance
     bloc → eventId est stockée dans l'onglet "Agenda" (clé bloc, date,
     eventId, titre, début, fin). Si un bloc disparaît, son événement de
     la semaine en cours est supprimé. Les événements des semaines
     passées ne sont jamais touchés.
   - getCalendarEventsForApp() : renvoie les événements Agenda de la
     semaine qui ne viennent PAS d'un bloc (reconnus grâce à la marque
     [Kerro Agenda] dans leur description), pour que l'appli les affiche.
   Déclencheur : toutes les 30 minutes (syncCalendarTrigger) + après
   chaque doPost de synchro (voir doPost).
   ========================================================================== */
function syncCalendar(state) {
  var cal = CalendarApp.getDefaultCalendar();
  var map = getOrCreateSheet("Agenda", ["Clé bloc", "Date", "EventId", "Titre", "Début", "Fin"]);
  var rows = map.getDataRange().getValues();
  var byKey = {};
  rows.forEach(function (r, i) {
    if (i === 0) return;
    if (r[0]) byKey[r[0]] = { row: i + 1, date: String(r[1]), eventId: r[2] };
  });
  var days = weekDays(new Date());
  var seen = {};
  days.forEach(function (d) {
    var dateStr = fmtDate(d);
    blocksForDay(state, d).forEach(function (b) {
      var key = dateStr + "|" + b.id;
      seen[key] = true;
      var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +b.s.split(":")[0], +b.s.split(":")[1] || 0);
      var end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +b.e.split(":")[0], +b.e.split(":")[1] || 0);
      var desc = CAL_MARKER + (b.note ? "\n" + b.note : "");
      var existing = byKey[key];
      if (existing && existing.eventId) {
        var ev = null;
        try { ev = cal.getEventById(existing.eventId); } catch (e) { ev = null; }
        if (ev) {
          /* Met à jour seulement si quelque chose a changé. */
          if (ev.getTitle() !== b.t || ev.getStartTime().getTime() !== start.getTime() || ev.getEndTime().getTime() !== end.getTime()) {
            ev.setTitle(b.t);
            ev.setTime(start, end);
            ev.setDescription(desc);
          }
          return;
        }
        /* L'événement a été supprimé à la main dans Agenda : on le recrée. */
      }
      var created = cal.createEvent(b.t, start, end, { description: desc });
      if (existing) {
        map.getRange(existing.row, 1, 1, 6).setValues([[key, dateStr, created.getId(), b.t, start, end]]);
      } else {
        map.appendRow([key, dateStr, created.getId(), b.t, start, end]);
      }
    });
  });
  /* Suppression des événements de la semaine en cours dont le bloc a disparu. */
  var weekStart = fmtDate(days[0]);
  var weekEnd = fmtDate(days[4]);
  var toDelete = [];
  Object.keys(byKey).forEach(function (key) {
    if (seen[key]) return;
    var info = byKey[key];
    if (info.date < weekStart || info.date > weekEnd) return; // hors semaine : on ne touche pas
    toDelete.push(info);
  });
  toDelete.sort(function (a, b) { return b.row - a.row; }); // du bas vers le haut, pour ne pas décaler les lignes
  toDelete.forEach(function (info) {
    try {
      var ev = cal.getEventById(info.eventId);
      if (ev) ev.deleteEvent();
    } catch (e) { Logger.log("Suppression événement impossible : " + e); }
    try { map.deleteRow(info.row); } catch (e) { Logger.log("Suppression ligne Agenda impossible : " + e); }
  });
}

/* Déclencheur 30 minutes : synchro Agenda depuis l'état stocké. */
function syncCalendarTrigger() {
  safe(function () {
    var st = getState();
    if (st) syncCalendar(st);
  }, "synchro agenda planifiée");
}

/* Événements de l'agenda principal, cette semaine, qui ne viennent pas
   d'un bloc de l'appli (pas de marque [Kerro Agenda]). */
function getCalendarEventsForApp() {
  var cal = CalendarApp.getDefaultCalendar();
  var days = weekDays(new Date());
  var start = new Date(days[0].getFullYear(), days[0].getMonth(), days[0].getDate(), 0, 0);
  var end = new Date(days[4].getFullYear(), days[4].getMonth(), days[4].getDate(), 23, 59);
  var out = [];
  cal.getEvents(start, end).forEach(function (ev) {
    var desc = ev.getDescription() || "";
    if (desc.indexOf(CAL_MARKER) !== -1) return;
    out.push({
      title: ev.getTitle(),
      date: fmtDate(ev.getStartTime()),
      start: ev.getStartTime().toISOString(),
      end: ev.getEndTime().toISOString()
    });
  });
  return out;
}

/* ============================================================================
   5. BILAN DE SEMAINE — déclencheur dimanche ~20h (sendWeeklyReport)
   Blocs bouclés / total, temps passé par catégorie (blocs cochés),
   sport par rapport à l'objectif. E-mail à Kerro uniquement.
   ========================================================================== */
function sendWeeklyReport() {
  safe(function () {
    var state = getState();
    var a = analyzeWeek(state);
    var days = weekDays(new Date());
    var pct = a.total ? Math.round(100 * a.done / a.total) : 0;
    var lines = [];
    lines.push("Bilan de ta semaine (" + fmtDate(days[0]) + " – " + fmtDate(days[4]) + ") :");
    lines.push("");
    lines.push(a.done + " blocs bouclés sur " + a.total + " (" + pct + " %).");
    lines.push("");
    lines.push("Temps passé par catégorie (blocs cochés) :");
    Object.keys(a.minutesByCat).forEach(function (c) {
      lines.push("• " + catName(c) + " : " + fmtHours(a.minutesByCat[c]));
    });
    lines.push("");
    lines.push("Sport : " + a.sportDone + " séance(s) cochée(s) sur l'objectif de " + OBJECTIF_SPORT + " par semaine.");
    lines.push("");
    lines.push("Bonne semaine prochaine !");
    lines.push("— Ton agenda Kerro Air");
    MailApp.sendEmail({ to: MY_EMAIL, subject: "Bilan de ta semaine", body: lines.join("\n"), name: "Kerro Air – Agenda" });
  }, "bilan de semaine");
}

/* ============================================================================
   6. ARCHIVAGE AUTOMATIQUE — déclencheur dimanche ~23h (archiveWeek)
   Copie l'état JSON de la semaine dans l'onglet "Archives" (une ligne
   par semaine : semaine ISO, date, JSON). L'état courant n'est pas
   touché. Si la semaine est déjà archivée, on ne fait rien.
   ========================================================================== */
function archiveWeek() {
  safe(function () {
    var sheet = getSheet();
    var raw = sheet.getRange("A1").getValue();
    if (!raw) return;
    var state = null;
    try { state = JSON.parse(raw); } catch (e) { return; }
    var week = state.week || isoWeekKey(new Date());
    var arch = getOrCreateSheet("Archives", ["Semaine", "Date", "État JSON"]);
    var rows = arch.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][0] === week) return; // déjà archivée
    }
    arch.appendRow([week, new Date(), raw]);
  }, "archivage");
}

/* ============================================================================
   7. STATISTIQUES — computeStats(state), exposées dans le doGet
   (champ stats). Taux de complétion de la semaine, temps par catégorie
   sur les blocs cochés, série de jours consécutifs entièrement bouclés,
   sport coché cette semaine sur l'objectif de 4.
   La série ne peut remonter que jusqu'au lundi courant : l'appli
   remet les cases à zéro chaque semaine, l'historique n'existe pas.
   ========================================================================== */
function computeStats(state) {
  var a = analyzeWeek(state);
  var pct = a.total ? Math.round(100 * a.done / a.total) : 0;
  var streak = 0;
  var cur = new Date();
  /* Si aujourd'hui (jour ouvré) n'est pas entièrement bouclé, la série
     s'évalue à partir d'hier : un jour en cours ne casse pas la série. */
  var todayKey = fmtDate(cur);
  var todayDay = a.perDay[todayKey];
  if (cur.getDay() !== 0 && cur.getDay() !== 6 && todayDay && todayDay.total > 0 && todayDay.done < todayDay.total) {
    cur = addDays(cur, -1);
  }
  var guard = 0;
  while (guard < 30) {
    guard++;
    var dow = cur.getDay();
    if (dow === 0 || dow === 6) { cur = addDays(cur, -1); continue; } // on saute le week-end
    var day = a.perDay[fmtDate(cur)];
    if (!day || day.total === 0 || day.done < day.total) break;
    streak++;
    cur = addDays(cur, -1);
  }
  return {
    week: isoWeekKey(new Date()),
    total: a.total, done: a.done, pct: pct,
    minutesByCat: a.minutesByCat,
    sportDone: a.sportDone, sportGoal: OBJECTIF_SPORT,
    streak: streak
  };
}

/* ============================================================================
   8. SAUVEGARDE DRIVE + EXPORT CSV — déclencheur chaque nuit ~2h
   (backupNightly). Copie l'état JSON dans le dossier Drive
   "Sauvegardes agenda" (fichier agenda-AAAA-MM-JJ.json, remplacé s'il
   existe déjà) + un CSV des blocs de la semaine avec leur état coché
   ou non. Une ligne de journal est ajoutée dans l'onglet "Exports".
   ========================================================================== */
function backupNightly() {
  safe(function () {
    var sheet = getSheet();
    var raw = sheet.getRange("A1").getValue();
    if (!raw) return;
    var state = null;
    try { state = JSON.parse(raw); } catch (e) { return; }
    var today = fmtDate(new Date());
    var folders = DriveApp.getFoldersByName("Sauvegardes agenda");
    var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("Sauvegardes agenda");
    saveOrReplaceFile_(folder, "agenda-" + today + ".json", raw, MimeType.PLAIN_TEXT);
    var lines = ["date;debut;fin;titre;categorie;coche"];
    var checked = state.checked || {};
    weekDays(new Date()).forEach(function (d) {
      var dateStr = fmtDate(d);
      blocksForDay(state, d).forEach(function (b) {
        lines.push([dateStr, b.s, b.e, csvCell(b.t), catName(b.cat), isChecked(checked, dateStr, b.id) ? "oui" : "non"].join(";"));
      });
    });
    saveOrReplaceFile_(folder, "agenda-" + today + ".csv", lines.join("\n"), MimeType.CSV);
    var exp = getOrCreateSheet("Exports", ["Date", "Fichier JSON", "Fichier CSV", "Semaine"]);
    exp.appendRow([new Date(), "agenda-" + today + ".json", "agenda-" + today + ".csv", state.week || ""]);
  }, "sauvegarde");
}

/* Crée le fichier dans le dossier, ou remplace son contenu s'il existe. */
function saveOrReplaceFile_(folder, name, content, mime) {
  var files = folder.getFilesByName(name);
  if (files.hasNext()) {
    files.next().setContent(content);
  } else {
    folder.createFile(name, content, mime);
  }
}

/* ============================================================================
   9. LOTS DEPUIS LE SHEETS — onglet "Lots"
   Colonnes : Date | Nom | Handle | Type (Entreprise / Artiste).
   Le doGet renvoie ces lots (champ lots) pour que l'appli les lise au
   lieu des lots codés en dur. Onglet vide ou absent : lots = [].
   La date peut être tapée en texte ("2026-12-15") ou comme une vraie
   date dans Sheets, les deux sont acceptées.
   ========================================================================== */
function readLots() {
  var sh = getOrCreateSheet("Lots", ["Date", "Nom", "Handle", "Type"]);
  var rows = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0] || !r[1]) continue;
    var d = r[0];
    out.push({
      date: (d instanceof Date) ? fmtDate(d) : String(d),
      nom: String(r[1]),
      handle: String(r[2] || ""),
      type: String(r[3] || "")
    });
  }
  return out;
}

/* ============================================================================
   11. MODÈLES D'E-MAILS — onglet "Modeles"
   Colonnes : Nom | Objet | Corps. Le doGet renvoie ces modèles
   (champ templates) pour que l'appli les propose dans l'onglet
   Prospection. Onglet vide ou absent : templates = [].
   ========================================================================== */
function readTemplates() {
  var sh = getOrCreateSheet("Modeles", ["Nom", "Objet", "Corps"]);
  var rows = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    out.push({ nom: String(r[0]), objet: String(r[1] || ""), corps: String(r[2] || "") });
  }
  return out;
}

/* ============================================================================
   12. MÉTÉO ET LUMIÈRE POUR LES TOURNAGES — déclencheur quotidien ~6h
   (fetchWeather). Appelle Open-Meteo pour Nantes (gratuit, sans clé) et
   écrit le résultat dans l'onglet "Meteo" : date, probabilité de pluie,
   lever et coucher du soleil. Le doGet renvoie la météo (champ meteo).
   Si l'appel échoue, on garde l'ancienne météo et on ne casse rien.
   ========================================================================== */
function fetchWeather() {
  safe(function () {
    var resp = UrlFetchApp.fetch(METEO_URL, { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      Logger.log("Météo : HTTP " + resp.getResponseCode() + ", ancienne météo conservée.");
      return;
    }
    var data = JSON.parse(resp.getContentText());
    var daily = data.daily;
    if (!daily || !daily.time || !daily.time.length) {
      Logger.log("Météo : réponse inattendue, ancienne météo conservée.");
      return;
    }
    var sh = getOrCreateSheet("Meteo", ["Date", "Pluie %", "Lever du soleil", "Coucher du soleil"]);
    sh.clearContents();
    sh.getRange(1, 1, 1, 4).setValues([["Date", "Pluie %", "Lever du soleil", "Coucher du soleil"]]);
    for (var i = 0; i < daily.time.length; i++) {
      sh.appendRow([
        daily.time[i],
        daily.precipitation_probability_max ? daily.precipitation_probability_max[i] : "",
        daily.sunrise ? hhmm(daily.sunrise[i]) : "",
        daily.sunset ? hhmm(daily.sunset[i]) : ""
      ]);
    }
  }, "météo");
}

/* Lit l'onglet "Meteo" (7 jours max). Renvoie [] si l'onglet est vide. */
function readMeteo() {
  var sh = getOrCreateSheet("Meteo", ["Date", "Pluie %", "Lever du soleil", "Coucher du soleil"]);
  var rows = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue;
    var d = rows[i][0];
    out.push({
      date: (d instanceof Date) ? fmtDate(d) : String(d),
      pluie: rows[i][1] === "" ? "" : rows[i][1],
      lever: String(rows[i][2] || ""),
      coucher: String(rows[i][3] || "")
    });
  }
  return out;
}

/* ============================================================================
   13. CHECK-LIST MATÉRIEL PAR TOURNAGE
   getGearList(titre, note) renvoie la liste de matériel pour un bloc de
   tournage : la base, plus "Micro cravate" si le titre ou la note
   contient "interview", plus "Batterie 500 W chargée" si ça se passe
   en extérieur. gearForWeek(state) expose cette liste dans le doGet
   (champ gear : { idBloc: [articles] }) pour les blocs de tournage
   de la semaine en cours.
   ========================================================================== */
function getGearList(titre, note) {
  var items = GEAR_DEFAULT.slice();
  var txt = ((titre || "") + " " + (note || "")).toLowerCase();
  if (txt.indexOf("interview") !== -1) items.push("Micro cravate");
  if (txt.indexOf("extérieur") !== -1 || txt.indexOf("exterieur") !== -1) items.push("Batterie 500 W chargée");
  return items;
}

function gearForWeek(state) {
  var gear = {};
  weekDays(new Date()).forEach(function (d) {
    blocksForDay(state, d).forEach(function (b) {
      if (normCat(b.cat) === "tournage") gear[b.id] = getGearList(b.t, b.note);
    });
  });
  return gear;
}

/* ============================================================================
   14. DÉTECTION DE CONFLITS ET SUGGESTIONS — computeAlerts(state),
   exposées dans le doGet (champ alerts : [{type, message}]).
   - Blocs qui se chevauchent le même jour.
   - Journée de plus de 10 h de blocs.
   - Moins de 4 séances de sport prévues dans la semaine.
   Messages en français, ton simple, sans jugement.
   ========================================================================== */
function computeAlerts(state) {
  var alerts = [];
  var a = analyzeWeek(state);
  weekDays(new Date()).forEach(function (d) {
    var blocks = blocksForDay(state, d).slice().sort(function (x, y) { return mins(x.s) - mins(y.s); });
    var totalMin = 0;
    for (var i = 0; i < blocks.length; i++) {
      totalMin += durMin(blocks[i]);
      if (i + 1 < blocks.length && blocks[i].e && mins(blocks[i].e) > mins(blocks[i + 1].s)) {
        alerts.push({
          type: "chevauchement",
          message: "Le " + fmtDateFR(d) + ", « " + blocks[i].t + " » chevauche « " + blocks[i + 1].t + " »."
        });
      }
    }
    if (totalMin > 600) {
      alerts.push({
        type: "journee-longue",
        message: "Le " + fmtDateFR(d) + ", tu as plus de 10 h de blocs (" + fmtHours(totalMin) + "). Pense à garder une vraie pause."
      });
    }
  });
  if (a.sportPlanned < OBJECTIF_SPORT) {
    alerts.push({
      type: "sport",
      message: "Cette semaine, seulement " + a.sportPlanned + " séance(s) de sport prévue(s) sur l'objectif de " + OBJECTIF_SPORT + "."
    });
  }
  return alerts;
}

/* ============================================================================
   15. GMAIL VERS AGENDA — déclencheur quotidien ~7h
   (scanGmailForAppointments). Cherche dans les e-mails des 7 derniers
   jours ceux qui parlent d'un rendez-vous (mots : rendez-vous, RDV,
   réunion, tournage) et qui contiennent une date et une heure. Les
   candidats sont écrits dans l'onglet "Suggestions" (date, heure,
   titre, expéditeur, extrait) pour que l'appli les propose à Kerro.
   RIEN n'est jamais créé dans l'agenda sans sa validation.
   Les doublons (même expéditeur + titre + date) ne sont pas réécrits.
   ========================================================================== */

/* Lit l'onglet "Suggestions" (Date | Heure | Titre | Expéditeur | Extrait).
   Renvoie [] si l'onglet est vide. L'heure peut être un texte ("14:30")
   ou une vraie heure dans Sheets : les deux sont acceptées. */
function readSuggestions() {
  var sh = getOrCreateSheet("Suggestions", ["Date", "Heure", "Titre", "Expéditeur", "Extrait"]);
  var rows = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0] || !r[2]) continue;
    var d = r[0];
    var h = r[1];
    var heure = "";
    if (h instanceof Date) heure = pad(h.getHours()) + ":" + pad(h.getMinutes());
    else if (h !== "" && h != null) heure = String(h);
    out.push({
      date: (d instanceof Date) ? fmtDate(d) : String(d),
      heure: heure,
      titre: String(r[2]),
      expediteur: String(r[3] || ""),
      extrait: String(r[4] || "")
    });
  }
  return out;
}
var MOIS_NUM = {
  janvier: 0, "février": 1, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5,
  juillet: 6, "août": 7, aout: 7, septembre: 8, octobre: 9, novembre: 10, "décembre": 11, decembre: 11
};

/* Cherche une date + une heure dans un texte. Renvoie null si rien
   de valable (ou si la date est déjà passée). Exemples reconnus :
   "15 décembre", "15/12", "lundi 15", "mardi 16 décembre à 14h30". */
function extractDateTime(text) {
  var t = String(text || "");
  var now = new Date();
  var day = null, month = null, year = now.getFullYear();
  var m = t.match(/(\d{1,2})\s+(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)(?:\s+(\d{4}))?/i);
  if (m) {
    day = +m[1];
    month = MOIS_NUM[m[2].toLowerCase()];
    if (m[3]) year = +m[3];
  } else {
    var m2 = t.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
    if (m2) {
      day = +m2[1];
      month = +m2[2] - 1;
      if (m2[3]) year = +m2[3] < 100 ? 2000 + (+m2[3]) : +m2[3];
    }
  }
  if (day == null || month == null || month < 0 || month > 11 || day < 1 || day > 31) return null;
  var date = new Date(year, month, day);
  if (date.getDate() !== day || date.getMonth() !== month) return null; // ex. 31 février
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date < today) return null; // date passée : pas un rendez-vous à venir
  var time = "";
  var h = t.match(/(\d{1,2})\s*h\s*(\d{2})?/i) || t.match(/(\d{1,2}):(\d{2})/);
  if (h) {
    var hh = +h[1];
    if (hh >= 0 && hh <= 23) time = pad(hh) + ":" + pad(h[2] ? +h[2] : 0);
  }
  return { date: fmtDate(date), time: time };
}

function scanGmailForAppointments() {
  safe(function () {
    var threads = GmailApp.search("newer_than:7d (rendez-vous OR RDV OR réunion OR tournage)", 0, 20);
    if (!threads.length) return;
    var sh = getOrCreateSheet("Suggestions", ["Date", "Heure", "Titre", "Expéditeur", "Extrait"]);
    var existing = {};
    sh.getDataRange().getValues().forEach(function (r, i) {
      if (i === 0) return;
      existing[r[3] + "|" + r[2] + "|" + r[0]] = true;
    });
    threads.forEach(function (th) {
      try {
        var msgs = th.getMessages();
        if (!msgs.length) return;
        var msg = msgs[0];
        var subject = msg.getSubject() || "";
        var from = msg.getFrom() || "";
        var body = msg.getPlainBody() || "";
        var found = extractDateTime(subject + "\n" + body);
        if (!found) return;
        var key = from + "|" + subject + "|" + found.date;
        if (existing[key]) return;
        sh.appendRow([found.date, found.time, subject, from, body.substring(0, 200)]);
        existing[key] = true;
      } catch (e) { Logger.log("Suggestion Gmail ignorée : " + e); }
    });
  }, "suggestions Gmail");
}

/* ============================================================================
   DÉCLENCHEURS ET DIAGNOSTIC
   - setupTriggers() : crée tous les déclencheurs d'un coup (à lancer
     UNE FOIS depuis l'éditeur : sélectionner la fonction, ▶ Exécuter).
     Les anciens déclencheurs du projet sont supprimés avant, pour ne
     pas en créer en double. Les heures sont celles du fuseau du script
     (à régler sur Europe/Paris dans Paramètres du projet si besoin).
   - diagnostic() : écrit dans le journal (Affichage > Journaux) un
     résumé de l'état et de chaque fonctionnalité, pour vérifier que
     tout répond avant d'ouvrir l'appli.
   ========================================================================== */
function deleteTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function setupTriggers() {
  deleteTriggers_();
  ScriptApp.newTrigger("sendMorningRecap").timeBased().everyDays(1).atHour(7).nearMinute(30).create();
  ScriptApp.newTrigger("fetchWeather").timeBased().everyDays(1).atHour(6).create();
  ScriptApp.newTrigger("scanGmailForAppointments").timeBased().everyDays(1).atHour(7).create();
  ScriptApp.newTrigger("sendReminders").timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger("syncCalendarTrigger").timeBased().everyMinutes(30).create();
  ScriptApp.newTrigger("sendWeeklyReport").timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(20).create();
  ScriptApp.newTrigger("archiveWeek").timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(23).create();
  ScriptApp.newTrigger("backupNightly").timeBased().everyDays(1).atHour(2).create();
  Logger.log("Déclencheurs créés : récap 7h30, météo 6h, suggestions Gmail 7h, rappels toutes les 15 min, synchro Agenda toutes les 30 min, bilan dimanche 20h, archives dimanche 23h, sauvegarde 2h.");
}

function diagnostic() {
  var st = getState();
  Logger.log("État présent : " + !!st + (st ? " | semaine : " + st.week + " | cases : " + Object.keys(st.checked || {}).length : ""));
  safe(function () { Logger.log("Stats : " + JSON.stringify(computeStats(st))); }, "diag stats");
  safe(function () { Logger.log("Alertes : " + JSON.stringify(computeAlerts(st))); }, "diag alertes");
  safe(function () { Logger.log("Matériel : " + JSON.stringify(gearForWeek(st))); }, "diag matériel");
  safe(function () { Logger.log("Lots : " + readLots().length + " | Modèles : " + readTemplates().length + " | Météo : " + readMeteo().length + " jours | Suggestions : " + readSuggestions().length); }, "diag lectures");
  safe(function () { Logger.log("Événements Agenda externes cette semaine : " + getCalendarEventsForApp().length); }, "diag agenda");
}
