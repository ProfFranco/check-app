// ═══════════════════════════════════════════════════════════════════
// C.H.E.C.K. — Application principale
// ═══════════════════════════════════════════════════════════════════
// Ce fichier contient l'application complète.
// La configuration est dans src/config/settings.js
// Les fonctions de calcul dans src/utils/calculs.js
// Le générateur LaTeX dans src/utils/latex.js
// ═══════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback, useRef, useMemo } from "react";

// ─── Imports depuis les modules du projet ────────────────────────
import {
  APP_VERSION, COMPETENCES, REMARQUES, TYPES_GROUPES, TT_GROUPE, FEATURE_PRESETS, DEFAULT_FEATURES,
  DEFAULT_SEUILS, DEFAULT_SEUIL_DIFFICILE, DEFAULT_SEUIL_PIEGE,
  DEFAULT_MALUS_PALIERS, DEFAULT_MALUS_MODE,
  DEFAULT_NORM, DEFAULT_REMARQUES_ACTIVES, ETABLISSEMENT,
  DEFAULT_BONUS_COMPLET, DEFAULT_EXAM_SETTINGS,
} from "./config/settings";
import { lightTheme, darkTheme, youngTheme, FONT_TITLE, FONT_BODY, FONT_MONO, FONTS_URL } from "./config/theme";
import {
  uid, gradeKey, remarkKey, compColor,
  questionScore, exerciseScore, bonusCompletPoints, studentTotal, examTotal,
  examTotalWeighted,
  ratioJustesse, ratioEfficacite,
  notesParCompetence, competencePct,
  exercisePctAbsolute, exercisePctRelative,
  countMalusRemarks, malusAuto, malusTotal,
  importCSV, downloadFile, treatedKey, validateState, absentKey, examAbsents, notesDS, creerGelNorm
} from "./utils/calculs";
import { genererGabarit, genererDocumentComplet, genererDocumentsIndividuels, genererScriptCompilation } from "./utils/latex";
import { genererHtmlEleve, genererHtmlTous, DEFAULT_HTML_CONFIG, DEFAULT_RAPPORT_CLASSE_CONFIG, genererRapportClasse } from "./utils/html";
import { renderStarMap, createAnimatedStarMap } from "./utils/starmap";
import { apparierIdentites, appliquerFusionClasse, buildAudioFilename, fusionnerListeCSV, planFusionClasse, dateIsoDepuisSaisie, deshydraterEtat, messageRefusSycomore, rattacherEleve, rehydraterEtat, trierParDate } from "./utils/helpers";
import { loadDB, saveDB, loadMeta, saveMeta, initProfiles, profileDBName, openNamedDB } from "./utils/db";
import { RadarChart, MiniRadarEx, Histo, PBar, ProgressionChart, ProgressionRadar } from "./components/Charts";
import AudioRecorder from "./components/AudioRecorder";
import DebugModal from "./components/DebugModal";
import GelNormalisation from "./components/GelNormalisation";
import SettingsModal from "./SettingsModal";
import ExportTab from "./ExportTab";
import HelpTab from "./HelpTab";
import SauvegardeTab from "./SauvegardeTab";
import OverviewTab from "./OverviewTab";
import { createSyncAdapter, syncCheck, syncPush, syncPull, getLocalSyncState, maintainSnapshots, listAvailableSnapshots, readSnapshot, contentHash, resumeProfilDistant } from "./utils/sync";
import { collectAllProfiles, restoreReplace, restoreMerge, parseBackup, validateBackup, backupFilename } from "./utils/backup";
import { isFileLinkSupported, displayName, saveHandle, loadHandle, clearHandle, queryPermission, requestPermission, pickSaveFile, writeToLinkedFile } from "./utils/filelink";
import { lireTrousseauPartage, ecrireTrousseauPartage } from "./utils/sharedTrousseau";
import { decryptSnapshot } from "./utils/crypto";
import SyncIndicator from "./components/SyncIndicator";
import AccueilTab from "./AccueilTab";
// ─── Logos (dans public/logos/) ──────────────────────────────────
const LOGO_LIGHT  = process.env.PUBLIC_URL + "/logos/logo-light.png";
const LOGO_DARK   = process.env.PUBLIC_URL + "/logos/logo-dark.png";
const LOGO_YOUNG  = process.env.PUBLIC_URL + "/logos/logo-young.png";
const SPLASH_IMG = process.env.PUBLIC_URL + "/logos/splash.png";

// Retour vers Sycomore — renseigné au build uniquement pour le déploiement VPS
// (REACT_APP_SYCOMORE_URL=/). Absent du build GitHub Pages, où la racine du
// domaine n'est pas Sycomore : le bouton n'y apparaît alors pas du tout.
const SYCOMORE_URL = process.env.REACT_APP_SYCOMORE_URL || "";

// Écran tactile, indépendamment de la largeur : un iPad en paysage dépasse
// 1024 px et passe pour un ordinateur (isTouch est fondé sur winW), alors que
// ses champs numériques n'ont pas de petites flèches. Constant sur la session.
const ECRAN_TACTILE = typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(any-pointer: coarse)").matches;

var PROFILE_COLORS = ["#8B7355","#534AB7","#0F6E56","#A32D2D","#185FA5"];

// ─── Raccourcis ──────────────────────────────────────────────────

const FONT = FONT_TITLE;
const FONT_B = FONT_BODY;
const MONO = FONT_MONO;

// ─── Charts : voir src/components/Charts.jsx ─────────────────────

// ─── IndexedDB : voir src/utils/db.js ────────────────────────────

// ─── AudioRecorder, DebugModal : voir src/components/ ────────────

// ═══════════════════════════════════════════════════════════════════
// HOOK — Synchronisation inter-appareils
// ═══════════════════════════════════════════════════════════════════
// syncConfig porte le backend actif et les identifiants des deux backends.
// Ses champs sont lus individuellement dans les deps du useMemo ci-dessous :
// passer l'objet lui-même recréerait l'adapter à chaque rendu.
function useSyncStatus({ buildAppState, activeProfileId, profileName, syncConfig, restoreState, dbLoaded, dailySnapshot }) {
  var _status = useState("checking"); var setStatus = _status[1]; var status = _status[0];
  var _remoteMeta = useState(null); var setRemoteMeta = _remoteMeta[1]; var remoteMeta = _remoteMeta[0];
  var _lastSyncAt = useState(null); var setLastSyncAt = _lastSyncAt[1]; var lastSyncAt = _lastSyncAt[0];
  var _error = useState(null); var setError = _error[1]; var error = _error[0];
  var _toast = useState(null); var setToast = _toast[1]; var toast = _toast[0];

  var inFlightRef = useRef(false);
  var mountedAtRef = useRef(Date.now());
  // Réfs "toujours à jour" pour doCheck/doPush (P-H3) : les listeners focus/
  // visibilitychange/pagehide/heartbeat sont enregistrés dans des useEffect à
  // dépendances restreintes ([adapter, activeProfileId, dbLoaded] ou [adapter,
  // status]), qui ne se ré-exécutent quasiment jamais. Sans ce niveau
  // d'indirection, ils capturent une fermeture figée de doCheck/doPush au
  // moment de leur (rare) (ré)enregistrement — laquelle referme elle-même sur
  // buildAppState tel qu'il était CE rendu-là, donc sur des states React
  // périmés. Un seul auto-pull passait inaperçu (le cas lastKnownVersion===null
  // ne compare aucun hash) ; un deuxième comparait un hash calculé sur l'état
  // d'avant le premier pull contre lastPushedHash fraîchement mis à jour —
  // toujours divergent, donc jamais "remote-ahead" mais "conflict" à tort.
  var doCheckRef = useRef(null);
  var doPushRef = useRef(null);

  var adapter = useMemo(function() {
    try {
      if (syncConfig.backend === "sycomore") {
        if (!syncConfig.token || !syncConfig.passphrase) return null;
        return createSyncAdapter({
          backend: "sycomore",
          apiBase: syncConfig.apiBase,
          token: syncConfig.token,
          passphrase: syncConfig.passphrase,
          deviceName: syncConfig.deviceName,
        });
      }
      if (!syncConfig.pat || !syncConfig.repo) return null;
      return createSyncAdapter({ backend: "github", pat: syncConfig.pat, repo: syncConfig.repo });
    } catch(_e) { return null; }
  }, [syncConfig.backend, syncConfig.pat, syncConfig.repo, syncConfig.apiBase, syncConfig.token, syncConfig.passphrase, syncConfig.deviceName]);

  function doPull(options) {
    options = options || {};
    if (!adapter) return Promise.resolve();
    if (inFlightRef.current) {
      // Même règle que doPush : un choix explicite (modale de conflit) est
      // réessayé, jamais abandonné en silence derrière un heartbeat en cours.
      if (options.manual) {
        return new Promise(function(resolve) {
          setTimeout(function() { resolve(doPull(options)); }, 600);
        });
      }
      return Promise.resolve();
    }
    inFlightRef.current = true;
    setStatus("pulling");
    return syncPull(adapter, activeProfileId).then(function(result) {
      if (result.ok) {
        restoreState(result.snapshot);
        setStatus("synced");
        setLastSyncAt(new Date());
        setError(null);
        if (options.showToast && result.remoteMeta) {
          setToast({
            message: "✓ Mise à jour depuis " + (result.remoteMeta.pushedByName || "un autre appareil"),
            detail: result.remoteMeta.pushedAt ? new Date(result.remoteMeta.pushedAt).toLocaleString("fr-FR") : "",
          });
          setTimeout(function() { setToast(null); }, 3000);
        }
      } else {
        setStatus("error");
        setError(result.error || "Erreur pull");
      }
    }).catch(function(e) {
      setStatus(e.authRequired ? "auth-expired" : "error");
      setError(e.message || String(e));
    }).finally(function() {
      inFlightRef.current = false;
    });
  }

  function doPush(options) {
    options = options || {};
    if (!adapter) return Promise.resolve();
    if (inFlightRef.current) {
      // Opération en cours — réessayer dans 600ms (push manuel uniquement, pas l'auto-save)
      if (options.manual) {
        return new Promise(function(resolve) {
          setTimeout(function() { resolve(doPush(options)); }, 600);
        });
      }
      return Promise.resolve();
    }
    inFlightRef.current = true;
    setStatus("pushing");
    var state = buildAppState();
    return syncPush(adapter, state, activeProfileId, Object.assign({}, options, { profileName: profileName })).then(function(result) {
      if (result.conflict) {
        setStatus("conflict");
      } else {
        setStatus("synced");
        setLastSyncAt(new Date());
        setError(null);
        if (dailySnapshot) maintainSnapshots(adapter, activeProfileId, state).catch(function() {});
      }
    }).catch(function(e) {
      setStatus(e.authRequired ? "auth-expired" : "error");
      setError(e.message || String(e));
    }).finally(function() {
      inFlightRef.current = false;
    });
  }

  function doCheck() {
    if (inFlightRef.current || !adapter || !dbLoaded || !activeProfileId) return Promise.resolve();
    inFlightRef.current = true;
    var state = buildAppState();
    return syncCheck(adapter, state, activeProfileId).then(function(result) {
      setStatus(result.status);
      setRemoteMeta(result.remoteMeta);
      setError(null);
      // Auto-pull (P-H3) : à chaque détection remote-ahead, pas une seule fois par
      // session — status remote-ahead signifie par construction que le local n'a
      // pas divergé (diagnoseSyncStatus), donc rien à perdre à récupérer. Le cas
      // conflict, lui, ne se résout jamais tout seul (invariant, cf. modale).
      if (result.status === "remote-ahead") {
        inFlightRef.current = false;
        return doPull({ showToast: true });
      }
    }).catch(function(e) {
      setStatus(e.authRequired ? "auth-expired" : "error");
      setError(e.message || String(e));
    }).finally(function() {
      inFlightRef.current = false;
    });
  }

  // Réfs toujours à jour (cf. commentaire à leur déclaration) — mises à jour à
  // CHAQUE rendu, sans passer par un effect, pour que les listeners ci-dessous
  // (enregistrés une fois pour toutes ou rarement ré-enregistrés) appellent
  // toujours la dernière closure de doCheck/doPush, jamais une figée.
  doCheckRef.current = doCheck;
  doPushRef.current = doPush;

  // Heartbeat 30s + init au montage
  useEffect(function() {
    if (!adapter) { setStatus("unconfigured"); return; }
    doCheckRef.current();
    var timer = setInterval(function() {
      if (document.hidden) return;
      doCheckRef.current();
    }, 30000);
    return function() { clearInterval(timer); };
  }, [adapter, activeProfileId, dbLoaded]); // eslint-disable-line

  // Auto-save avec délai de grâce de 2 min
  useEffect(function() {
    if (!adapter || status !== "local-ahead") return;
    var elapsed = Date.now() - mountedAtRef.current;
    var delay = elapsed < 120000 ? (120000 - elapsed + 30000) : 30000;
    var timer = setTimeout(function() { doPushRef.current(); }, delay);
    return function() { clearTimeout(timer); };
  }, [adapter, status]); // eslint-disable-line

  // Retour de focus/onglet visible → heartbeat immédiat (P-H3 : visibilitychange
  // en plus de focus — plus fiable que focus seul dans certains contextes de
  // multitâche iPad/PWA). doCheck() lui-même déclenche l'auto-pull si remote-ahead.
  useEffect(function() {
    function onFocus() { doCheckRef.current(); }
    function onVisibility() { if (document.visibilityState === "visible") doCheckRef.current(); }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return function() {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [adapter, activeProfileId, dbLoaded]); // eslint-disable-line

  // Passage en arrière-plan → flush du push si des modifs locales attendent
  // (P-H3). Déterminant sur iPad, où l'app peut être suspendue sans prévenir et
  // où le débounce de 2 min n'a alors jamais l'occasion d'expirer. keepalive:true
  // laisse la requête survivre à la suspension — dans la limite de taille du
  // navigateur, cf. le commentaire sur options.keepalive dans utils/sync.js.
  useEffect(function() {
    if (!adapter) return;
    function flush() {
      if (status === "local-ahead") doPushRef.current({ keepalive: true });
    }
    function onVisibility() { if (document.visibilityState === "hidden") flush(); }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return function() {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [adapter, status]); // eslint-disable-line

  return {
    status: status, remoteMeta: remoteMeta, lastSyncAt: lastSyncAt,
    error: error, toast: toast,
    push: doPush, pull: doPull,
    // manual : la modale se ferme aussitôt, un choix perdu laisserait le
    // conflit en place sans aucun retour (cf. doPush/doPull).
    forceLocal: function() { return doPush({ force: true, manual: true }); },
    forceRemote: function() { return doPull({ manual: true }); },
    checkNow: doCheck,
  };
}

// ═══════════════════════════════════════════════════════════════════
// CARTE STELLAIRE — modale d'aperçu animé pour un élève
// ═══════════════════════════════════════════════════════════════════

function StarMapModal({ exam, student, grades, students, theme, onClose }) {
  var canvasRef = useRef(null);
  var animRef = useRef(null);
  var _tooltip = useState(null); var tooltip = _tooltip[0]; var setTooltip = _tooltip[1];

  // Taux de réussite par question sur tous les élèves
  var classRates = useMemo(function() {
    var rates = {};
    exam.exercises.forEach(function(ex) {
      ex.questions.forEach(function(q) {
        var qMax = q.items.reduce(function(s, it) { return it.negative ? s : s + (parseFloat(it.points) || 0); }, 0);
        var thresh = qMax * 0.5;
        var ok = students.filter(function(st) {
          var earned = q.items.reduce(function(sum, it) {
            return it.negative ? sum : sum + (grades[gradeKey(st.id, it.id)] ? (parseFloat(it.points) || 0) : 0);
          }, 0);
          return earned >= thresh;
        }).length;
        rates[q.id] = students.length > 0 ? ok / students.length : 0;
      });
    });
    return rates;
  }, [exam, students, grades]);

  // Grades filtrés pour cet élève : { itemId: true }
  var gradesFiltered = useMemo(function() {
    var g = {};
    exam.exercises.forEach(function(ex) {
      ex.questions.forEach(function(q) {
        q.items.forEach(function(it) {
          if (grades[gradeKey(student.id, it.id)]) g[it.id] = true;
        });
      });
    });
    return g;
  }, [exam, student.id, grades]);

  // Lancer l'animation dès que le canvas est monté
  useEffect(function() {
    if (!canvasRef.current) return;
    var anim = createAnimatedStarMap(
      canvasRef.current, exam, gradesFiltered, classRates, theme,
      { varBright: 0.05, jitterSeed: student.id }
    );
    animRef.current = anim;
    return function() { anim.stop(); };
  }, [exam, gradesFiltered, classRates, theme, student.id]);

  // Tooltip : hit-test sur les étoiles au survol
  function handleMouseMove(e) {
    if (!animRef.current || !canvasRef.current) { setTooltip(null); return; }
    var canvasEl = canvasRef.current;
    var rect = canvasEl.getBoundingClientRect();
    var scaleX = canvasEl.width / rect.width;
    var scaleY = canvasEl.height / rect.height;
    var mx = (e.clientX - rect.left) * scaleX;
    var my = (e.clientY - rect.top) * scaleY;
    var stars = animRef.current.getStars();
    var found = null;
    for (var i = 0; i < stars.length; i++) {
      var st = stars[i];
      var dx = mx - st.x, dy = my - st.y;
      if (Math.sqrt(dx * dx + dy * dy) < st.coreR + 12) { found = st; break; }
    }
    if (!found) { setTooltip(null); return; }
    var q = found.q;
    var seq = q.items.map(function(it) { return gradesFiltered[it.id] ? "●" : "○"; }).join(" ");
    var pct = Math.round((classRates[q.id] || 0) * 100);
    var comps = (q.competences && q.competences.length) ? q.competences.join("") : "—";
    var ptO = String(parseFloat(found.pointsObtenus.toFixed(1)));
    var ptMax = String(parseFloat(found.totalPts.toFixed(1)));
    var text = found.exNom + " · Q" + (found.qIdx + 1) + " · " + comps
      + " · " + ptO + "/" + ptMax + "pt"
      + " · " + seq
      + " · classe " + pct + "%";
    var containerRect = canvasEl.parentElement.getBoundingClientRect();
    setTooltip({ x: e.clientX - containerRect.left, y: e.clientY - containerRect.top, text: text });
  }

  var th = theme;
  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.72)",
               display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <div
        onClick={function(e) { e.stopPropagation(); }}
        style={{ position: "relative", borderRadius: th.radius, background: th.card,
                 padding: "1.5rem", boxShadow: th.shadow }}
      >
        <div style={{ fontFamily: "'Lora',serif", fontSize: "1rem", fontWeight: 600,
                      color: th.text, marginBottom: ".5rem" }}>
          {"✦ " + student.prenom + " " + student.nom + " — " + (exam.nomDS || exam.name || "DS")}
        </div>
        <canvas
          ref={canvasRef}
          width={660}
          height={460}
          style={{ display: "block", borderRadius: "6px" }}
          onMouseMove={handleMouseMove}
          onMouseLeave={function() { setTooltip(null); }}
        />
        {tooltip && (
          <div style={{ position: "absolute", left: tooltip.x + 16, top: tooltip.y,
                        background: th.surface, color: th.text,
                        border: "1px solid " + th.border,
                        borderRadius: th.radiusSm, padding: "5px 9px",
                        fontSize: "11px", pointerEvents: "none",
                        maxWidth: "260px", lineHeight: 1.4, zIndex: 10 }}>
            {tooltip.text}
          </div>
        )}
        <div style={{ fontSize: "10px", color: th.textDim, marginTop: ".4rem" }}>
          <kbd>{"S"}</kbd>{" ou "}<kbd>{"Échap"}</kbd>{" pour fermer"}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════════
export default function App() {
  // ─── State ───
  var _appTheme = useState("light"); var setAppTheme = _appTheme[1]; var appTheme = _appTheme[0];
  var mainScrollRef = useRef(null);
  var dark = appTheme === "dark";
  var _splash = useState(true); var setSplash = _splash[1]; var showSplash = _splash[0];
  var th = appTheme === "dark" ? darkTheme : appTheme === "young" ? youngTheme : lightTheme;
  var FONT_B = appTheme === "young" ? "'Nunito', 'Segoe UI', system-ui, sans-serif" : FONT_BODY;
  var _groupesDef = useState([]); var setGroupesDef = _groupesDef[1]; var groupesDef = _groupesDef[0];

  var _exams = useState([]); var setExams = _exams[1]; var exams = _exams[0];
  var _students = useState([]); var setStudents = _students[1]; var students = _students[0];
  var _grades = useState({}); var setGrades = _grades[1]; var grades = _grades[0];
  var _remarks = useState({}); var setRemarks = _remarks[1]; var remarks = _remarks[0];
  var _absents = useState({}); var setAbsents = _absents[1]; var absents = _absents[0];
  var _groupes = useState({}); var setGroupes = _groupes[1]; var groupes = _groupes[0];
  var _activeExamId = useState(null); var setActiveExamId = _activeExamId[1]; var activeExamId = _activeExamId[0];
  var _nomDS = useState(""); var setNomDS = _nomDS[1]; var nomDS = _nomDS[0];
  var _dateDS = useState(""); var setDateDS = _dateDS[1]; var dateDS = _dateDS[0];
  var _mode = useState("prep"); var setMode = _mode[1]; var mode = _mode[0];
  var _seuils = useState(DEFAULT_SEUILS); var setDefaultSeuilsComp = _seuils[1]; var defaultSeuilsComp = _seuils[0];
  var _normMethod = useState(DEFAULT_NORM.method); var setDefaultNormMethod = _normMethod[1]; var defaultNormMethod = _normMethod[0];
  var _normParams = useState(DEFAULT_NORM.params); var setDefaultNormParams = _normParams[1]; var defaultNormParams = _normParams[0];
  var _seuilDifficile = useState(DEFAULT_SEUIL_DIFFICILE); var setDefaultSeuilDifficile = _seuilDifficile[1]; var defaultSeuilDifficile = _seuilDifficile[0];
  var _seuilReussite = useState(50); var setDefaultSeuilReussite = _seuilReussite[1]; var defaultSeuilReussite = _seuilReussite[0];
  var _seuilPiege = useState(DEFAULT_SEUIL_PIEGE); var setDefaultSeuilPiege = _seuilPiege[1]; var defaultSeuilPiege = _seuilPiege[0];
  var _bonusCompletConfig = useState(DEFAULT_BONUS_COMPLET); var setDefaultBonusCompletConfig = _bonusCompletConfig[1]; var defaultBonusCompletConfig = _bonusCompletConfig[0];
  var _gabaritTex = useState(""); var setGabaritTex = _gabaritTex[1]; var gabaritTex = _gabaritTex[0];
  var _malusPaliers = useState(DEFAULT_MALUS_PALIERS); var setDefaultMalusPaliers = _malusPaliers[1]; var defaultMalusPaliers = _malusPaliers[0];
  var _malusMode = useState(DEFAULT_MALUS_MODE); var setDefaultMalusMode = _malusMode[1]; var defaultMalusMode = _malusMode[0];
  var _malusManuel = useState({}); var setMalusManuel = _malusManuel[1]; var malusManuel = _malusManuel[0];
  var _commentaires = useState({}); var setCommentaires = _commentaires[1]; var commentaires = _commentaires[0];
  var _remarquesActives = useState(DEFAULT_REMARQUES_ACTIVES); var setRemarquesActives = _remarquesActives[1]; var remarquesActives = _remarquesActives[0];
  var _remarquesCustom = useState([]); var setRemarquesCustom = _remarquesCustom[1]; var remarquesCustom = _remarquesCustom[0];
  var allRemarquesBase = REMARQUES.concat(remarquesCustom);
  var _remarquesOrdre = useState([]); var setRemarquesOrdre = _remarquesOrdre[1]; var remarquesOrdre = _remarquesOrdre[0];
  var _newRemLabel = useState(""); var setNewRemLabel = _newRemLabel[1]; var newRemLabel = _newRemLabel[0];
  var _newRemIcon = useState("\uD83D\uDCCC"); var setNewRemIcon = _newRemIcon[1]; var newRemIcon = _newRemIcon[0];
  var _newRemMalus = useState(true); var setNewRemMalus = _newRemMalus[1]; var newRemMalus = _newRemMalus[0];
  var _showSettings = useState(false); var setShowSettings = _showSettings[1]; var showSettings = _showSettings[0];
  var _settingsTab = useState("calcul"); var setSettingsTab = _settingsTab[1]; var settingsTab = _settingsTab[0];
  var _correctionOpen = useState({ remarques: true, groupes: false }); var setCorrectionOpen = _correctionOpen[1]; var correctionOpen = _correctionOpen[0];
  var _showDebug = useState(false); var setShowDebug = _showDebug[1]; var showDebug = _showDebug[0];
  var _csvConfig = useState({ sep: ";", dec: ",", cols: { rang: true, nom: true, prenom: true, absent: true, note: true, noteNorm: true, groupe: false, competences: false, malus: false } }); var setCsvConfig = _csvConfig[1]; var csvConfig = _csvConfig[0];
  var _htmlPresets = useState([]); var setHtmlPresets = _htmlPresets[1]; var htmlPresets = _htmlPresets[0];
  var _htmlConfig = useState({ theme: "light", noteNorm: true, noteBrute: false, rang: true, statsEleve: { justesse: true, efficacite: true, malus: true }, statsClasse: { moy: true, minMax: true, sigma: false }, competences: "grid", commentaire: true, detailExercices: true, nonTraitees: true, bareme: false, histogramme: true, starMap: false, baremeLatex: true, articleTextes: null }); var setHtmlConfig = _htmlConfig[1]; var htmlConfig = _htmlConfig[0];  var _htmlStudentId = useState(null); var setHtmlStudentId = _htmlStudentId[1]; var htmlStudentId = _htmlStudentId[0];
  var _commentaireDS = useState({}); var setCommentaireDS = _commentaireDS[1]; var commentaireDS = _commentaireDS[0];
  var _rapportClasseConfig = useState(DEFAULT_RAPPORT_CLASSE_CONFIG); var setRapportClasseConfig = _rapportClasseConfig[1]; var rapportClasseConfig = _rapportClasseConfig[0];
  var _soundLinksEnabled = useState(false); var setSoundLinksEnabled = _soundLinksEnabled[1]; var soundLinksEnabled = _soundLinksEnabled[0];
  var _soundBaseUrl = useState(""); var setSoundBaseUrl = _soundBaseUrl[1]; var soundBaseUrl = _soundBaseUrl[0];
  var _soundAudioExt = useState("webm"); var setSoundAudioExt = _soundAudioExt[1]; var soundAudioExt = _soundAudioExt[0];
  var _notesPrivees = useState({}); var notesPrivees = _notesPrivees[0]; var setNotesPrivees = _notesPrivees[1];
  var _perles = useState({}); var perles = _perles[0]; var setPerles = _perles[1];

  var _si = useState(0); var setSi = _si[1]; var si = _si[0];
  var _ei = useState(0); var setEi = _ei[1]; var ei = _ei[0];
  var _ajoutPerle = useState(false); var ajoutPerle = _ajoutPerle[0]; var setAjoutPerle = _ajoutPerle[1];
  var _perleTexte = useState(""); var perleTexte = _perleTexte[0]; var setPerleTexte = _perleTexte[1];
  var _perleContexte = useState(""); var perleContexte = _perleContexte[0]; var setPerleContexte = _perleContexte[1];
  var _showComments = useState(true); var showComments = _showComments[0]; var setShowComments = _showComments[1];
  var _uiScale = useState(1); var setUiScale = _uiScale[1]; var uiScale = _uiScale[0];
  var _showSearch = useState(false); var setShowSearch = _showSearch[1]; var showSearch = _showSearch[0];
  var _searchTerm = useState(""); var setSearchTerm = _searchTerm[1]; var searchTerm = _searchTerm[0];
  var _showMore = useState(false); var setShowMore = _showMore[1]; var showMore = _showMore[0];
  var _showDsMenu = useState(false); var setShowDsMenu = _showDsMenu[1]; var showDsMenu = _showDsMenu[0];
  var _tab = useState("general"); var setTab = _tab[1]; var tab = _tab[0];
  var _statGroup = useState("all"); var setStatGroup = _statGroup[1]; var statGroup = _statGroup[0];
  var _dbLoaded = useState(false); var setDbLoaded = _dbLoaded[1]; var dbLoaded = _dbLoaded[0];
  // Prep state
  var _collapsed = useState({}); var setCollapsed = _collapsed[1]; var collapsed = _collapsed[0];
  var _collapsedExams = useState({}); var setCollapsedExams = _collapsedExams[1]; var collapsedExams = _collapsedExams[0];
  var _showGroupes = useState(false); var setShowGroupes = _showGroupes[1]; var showGroupes = _showGroupes[0];
  var _csortMode = useState("rang"); var csortMode = _csortMode[0]; var setCsortMode = _csortMode[1];
  var _progressionStudentId = useState(null); var progressionStudentId = _progressionStudentId[0]; var setProgressionStudentId = _progressionStudentId[1];
  var _progressionShowNorm = useState(false); var progressionShowNorm = _progressionShowNorm[0]; var setProgressionShowNorm = _progressionShowNorm[1];
  var _progressionViewMode = useState("courbe"); var progressionViewMode = _progressionViewMode[0]; var setProgressionViewMode = _progressionViewMode[1];
  var _confirmDelete = useState(null); var setConfirmDelete = _confirmDelete[1]; var confirmDelete = _confirmDelete[0];
  var _confirmImportVide = useState(null); var setConfirmImportVide = _confirmImportVide[1]; var confirmImportVide = _confirmImportVide[0];
  var _showConflictModal = useState(false); var setShowConflictModal = _showConflictModal[1]; var showConflictModal = _showConflictModal[0];
  var _syncDailySnapshot = useState(false); var setSyncDailySnapshot = _syncDailySnapshot[1]; var syncDailySnapshot = _syncDailySnapshot[0];
  var _snapshotList = useState([]); var setSnapshotList = _snapshotList[1]; var snapshotList = _snapshotList[0];
  var _snapshotLoading = useState(false); var setSnapshotLoading = _snapshotLoading[1]; var snapshotLoading = _snapshotLoading[0];
  var _showRestoreModal = useState(false); var setShowRestoreModal = _showRestoreModal[1]; var showRestoreModal = _showRestoreModal[0];
  var _showLayoutModal = useState(false); var setShowLayoutModal = _showLayoutModal[1]; var showLayoutModal = _showLayoutModal[0];
  var _restoreConfirm = useState(null); var setRestoreConfirm = _restoreConfirm[1]; var restoreConfirm = _restoreConfirm[0];
  var _featOpen = useState(true); var setFeatOpen = _featOpen[1]; var featOpen = _featOpen[0];
  var _exportOpen = useState({ eleves: true, enseignant: true, gabarit: false, rapportClasse: false, synthese: false, github: false, sync: true, sycomore: false, latex: false, sound: false }); var setExportOpen = _exportOpen[1]; var exportOpen = _exportOpen[0];
  var _showApropos = useState(false); var setShowApropos = _showApropos[1]; var showApropos = _showApropos[0];
  var _showChangelog = useState(false); var setShowChangelog = _showChangelog[1]; var showChangelog = _showChangelog[0];
  var _changelogText = useState(""); var setChangelogText = _changelogText[1]; var changelogText = _changelogText[0];
  var _starMapOpen = useState(false); var setStarMapOpen = _starMapOpen[1]; var starMapOpen = _starMapOpen[0];
  var _githubPat = useState(""); var setGithubPat = _githubPat[1]; var githubPat = _githubPat[0];
  var _githubRepo = useState(""); var setGithubRepo = _githubRepo[1]; var githubRepo = _githubRepo[0];
  var _deviceName = useState("Cet appareil"); var setDeviceName = _deviceName[1]; var deviceName = _deviceName[0];
  var _syncBackend = useState("github"); var setSyncBackend = _syncBackend[1]; var syncBackend = _syncBackend[0];
  var _sycomoreUrl = useState(""); var setSycomoreUrl = _sycomoreUrl[1]; var sycomoreUrl = _sycomoreUrl[0];
  var _sycomoreUser = useState(""); var setSycomoreUser = _sycomoreUser[1]; var sycomoreUser = _sycomoreUser[0];
  var _sycomoreToken = useState(""); var setSycomoreToken = _sycomoreToken[1]; var sycomoreToken = _sycomoreToken[0];
  var _sycomorePass = useState(""); var setSycomorePass = _sycomorePass[1]; var sycomorePass = _sycomorePass[0];
  var _sycomoreBusy = useState(false); var setSycomoreBusy = _sycomoreBusy[1]; var sycomoreBusy = _sycomoreBusy[0];
  var _sycomoreMsg = useState(null); var setSycomoreMsg = _sycomoreMsg[1]; var sycomoreMsg = _sycomoreMsg[0];
  var _sycomoreClasses = useState([]); var setSycomoreClasses = _sycomoreClasses[1]; var sycomoreClasses = _sycomoreClasses[0];
  var _profilsDistants = useState(null); var setProfilsDistants = _profilsDistants[1]; var profilsDistants = _profilsDistants[0];
  var _profilsDistantsBusy = useState(false); var setProfilsDistantsBusy = _profilsDistantsBusy[1]; var profilsDistantsBusy = _profilsDistantsBusy[0];
  var _sycomoreClasseId = useState(""); var setSycomoreClasseId = _sycomoreClasseId[1]; var sycomoreClasseId = _sycomoreClasseId[0];
  var _sycomoreAppariement = useState(null); var setSycomoreAppariement = _sycomoreAppariement[1]; var sycomoreAppariement = _sycomoreAppariement[0];
  // sycomoreMap : seul état Sycomore persisté en base (données métier du profil).
  // La config (URL, jeton, phrase secrète) vit en localStorage, comme le PAT GitHub.
  var _sycomoreMap = useState({}); var setSycomoreMap = _sycomoreMap[1]; var sycomoreMap = _sycomoreMap[0];
  // Trousseau partagé (P-H2) : jamais persisté en localStorage ni en base CHECK —
  // relu depuis le store IndexedDB partagé avec Sycomore à chaque chargement.
  var _sycomoreTrousseauPack = useState(null); var setSycomoreTrousseauPack = _sycomoreTrousseauPack[1]; var sycomoreTrousseauPack = _sycomoreTrousseauPack[0];
  // Drapeau d'arbitrage entre les deux sources concurrentes de la phrase de
  // chiffrement (trousseau partagé vs localStorage) — cf. les deux useEffect.
  var trousseauPhraseRef = useRef(false);
  var _sycomoreTrousseauActif = useState(false); var setSycomoreTrousseauActif = _sycomoreTrousseauActif[1]; var sycomoreTrousseauActif = _sycomoreTrousseauActif[0];
  var _trousseauPhraseInput = useState(""); var setTrousseauPhraseInput = _trousseauPhraseInput[1]; var trousseauPhraseInput = _trousseauPhraseInput[0];
  var _trousseauDeverrouillageBusy = useState(false); var setTrousseauDeverrouillageBusy = _trousseauDeverrouillageBusy[1]; var trousseauDeverrouillageBusy = _trousseauDeverrouillageBusy[0];
  // Aperçu de fusion d'une classe Sycomore (backlog 1.3) : { profileId, classeId, inscrits, plan }.
  // Jamais persisté (ni buildAppState ni deps de sauvegarde) : il ne vit que le temps de valider.
  var _sycomoreFusionPlan = useState(null); var setSycomoreFusionPlan = _sycomoreFusionPlan[1]; var sycomoreFusionPlan = _sycomoreFusionPlan[0];
  var _profiles = useState([]); var setProfiles = _profiles[1]; var profiles = _profiles[0];
  var _activeProfileId = useState(null); var setActiveProfileId = _activeProfileId[1]; var activeProfileId = _activeProfileId[0];
  var _showProfileMenu = useState(false); var setShowProfileMenu = _showProfileMenu[1]; var showProfileMenu = _showProfileMenu[0];
  var _editingProfileId = useState(null); var setEditingProfileId = _editingProfileId[1]; var editingProfileId = _editingProfileId[0];
  var _editingProfileName = useState(""); var setEditingProfileName = _editingProfileName[1]; var editingProfileName = _editingProfileName[0];
  var _newProfileName = useState(""); var setNewProfileName = _newProfileName[1]; var newProfileName = _newProfileName[0];
  var _showCreateProfile = useState(false); var setShowCreateProfile = _showCreateProfile[1]; var showCreateProfile = _showCreateProfile[0];
  var _newProfileSourceId = useState(""); var setNewProfileSourceId = _newProfileSourceId[1]; var newProfileSourceId = _newProfileSourceId[0];
  var _newProfileImport = useState({ students: false, export: false, remarques: false, etablissement: false, calcul: false, evaluation: false }); var setNewProfileImport = _newProfileImport[1]; var newProfileImport = _newProfileImport[0];
  var _synthese = useState([]); var setSynthese = _synthese[1]; var synthese = _synthese[0];
  var _itemHintVisible = useState(null); var itemHintVisible = _itemHintVisible[0]; var setItemHintVisible = _itemHintVisible[1];
  var _backupBusy = useState(false); var backupBusy = _backupBusy[0]; var setBackupBusy = _backupBusy[1];
  var _backupRestoreModal = useState(null); var backupRestoreModal = _backupRestoreModal[0]; var setBackupRestoreModal = _backupRestoreModal[1];
  var _restoreMode = useState("replace"); var restoreMode = _restoreMode[0]; var setRestoreMode = _restoreMode[1];
  var _linkedFileHandle = useState(null); var linkedFileHandle = _linkedFileHandle[0]; var setLinkedFileHandle = _linkedFileHandle[1];
  var _linkedFileName = useState(""); var linkedFileName = _linkedFileName[0]; var setLinkedFileName = _linkedFileName[1];
  var _linkedFilePerm = useState(null); var linkedFilePerm = _linkedFilePerm[0]; var setLinkedFilePerm = _linkedFilePerm[1];
  var _linkedFileBusy = useState(false); var linkedFileBusy = _linkedFileBusy[0]; var setLinkedFileBusy = _linkedFileBusy[1];
  var _etablissement = useState({
    nom: ETABLISSEMENT.nom,
    classe: ETABLISSEMENT.classe,
    matricule: ETABLISSEMENT.matricule,
    promotion: ETABLISSEMENT.promotion,
    anneeScolaire: ETABLISSEMENT.anneeScolaire,
  }); var setEtablissement = _etablissement[1]; var etablissement = _etablissement[0];
  var _absentsLegacyNotice = useState(false); var absentsLegacyNotice = _absentsLegacyNotice[0]; var setAbsentsLegacyNotice = _absentsLegacyNotice[1];
  var searchInputRef = useRef();
  var fileRef = useRef();
  var backupFileRef = useRef();
  var csvRef = useRef();
  var touchRef = useRef({ x: 0, y: 0 });  var hintTimerRef = useRef(null);

  // ─── Settings du DS actif (avec fallback sur DEFAULT_EXAM_SETTINGS) ───
  var activeExam = exams.find(function(e) { return e.id === activeExamId; });
  var activeExamSettings = (activeExam && activeExam.settings)
    ? Object.assign({}, DEFAULT_EXAM_SETTINGS, activeExam.settings)
    : DEFAULT_EXAM_SETTINGS;

  function setExamSetting(key, value) {
    setExams(function(prev) {
      return prev.map(function(ex) {
        if (ex.id !== activeExamId) return ex;
        var s = Object.assign({}, DEFAULT_EXAM_SETTINGS, ex.settings || {});
        s[key] = value;
        return Object.assign({}, ex, { settings: s });
      });
    });
  }

  function resetExamSettings() {
    setExams(function(prev) {
      return prev.map(function(ex) {
        if (ex.id !== activeExamId) return ex;
        return Object.assign({}, ex, { settings: Object.assign({}, DEFAULT_EXAM_SETTINGS, {
          normMethod: defaultNormMethod,
          normParams: defaultNormParams,
          seuilDifficile: defaultSeuilDifficile,
          seuilPiege: defaultSeuilPiege,
          seuilReussite: defaultSeuilReussite,
          malusPaliers: defaultMalusPaliers,
          malusMode: defaultMalusMode,
          seuilsComp: defaultSeuilsComp,
          bonusCompletConfig: defaultBonusCompletConfig,
        })});
      });
    });
  }

  // ─── Persistence: load from IndexedDB on mount ───
  useEffect(function() {
    var resolvedActiveId = null;
    loadMeta().then(function(meta) {
      // Premier lancement : migration depuis l'ancienne base
      if (!meta) return initProfiles();
      return meta;
    }).then(function(meta) {
      resolvedActiveId = meta.activeId;
      setProfiles(meta.profiles);
      setActiveProfileId(meta.activeId);
      return loadDB(meta.activeId);
    }).then(function(saved) {
      if (saved) restoreState(saved);
      setDbLoaded(true);
      // Charger la config GitHub depuis localStorage (stockée séparément des données métier)
      var savedPat = localStorage.getItem("check_github_pat") || "";
      var savedRepo = localStorage.getItem("check_github_repo") || "";
      if (savedPat) setGithubPat(savedPat);
      if (savedRepo) setGithubRepo(savedRepo);
      // Config Sycomore — même emplacement que la config GitHub (localStorage,
      // séparé des données métier), donc même modèle de menace que le PAT.
      var savedBackend = localStorage.getItem("check_sync_backend") || "github";
      setSyncBackend(savedBackend === "sycomore" ? "sycomore" : "github");
      setSycomoreUrl(localStorage.getItem("check_sycomore_url") || "");
      setSycomoreUser(localStorage.getItem("check_sycomore_user") || "");
      setSycomoreToken(localStorage.getItem("check_sycomore_token") || "");
      // Le trousseau est prioritaire sur la phrase de localStorage (P-H2) : ces
      // deux chargements sont asynchrones et concurrents, et celui-ci gagne en
      // pratique (deux allers-retours IndexedDB contre un), ce qui écrasait
      // silencieusement la phrase du trousseau par une valeur locale périmée.
      if (!trousseauPhraseRef.current) {
        setSycomorePass(localStorage.getItem("check_sycomore_passphrase") || "");
      }
      if (resolvedActiveId) setDeviceName(getLocalSyncState(resolvedActiveId).deviceName);
    });
  }, []);

  // ─── P-H2 : trousseau partagé avec Sycomore ──────────────────────
  // Store IndexedDB commun (même origine depuis P-F5) : si Sycomore a déjà été
  // déverrouillé sur cet appareil, la phrase de sync et les identités arrivent
  // ici sans aucune saisie. Absent en développement ou sur un hébergement
  // séparé (GitHub Pages) : repli silencieux sur le comportement manuel
  // existant, ci-dessus (aucun cas spécial à coder pour ça).
  useEffect(function() {
    lireTrousseauPartage().then(function(pack) {
      if (!pack) return;
      setSycomoreTrousseauPack(pack);
      // Marqué AVANT le setState : si le chargement localStorage ci-dessus
      // n'a pas encore posé sa valeur, il verra ce drapeau et s'abstiendra.
      // Dans l'ordre inverse, c'est ce setSycomorePass qui écrase la sienne.
      // Les deux ordres d'arrivée aboutissent donc à la phrase du trousseau.
      trousseauPhraseRef.current = true;
      setSycomorePass(pack.secrets.checkSyncPassphrase);
      setSycomoreTrousseauActif(true);
    });
  }, []);

  // Rapprochement automatique élève CHECK ↔ etudiant_id Sycomore dès que le
  // trousseau partagé et la liste des élèves sont tous deux disponibles —
  // remplace l'import manuel de fichier (sycomoreImporterPack). Se redéclenche
  // si de nouveaux élèves sont ajoutés (import CSV ultérieur, par exemple) ;
  // les rapprochements manuels déjà faits pour d'autres élèves sont préservés
  // (apparierIdentites + fusion, identique à sycomoreImporterPack ci-dessous).
  useEffect(function() {
    if (!sycomoreTrousseauPack || !dbLoaded || students.length === 0) return;
    // Seuls les élèves pas encore rattachés passent par l'appariement par nom.
    // Cet effet tourne avant la réhydratation (P-H4) : les élèves rattachés y
    // sont encore sans nom et seraient listés à tort « sans correspondance » ;
    // et un rattachement manuel ne doit pas être écrasé par un homonyme.
    var aApparier = students.filter(function(s) { return !sycomoreMap[s.id]; });
    var res = apparierIdentites(aApparier, sycomoreTrousseauPack);
    var fusion = Object.assign({}, sycomoreMap, res.map);
    setSycomoreMap(fusion);
    setSycomoreAppariement(res);
    saveDB(buildPersistedState({ sycomoreMap: fusion }), activeProfileId);
  }, [sycomoreTrousseauPack, dbLoaded, students.length, activeProfileId]); // eslint-disable-line

  // Réhydratation différée (P-H4) : le trousseau et loadDB sont deux lectures
  // IndexedDB indépendantes. Si restoreState gagne la course, les élèves
  // restent sans noms et rien ne les rattraperait — cet effet s'en charge dès
  // que le trousseau arrive. Ne boucle pas : rehydraterEtat rend la même
  // référence quand il n'a rien à remplir, donc le second passage ne déclenche
  // aucun setState (cf. test « stabilité référentielle »).
  useEffect(function() {
    if (!sycomoreTrousseauPack || !dbLoaded) return;
    var hydrate = rehydraterEtat(
      { students: students, synthese: synthese, sycomoreMap: sycomoreMap },
      sycomoreTrousseauPack
    );
    if (hydrate.students !== students) setStudents(hydrate.students);
    if (hydrate.synthese !== synthese) setSynthese(hydrate.synthese);
  }, [sycomoreTrousseauPack, dbLoaded, students, synthese, sycomoreMap]); // eslint-disable-line

  // ─── P2-b : rechargement du handle lié au démarrage ─────────────
  useEffect(function() {
    if (!dbLoaded) return;
    if (!isFileLinkSupported()) return;
    loadHandle().then(function(handle) {
      if (!handle) return;
      queryPermission(handle).then(function(perm) {
        setLinkedFileHandle(handle);
        setLinkedFileName(displayName(handle));
        setLinkedFilePerm(perm);
      });
    });
  }, [dbLoaded]); // eslint-disable-line

  // ─── Construction de l'objet d'état complet (source unique) ────
  function buildAppState(overrides) {
    return Object.assign({
      exams: exams, students: students, grades: grades, remarks: remarks,
      absents: absents, groupes: groupes, activeExamId: activeExamId,
      nomDS: nomDS, dateDS: dateDS, defaultSeuilsComp: defaultSeuilsComp, defaultNormMethod: defaultNormMethod,
      defaultNormParams: defaultNormParams, defaultSeuilDifficile: defaultSeuilDifficile, defaultSeuilReussite: defaultSeuilReussite, defaultSeuilPiege: defaultSeuilPiege, defaultBonusCompletConfig: defaultBonusCompletConfig,
      gabaritTex: gabaritTex, defaultMalusPaliers: defaultMalusPaliers, defaultMalusMode: defaultMalusMode,
      malusManuel: malusManuel, uiScale: uiScale, appTheme: appTheme, groupesDef: groupesDef,
      mode: mode, commentaires: commentaires, remarquesActives: remarquesActives,
      remarquesCustom: remarquesCustom, remarquesOrdre: remarquesOrdre,
      settingsTab: settingsTab, csvConfig: csvConfig, htmlPresets: htmlPresets,
      htmlConfig: htmlConfig, htmlStudentId: htmlStudentId,
      commentaireDS: commentaireDS, rapportClasseConfig: rapportClasseConfig,
      synthese: synthese, etablissement: etablissement,
      soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
      syncDailySnapshot: syncDailySnapshot,
      notesPrivees: notesPrivees, // notesPrivees et perles : inclus dans backup, exclus de tous les exports élèves
      perles: perles,
      sycomoreMap: sycomoreMap, // rapprochement élève CHECK → etudiant_id Sycomore ; exclu de tous les exports élèves
    }, overrides || {});
  }

  // ─── État tel qu'il est PERSISTÉ (P-H4) ─────────────────────────
  // Identique à buildAppState(), moins les noms d'élèves récupérables depuis
  // le trousseau (cf. deshydraterEtat : un nom non récupérable n'est jamais
  // retiré). C'est cette forme qui part dans IndexedDB, dans le blob serveur
  // et dans le DebugModal.
  //
  // Les DEUX filets de sécurité locaux — sauvegarde complète .json et fichier
  // lié — utilisent au contraire buildAppState() nominatif, via
  // rehydraterEnveloppe() : ce sont les sauvegardes de dernier recours, elles
  // doivent rester lisibles seules, y compris le jour où le serveur (donc le
  // trousseau) a disparu.
  function buildPersistedState(overrides) {
    return deshydraterEtat(buildAppState(overrides), sycomoreTrousseauPack);
  }

  // Réhydrate tous les profils d'une enveloppe de backup : collectAllProfiles
  // lit les profils NON actifs directement depuis IndexedDB, donc déshydratés.
  // Chaque état porte son propre sycomoreMap, la réhydratation est donc valable
  // profil par profil.
  function rehydraterEnveloppe(envelope) {
    if (!sycomoreTrousseauPack || !envelope || !Array.isArray(envelope.profiles)) return envelope;
    return Object.assign({}, envelope, {
      profiles: envelope.profiles.map(function(p) {
        return Object.assign({}, p, { state: rehydraterEtat(p.state, sycomoreTrousseauPack) });
      }),
    });
  }

  // ─── Restauration de l'état depuis un objet sauvegardé (source unique) ────
  function restoreState(dBrut) {
    // P-H4 : réhydratation à l'entrée. Sans effet sur un état déjà nominatif
    // (backup .json, snapshot d'avant P-H4) — rehydraterEtat ne remplit que les
    // noms vides. Si le trousseau n'est pas encore chargé (course entre deux
    // lectures IndexedDB), l'effet ci-dessous rattrape à son arrivée.
    var d = rehydraterEtat(dBrut, sycomoreTrousseauPack);
    if (d.exams) setExams(d.exams.map(function(ex) {
      return Object.assign({}, ex, {
        features: Object.assign({}, DEFAULT_FEATURES, ex.features || {}),
        settings: Object.assign({}, DEFAULT_EXAM_SETTINGS, ex.settings || {}),
      });
    }));
    if (d.students) setStudents(d.students);
    if (d.grades) setGrades(d.grades);
    if (d.remarks) setRemarks(d.remarks);
    if (d.absents && typeof d.absents === "object") {
      var absKeys = Object.keys(d.absents);
      var isOldFormat = absKeys.length > 0 && absKeys.every(function(k) { return k.indexOf("__") < 0; });
      if (isOldFormat) {
        setAbsents({});
        setAbsentsLegacyNotice(true);
      } else {
        setAbsents(d.absents);
      }
    }
    if (d.groupes) setGroupes(d.groupes);
    if (d.activeExamId) setActiveExamId(d.activeExamId);
    if (d.nomDS) setNomDS(d.nomDS);
    if (d.dateDS) setDateDS(d.dateDS);
    // Clés nouvelles (depuis session AA) — avec fallback sur anciennes clés (rétrocompat)
    if (d.defaultSeuilsComp) setDefaultSeuilsComp(d.defaultSeuilsComp);
    else if (d.seuils) setDefaultSeuilsComp(d.seuils);
    if (d.defaultNormMethod) setDefaultNormMethod(d.defaultNormMethod);
    else if (d.normMethod) setDefaultNormMethod(d.normMethod);
    if (d.defaultNormParams) setDefaultNormParams(d.defaultNormParams);
    else if (d.normParams) setDefaultNormParams(d.normParams);
    if (d.defaultSeuilDifficile) setDefaultSeuilDifficile(d.defaultSeuilDifficile);
    else if (d.seuilDifficile) setDefaultSeuilDifficile(d.seuilDifficile);
    if (d.defaultSeuilReussite !== undefined) setDefaultSeuilReussite(d.defaultSeuilReussite);
    else if (d.seuilReussite !== undefined) setDefaultSeuilReussite(d.seuilReussite);
    if (d.defaultSeuilPiege !== undefined) setDefaultSeuilPiege(d.defaultSeuilPiege);
    else if (d.seuilPiege !== undefined) setDefaultSeuilPiege(d.seuilPiege);
    if (d.defaultBonusCompletConfig) setDefaultBonusCompletConfig(Object.assign({}, DEFAULT_BONUS_COMPLET, d.defaultBonusCompletConfig));
    else if (d.bonusCompletConfig) setDefaultBonusCompletConfig(Object.assign({}, DEFAULT_BONUS_COMPLET, d.bonusCompletConfig));
    if (d.gabaritTex) setGabaritTex(d.gabaritTex);
    if (d.defaultMalusPaliers) setDefaultMalusPaliers(d.defaultMalusPaliers);
    else if (d.malusPaliers) setDefaultMalusPaliers(d.malusPaliers);
    if (d.defaultMalusMode) setDefaultMalusMode(d.defaultMalusMode);
    else if (d.malusMode) setDefaultMalusMode(d.malusMode);
    if (d.malusManuel) setMalusManuel(d.malusManuel);
    if (d.uiScale) setUiScale(d.uiScale);
    if (d.appTheme !== undefined) setAppTheme(d.appTheme);
    else if (d.dark !== undefined) setAppTheme(d.dark ? "dark" : "light"); // migration anciens profils
    if (d.groupesDef) setGroupesDef(d.groupesDef);
    if (d.mode) setMode(d.mode);
    if (d.commentaires) setCommentaires(d.commentaires);
    if (d.remarquesActives) setRemarquesActives(d.remarquesActives);
    if (d.remarquesCustom) setRemarquesCustom(d.remarquesCustom);
    if (d.remarquesOrdre) setRemarquesOrdre(d.remarquesOrdre);
    if (d.settingsTab) setSettingsTab(d.settingsTab);
    if (d.csvConfig) setCsvConfig(d.csvConfig);
    if (d.htmlPresets) setHtmlPresets(d.htmlPresets);
    if (d.htmlConfig) {
      var sc = d.htmlConfig;
      setHtmlConfig(Object.assign({}, DEFAULT_HTML_CONFIG, sc, {
        statsEleve:  Object.assign({}, DEFAULT_HTML_CONFIG.statsEleve,  sc.statsEleve),
        statsClasse: Object.assign({}, DEFAULT_HTML_CONFIG.statsClasse, sc.statsClasse),
        blockLayout: Object.assign({}, DEFAULT_HTML_CONFIG.blockLayout, sc.blockLayout),
        blockOrder:  Array.isArray(sc.blockOrder) && sc.blockOrder.length ? sc.blockOrder : DEFAULT_HTML_CONFIG.blockOrder,
      }));
    }
    if (d.commentaireDS) setCommentaireDS(d.commentaireDS);
    if (d.rapportClasseConfig) setRapportClasseConfig(Object.assign({}, DEFAULT_RAPPORT_CLASSE_CONFIG, d.rapportClasseConfig));
    if (d.htmlStudentId !== undefined) setHtmlStudentId(d.htmlStudentId);
    if (d.synthese) setSynthese(d.synthese);
    if (d.soundLinksEnabled !== undefined) setSoundLinksEnabled(d.soundLinksEnabled);
    if (d.soundBaseUrl !== undefined) setSoundBaseUrl(d.soundBaseUrl);
    if (d.soundAudioExt !== undefined) setSoundAudioExt(d.soundAudioExt);
    if (d.syncDailySnapshot !== undefined) setSyncDailySnapshot(d.syncDailySnapshot);
    if (d.notesPrivees !== undefined) setNotesPrivees(d.notesPrivees);
    else setNotesPrivees({});
    if (d.perles !== undefined) setPerles(d.perles);
    else setPerles({});
    if (d.sycomoreMap !== undefined) setSycomoreMap(d.sycomoreMap);
    else setSycomoreMap({});
    if (d.etablissement) setEtablissement(Object.assign({}, {
      nom: ETABLISSEMENT.nom, classe: ETABLISSEMENT.classe,
      matricule: ETABLISSEMENT.matricule, promotion: ETABLISSEMENT.promotion,
      anneeScolaire: ETABLISSEMENT.anneeScolaire,
    }, d.etablissement));
  }

  // ─── Persistence: save to IndexedDB on changes (debounced) ───
  useEffect(function() {
    if (!dbLoaded) return;
    var timer = setTimeout(function() {
      saveDB(buildPersistedState(), activeProfileId);
      // ─── P2-b : réécriture silencieuse du fichier lié ────────
      // Le fichier lié est un filet de dernier recours : il reste NOMINATIF
      // (buildAppState + rehydraterEnveloppe), contrairement à IndexedDB.
      if (linkedFileHandle && linkedFilePerm === "granted") {
        collectAllProfiles(APP_VERSION, { id: activeProfileId, state: buildAppState() })
          .then(function(envelope) {
            return writeToLinkedFile(linkedFileHandle, JSON.stringify(rehydraterEnveloppe(envelope), null, 2));
          })
          .then(function(result) {
            if (result && !result.ok && result.reason === "permission") {
              setLinkedFilePerm("prompt");
            }
          })
          .catch(function() {});
      }
    }, 500);
    return function() { clearTimeout(timer); };
  }, [dbLoaded, exams, students, grades, remarks, absents, groupes, activeExamId, nomDS, dateDS, defaultSeuilsComp, defaultNormMethod, defaultNormParams, defaultSeuilDifficile, defaultSeuilReussite, defaultSeuilPiege, defaultBonusCompletConfig, gabaritTex, defaultMalusPaliers, defaultMalusMode, malusManuel, uiScale, appTheme, groupesDef, mode, commentaires, remarquesActives, remarquesCustom, remarquesOrdre, settingsTab, csvConfig, htmlPresets, htmlConfig, htmlStudentId, synthese, etablissement, soundLinksEnabled, soundBaseUrl, soundAudioExt, commentaireDS, rapportClasseConfig, syncDailySnapshot, notesPrivees, perles, sycomoreMap]);

  useEffect(function() { if (showSearch && searchInputRef.current) searchInputRef.current.focus(); }, [showSearch]);
  useEffect(function() {
    setAjoutPerle(false);
    setPerleTexte("");
    setPerleContexte("");
  }, [si]);
  useEffect(function() { var t = setTimeout(function() { setSplash(false); }, 2000); return function() { clearTimeout(t); }; }, []);

  var _settingsSaveSignal = useState(0); var setSettingsSaveSignal = _settingsSaveSignal[1]; var settingsSaveSignal = _settingsSaveSignal[0];
  useEffect(function() {
    if (!dbLoaded) return;
    setSettingsSaveSignal(function(n) { return n + 1; });
  }, [defaultSeuilsComp, defaultNormMethod, defaultNormParams, defaultSeuilDifficile, defaultSeuilReussite, defaultSeuilPiege,
      defaultBonusCompletConfig, defaultMalusPaliers, defaultMalusMode, remarquesActives, remarquesCustom,
      remarquesOrdre, groupesDef, csvConfig, htmlConfig, soundLinksEnabled,
      soundBaseUrl, soundAudioExt, etablissement]);

  // ─── Config de synchronisation (source unique pour les 4 sites d'appel) ───
  function syncAdapterConfig() {
    if (syncBackend === "sycomore") {
      return {
        backend: "sycomore",
        apiBase: sycomoreUrl,
        token: sycomoreToken,
        passphrase: sycomorePass,
        deviceName: deviceName,
      };
    }
    return { backend: "github", pat: githubPat, repo: githubRepo };
  }

  // Backend configuré et utilisable (garde commune aux boutons de sync)
  var syncConfigured = syncBackend === "sycomore"
    ? !!(sycomoreToken && sycomorePass)
    : !!(githubPat && githubRepo);

  // ─── Hook de synchronisation cloud ──────────────────────────────
  var syncHook = useSyncStatus({
    // P-H4 : le hook pousse et hashe la forme PERSISTÉE, jamais la nominative —
    // c'est ce qui garantit qu'aucun nom d'élève récupérable n'atteint le serveur.
    buildAppState: buildPersistedState,
    activeProfileId: activeProfileId,
    profileName: (profiles.find(function(p) { return p.id === activeProfileId; }) || {}).name,
    syncConfig: {
      backend: syncBackend,
      pat: githubPat, repo: githubRepo,
      apiBase: sycomoreUrl, token: sycomoreToken, passphrase: sycomorePass,
      deviceName: deviceName,
    },
    restoreState: restoreState,
    dbLoaded: dbLoaded,
    dailySnapshot: syncDailySnapshot,
  });

  useEffect(function() {
    if (syncHook.status === "conflict") setShowConflictModal(true);
  }, [syncHook.status]); // eslint-disable-line

  function downloadRemoteSnapshot() {
    if (!syncConfigured || !activeProfileId) return;
    var adpt = createSyncAdapter(syncAdapterConfig());
    syncPull(adpt, activeProfileId).then(function(result) {
      if (!result.ok || !result.snapshot) return;
      var blob = new Blob([JSON.stringify(result.snapshot, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "check-remote-" + activeProfileId + "-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }).catch(function() {});
  }

  function loadSnapshotList() {
    if (!syncConfigured || !activeProfileId) return;
    var adpt = createSyncAdapter(syncAdapterConfig());
    setSnapshotLoading(true);
    listAvailableSnapshots(adpt, activeProfileId).then(function(list) {
      setSnapshotList(list);
      setSnapshotLoading(false);
      setShowRestoreModal(true);
    }).catch(function() { setSnapshotLoading(false); });
  }

  function restoreFromSnapshot(slug) {
    if (!syncConfigured || !activeProfileId) return;
    var adpt = createSyncAdapter(syncAdapterConfig());
    readSnapshot(adpt, activeProfileId, slug).then(function(snap) {
      if (!snap) return;
      var clean = Object.assign({}, snap);
      delete clean._syncMeta;
      restoreState(clean);
      setShowRestoreModal(false);
      setRestoreConfirm(null);
    }).catch(function() {});
  }

  // ═══ Passerelle Sycomore (P-F2) ═══════════════════════════════════
  //
  // Deux flux distincts, à ne pas confondre :
  //   • la sauvegarde complète part CHIFFRÉE (adapter sycomore de sync.js) ;
  //   • la synthèse de DS part EN CLAIR mais PSEUDONYMISÉE — uniquement des
  //     etudiant_id serveur, jamais un nom. Le serveur Sycomore ne doit
  //     recevoir aucune donnée nominative élève, quel que soit le chemin.

  // Vide = même origine que CHECK derrière le nginx qui expose l'API sous /api
  // (production). Renseigné, pris tel quel comme racine d'API — permet de viser
  // un uvicorn local (http://localhost:8000) en développement.
  function sycomoreApi(chemin) {
    return ((sycomoreUrl || "").replace(/\/+$/, "") || "/api") + chemin;
  }

  function sycomoreLogin(motDePasse) {
    if (!sycomoreUser || !motDePasse) {
      setSycomoreMsg({ type: "error", texte: "Identifiant et mot de passe requis." });
      return Promise.resolve(false);
    }
    setSycomoreBusy(true);
    setSycomoreMsg(null);
    var body = new URLSearchParams();
    body.append("username", sycomoreUser);
    body.append("password", motDePasse);
    return fetch(sycomoreApi("/auth/token"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }).then(function(r) {
      if (!r.ok) throw new Error(r.status === 401 ? "Identifiants refusés" : "Erreur " + r.status);
      return r.json();
    }).then(function(data) {
      setSycomoreToken(data.access_token);
      localStorage.setItem("check_sycomore_token", data.access_token);
      localStorage.setItem("check_sycomore_user", sycomoreUser);
      setSycomoreMsg({ type: "ok", texte: "✓ Connecté à Sycomore." });
      return true;
    }).catch(function(e) {
      setSycomoreMsg({ type: "error", texte: "Connexion impossible : " + (e.message || e) });
      return false;
    }).finally(function() {
      setSycomoreBusy(false);
    });
  }

  function sycomoreChargerClasses() {
    if (!sycomoreToken) return;
    setSycomoreBusy(true);
    fetch(sycomoreApi("/classes"), { headers: { "Authorization": "Bearer " + sycomoreToken } })
      .then(function(r) {
        if (r.status === 401) throw new Error("Session expirée — reconnectez-vous.");
        if (!r.ok) throw new Error("Erreur " + r.status);
        return r.json();
      })
      .then(function(list) {
        setSycomoreClasses(list);
        if (list.length && !sycomoreClasseId) setSycomoreClasseId(String(list[0].id));
      })
      .catch(function(e) { setSycomoreMsg({ type: "error", texte: e.message || String(e) }); })
      .finally(function() { setSycomoreBusy(false); });
  }

  // Import de la classe sélectionnée depuis Sycomore (P-H4b) — remplace la
  // double saisie des noms. L'API ne renvoie que { id, code_affichage } : aucun
  // nom ne transite par le réseau, ils viennent du trousseau local. Le
  // rapprochement est direct (les identifiants serveur sont la source), donc
  // sans passer par apparierIdentites ni le moindre appariement par nom.
  //
  // Fusion, jamais remplacement (backlog 1.3) : planFusionClasse rapproche par
  // etudiant_id, puis par nom via le trousseau local pour les élèves CHECK pas
  // encore rattachés (ils gardent leur id, donc notes et groupes) ; seuls les
  // manquants sont ajoutés. Les élèves absents de la classe sont conservés et
  // signalés. Rien n'est appliqué avant validation de l'aperçu.
  function sycomoreImporterClasse() {
    if (!sycomoreToken || !sycomoreClasseId) return;
    setSycomoreBusy(true);
    setSycomoreMsg(null);
    fetch(sycomoreApi("/classes/" + sycomoreClasseId + "/etudiants?actif=true"), {
      headers: { "Authorization": "Bearer " + sycomoreToken },
    })
      .then(function(r) {
        if (r.status === 401) throw new Error("Session expirée — reconnectez-vous.");
        if (!r.ok) throw new Error("Erreur " + r.status);
        return r.json();
      })
      .then(function(inscrits) {
        var plan = planFusionClasse(students, sycomoreMap, inscrits, sycomoreTrousseauPack, uid);
        if (!plan.ajouts.length && !plan.rattachements.length && !plan.horsSycomore.length && !plan.ambigus.length) {
          setSycomoreFusionPlan(null);
          setSycomoreMsg({ type: "ok", texte: "Aucun changement : la classe est déjà importée." });
          return;
        }
        setSycomoreFusionPlan({ profileId: activeProfileId, classeId: sycomoreClasseId, inscrits: inscrits, plan: plan });
      })
      .catch(function(e) { setSycomoreMsg({ type: "error", texte: e.message || String(e) }); })
      .finally(function() { setSycomoreBusy(false); });
  }

  // Validation de l'aperçu : le plan est recalculé sur l'état courant (la liste
  // a pu changer entre-temps, par une synchro par exemple), puis appliqué.
  function sycomoreValiderFusion() {
    var f = sycomoreFusionPlan;
    setSycomoreFusionPlan(null);
    if (!f) return;
    if (f.profileId !== activeProfileId || f.classeId !== sycomoreClasseId) {
      setSycomoreMsg({ type: "warn", texte: "Aperçu périmé (profil ou classe changés) — relancez l'import." });
      return;
    }
    var plan = planFusionClasse(students, sycomoreMap, f.inscrits, sycomoreTrousseauPack, uid);
    var res = appliquerFusionClasse(students, sycomoreMap, plan);
    setStudents(res.students);
    setSycomoreMap(res.map);
    // Sauvegarde immédiate : élèves et rapprochement doivent survivre à un
    // reload sans dépendre du debounce de 500 ms (cf. anti-pattern saveDB).
    saveDB(buildPersistedState({ students: res.students, sycomoreMap: res.map }), activeProfileId);

    var sansNom = plan.ajouts.filter(function(a) { return !a.nom && !a.prenom; }).length;
    var alerte = sansNom || plan.horsSycomore.length || plan.ambigus.length;
    setSycomoreMsg({
      type: alerte ? "warn" : "ok",
      texte: "✓ " + plan.ajouts.length + " ajouté(s) · " + plan.rattachements.length + " rattaché(s)"
        + (sansNom ? " · " + sansNom + " sans identité dans le trousseau (code seul)" : "")
        + (plan.horsSycomore.length ? " · " + plan.horsSycomore.length + " conservé(s) hors de cette classe Sycomore" : "")
        + (plan.ambigus.length ? " · " + plan.ambigus.length + " homonyme(s) à rattacher à la main" : ""),
    });
  }

  // Le pack d'identités ne fait que transiter en mémoire pour le rapprochement :
  // il n'est ni stocké ni envoyé nulle part. Seuls les etudiant_id en sortent.
  function sycomoreImporterPack(file) {
    if (!file) return;
    setSycomoreMsg(null);
    var reader = new FileReader();
    reader.onload = function() {
      try {
        var pack = JSON.parse(String(reader.result));
        var res = apparierIdentites(students, pack);
        var fusion = Object.assign({}, sycomoreMap, res.map);
        setSycomoreMap(fusion);
        setSycomoreAppariement(res);
        // Sauvegarde immédiate : le mapping doit survivre à un reload sans
        // dépendre du debounce de 500 ms (cf. anti-pattern saveDB).
        saveDB(buildPersistedState({ sycomoreMap: fusion }), activeProfileId);
        var n = Object.keys(res.map).length;
        setSycomoreMsg({
          type: res.nonApparies.length || res.ambigus.length ? "warn" : "ok",
          texte: n + " élève(s) rapproché(s)"
            + (res.nonApparies.length ? " · " + res.nonApparies.length + " sans correspondance" : "")
            + (res.ambigus.length ? " · " + res.ambigus.length + " homonyme(s) à trancher" : ""),
        });
      } catch (_e) {
        setSycomoreMsg({ type: "error", texte: "Fichier illisible : pack d'identités JSON attendu." });
      }
    };
    reader.readAsText(file);
  }

  // Déverrouillage direct du trousseau depuis CHECK (P-H2), pour l'appareil où
  // Sycomore n'a jamais tourné (le store IndexedDB partagé est donc vide).
  // Réutilise la session Sycomore déjà ouverte (sycomoreToken, connexion 🌳
  // existante) — seule la phrase du trousseau est demandée ici, jamais
  // identifiant/mot de passe une seconde fois. Écrit le résultat dans le store
  // partagé pour que Sycomore en bénéficie aussi sur cet appareil ensuite.
  function sycomoreDeverrouillerTrousseau() {
    if (!sycomoreToken || !trousseauPhraseInput) return;
    setTrousseauDeverrouillageBusy(true);
    setSycomoreMsg(null);
    fetch(sycomoreApi("/trousseau"), { headers: { "Authorization": "Bearer " + sycomoreToken } })
      .then(function(r) {
        if (r.status === 404) throw new Error("Aucun trousseau n'existe encore sur ce compte Sycomore.");
        if (!r.ok) throw new Error("Erreur " + r.status);
        return r.json();
      })
      .then(function(data) {
        var envelope = JSON.parse(data.payload);
        return decryptSnapshot(envelope, trousseauPhraseInput);
      })
      .then(function(pack) {
        setSycomoreTrousseauPack(pack);
        setSycomorePass(pack.secrets.checkSyncPassphrase);
        setSycomoreTrousseauActif(true);
        setTrousseauPhraseInput("");
        ecrireTrousseauPartage(pack);
        setSycomoreMsg({ type: "ok", texte: "✓ Trousseau déverrouillé." });
      })
      .catch(function(e) {
        setSycomoreMsg({ type: "error", texte: e.message || String(e) });
      })
      .finally(function() {
        setTrousseauDeverrouillageBusy(false);
      });
  }

  // Profils présents sur le serveur mais absents de cet appareil. Les
  // identifiants de profil étant tirés au hasard par chaque appareil, c'est
  // le seul moyen pour un iPad de retrouver le profil créé sur le Mac. Nom et
  // contenu sont lus en déchiffrant la dernière version de chaque profil.
  function sycomoreChercherProfilsDistants() {
    if (!sycomoreToken || !sycomorePass) return;
    var adpt = createSyncAdapter({ backend: "sycomore", apiBase: sycomoreUrl, token: sycomoreToken, passphrase: sycomorePass, deviceName: deviceName });
    setProfilsDistantsBusy(true);
    setSycomoreMsg(null);
    adpt.listProfiles().then(function(liste) {
      var locaux = {};
      profiles.forEach(function(p) { locaux[p.id] = true; });
      return Promise.all(liste.filter(function(p) { return !locaux[p.profil_check_id]; }).map(function(p) {
        var base = { id: p.profil_check_id, appareil: p.device_name, date: p.created_at };
        return adpt.pull(p.profil_check_id)
          .then(function(r) { return Object.assign(base, resumeProfilDistant(r && r.snapshot)); })
          .catch(function() { return Object.assign(base, { illisible: true }); });
      }));
    }).then(function(res) {
      setProfilsDistants(res);
    }).catch(function(e) {
      setSycomoreMsg({ type: "error", texte: e.authRequired ? "Session expirée — reconnectez-vous."
        : (e.status === 404 || e.status === 405) ? "Le serveur Sycomore ne connaît pas encore cette fonction : il doit être mis à jour."
        : (e.message || String(e)) });
    }).finally(function() {
      setProfilsDistantsBusy(false);
    });
  }

  // Ajoute à cet appareil un profil du serveur, sous SON identifiant, puis
  // bascule dessus : la synchro (jamais poussé ici + version distante) y voit
  // un remote-ahead et récupère les données d'elle-même. Calqué sur
  // switchProfile, qui ne peut pas servir tel quel : il enregistrerait la
  // liste des profils de ce rendu-ci, sans celui qu'on vient d'ajouter.
  function rejoindreProfilDistant(p) {
    if (profiles.some(function(x) { return x.id === p.id; })) return;
    var nom = p.nom || ("Profil Sycomore " + p.id.slice(0, 4));
    var newProfiles = profiles.concat([{ id: p.id, name: nom, createdAt: Date.now() }]);
    saveDB(buildPersistedState(), activeProfileId);
    setProfiles(newProfiles);
    setActiveProfileId(p.id);
    saveMeta({ profiles: newProfiles, activeId: p.id });
    resetAppState();
    setDeviceName(getLocalSyncState(p.id).deviceName);
    setProfilsDistants(function(prev) { return (prev || []).filter(function(x) { return x.id !== p.id; }); });
    setSycomoreMsg({ type: "ok", texte: "✓ « " + nom + " » ajouté à cet appareil — récupération des données…" });
  }

  function sycomoreDefinirMapping(studentId, etudiantId) {
    var fusion = rattacherEleve(sycomoreMap, studentId, etudiantId);
    setSycomoreMap(fusion);
    saveDB(buildPersistedState({ sycomoreMap: fusion }), activeProfileId);
  }

  function sycomorePousserSynthese() {
    if (!exam || !sycomoreToken || !sycomoreClasseId) return;

    // Garde dure : si un seul élève corrigé n'est pas rapproché, on n'envoie
    // rien du tout. Un envoi partiel silencieux serait pire qu'un refus.
    var nonMappes = corriges.filter(function(s) { return !sycomoreMap[s.id]; });
    if (nonMappes.length) {
      setSycomoreMsg({
        type: "error",
        texte: "Envoi bloqué — " + nonMappes.length + " élève(s) non rattaché(s) : "
          + nonMappes.slice(0, 5).map(function(s) {
            return ((s.prenom || "") + " " + (s.nom || "")).trim() || ("élève sans nom, ligne " + (students.indexOf(s) + 1));
          }).join(", ")
          + (nonMappes.length > 5 ? "…" : "")
          + ". Rattachez-les dans « 🔗 Rapprochement des élèves » ci-dessus.",
      });
      return;
    }

    // La date se saisit en texte libre (« jj/mm/aaaa ») ; l'API exige l'ISO et
    // refuse tout le reste en 422. Illisible → on bloque plutôt que d'envoyer
    // une date fausse ; vide → date du jour, comme avant.
    var dateIso = dateIsoDepuisSaisie(examDateDS);
    if (dateIso === null) {
      setSycomoreMsg({
        type: "error",
        texte: "Envoi bloqué — date du DS illisible (« " + examDateDS + " ») : saisissez-la au format jj/mm/aaaa.",
      });
      return;
    }

    var ranked = corriges.slice().sort(function(a, b) { return getNote20(b.id) - getNote20(a.id); });
    var rangMap = {};
    ranked.forEach(function(s, i) { rangMap[s.id] = i + 1; });

    var notes = corriges.map(function(s) {
      var comps = notesParCompetence(grades, s.id, exam, activeExamSettings.seuilsComp);
      return {
        etudiant_id: sycomoreMap[s.id],
        note_brute: Math.round(getBrut20(s.id) * 100) / 100,
        note_norm: Math.round(getNote20(s.id) * 100) / 100,
        rang: rangMap[s.id] || null,
        comp_a: comps["A"] || null,
        comp_n: comps["N"] || null,
        comp_r: comps["R"] || null,
        comp_v: comps["V"] || null,
      };
    });

    setSycomoreBusy(true);
    setSycomoreMsg(null);
    fetch(sycomoreApi("/classes/" + sycomoreClasseId + "/devoirs-ecrits/" + encodeURIComponent(exam.id)), {
      method: "PUT",
      headers: { "Authorization": "Bearer " + sycomoreToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        nom: examNomDS || exam.name || "DS",
        date_ds: dateIso || new Date().toISOString().slice(0, 10),
        bareme: examTotal(exam) || null,
        notes: notes,
      }),
    }).then(function(r) {
      if (r.status === 401) throw new Error("Session expirée — reconnectez-vous.");
      if (r.status === 422) {
        // Le détail du serveur distingue un format refusé d'un élève non
        // inscrit : on le lit au lieu de tout résumer en « non inscrit(s) ».
        var noms = {};
        corriges.forEach(function(s) { noms[sycomoreMap[s.id]] = ((s.prenom || "") + " " + (s.nom || "")).trim(); });
        return r.json().catch(function() { return {}; }).then(function(body) {
          throw new Error(messageRefusSycomore(body && body.detail, noms));
        });
      }
      if (!r.ok) throw new Error("Erreur " + r.status);
      return r.json();
    }).then(function() {
      setSycomoreMsg({ type: "ok", texte: "✓ " + notes.length + " résultat(s) envoyés vers Sycomore." });
    }).catch(function(e) {
      setSycomoreMsg({ type: "error", texte: e.message || String(e) });
    }).finally(function() {
      setSycomoreBusy(false);
    });
  }

  // ─── Raccourcis clavier (desktop, onglet Correction uniquement) ───
  useEffect(function() {
    if (isMobile) return;
    function handleKey(e) {
      if (mode !== "correct") return;
      var tag = document.activeElement ? document.activeElement.tagName : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      // Ouvrir/fermer Carte Stellaire — touche S
      if (e.key === "s" || e.key === "S") {
        if (students.length > 0) {
          e.preventDefault();
          setStarMapOpen(function(prev) { return !prev; });
        }
        return;
      }
      // Fermer la carte stellaire sur Échap
      if (e.key === "Escape" && starMapOpen) {
        setStarMapOpen(false);
        return;
      }
      // Navigation — désactivée quand la carte stellaire est ouverte
      if (starMapOpen) return;
      var numEx = exam ? exam.exercises.length : 0;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (ei > 0) { setEi(ei - 1); }
        else if (si > 0) { setSi(si - 1); setEi(numEx - 1); }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (ei < numEx - 1) { setEi(ei + 1); }
        else if (si < students.length - 1) { setSi(si + 1); setEi(0); }
      } else if (e.key >= "1" && e.key <= "9") {
        var idx = parseInt(e.key, 10) - 1;
        if (idx < numEx) setEi(idx);
      }
    }
    window.addEventListener("keydown", handleKey);
    return function() { window.removeEventListener("keydown", handleKey); };
  }, [mode, isMobile, ei, si, exam, students.length, starMapOpen]);

  var exam = exams.find(function(e) { return e.id === activeExamId; }) || exams[0] || null;
  var ft = exam ? Object.assign({}, DEFAULT_FEATURES, exam.features || {}) : DEFAULT_FEATURES;
  var et = exam ? examTotal(exam) : 0;
  // Nom et date lus depuis l'exam actif (avec repli sur états globaux pour rétrocompatibilité)
  var examNomDS = exam ? (exam.nomDS !== undefined ? exam.nomDS : nomDS) : nomDS;
  var examDateDS = exam ? (exam.dateDS !== undefined ? exam.dateDS : dateDS) : dateDS;
  function setExamNomDS(val) { if (exam) updateExam(Object.assign({}, exam, { nomDS: val })); else setNomDS(val); }
  function setExamDateDS(val) { if (exam) updateExam(Object.assign({}, exam, { dateDS: val })); else setDateDS(val); }
  var examAbsentsFlat = useMemo(function() { return activeExamId ? examAbsents(absents, activeExamId) : {}; }, [absents, activeExamId]);
  var presents = useMemo(function() { return students.filter(function(s) { return !examAbsentsFlat[s.id]; }); }, [students, examAbsentsFlat]);

  // ─── Gestion des profils ─────────────────────────────────────────

  function resetAppState() {
    setExams([]); setStudents([]); setGrades({}); setRemarks({});
    setAbsents({}); setGroupes({}); setActiveExamId(null);
    setNomDS(""); setDateDS(""); setCommentaires({});
    setMalusManuel({}); setSynthese([]);
  }

  function switchProfile(profileId) {
    // Sauvegarde immédiate du profil courant avant de switcher
    saveDB(buildPersistedState(), activeProfileId);
    setActiveProfileId(profileId);
    saveMeta({ profiles: profiles, activeId: profileId });
    resetAppState();
    loadDB(profileId).then(function(saved) {
      if (saved) restoreState(saved);
    });
    setShowProfileMenu(false);
    setDeviceName(getLocalSyncState(profileId).deviceName);
  }

  function createProfile(name) {
    var newId = Math.random().toString(36).slice(2, 10);
    var newProfile = { id: newId, name: name.trim() || "Nouveau profil", createdAt: Date.now() };
    var newProfiles = profiles.concat([newProfile]);
    setProfiles(newProfiles);
    setNewProfileName("");
    saveMeta({ profiles: newProfiles, activeId: activeProfileId });
    // Crée immédiatement une base vide pour ce profil
    openNamedDB(profileDBName(newId)).catch(function() {});
  }

  async function createProfileWithImport() {
    var name = newProfileName.trim();
    if (!name) return;
    var newId = Math.random().toString(36).slice(2, 10);
    var newProfile = { id: newId, name: name, createdAt: Date.now() };
    var newProfiles = profiles.concat([newProfile]);
    setProfiles(newProfiles);
    await saveMeta({ profiles: newProfiles, activeId: activeProfileId });

    var hasImport = Object.values(newProfileImport).some(Boolean);
    if (hasImport && newProfileSourceId) {
      var sourceState = await loadDB(newProfileSourceId);
      if (sourceState) {
        var importedState = {};
        if (newProfileImport.students) importedState.students = sourceState.students || [];
        if (newProfileImport.export) {
          importedState.htmlConfig = sourceState.htmlConfig;
          importedState.csvConfig = sourceState.csvConfig;
          importedState.htmlPresets = sourceState.htmlPresets || [];
        }
        if (newProfileImport.remarques) {
          importedState.remarquesCustom = sourceState.remarquesCustom || [];
          importedState.remarquesActives = sourceState.remarquesActives || [];
          importedState.remarquesOrdre = sourceState.remarquesOrdre || [];
        }
        if (newProfileImport.etablissement) importedState.etablissement = sourceState.etablissement;
        if (newProfileImport.calcul) {
          importedState.defaultNormMethod = sourceState.defaultNormMethod;
          importedState.defaultNormParams = sourceState.defaultNormParams;
          importedState.defaultNormMu = sourceState.defaultNormMu;
          importedState.defaultNormSigma = sourceState.defaultNormSigma;
          importedState.defaultMalusPaliers = sourceState.defaultMalusPaliers;
          importedState.defaultMalusMode = sourceState.defaultMalusMode;
          importedState.defaultBonusCompletConfig = sourceState.defaultBonusCompletConfig;
        }
        if (newProfileImport.evaluation) {
          importedState.defaultSeuilDifficile = sourceState.defaultSeuilDifficile;
          importedState.defaultSeuilPiege = sourceState.defaultSeuilPiege;
          importedState.defaultSeuilReussite = sourceState.defaultSeuilReussite;
          importedState.defaultSeuilsComp = sourceState.defaultSeuilsComp;
        }
        if (Object.keys(importedState).length > 0) await saveDB(importedState, newId);
      }
    } else {
      openNamedDB(profileDBName(newId)).catch(function() {});
    }

    setNewProfileName("");
    setNewProfileSourceId(activeProfileId);
    setNewProfileImport({ students: false, export: false, remarques: false, etablissement: false, calcul: false, evaluation: false });
    setShowCreateProfile(false);
    setShowProfileMenu(false);
  }

  function renameProfile(profileId, newName) {
    var updated = profiles.map(function(p) {
      return p.id === profileId ? Object.assign({}, p, { name: newName.trim() || p.name }) : p;
    });
    setProfiles(updated);
    saveMeta({ profiles: updated, activeId: activeProfileId });
    setEditingProfileId(null);
  }

  function deleteProfile(profileId) {
    if (profiles.length <= 1) return; // jamais supprimer le dernier
    var remaining = profiles.filter(function(p) { return p.id !== profileId; });
    setProfiles(remaining);
    var newActive = profileId === activeProfileId ? remaining[0].id : activeProfileId;
    saveMeta({ profiles: remaining, activeId: newActive });
    if (profileId === activeProfileId) switchProfile(newActive);
    // Suppression physique de la base IndexedDB (best effort)
    try { indexedDB.deleteDatabase(profileDBName(profileId)); } catch(e) {}
  }

  // ─── Élèves corrigés (au moins un item coché ou une case "traitée") ───
  var corriges = useMemo(function() {
    if (!exam) return [];
    return presents.filter(function(st) {
      for (var exz of exam.exercises) {
        for (var qz of exz.questions) {
          if (grades["treated_" + st.id + "_" + qz.id]) return true;
          for (var itz of qz.items) { if (grades[gradeKey(st.id, itz.id)]) return true; }
        }
      }
      return false;
    });
  }, [presents, grades, exam]);

  // ─── Normalised notes ───
  var normData = useMemo(function() {
    if (!exam || !corriges.length) return { map: {} };
    // Pipeline partagé avec l'article de classe (DS précédents) : calculs.js › notesDS
    return { map: notesDS(exam, corriges, grades, activeExamSettings, groupes, remarks, malusManuel, allRemarquesBase) };
  }, [exam, corriges, grades, et, activeExamSettings, groupes, malusManuel, remarks]);

  function getNote20(sid) { var e = normData.map[sid]; return e ? e.norm : 0; }
  function getBrut20(sid) { var e = normData.map[sid]; return e ? e.brut : 0; }
  var isNorm = activeExamSettings.normMethod !== "none";

  // ─── Normalisation figée (exam.settings.normGel) ─────────────────
  function enregistrerGel(gel) {
    var nouveaux = exams.map(function(ex) {
      if (ex.id !== exam.id) return ex;
      var s = Object.assign({}, DEFAULT_EXAM_SETTINGS, ex.settings || {});
      if (gel) s.normGel = gel; else delete s.normGel;
      return Object.assign({}, ex, { settings: s });
    });
    setExams(nouveaux);
    // Sauvegarde immédiate : le gel doit survivre à un reload
    saveDB(buildPersistedState({ exams: nouveaux }), activeProfileId);
  }

  var gelProps = {
    normMethod: activeExamSettings.normMethod,
    gel: activeExamSettings.normGel || null,
    nbCorriges: corriges.length,
    nbPresents: presents.length,
    onFiger: function() {
      if (!exam || !corriges.length || !isNorm) return;
      enregistrerGel(creerGelNorm(exam, corriges, grades, activeExamSettings, groupes, remarks, malusManuel, allRemarquesBase, new Date().toLocaleDateString("fr-FR")));
    },
    onDefiger: function() {
      if (!window.confirm("Défiger la normalisation de ce DS ?\nLes notes de toute la classe seront recalculées sur les copies actuelles et pourront différer des notes rendues.")) return;
      enregistrerGel(null);
    },
    th: th, FONT_B: FONT_B,
  };
  function fmt1(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  var inp = { background: th.card, border: "1px solid " + th.border, color: th.text, borderRadius: 4, padding: "4px 8px", fontSize: 13, fontFamily: FONT_B, outline: "none" };

  // Responsive
  var _winW = useState(typeof window !== "undefined" ? window.innerWidth : 1024);
  var setWinW = _winW[1]; var winW = _winW[0];
  useEffect(function() { var h = function() { setWinW(window.innerWidth); }; window.addEventListener("resize", h); return function() { window.removeEventListener("resize", h); }; }, []);
  
  var isMobile = winW < 700;  var isTablet = winW < 1024 && !isMobile;  var isTouch = winW < 1024;
  // Barre « ordinateur » trop étroite pour 7 onglets libellés + nom du DS (iPad
  // en paysage : 1180 px) : onglets en icônes, libellé du seul onglet actif.
  var navCompacte = winW < 1400;
  var sc = isMobile ? Math.min(uiScale, 1.1) : uiScale;

  // JSON save/load
  function saveJSON() {
    var today = new Date(); var dd = String(today.getFullYear()) + "-" + String(today.getMonth()+1).padStart(2,"0") + "-" + String(today.getDate()).padStart(2,"0");
    var slug = (examNomDS || "data").replace(/\s+/g, "_");
    downloadFile(JSON.stringify({ exams: exams, students: students, grades: grades, remarks: remarks, absents: absents, groupes: groupes, nomDS: examNomDS, dateDS: examDateDS, defaultSeuilsComp: defaultSeuilsComp, defaultSeuilDifficile: defaultSeuilDifficile, defaultNormMethod: defaultNormMethod, defaultNormParams: defaultNormParams, uiScale: uiScale, gabaritTex: gabaritTex, defaultMalusPaliers: defaultMalusPaliers, defaultMalusMode: defaultMalusMode, malusManuel: malusManuel, commentaires: commentaires }, null, 2), "check_" + slug + "_" + dd + ".json", "application/json");
  }

  // ─── Sauvegarde complète multi-profils (filet universel P2-a) ──
  async function saveFullBackup() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      // IndexedDB reçoit l'état déshydraté, le fichier téléchargé l'état
      // nominatif (filet de dernier recours, cf. buildPersistedState).
      if (activeProfileId) await saveDB(buildPersistedState(), activeProfileId);
      var envelope = await collectAllProfiles(APP_VERSION, { id: activeProfileId, state: buildAppState() });
      downloadFile(JSON.stringify(rehydraterEnveloppe(envelope), null, 2), backupFilename(), "application/json");
    } catch (e) {
      window.alert("La sauvegarde a échoué : " + (e && e.message ? e.message : e));
    } finally {
      setBackupBusy(false);
    }
  }

  // ─── P2-b : lier un fichier ──────────────────────────────────────
  async function linkFile() {
    if (linkedFileBusy) return;
    setLinkedFileBusy(true);
    try {
      var handle = await pickSaveFile();
      if (!handle) return;                    // annulé par l'utilisateur
      var perm = await requestPermission(handle);
      await saveHandle(handle);
      setLinkedFileHandle(handle);
      setLinkedFileName(displayName(handle));
      setLinkedFilePerm(perm);
    } catch (e) {
      window.alert("Impossible de lier le fichier : " + (e && e.message ? e.message : e));
    } finally {
      setLinkedFileBusy(false);
    }
  }

  // ─── P2-b : délier le fichier ────────────────────────────────────
  async function unlinkFile() {
    await clearHandle();
    setLinkedFileHandle(null);
    setLinkedFileName("");
    setLinkedFilePerm(null);
  }

  // ─── P2-b : réautoriser (user gesture requis) ────────────────────
  async function reauthorizeLinkedFile() {
    if (!linkedFileHandle) return;
    var perm = await requestPermission(linkedFileHandle);
    setLinkedFilePerm(perm);
  }

  function exportCSV() {
    if (!exam) return;
    var sep = csvConfig.sep;
    var dec = csvConfig.dec;
    var cols = csvConfig.cols;
    var etW = examTotalWeighted(exam);

    // Rangement par note décroissante
    var ranked = corriges.slice().sort(function(a, b) { return getNote20(b.id) - getNote20(a.id); });
    var rangMap = {};
    ranked.forEach(function(s, i) { rangMap[s.id] = i + 1; });

    // Élèves à inclure
    var liste = cols.absent ? students : corriges;

    // En-tête
    var header = [];
    if (cols.rang)        header.push("Rang");
    if (cols.nom)         header.push("Nom");
    if (cols.prenom)      header.push("Prénom");
    if (cols.absent)      header.push("Absent");
    if (cols.note)        header.push("Note /20");
    if (cols.noteNorm)    header.push("Note normalisée");
    if (cols.groupe)      header.push("Groupe");
    if (cols.competences) COMPETENCES.forEach(function(c) { header.push("Comp. " + c.label); });
    if (cols.malus)       header.push("Malus %");

    function fmt(n) { return n.toFixed(2).replace(".", dec); }

    var rows = liste.map(function(s) {
      var isAbsent = !!examAbsentsFlat[s.id];
      var note20 = isAbsent ? null : getNote20(s.id);
      var brut20 = isAbsent ? null : getBrut20(s.id);
      var compNotes = isAbsent ? {} : notesParCompetence(grades, s.id, exam, activeExamSettings.seuilsComp);
      var malus = isAbsent ? 0 : malusTotal(remarks, s.id, exam, activeExamSettings.malusPaliers, malusManuel, allRemarquesBase);
      var grpObj = [TT_GROUPE].concat(groupesDef).find(function(g) { return (groupes[g.id] || []).indexOf(s.id) >= 0; });
      var grp = grpObj ? grpObj.label : "—";
      var row = [];
      if (cols.rang)        row.push(isAbsent ? "—" : String(rangMap[s.id] || "—"));
      if (cols.nom)         row.push(s.nom || "");
      if (cols.prenom)      row.push(s.prenom || "");
      if (cols.absent)      row.push(isAbsent ? "Oui" : "Non");
      if (cols.note)        row.push(isAbsent ? "—" : fmt(brut20));
      if (cols.noteNorm)    row.push(isAbsent ? "—" : fmt(note20));
      if (cols.groupe)      row.push(grp);
      if (cols.competences) COMPETENCES.forEach(function(c) { row.push(isAbsent ? "—" : (compNotes[c.id] || "NN")); });
      if (cols.malus)       row.push(isAbsent ? "—" : String(malus));
      return row.map(function(v) {
        var str = String(v);
        if (str.indexOf(sep) >= 0 || str.indexOf('"') >= 0) str = '"' + str.replace(/"/g, '""') + '"';
        return str;
      }).join(sep);
    });

    var csv = [header.join(sep)].concat(rows).join("\n");
    var slug = (examNomDS || "DS").replace(/\s+/g, "_");
    downloadFile(csv, slug + "_eleves.csv", "text/csv;charset=utf-8;");
  }

// ─── Synthèse multi-DS ───
function nomFichierSynthese() {
  var parts = [etablissement.classe, etablissement.matricule, etablissement.promotion]
    .map(function(p) { return (p || "").trim().replace(/\s+/g, "_"); })
    .filter(function(p) { return p.length > 0; });
  return "synthese_" + (parts.length > 0 ? parts.join("_") : "check") + ".csv";
}

function exporterVersSynthese() {
  if (!exam) return;
  var ranked = corriges.slice().sort(function(a, b) { return getNote20(b.id) - getNote20(a.id); });
  var rangMap = {};
  ranked.forEach(function(s, i) { rangMap[s.id] = i + 1; });

  var nouvelles = corriges.map(function(s) {
    var comps = notesParCompetence(grades, s.id, exam, activeExamSettings.seuilsComp);
    var grpObj = [TT_GROUPE].concat(groupesDef).find(function(g) { return (groupes[g.id] || []).indexOf(s.id) >= 0; });
    var grp = grpObj ? grpObj.label : "";
    return {
      examId: exam.id,
      dsNom: examNomDS || "",
      dsDate: examDateDS || "",
      studentId: s.id,
      nom: s.nom || "",
      prenom: s.prenom || "",
      groupe: grp,
      noteBrute: Math.round(getBrut20(s.id) * 100) / 100,
      noteNorm: Math.round(getNote20(s.id) * 100) / 100,
      rang: rangMap[s.id] || 0,
      compA: comps["A"] || "NN",
      compN: comps["N"] || "NN",
      compR: comps["R"] || "NN",
      compV: comps["V"] || "NN",
    };
  });

  // Dedup : on retire les lignes du même exam, on ajoute les nouvelles
  var filtree = synthese.filter(function(row) { return row.examId !== exam.id; });
  var nouvellesSynthese = filtree.concat(nouvelles);
  setSynthese(nouvellesSynthese);
  saveDB(buildPersistedState({ synthese: nouvellesSynthese }), activeProfileId);
}

function telechargerSynthese() {
  if (!synthese.length) return;
  var sep = ";";
  var header = ["DS", "Date", "Nom", "Prénom", "Groupe",
                "Note Brute", "Note Normalisée", "Rang",
                "A", "N", "R", "V"].join(sep);
  var rows = trierParDate(synthese, function(r) { return r.dsDate; }).map(function(row) {
    return [
      row.dsNom, row.dsDate, row.nom, row.prenom, row.groupe,
      row.noteBrute.toFixed(2), row.noteNorm.toFixed(2), String(row.rang),
      row.compA, row.compN, row.compR, row.compV,
    ].map(function(v) {
      var str = String(v);
      if (str.indexOf(sep) >= 0 || str.indexOf('"') >= 0)
        str = '"' + str.replace(/"/g, '""') + '"';
      return str;
    }).join(sep);
  });
  downloadFile([header].concat(rows).join("\n"), nomFichierSynthese(), "text/csv;charset=utf-8;");
}

function retirerDsSynthese(examId) {
  var filtree = synthese.filter(function(row) { return row.examId !== examId; });
  setSynthese(filtree);
}

  function loadJSONFile(e) {
    var f = e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function(ev) {
      try {
        var d = JSON.parse(ev.target.result);
        var v = validateState(d);
        if (!v.valid) {
          window.alert("Import impossible :\n" + v.errors.join("\n"));
          return;
        }
        if (v.warnings.length > 0) {
          console.warn("Import — avertissements :", v.warnings);
        }
        var estVide = v.data.exams.length === 0 && v.data.students.length === 0;
        var estVideActuel = exams.length === 0 && students.length === 0;
        if (estVide && !estVideActuel) {
          setConfirmImportVide(function() { return function() { restoreState(v.data); }; });
          return;
        }
        restoreState(v.data);
      } catch(err) {
        window.alert("Le fichier n'est pas un JSON valide.");
        console.error("Import JSON error:", err);
      }
    };
    r.readAsText(f); e.target.value = "";
  }

  // ─── Ouverture d'un fichier de backup complet (ouvre la modale) ──
  function loadBackupFile(e) {
    var f = e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function(ev) {
      try {
        var raw = JSON.parse(ev.target.result);
        var parsed = parseBackup(raw);
        var actuelVide = exams.length === 0 && students.length === 0;
        var validation = validateBackup(parsed, actuelVide);
        if (!validation.valid) {
          window.alert("Import impossible :\n" + validation.errors.join("\n"));
          return;
        }
        if (parsed.kind === "mono") {
          if (validation.warnings.length > 0 && !actuelVide) {
            setConfirmImportVide(function() { return function() { restoreState(parsed.state); }; });
          } else {
            restoreState(parsed.state);
          }
          return;
        }
        setRestoreMode("replace");
        setBackupRestoreModal({ parsed: parsed, validation: validation });
      } catch (err) {
        window.alert("Le fichier n'est pas un JSON valide.");
        console.error("Import backup error:", err);
      }
    };
    r.readAsText(f); e.target.value = "";
  }

  // ─── Confirmation de restauration multi-profils ─────────────────
  async function confirmRestore() {
    if (!backupRestoreModal) return;
    var parsed = backupRestoreModal.parsed;
    setBackupRestoreModal(null);
    try {
      var newMeta = (restoreMode === "merge")
        ? await restoreMerge(parsed)
        : await restoreReplace(parsed);
      setProfiles(newMeta.profiles);
      setActiveProfileId(newMeta.activeId);
      if (newMeta.activeId) {
        var saved = await loadDB(newMeta.activeId);
        if (saved) restoreState(saved);
      }
      window.alert("Restauration terminée : " + newMeta.profiles.length + " profil(s).");
    } catch (e) {
      window.alert("La restauration a échoué : " + (e && e.message ? e.message : e));
    }
  }

  // ─── Exam CRUD ───
  function createExam() {
    var id = uid();
    var newExam = { id: id, name: "Nouveau DS", nomDS: "", dateDS: "", features: { preset: "standard", competences: true, coefficients: false, questionBonus: true, bonusComplet: false, malusAuto: true, questionPiege: false }, settings: Object.assign({}, DEFAULT_EXAM_SETTINGS, { normMethod: defaultNormMethod, normParams: defaultNormParams, seuilDifficile: defaultSeuilDifficile, seuilPiege: defaultSeuilPiege, seuilReussite: defaultSeuilReussite, malusPaliers: defaultMalusPaliers, malusMode: defaultMalusMode, seuilsComp: defaultSeuilsComp, bonusCompletConfig: defaultBonusCompletConfig }), exercises: [{ id: uid(), title: "Exercice 1", questions: [{ id: uid(), label: "1", competences: ["R"], items: [{ id: uid(), label: "Item 1", points: 1 }] }] }] };
    setExams(exams.concat([newExam]));
    setActiveExamId(id);
  }
  function updateExam(updated) { setExams(exams.map(function(e) { return e.id === updated.id ? updated : e; })); }
  function deleteExam(id) { setExams(exams.filter(function(e) { return e.id !== id; })); if (activeExamId === id) setActiveExamId(null); }

  // ─── Exam editor helpers ───
  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function updPath(exam2, path, val) {
    var n = deepClone(exam2); var t = n;
    for (var i = 0; i < path.length - 1; i++) t = t[path[i]];
    t[path[path.length - 1]] = val;
    return n;
  }
  function addExercise() {
    if (!exam) return;
    updateExam({ ...exam, exercises: exam.exercises.concat([{ id: uid(), title: "Exercice " + (exam.exercises.length + 1), questions: [] }]) });
  }
  function addQuestion(exIdx) {
    var n = deepClone(exam);
    n.exercises[exIdx].questions.push({ id: uid(), label: "" + (n.exercises[exIdx].questions.length + 1), competences: ["R"], items: [{ id: uid(), label: "Item 1", points: 1 }] });
    updateExam(n);
  }
  function addItem(exIdx, qIdx) {
    var n = deepClone(exam);
    var its = n.exercises[exIdx].questions[qIdx].items;
    its.push({ id: uid(), label: "Item " + (its.length + 1), points: 1 });
    updateExam(n);
  }
  function delAt(exIdx, qIdx, iIdx) {
    var n = deepClone(exam);
    if (iIdx !== undefined) n.exercises[exIdx].questions[qIdx].items.splice(iIdx, 1);
    else if (qIdx !== undefined) n.exercises[exIdx].questions.splice(qIdx, 1);
    else n.exercises.splice(exIdx, 1);
    updateExam(n);
  }
  function toggleComp(exIdx, qIdx, cid) {
    var n = deepClone(exam);
    var q = n.exercises[exIdx].questions[qIdx];
    var cs = q.competences.indexOf(cid) >= 0 ? q.competences.filter(function(c) { return c !== cid; }) : q.competences.concat([cid]);
    if (cs.length > 0) q.competences = cs;
    updateExam(n);
  }

  

  // Confirmation suppression
  function askConfirm(label, onConfirm) {
    setConfirmDelete({ label: label, onConfirm: onConfirm });
  }

  // Réordonnancement exercices et questions
  function moveExercise(exIdx, dir) {
    var j = exIdx + dir;
    if (!exam || j < 0 || j >= exam.exercises.length) return;
    var n = deepClone(exam);
    var tmp = n.exercises[exIdx]; n.exercises[exIdx] = n.exercises[j]; n.exercises[j] = tmp;
    updateExam(n);
  }
  function moveQuestion(exIdx, qIdx, dir) {
    var j = qIdx + dir;
    if (!exam || j < 0 || j >= exam.exercises[exIdx].questions.length) return;
    var n = deepClone(exam);
    var tmp = n.exercises[exIdx].questions[qIdx]; n.exercises[exIdx].questions[qIdx] = n.exercises[exIdx].questions[j]; n.exercises[exIdx].questions[j] = tmp;
    updateExam(n);
  }

  // CSV import
  function handleCSV(e) {
    var f = e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function(ev) {
      var parsed = importCSV(ev.target.result);
      if (!parsed.length) return;
      // Fusion, jamais remplacement (backlog 1.3) : les élèves existants gardent
      // leur id (notes, groupes, rattachement Sycomore) ; ceux absents du CSV
      // sont conservés et signalés. Le CSV n'a pas d'identifiant : par nom.
      var f = fusionnerListeCSV(students, parsed);
      function noms(l) { return l.map(function(x) { return (x.nom + " " + x.prenom).trim(); }).join(", "); }
      var resume = "Import CSV — fusion avec la liste actuelle (rien n'est supprimé) :\n"
        + "\n➕ " + f.ajouts.length + " élève(s) ajouté(s)" + (f.ajouts.length ? " : " + noms(f.ajouts) : "")
        + "\n✓ " + f.dejaPresents + " élève(s) déjà présent(s), inchangé(s)"
        + (f.absents.length ? "\n⚠ " + f.absents.length + " élève(s) absent(s) du CSV, conservé(s) : " + noms(f.absents) : "")
        + (f.doublonsCSV ? "\n⚠ " + f.doublonsCSV + " ligne(s) en double dans le CSV, ignorée(s)" : "");
      if (!f.ajouts.length) { window.alert(resume + "\n\nAucun élève à ajouter."); return; }
      if (!window.confirm(resume + "\n\nAjouter ces élèves ?")) return;
      var listeFinale = students.concat(f.ajouts);
      setStudents(listeFinale);
      // Sauvegarde immédiate (cf. anti-pattern saveDB).
      saveDB(buildPersistedState({ students: listeFinale }), activeProfileId);
    };
    r.readAsText(f); e.target.value = "";
  }

  // Swipe
  var handleTouchStart = useCallback(function(e) { touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, []);
  var handleTouchEnd = useCallback(function(e) {
    var dx = e.changedTouches[0].clientX - touchRef.current.x;
    var dy = e.changedTouches[0].clientY - touchRef.current.y;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx > 0 && si > 0) { setSi(si - 1); setEi(0); }
      if (dx < 0 && si < students.length - 1) { setSi(si + 1); setEi(0); }
    }
  }, [si, students.length]);


  // ─── Current student data (for correction mode) ───
  var safeIdx = si < students.length ? si : 0;
  var s = students[safeIdx] || { id: "none", nom: "", prenom: "" };
  // Réinitialiser si si dépasse le tableau (ajout/suppression d'élèves)
  useEffect(function() { if (students.length > 0 && si >= students.length) setSi(0); }, [students.length, si]);
  useEffect(function() {
    if (progressionStudentId && !students.find(function(s) { return s.id === progressionStudentId; })) {
      setProgressionStudentId(null);
    }
  }, [students, progressionStudentId]);
  var exCur = exam && exam.exercises[ei] ? exam.exercises[ei] : null;
  var stuTot = exam ? studentTotal(grades, s.id, exam) : 0;
  var cpVals = exam ? competencePct(grades, s.id, exam) : {};
  var cnVals = exam ? notesParCompetence(grades, s.id, exam, activeExamSettings.seuilsComp) : {};
  var eAbsVals = exam ? exercisePctAbsolute(grades, s.id, exam) : [];
  var eRelVals = exam ? exercisePctRelative(grades, s.id, exam, students, examAbsentsFlat) : [];
  var curNote = getNote20(s.id);
  var curBrut = getBrut20(s.id);

  // Ranking
  var allNotesRanked = corriges.map(function(st) { return { id: st.id, note: getNote20(st.id) }; }).sort(function(a, b) { return b.note - a.note; });
  var rangMap = {}; var curRang = 1;
  allNotesRanked.forEach(function(item, i) { if (i > 0 && item.note < allNotesRanked[i - 1].note) curRang = i + 1; rangMap[item.id] = curRang; });
  var rang = rangMap[s.id] || "-";
  var gradedCount = corriges.length;

  // Malus for current student
  var remCount = exam && !examAbsentsFlat[s.id] ? countMalusRemarks(remarks, s.id, exam, allRemarquesBase) : 0;
  var autoMalusVal = exam && !examAbsentsFlat[s.id] ? malusAuto(remarks, s.id, exam, activeExamSettings.malusPaliers, allRemarquesBase) : 0;
  var manMalus = malusManuel[s.id] || 0;
  var totalMalusVal = exam && !examAbsentsFlat[s.id] ? malusTotal(remarks, s.id, exam, activeExamSettings.malusPaliers, malusManuel, allRemarquesBase) : 0;
  var hasMalus = totalMalusVal > 0;
  var showMalusBar = !examAbsentsFlat[s.id] && (remCount > 0 || manMalus > 0);

  // Toutes les remarques disponibles (fixes + custom), triées selon remarquesOrdre, filtrées par actives
  var allRemarquesSorted = remarquesOrdre.length
    ? allRemarquesBase.slice().sort(function(a, b) {
        var ia = remarquesOrdre.indexOf(a.id); var ib = remarquesOrdre.indexOf(b.id);
        if (ia < 0) ia = 999; if (ib < 0) ib = 999;
        return ia - ib;
      })
    : allRemarquesBase;
  var allRemarques = allRemarquesSorted.filter(function(r) { return remarquesActives.indexOf(r.id) >= 0; });

  // Search
  var searchResults = searchTerm.trim().length > 0
    ? students.map(function(st, idx) { return { st: st, idx: idx }; }).filter(function(o) { var term = searchTerm.toLowerCase(); return o.st.nom.toLowerCase().indexOf(term) >= 0 || o.st.prenom.toLowerCase().indexOf(term) >= 0; }).slice(0, 8)
    : [];

  // Stats
  var statGroups = [{ id: "all", label: "Toute la classe" }].concat(groupesDef.filter(function(g) { return g.isStatGroup && (groupes[g.id] || []).length > 0; }).map(function(g) { return { id: g.id, label: g.label }; }));
  var filteredCorriges = statGroup === "all" ? corriges : corriges.filter(function(ss) { return (groupes[statGroup] || []).indexOf(ss.id) >= 0; });
  var statNotes = filteredCorriges.map(function(ss) { return getNote20(ss.id); });
  var statMoy = statNotes.length ? statNotes.reduce(function(a, b) { return a + b; }, 0) / statNotes.length : 0;
  var statSorted = statNotes.slice().sort(function(a, b) { return a - b; });
  var statMed = statSorted.length % 2 === 0 && statSorted.length ? (statSorted[statSorted.length / 2 - 1] + statSorted[statSorted.length / 2]) / 2 : (statSorted[Math.floor(statSorted.length / 2)] || 0);
  var statMin = statSorted[0] || 0;
  var statMax = statSorted[statSorted.length - 1] || 0;
  var statSigma = statNotes.length ? Math.sqrt(statNotes.reduce(function(ss2, nn) { return ss2 + (nn - statMoy) * (nn - statMoy); }, 0) / statNotes.length) : 0;

  // Total points for exam editor display
  var totalPts = exam ? examTotal(exam) : 0;

  // Nav
  // ─── Génération HTML mémoïsée (évite le rechargement de l'iframe à chaque re-render) ───
  var htmlStudentForPreview = corriges.find(function(s) { return s.id === htmlStudentId; }) || corriges[0] || null;
  var htmlRankMapForPreview = useMemo(function() {
    var map = {};
    if (!corriges.length) return map;
    var ranked = corriges.slice().sort(function(a, b) { return getNote20(b.id) - getNote20(a.id); });
    var rg = 1;
    ranked.forEach(function(r, i) {
      if (i > 0 && getNote20(r.id) < getNote20(ranked[i - 1].id)) rg = i + 1;
      map[r.id] = rg;
    });
    return map;
  }, [corriges, grades, exam, activeExamSettings, malusManuel, groupes]);

  var htmlClasseSrc = useMemo(function() {
    if (!exam || !students.length) return "";
    if (!presents.length) return "";
    return genererRapportClasse({
      exam: exam,
      students: students,
      grades: grades,
      absents: examAbsentsFlat,
      seuils: activeExamSettings.seuilsComp,
      seuilDifficile: activeExamSettings.seuilDifficile,
      seuilReussite: activeExamSettings.seuilReussite,
      seuilPiege: activeExamSettings.seuilPiege,
      getNote20: getNote20,
      htmlConfig: htmlConfig,
      rapportClasseConfig: rapportClasseConfig,
      commentaire: (commentaireDS && commentaireDS[activeExamId]) || "",
      bonusCompletConfig: activeExamSettings.bonusCompletConfig,
      features: ft,
    });
  }, [exam, students, grades, absents, activeExamSettings,
      getNote20, htmlConfig, rapportClasseConfig, commentaireDS, activeExamId, ft, corriges]);

  var htmlSrc = useMemo(function() {
    if (!exam || !htmlStudentForPreview) return "";
    return genererHtmlEleve({
      student: htmlStudentForPreview, exam: exam, grades: grades, remarks: remarks, absents: examAbsentsFlat,
      allStudents: students, nomDS: examNomDS, dateDS: examDateDS, seuils: activeExamSettings.seuilsComp,
      seuilDifficile: activeExamSettings.seuilDifficile, seuilReussite: activeExamSettings.seuilReussite, seuilPiege: activeExamSettings.seuilPiege,
      getNote20: getNote20, getBrut20: getBrut20,
      rankMap: htmlRankMapForPreview,
      malusPaliers: activeExamSettings.malusPaliers, malusManuel: malusManuel,
      commentaires: commentaires, allRemarques: allRemarques,
      htmlConfig: htmlConfig,
      soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
      bonusCompletConfig: activeExamSettings.bonusCompletConfig,
      clampQuestion: activeExamSettings.clampQuestion,
      features: ft,
    });
  }, [htmlStudentForPreview, htmlRankMapForPreview, exam, grades, remarks, absents, students,
      examNomDS, examDateDS, activeExamSettings, malusManuel,
      commentaires, allRemarques, htmlConfig, soundLinksEnabled, soundBaseUrl, soundAudioExt, ft]);

  var navItems = [{ id: "prep", l: "Préparation", ic: "\u2699\uFE0F" }, { id: "correct", l: "Correction", ic: "\u270F\uFE0F" }, { id: "resultats", l: "Résultats", ic: "\uD83D\uDC64" }, { id: "overview", l: "Vue d\u2019ensemble", ic: "\uD83D\uDCCB" }, { id: "stats", l: "Stats", ic: "\uD83D\uDCCA" }, { id: "export", l: "Export", ic: "\uD83D\uDCC4" }, { id: "sauvegarde", l: "Sauvegarde", ic: "\u2601\uFE0F" }];  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  // Splash screen
  if (showSplash) {
    return (
      <div style={{ fontFamily: FONT_B, background: "#faf7f2", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <img src={SPLASH_IMG} alt="C.H.E.C.K." style={{ maxWidth: "80%", maxHeight: "70vh", objectFit: "contain" }} />
      </div>
    );
  }

  return (
    <div style={{ fontFamily: FONT_B, background: th.bg, color: th.text, height: "100vh", display: "flex", flexDirection: "column", overflowX: "hidden", maxWidth: "100vw", fontSize: "14px" }}
         onTouchStart={isMobile && mode === "correct" ? handleTouchStart : undefined}
         onTouchEnd={isMobile && mode === "correct" ? handleTouchEnd : undefined}
         onClick={function() { if (showProfileMenu) setShowProfileMenu(false); if (showDsMenu) setShowDsMenu(false); }}>
      <link href={FONTS_URL} rel="stylesheet" />
      <div style={{ position: "fixed", inset: 0, opacity: dark ? 0.025 : 0.035, backgroundImage: "repeating-linear-gradient(transparent, transparent 31px, " + th.ruledLine + " 31px, " + th.ruledLine + " 32px)", backgroundPosition: "0 8px", pointerEvents: "none", zIndex: 0 }} />

      {/* MODALE CONFIRMATION SUPPRESSION */}
      {confirmDelete && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={function() { setConfirmDelete(null); }}>
        <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: "24px 28px", width: 320, boxShadow: "0 8px 32px rgba(0,0,0,0.25)", textAlign: "center" }} onClick={function(e) { e.stopPropagation(); }}>
          <div style={{ fontSize: 28, marginBottom: 10 }}>🗑️</div>
          <div style={{ fontSize: 14, fontWeight: 700, fontFamily: FONT, marginBottom: 6, color: th.text }}>Confirmer la suppression</div>
          <div style={{ fontSize: 12, color: th.textMuted, fontFamily: FONT_B, marginBottom: 20, lineHeight: 1.5 }}>
            {"Supprimer "}<strong>{confirmDelete.label}</strong>{" ?"}
            <br />{"Cette action est irréversible."}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={function() { setConfirmDelete(null); }} style={{ flex: 1, padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 600, background: th.surface, border: "1px solid " + th.border, color: th.textMuted }}>Annuler</button>
            <button onClick={function() { confirmDelete.onConfirm(); setConfirmDelete(null); }} style={{ flex: 1, padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 700, background: th.dangerBg, border: "1px solid " + th.danger + "40", color: th.danger }}>Supprimer</button>
          </div>
        </div>
      </div>}

      {confirmImportVide && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={function() { setConfirmImportVide(null); }}>
        <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: "24px 28px", width: 340, boxShadow: "0 8px 32px rgba(0,0,0,0.25)", textAlign: "center" }} onClick={function(e) { e.stopPropagation(); }}>
          <div style={{ fontSize: 28, marginBottom: 10 }}>⚠️</div>
          <div style={{ fontSize: 14, fontWeight: 700, fontFamily: FONT, marginBottom: 6, color: th.text }}>Attention — fichier vide détecté</div>
          <div style={{ fontSize: 12, color: th.textMuted, fontFamily: FONT_B, marginBottom: 20, lineHeight: 1.5 }}>
            {"Le fichier sélectionné ne contient aucun DS ni élève. Charger ce fichier remplacerait votre travail en cours par un état vide."}
            <br /><br />{"Vérifiez que vous avez sélectionné le bon fichier."}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={function() { confirmImportVide(); setConfirmImportVide(null); }} style={{ flex: 1, padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 600, background: th.surface, border: "1px solid " + th.border, color: th.textMuted }}>Charger quand même</button>
            <button autoFocus onClick={function() { setConfirmImportVide(null); }} style={{ flex: 1, padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 700, background: th.accent, border: "none", color: "#fff" }}>Annuler</button>
          </div>
        </div>
      </div>}

      {/* HEADER — escamotable au scroll, taille agrandie */}
      {/* viewport-fit=cover (index.html) : la page s'étend sous les zones
          réservées par le système (barre d'état, commandes de fenêtre et
          verre « liquid glass » d'iPadOS 26, encoche) ; la barre les
          compense pour que les onglets n'y passent pas, floutés. */}
      <header style={{ background: th.card, borderBottom: "2px solid " + th.headerBorder, paddingTop: "calc(" + (isMobile ? 8 : 10) + "px + env(safe-area-inset-top))", paddingBottom: isMobile ? 8 : 10, paddingLeft: "max(" + (isMobile ? 10 : 14) + "px, env(safe-area-inset-left))", paddingRight: "max(" + (isMobile ? 10 : 14) + "px, env(safe-area-inset-right))", display: "flex", alignItems: "center", gap: isMobile ? 6 : 8, position: "sticky", top: 0, zIndex: 100, boxShadow: th.shadow, flexShrink: 0 }}>
        <img src={appTheme === "dark" ? LOGO_DARK : appTheme === "young" ? LOGO_YOUNG : LOGO_LIGHT} alt="C.H.E.C.K." onClick={function() { setMode("accueil"); }} style={{ height: (isMobile || isTablet) ? 32 : 42, objectFit: "contain", cursor: "pointer" }} />
        {/* Sélecteur de profil — toujours visible */}
        <div style={{ position: "relative" }}>
          <button onClick={function() { setShowProfileMenu(!showProfileMenu); setEditingProfileId(null); setNewProfileName(""); }}
            style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 8px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: isMobile ? 11 : 12, fontWeight: 600, background: showProfileMenu ? th.accentBg : "transparent", border: "1px solid " + (showProfileMenu ? th.accent + "40" : th.border), color: th.textMuted }}
            title="Changer de profil">
            {"\uD83D\uDC64"}
            {!isMobile && !isTablet && <span style={{ maxWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{(profiles.find(function(p) { return p.id === activeProfileId; }) || {}).name || ""}</span>}
            <span style={{ fontSize: 9, opacity: 0.6 }}>{"▾"}</span>
          </button>
          {showProfileMenu && <div style={{ position: "absolute", left: 0, top: "100%", marginTop: 4, background: th.card, border: "1px solid " + th.border, borderRadius: th.radiusSm, boxShadow: "0 4px 16px rgba(0,0,0,0.18)", zIndex: 120, minWidth: 210, overflow: "hidden" }} onClick={function(e) { e.stopPropagation(); }}>
            {profiles.map(function(p) {
              var isActive = p.id === activeProfileId;
              var isEditing = editingProfileId === p.id;
              return (
                <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderBottom: "1px solid " + th.border, background: isActive ? th.accentBg : "transparent" }}>
                  {isEditing
                    ? <input autoFocus value={editingProfileName} onChange={function(e) { setEditingProfileName(e.target.value); }}
                        onKeyDown={function(e) { if (e.key === "Enter") renameProfile(p.id, editingProfileName); if (e.key === "Escape") setEditingProfileId(null); }}
                        onBlur={function() { renameProfile(p.id, editingProfileName); }}
                        style={{ flex: 1, fontFamily: FONT_B, fontSize: 12, padding: "2px 6px", borderRadius: 4, border: "1px solid " + th.accent, background: th.surface, color: th.text, outline: "none" }} />
                    : <button onClick={function() { if (!isActive) switchProfile(p.id); else setShowProfileMenu(false); }}
                        style={{ flex: 1, textAlign: "left", fontFamily: FONT_B, fontSize: 12, fontWeight: isActive ? 700 : 400, background: "transparent", border: "none", cursor: "pointer", color: isActive ? th.accent : th.text, padding: "2px 0" }}>
                        {(isActive ? "\u25CF " : "\u25CB ") + p.name}
                      </button>
                  }
                  <button onClick={function() { setEditingProfileId(p.id); setEditingProfileName(p.name); }}
                    style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 12, color: th.textDim, padding: "2px 4px", flexShrink: 0 }} title="Renommer">{"✏️"}</button>
                  {!isActive && profiles.length > 1 &&
                    <button onClick={function() { askConfirm("Supprimer le profil \"" + p.name + "\" ?", function() { deleteProfile(p.id); }); setShowProfileMenu(false); }}
                      style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 12, color: th.danger, padding: "2px 4px", flexShrink: 0 }} title="Supprimer">{"\uD83D\uDDD1\uFE0F"}</button>
                  }
                </div>
              );
            })}
            {/* Créer un nouveau profil */}
            <div style={{ padding: "6px 10px" }}>
              <button
                onClick={function() { setNewProfileSourceId(activeProfileId); setShowCreateProfile(true); }}
                style={{ width: "100%", fontFamily: FONT_B, fontSize: 12, fontWeight: 600, padding: "6px 10px", borderRadius: 4, cursor: "pointer", background: th.accentBg, border: "1px solid " + th.accent + "40", color: th.accent, textAlign: "left" }}>
                {"+ Nouveau profil"}
              </button>
            </div>
          </div>}
        </div>
        {/* Pastille de synchronisation */}
        <SyncIndicator
          status={syncHook.status}
          remoteMeta={syncHook.remoteMeta}
          lastSyncAt={syncHook.lastSyncAt}
          error={syncHook.error}
          toast={syncHook.toast}
          onPush={function() { syncHook.push({ manual: true }); }}
          onPull={function() { syncHook.pull({ manual: true }); }}
          onCheck={syncHook.checkNow}
          onResolveConflict={function() { setShowConflictModal(true); }}
          onGoToSauvegarde={function() { setMode("sauvegarde"); }}
          th={th} FONT_B={FONT_B} MONO={MONO}
        />
        {!isMobile && !isTablet && examNomDS && (function() {
          if (exams.length <= 1) {
            return <span title={examNomDS + (examDateDS ? " \u00B7 " + examDateDS : "")} style={{ fontSize: 13, color: th.textMuted, fontFamily: FONT, fontStyle: "italic", minWidth: 0, maxWidth: winW < 1100 ? 140 : winW < 1600 ? 200 : 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{"\u2014 " + examNomDS + (examDateDS ? " \u00B7 " + examDateDS : "")}</span>;
          }
          return (
            <div style={{ position: "relative", minWidth: 0 }}>
              <button
                onClick={function() { setShowMore(false); setShowProfileMenu(false); setShowDsMenu(function(v) { return !v; }); }}
                style={{ background: showDsMenu ? th.accentBg : "transparent", border: "1px solid " + (showDsMenu ? th.accent + "40" : th.border), borderRadius: th.radiusSm, padding: "3px 10px", cursor: "pointer", fontFamily: FONT, fontStyle: "italic", fontSize: 13, color: showDsMenu ? th.accent : th.textMuted, maxWidth: winW < 1100 ? 140 : winW < 1600 ? 200 : 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title="Changer de devoir">
                {"\u2014 " + examNomDS + (examDateDS ? " \u00B7 " + examDateDS : "") + " \u25BE"}
              </button>
              {showDsMenu && (
                <div style={{ position: "absolute", left: 0, top: "100%", marginTop: 4, background: th.card, border: "1px solid " + th.border, borderRadius: th.radiusSm, boxShadow: "0 4px 16px rgba(0,0,0,0.18)", zIndex: 120, minWidth: 200, overflow: "hidden" }}
                     onClick={function(e) { e.stopPropagation(); }}>
                  {exams.map(function(ex) {
                    var isActive = ex.id === activeExamId;
                    return (
                      <button key={ex.id}
                        onClick={function() { setActiveExamId(ex.id); setShowDsMenu(false); }}
                        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: isActive ? th.accentBg : "transparent", border: "none", borderBottom: "1px solid " + th.border, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, color: isActive ? th.accent : th.text, textAlign: "left", fontWeight: isActive ? 700 : 400 }}>
                        <span style={{ fontSize: 9, color: isActive ? th.accent : th.textDim }}>{isActive ? "\u25CF" : "\u25CB"}</span>
                        <span style={{ flex: 1 }}>{ex.nomDS || ex.name}</span>
                        {ex.dateDS && <span style={{ fontSize: 10, color: th.textDim, fontFamily: MONO }}>{ex.dateDS}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
        {exam && mode === "correct" && <span style={{ fontSize: isMobile ? 10 : 11, color: th.accent, fontWeight: 600, fontFamily: MONO, background: th.accentBg, padding: "3px 8px", borderRadius: 10, border: "1px solid " + th.accent + "25" }}>{gradedCount + "/" + presents.length}</span>}
        <div style={{ flex: 1 }} />
        {!isMobile && !isTablet && <div style={{ display: "flex", gap: 2, minWidth: 0, overflowX: "auto", scrollbarWidth: "none" }}>
          {navItems.map(function(nn) { return (
            <button key={nn.id} title={nn.l} onClick={function() { setMode(nn.id); }} style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0, padding: navCompacte ? "6px 8px" : "6px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 600, border: "1px solid " + (mode === nn.id ? th.accent + "40" : "transparent"), background: mode === nn.id ? th.accent + "12" : "transparent", color: mode === nn.id ? th.accent : th.textMuted }}>
              {nn.ic}{(!navCompacte || mode === nn.id) && (" " + nn.l)}
            </button>
          ); })}
        </div>}
        {!isMobile && !isTablet && <div style={{ flex: 1 }} />}
        
        <button onClick={function() { setShowSettings(true); }} style={{ ...inp, cursor: "pointer", fontSize: 14, padding: "5px 9px", flexShrink: 0 }}>{"\u2699\uFE0F"}</button>
        {!isMobile && !isTablet && <button onClick={saveJSON} style={{ ...inp, cursor: "pointer", fontSize: 12, padding: "5px 8px", flexShrink: 0 }}>{"\uD83D\uDCBE"}</button>}
        {!isMobile && !isTablet && <button onClick={function() { fileRef.current && fileRef.current.click(); }} style={{ ...inp, cursor: "pointer", fontSize: 12, padding: "5px 8px", flexShrink: 0 }}>{"\uD83D\uDCC2"}</button>}
        {/* Menu ⋯ — toujours à droite, contient zoom + thème + À propos */}
        <div style={{ position: "relative", flexShrink: 0 }}>
          <button onClick={function() { setShowMore(function(v) { return !v; }); }}
            style={{ ...inp, cursor: "pointer", fontSize: 16, padding: "5px 9px", background: showMore ? th.accentBg : "transparent", border: "1px solid " + (showMore ? th.accent + "40" : th.border), color: showMore ? th.accent : th.textMuted }}
            title="Plus d'options">{"⋯"}</button>
          {showMore && <div style={{ position: "absolute", right: 0, top: "100%", marginTop: 4, background: th.card, border: "1px solid " + th.border, borderRadius: th.radiusSm, boxShadow: "0 4px 16px rgba(0,0,0,0.18)", zIndex: 120, minWidth: 190, overflow: "hidden", padding: "6px 0" }} onClick={function(e) { e.stopPropagation(); }}>
            
            {/* Retour à Sycomore — ici plutôt que dans la barre, où il prenait la
                place des onglets sur tablette en paysage */}
            {SYCOMORE_URL && <a href={SYCOMORE_URL} onClick={function() { setShowMore(false); }}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box", padding: "9px 14px", borderBottom: "1px solid " + th.border, fontFamily: FONT_B, fontSize: 13, color: th.text, textDecoration: "none" }}>
              {"\uD83C\uDF33"} {"Retour à Sycomore"}
            </a>}
            {/* Navigation onglets — visible en mode mobile (complète la nav bas) */}
            {isMobile && <div style={{ borderBottom: "1px solid " + th.border, padding: "4px 0" }}>
              {[{ id: "prep", l: "Préparation", ic: "⚙️" }, { id: "resultats", l: "Résultats", ic: "👤" }, { id: "overview", l: "Vue d’ensemble", ic: "📋" }, { id: "export", l: "Export", ic: "📄" }, { id: "sauvegarde", l: "Sauvegarde", ic: "☁️" }].map(function(nn) { return (
                <button key={nn.id} onClick={function() { setMode(nn.id); setShowMore(false); }}
                  style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "9px 14px", background: mode === nn.id ? th.accentBg : "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: mode === nn.id ? th.accent : th.text, textAlign: "left", fontWeight: mode === nn.id ? 700 : 400 }}>
                  {nn.ic} {nn.l}
                </button>
              ); })}
            </div>}
            {/* Sauvegarde JSON — visible en mode mobile */}
            {isMobile && <div style={{ display: "flex", borderBottom: "1px solid " + th.border }}>
              <button onClick={function() { saveJSON(); setShowMore(false); }} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: "transparent", border: "none", borderRight: "1px solid " + th.border, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: th.text, textAlign: "left" }}>{"💾"} Sauver</button>
              <button onClick={function() { fileRef.current && fileRef.current.click(); setShowMore(false); }} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: th.text, textAlign: "left" }}>{"📂"} Charger</button>
            </div>}
            {/* Navigation onglets — visible uniquement en mode tablette */}
            {isTablet && <div style={{ borderBottom: "1px solid " + th.border, padding: "4px 0" }}>
              {navItems.map(function(nn) { return (
                <button key={nn.id} onClick={function() { setMode(nn.id); setShowMore(false); }}
                  style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "9px 14px", background: mode === nn.id ? th.accentBg : "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: mode === nn.id ? th.accent : th.text, textAlign: "left", fontWeight: mode === nn.id ? 700 : 400 }}>
                  {nn.ic} {nn.l}
                </button>
              ); })}
            </div>}
            {/* Sauvegarde JSON — visible uniquement en mode tablette */}
            {isTablet && <div style={{ display: "flex", borderBottom: "1px solid " + th.border }}>
              <button onClick={function() { saveJSON(); setShowMore(false); }} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: "transparent", border: "none", borderRight: "1px solid " + th.border, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: th.text, textAlign: "left" }}>{"💾"} Sauver</button>
              <button onClick={function() { fileRef.current && fileRef.current.click(); setShowMore(false); }} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 13, color: th.text, textAlign: "left" }}>{"📂"} Charger</button>
            </div>}
            {/* Zoom */}
            <div style={{ display: "flex", alignItems: "center", padding: "6px 12px", borderBottom: "1px solid " + th.border }}>
              <span style={{ fontSize: 11, color: th.textMuted, fontFamily: FONT_B, flex: 1 }}>{"Zoom"}</span>
              <button onClick={function() { setUiScale(function(v) { return Math.max(0.75, +(v - 0.05).toFixed(2)); }); }} style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 15, color: th.textMuted, padding: "2px 7px", lineHeight: 1 }} title="Réduire">{"−"}</button>
              <span style={{ fontFamily: MONO, fontSize: 11, color: th.textDim, minWidth: 36, textAlign: "center", userSelect: "none" }}>{Math.round(uiScale * 100) + "%"}</span>
              <button onClick={function() { setUiScale(function(v) { return Math.min(1.5, +(v + 0.05).toFixed(2)); }); }} style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 15, color: th.textMuted, padding: "2px 7px", lineHeight: 1 }} title="Agrandir">{"+"}</button>
            </div>
            
            {/* Thème */}
            <div style={{ display: "flex", alignItems: "center", padding: "8px 12px", borderBottom: "1px solid " + th.border, gap: 8 }}>
              <span style={{ fontSize: 11, color: th.textMuted, fontFamily: FONT_B, flex: 1 }}>{"Thème"}</span>
              {[{ v: "light", ic: "\u2600\uFE0F" }, { v: "dark", ic: "\uD83C\uDF19" }, { v: "young", ic: "\uD83C\uDF08" }].map(function(t) {
                return <button key={t.v} onClick={function() { setAppTheme(t.v); }}
                  style={{ background: appTheme === t.v ? th.accentBg : "transparent", border: "1px solid " + (appTheme === t.v ? th.accent + "55" : th.border), borderRadius: 4, cursor: "pointer", fontSize: 14, padding: "2px 6px", opacity: appTheme === t.v ? 1 : 0.5 }}
                  title={t.v}>{t.ic}</button>;
              })}
            </div>
            {/* Aide */}
            <button onClick={function() { setMode("aide"); setShowMore(false); }}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: mode === "aide" ? th.accentBg : "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 12, color: mode === "aide" ? th.accent : th.textMuted, textAlign: "left" }}>
              {"ℹ️"} <span>{"Aide"}</span>
            </button>
            {/* À propos */}
            <button onClick={function() { setShowApropos(true); setShowMore(false); }}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", background: "transparent", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 12, color: th.textMuted, textAlign: "left" }}>
              {"❓"} <span>{"À propos"}</span>
            </button>

          </div>}
        </div>
        <input ref={fileRef} type="file" accept=".json" onChange={loadJSONFile} style={{ display: "none" }} />
        <input ref={backupFileRef} type="file" accept=".json" onChange={loadBackupFile} style={{ display: "none" }} />
      </header>
      {/* Barre de progression — correction uniquement */}
      {mode === "correct" && exam && presents.length > 0 && (
        <div style={{ height: 3, background: th.border, flexShrink: 0 }}>
          <div style={{ height: "100%", background: th.success, width: (gradedCount / presents.length * 100) + "%", transition: "width 0.4s" }} />
        </div>
      )}

      {/* Banner migration absents */}
      {absentsLegacyNotice && (
        <div style={{ background: th.warningBg, borderBottom: "1px solid " + th.warning + "55", padding: "8px 14px", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 12, fontFamily: FONT_B, color: th.warning, flex: 1, lineHeight: 1.5 }}>{"ℹ️ Les absences sont désormais enregistrées par devoir. Vos absences précédentes ont été réinitialisées — pensez à les re-saisir dans chaque DS concerné."}</span>
          <button onClick={function() { setAbsentsLegacyNotice(false); }} style={{ background: "none", border: "none", color: th.warning, cursor: "pointer", fontSize: 16, padding: "0 4px", fontFamily: FONT_B, flexShrink: 0 }}>{"✕"}</button>
        </div>
      )}
      {/* MAIN — zoomé via la propriété CSS zoom (scroll natif, pas de compensation) */}
      <div ref={mainScrollRef} style={{ flex: 1, overflowY: mode === "resultats" ? "hidden" : "auto", position: "relative" }}>
        <div style={{ zoom: isMobile ? 1 : sc, height: mode === "resultats" ? "100%" : "auto" }}>
        {/* ═══ RESULTATS — panneau persistant, jamais démonté au changement d'onglet ═══ */}
        <div style={{ display: mode === "resultats" ? "flex" : "none", flexDirection: "column", height: "100%" }}>
          {!exam ? (
            <div style={{ textAlign: "center", padding: 40, color: th.textMuted }}>{"Créez d'abord un devoir dans l'onglet Préparation."}</div>
          ) : !corriges.length ? (
            <div style={{ textAlign: "center", padding: 40, color: th.textMuted }}>{"Aucune copie corrigée pour l'instant."}</div>
          ) : (function() {
            var htmlStudent = htmlStudentForPreview;
            var modeClasse = htmlStudentId === "__classe__";
            if (!htmlStudent && !modeClasse) return null;
            return (
              <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0 }}>
                {/* Barre de sélection */}
                <div style={{ background: th.card, borderBottom: "1px solid " + th.border, padding: "8px 14px", display: "flex", alignItems: "center", gap: 10, flexShrink: 0, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: th.textMuted, fontFamily: FONT_B }}>{"Aperçu"}</span>
                  <select
                    value={modeClasse ? "__classe__" : (htmlStudent ? htmlStudent.id : "")}
                    onChange={function(e) { setHtmlStudentId(e.target.value); }}
                    style={{ ...inp, fontSize: 13, padding: "5px 10px", minWidth: 200 }}>
                    <option value="__classe__">📊 Toute la classe</option>
                    <option disabled>──────────────</option>
                    {corriges.slice().sort(function(a, b) { return a.nom.localeCompare(b.nom) || a.prenom.localeCompare(b.prenom); }).map(function(s) {
                      return <option key={s.id} value={s.id}>{s.nom + " " + s.prenom}</option>;
                    })}
                  </select>
                  {!modeClasse && htmlStudent && (
                    <span style={{ fontSize: 11, color: th.textDim, fontFamily: MONO }}>
                      {fmt1(getNote20(htmlStudent.id)) + "/20 · rang " + (htmlRankMapForPreview[htmlStudent.id] || "—") + "/" + corriges.length}
                    </span>
                  )}
                  <div style={{ flex: 1 }} />
                </div>

                {/* Panel config rapport classe */}
                {modeClasse && (
                  <div style={{ background: th.surface || th.card, borderBottom: "1px solid " + th.border, padding: "6px 14px", display: "flex", alignItems: "center", gap: 12, flexShrink: 0, flexWrap: "wrap" }}>
                    {[
                      { key: "commentaire",   label: "Commentaire" },
                      { key: "statsGlobales", label: "Stats" },
                      { key: "distribution",  label: "Distribution" },
                      { key: "parCompetence", label: "Compétences" },
                      { key: "parExercice",   label: "Exercices" },
                    ].map(function(item) {
                      return (
                        <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, cursor: "pointer", color: th.textMuted, userSelect: "none" }}>
                          <input type="checkbox"
                            checked={!!(rapportClasseConfig && rapportClasseConfig[item.key])}
                            onChange={function(e) {
                              setRapportClasseConfig(Object.assign({}, rapportClasseConfig, { [item.key]: e.target.checked }));
                            }}
                          />
                          {item.label}
                        </label>
                      );
                    })}
                  </div>
                )}
                {/* Bouton Mise en page — rapport individuel uniquement */}
                {!modeClasse && (
                  <div style={{ background: th.surface || th.card, borderBottom: "1px solid " + th.border, padding: "5px 14px", display: "flex", alignItems: "center", flexShrink: 0 }}>
                    <div style={{ flex: 1 }} />
                    <button
                      onClick={function() { setShowLayoutModal(true); }}
                      style={{ fontSize: 11, padding: "3px 10px", borderRadius: th.radiusSm, border: "1px solid " + th.border, background: th.surface, color: th.textMuted, cursor: "pointer", fontFamily: FONT_B, fontWeight: 600 }}>
                      {"⊞ Mise en page"}
                    </button>
                  </div>
                )}
                {/* Iframe d'aperçu — jamais démontée au changement d'onglet */}
                <iframe
                  key="preview-iframe"
                  srcDoc={modeClasse ? htmlClasseSrc : htmlSrc}
                  title={modeClasse ? "Aperçu rapport de classe" : "Aperçu rapport " + (htmlStudent ? htmlStudent.prenom + " " + htmlStudent.nom : "")}
                  style={{ flex: 1, border: "none", width: "100%", background: htmlConfig.theme === "dark" ? "#1a1814" : htmlConfig.theme === "young" ? "#f0f4ff" : "#faf7f2" }}
                />
              </div>
            );
          })()}
        </div>
        {/* ═══ AUTRES ONGLETS ═══ */}
        {mode !== "resultats" && (
        <main key={mode} className="tab-enter" style={{ padding: isMobile ? 6 : 10, maxWidth: isMobile ? "100%" : "840px", margin: "0 auto", width: "100%", boxSizing: "border-box", position: "relative", zIndex: 1, paddingBottom: isMobile ? "calc(70px + env(safe-area-inset-bottom))" : 10 }}>


        {/* ═══ PREPARATION ═══ */}
        {mode === "prep" && <div>
          {/* Exam selector */}
          {exams.length > 1 && <div style={{ display: "flex", gap: 3, marginBottom: 10, flexWrap: "wrap" }}>
            {exams.map(function(ex) { return (
              <button key={ex.id} onClick={function() { setActiveExamId(ex.id); }} style={{ padding: "4px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 600, background: activeExamId === ex.id ? th.accentBg : th.surface, border: "1px solid " + (activeExamId === ex.id ? th.accent + "55" : th.border), color: activeExamId === ex.id ? th.accent : th.textMuted }}>{ex.nomDS || ex.name}</button>
            ); })}
          </div>}

          {/* Exam editor */}
          {exam && <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, marginBottom: 14, overflow: "hidden" }}>
          <div style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 8, borderBottom: collapsedExams[exam.id] ? "none" : "1px solid " + th.border, background: th.surface, cursor: "pointer" }} onClick={function() { setCollapsedExams(function(c) { var n2 = {}; for (var k in c) n2[k] = c[k]; n2[exam.id] = !c[exam.id]; return n2; }); }}>
              <span style={{ fontSize: 10, color: th.textDim, transform: collapsedExams[exam.id] ? "rotate(-90deg)" : "none", transition: "transform 0.15s" }}>{"\u25BC"}</span>
              <input value={examNomDS} onChange={function(e) { e.stopPropagation(); setExamNomDS(e.target.value); }} onClick={function(e) { e.stopPropagation(); }} style={{ ...inp, flex: 2, fontSize: 16, fontWeight: 600, background: "transparent", border: "none" }} placeholder="Nom du DS (ex: DS 05)..." />
              <span style={{ fontSize: 11, color: th.textDim, fontFamily: FONT_B, flexShrink: 0 }}>{"Date :"}</span>
              <input value={examDateDS} onChange={function(e) { e.stopPropagation(); setExamDateDS(e.target.value); }} onClick={function(e) { e.stopPropagation(); }} style={{ ...inp, flex: 1, fontSize: 12, background: "transparent", border: "none", color: th.textMuted }} placeholder="jj/mm/aaaa..." />
              <span style={{ fontFamily: MONO, fontSize: 13, color: th.accent, fontWeight: 700, padding: "2px 8px", background: th.accentBg, borderRadius: th.radiusSm }}>{totalPts + " pts"}</span>
              <button onClick={function(e) { e.stopPropagation(); askConfirm("le devoir \u00AB\u00A0" + examNomDS + "\u00A0\u00BB", function() { deleteExam(exam.id); }); }} style={{ background: th.dangerBg, border: "none", color: th.danger, borderRadius: th.radiusSm, padding: "4px 6px", cursor: "pointer", fontSize: 12 }}>{"\u2717"}</button>
            </div>
            {!collapsedExams[exam.id] && <div style={{ padding: 10 }}>
              {/* ── Fonctionnalités du devoir ── */}
              {(function() {
                var ft = exam.features || DEFAULT_FEATURES;
                var PRESETS_UI = [
                  { key: "simple",   icon: "\u2659", name: "Simple",       desc: "Juste noter" },
                  { key: "standard", icon: "\u265C", name: "Standard",     desc: "+ comp\u00e9tences" },
                  { key: "complet",  icon: "\u2654", name: "Complet",      desc: "Tout activ\u00e9" },
                  { key: "custom",   icon: "\u265E", name: "Personnalis\u00e9", desc: "\u00c0 la carte" },
                ];
                var FEATURES_UI = [
                  { id: "competences",   label: "Comp\u00e9tences A/N/R/V",           tip: "Associe chaque question \u00e0 une comp\u00e9tence (Analyser, Nommer, Raisonner, V\u00e9rifier). Active le radar et les stats d\u00e9taill\u00e9es." },
                  { id: "coefficients",  label: "Coefficients \u00d7",               tip: "Pond\u00e8re chaque exercice par un coefficient multiplicateur. Utile pour des DS \u00e0 bar\u00e8me in\u00e9gal." },
                  { id: "questionBonus", label: "Questions bonus \uD83C\uDF81",       tip: "Les points de ces questions s\u2019ajoutent \u00e0 la note sans augmenter le maximum du DS." },
                  { id: "bonusComplet",  label: "Bonus exercice complet \uD83C\uDFC6", tip: "Accorde un bonus automatique si un \u00e9l\u00e8ve r\u00e9ussit tous les items d\u2019un exercice. Seuil configurable dans les R\u00e9glages." },
                  { id: "malusAuto",     label: "Malus automatiques",               tip: "Les remarques de pr\u00e9sentation d\u00e9comptent automatiquement des points selon les R\u00e9glages." },
                  { id: "questionPiege", label: "Questions pi\u00e8ges \u26a0",       tip: "Signale les questions o\u00f9 la majorit\u00e9 \u00e9choue malgr\u00e9 un bon score global. Mis en \u00e9vidence dans les Stats." },
                ];
                function setPreset(key) {
                  var n = deepClone(exam);
                  if (key !== "custom") {
                    n.features = Object.assign({ preset: key }, FEATURE_PRESETS[key]);
                  } else {
                    n.features = Object.assign({}, ft, { preset: "custom" });
                  }
                  updateExam(n);
                }
                function toggleFeat(id) {
                  var n = deepClone(exam);
                  var cur = Object.assign({}, DEFAULT_FEATURES, n.features || {});
                  cur[id] = !cur[id];
                  cur.preset = "custom";
                  n.features = cur;
                  updateExam(n);
                }
                return (
                  <div style={{ marginBottom: 10, border: "1px solid " + th.border, borderRadius: th.radiusSm, background: th.card, overflow: "hidden" }}>
                    <div onClick={function() { setFeatOpen(!featOpen); }} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", cursor: "pointer", background: th.surface }}>
                      <span style={{ fontSize: 12, fontWeight: 600, fontFamily: FONT_B, color: th.text, display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 13 }}>{"\u2699"}</span>{"Fonctionnalit\u00e9s du devoir"}
                      </span>
                      <span style={{ fontSize: 10, color: th.textMuted, transform: featOpen ? "rotate(90deg)" : "none", transition: "transform 0.2s", display: "inline-block" }}>{"\u25ba"}</span>
                    </div>
                    {featOpen && <div style={{ padding: "10px 12px" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6, marginBottom: 10 }}>
                        {PRESETS_UI.map(function(p) {
                          var active = ft.preset === p.key;
                          return (
                            <div key={p.key} onClick={function() { setPreset(p.key); }} style={{ border: "1.5px solid " + (active ? th.accent : th.border), borderRadius: th.radiusSm, padding: "8px 4px", cursor: "pointer", textAlign: "center", background: active ? th.accentBg : th.surface }}>
                              <div style={{ fontSize: 18, color: th.text, marginBottom: 2, lineHeight: 1 }}>{p.icon}</div>
                              <div style={{ fontSize: 11, fontWeight: 600, fontFamily: FONT_B, color: active ? th.accent : th.text, marginBottom: 1 }}>{p.name}</div>
                              <div style={{ fontSize: 9, color: th.textMuted, fontFamily: FONT_B }}>{p.desc}</div>
                            </div>
                          );
                        })}
                      </div>
                      {ft.preset !== "custom"
                        ? <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                            {FEATURES_UI.map(function(f) {
                              var on = ft[f.id];
                              return (
                                <span key={f.id} style={{ fontSize: 10, padding: "2px 8px", borderRadius: 20, fontWeight: 600, fontFamily: FONT_B, border: "1px solid " + (on ? th.accent + "35" : th.border), background: on ? th.accentBg : th.surface, color: on ? th.accent : th.textDim, textDecoration: on ? "none" : "line-through", opacity: on ? 1 : 0.6 }}>{f.label}</span>
                              );
                            })}
                          </div>
                        : <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {FEATURES_UI.map(function(f) {
                              var on = ft[f.id];
                              return (
                                <div key={f.id} onClick={function() { toggleFeat(f.id); }} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", borderRadius: th.radiusSm, border: "1px solid " + th.border, background: th.surface, cursor: "pointer", gap: 8 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                                    <span style={{ fontSize: 11, fontWeight: 600, fontFamily: FONT_B, color: th.text }}>{f.label}</span>
                                    <span title={f.tip} style={{ width: 14, height: 14, borderRadius: "50%", border: "1px solid " + th.border, fontSize: 8, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", color: th.textMuted, background: th.surface, cursor: "help", flexShrink: 0 }}>{"i"}</span>
                                  </div>
                                  <div style={{ width: 28, height: 16, borderRadius: 8, background: on ? th.accent : th.border, position: "relative", flexShrink: 0 }}>
                                    <div style={{ position: "absolute", top: 2, left: on ? 12 : 2, width: 12, height: 12, borderRadius: "50%", background: "#fff", transition: "left 0.18s" }}></div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                      }
                    </div>}
                  </div>
                );
              })()}
              {exam.exercises.map(function(ex, exIdx) {
                var exPts = ex.questions.reduce(function(s2, q) { return s2 + q.items.reduce(function(si2, it) { return it.negative ? si2 : si2 + (+it.points || 0); }, 0); }, 0);
                var isCol = collapsed[ex.id];
                return (
                  <div key={ex.id} style={{ marginBottom: 8, background: th.surface, borderRadius: th.radiusSm, border: "1px solid " + th.border, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", borderBottom: isCol ? "none" : "1px solid " + th.border, cursor: "pointer" }} onClick={function() { setCollapsed(function(c) { var n2 = {}; for (var k in c) n2[k] = c[k]; n2[ex.id] = !c[ex.id]; return n2; }); }}>
                      <span style={{ fontSize: 10, color: th.textDim, transform: isCol ? "rotate(-90deg)" : "none", transition: "0.15s" }}>{"\u25BC"}</span>
                      <input value={ex.title} onChange={function(e) { e.stopPropagation(); updateExam(updPath(exam, ["exercises", exIdx, "title"], e.target.value)); }} onClick={function(e) { e.stopPropagation(); }} style={{ ...inp, flex: 1, fontWeight: 600, background: "transparent", border: "none" }} />
                      <span style={{ fontFamily: MONO, fontSize: 10, color: th.textMuted }}>{exPts + "pts"}</span>
                      {ft.coefficients && <input type="number" min="0" step="0.5" value={ex.coeff !== undefined ? ex.coeff : 1} onClick={function(e) { e.stopPropagation(); }} onChange={function(e) { e.stopPropagation(); var v = Math.max(0, parseFloat(e.target.value) || 0); updateExam(updPath(exam, ["exercises", exIdx, "coeff"], v)); }} style={{ ...inp, width: 46, fontSize: 10, fontFamily: MONO, textAlign: "center", color: th.accent, padding: "2px 3px" }} title={"Coefficient \u00D7 " + (ex.coeff !== undefined ? ex.coeff : 1)} />}
                      {ft.bonusComplet && <button onClick={function(e) { e.stopPropagation(); var n = deepClone(exam); n.exercises[exIdx].bonusComplet = !ex.bonusComplet; updateExam(n); }} title={"Bonus exercice complet : " + (ex.bonusComplet ? "activé" : "désactivé")} style={{ padding: "1px 5px", fontSize: 12, borderRadius: 3, cursor: "pointer", border: "1px solid " + (ex.bonusComplet ? th.success + "55" : th.border), background: ex.bonusComplet ? th.success + "18" : "transparent", color: ex.bonusComplet ? th.success : th.textDim }}>{"🏆"}</button>}
                      <button onClick={function(e) { e.stopPropagation(); moveExercise(exIdx, -1); }} disabled={exIdx === 0} style={{ background: "none", border: "none", color: exIdx === 0 ? th.textDim : th.textMuted, cursor: exIdx === 0 ? "default" : "pointer", fontSize: 10, padding: "0 2px" }} title="Monter">{"▲"}</button>
                      <button onClick={function(e) { e.stopPropagation(); moveExercise(exIdx, 1); }} disabled={exIdx === exam.exercises.length - 1} style={{ background: "none", border: "none", color: exIdx === exam.exercises.length - 1 ? th.textDim : th.textMuted, cursor: exIdx === exam.exercises.length - 1 ? "default" : "pointer", fontSize: 10, padding: "0 2px" }} title="Descendre">{"▼"}</button>
                      <button onClick={function(e) { e.stopPropagation(); askConfirm("l\u2019exercice \u00AB\u00A0" + ex.title + "\u00A0\u00BB", function() { delAt(exIdx); }); }} style={{ background: "none", border: "none", color: th.textDim, cursor: "pointer", fontSize: 11 }}>{"\u2715"}</button>
                    </div>
                    {!isCol && <div style={{ padding: "4px 10px 8px" }}>
                      {ex.questions.map(function(q, qIdx) {
                        return (
                          <div key={q.id} style={{ marginBottom: 6, paddingBottom: 6, borderBottom: qIdx < ex.questions.length - 1 ? "1px solid " + th.border + "22" : "none" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 3 }}>
                              <span style={{ color: th.textMuted, fontSize: 10, fontWeight: 700, minWidth: 18 }}>Q.</span>
                              <input value={q.label} onChange={function(e) { updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "label"], e.target.value)); }} style={{ ...inp, width: 50 }} />
                              {ft.competences && <div style={{ display: "flex", gap: 2 }}>
                                {COMPETENCES.map(function(c) { return (
                                  <button key={c.id} onClick={function() { toggleComp(exIdx, qIdx, c.id); }} style={{ padding: "1px 6px", fontSize: 9, fontWeight: 700, borderRadius: 3, cursor: "pointer", border: "1px solid " + (q.competences.indexOf(c.id) >= 0 ? compColor(c, dark) + "55" : th.border), background: q.competences.indexOf(c.id) >= 0 ? compColor(c, dark) + "22" : "transparent", color: q.competences.indexOf(c.id) >= 0 ? compColor(c, dark) : th.textDim, fontFamily: FONT_B }}>{c.short}</button>
                                ); })}
                              </div>}
                              {ft.questionBonus && <button onClick={function() { var n = deepClone(exam); n.exercises[exIdx].questions[qIdx].bonus = !q.bonus; updateExam(n); }} title="Question bonus (points hors maximum)" style={{ padding: "1px 5px", fontSize: 11, borderRadius: 3, cursor: "pointer", border: "1px solid " + (q.bonus ? th.warning + "55" : th.border), background: q.bonus ? th.warningBg : "transparent", color: q.bonus ? th.warning : th.textDim }}>{"\uD83C\uDF81"}</button>}
                              <div style={{ flex: 1 }} />
                              <span style={{ fontFamily: MONO, fontSize: 9, color: th.textMuted }}>{q.items.reduce(function(s2, it) { return it.negative ? s2 : s2 + (+it.points || 0); }, 0) + "pts"}</span>
                              <button onClick={function() { moveQuestion(exIdx, qIdx, -1); }} disabled={qIdx === 0} style={{ background: "none", border: "none", color: qIdx === 0 ? th.textDim : th.textMuted, cursor: qIdx === 0 ? "default" : "pointer", fontSize: 9, padding: "0 1px" }} title="Monter">{"▲"}</button>
                              <button onClick={function() { moveQuestion(exIdx, qIdx, 1); }} disabled={qIdx === ex.questions.length - 1} style={{ background: "none", border: "none", color: qIdx === ex.questions.length - 1 ? th.textDim : th.textMuted, cursor: qIdx === ex.questions.length - 1 ? "default" : "pointer", fontSize: 9, padding: "0 1px" }} title="Descendre">{"▼"}</button>
                              <button onClick={function() { askConfirm("la question \u00AB\u00A0Q.\u00A0" + q.label + "\u00A0\u00BB", function() { delAt(exIdx, qIdx); }); }} style={{ background: "none", border: "none", color: th.textDim, cursor: "pointer", fontSize: 10 }}>{"\u2715"}</button>
                            </div>
                            <div style={{ marginLeft: 24 }}>
                              {q.items.map(function(it, iIdx) { return (
                                <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 2 }}>
                                  <span style={{ color: th.textDim, fontSize: 8 }}>{"\u2022"}</span>
                                  <input value={it.label} onChange={function(e) { updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "items", iIdx, "label"], e.target.value)); }} style={{ ...inp, flex: 1, minWidth: 0, fontSize: 11, padding: "2px 6px" }} placeholder="Description..." />
                                  <input value={it.hint || ""} onChange={function(e) { updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "items", iIdx, "hint"], e.target.value)); }} style={{ ...inp, flex: 1, minWidth: 0, fontSize: 10, padding: "2px 6px", color: th.textMuted, fontStyle: "italic" }} placeholder={"Indice de correction\u2026"} />
                                  {ECRAN_TACTILE && <button onClick={function() { var m = Math.max(0, Math.abs(parseFloat(it.points) || 0) - 0.5); updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "items", iIdx, "points"], it.negative ? -m : m)); }} title={"0,5 pt de moins"} style={{ ...inp, width: 30, height: 30, padding: 0, fontSize: 16, lineHeight: 1, cursor: "pointer", color: th.textMuted, flexShrink: 0 }}>{"\u2212"}</button>}
                                  <input type="number" step="0.5" min={it.negative ? undefined : 0} max={it.negative ? 0 : undefined} value={it.points} onChange={function(e) { var v = parseFloat(e.target.value) || 0; if (it.negative && v > 0) v = -v; if (!it.negative && v < 0) v = 0; updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "items", iIdx, "points"], v)); }} style={{ ...inp, width: 44, fontSize: 11, fontFamily: MONO, textAlign: "center", color: it.negative ? th.negText : th.accent, padding: "2px 3px" }} />
                                  {ECRAN_TACTILE && <button onClick={function() { var m = Math.abs(parseFloat(it.points) || 0) + 0.5; updateExam(updPath(exam, ["exercises", exIdx, "questions", qIdx, "items", iIdx, "points"], it.negative ? -m : m)); }} title={"0,5 pt de plus"} style={{ ...inp, width: 30, height: 30, padding: 0, fontSize: 16, lineHeight: 1, cursor: "pointer", color: th.textMuted, flexShrink: 0 }}>{"+"}</button>}
                                  <button onClick={function() { var n = deepClone(exam); n.exercises[exIdx].questions[qIdx].items[iIdx].negative = !it.negative; if (!it.negative && (parseFloat(it.points) || 0) > 0) n.exercises[exIdx].questions[qIdx].items[iIdx].points = -(parseFloat(it.points) || 0); if (it.negative && (parseFloat(it.points) || 0) < 0) n.exercises[exIdx].questions[qIdx].items[iIdx].points = -(parseFloat(it.points) || 0); updateExam(n); }} title={it.negative ? "Item n\u00E9gatif (cliquer pour rendre positif)" : "Rendre n\u00E9gatif"} style={{ background: it.negative ? th.negBg : "none", border: "1px solid " + (it.negative ? th.negBorder : th.border), borderRadius: 3, color: it.negative ? th.negText : th.textDim, cursor: "pointer", fontSize: 9, padding: "1px 5px", fontWeight: 700 }}>{"\u2212"}</button>
                                  <button onClick={function() { askConfirm("l\u2019item \u00AB\u00A0" + (it.label || "sans nom") + "\u00A0\u00BB", function() { delAt(exIdx, qIdx, iIdx); }); }} style={{ background: "none", border: "none", color: th.textDim, cursor: "pointer", fontSize: 9 }}>{"\u2715"}</button>
                                </div>
                              ); })}
                              <button onClick={function() { addItem(exIdx, qIdx); }} style={{ background: "none", border: "none", color: th.accent, cursor: "pointer", fontSize: 10, fontFamily: FONT_B }}>+ Item</button>
                            </div>
                          </div>
                        );
                      })}
                      <button onClick={function() { addQuestion(exIdx); }} style={{ background: th.accentBg, border: "1px dashed " + th.accent + "33", color: th.accent, borderRadius: th.radiusSm, padding: "4px 8px", cursor: "pointer", fontSize: 11, fontWeight: 600, fontFamily: FONT_B, width: "100%" }}>+ Question</button>
                    </div>}
                  </div>
                );
              })}
              <button onClick={addExercise} style={{ background: th.accentBg, border: "1px dashed " + th.accent + "44", color: th.accent, borderRadius: th.radiusSm, padding: "8px 12px", cursor: "pointer", fontSize: 12, fontWeight: 700, fontFamily: FONT_B, width: "100%" }}>+ Exercice</button>
            </div>}
          </div>}

          <button onClick={createExam} style={{ background: th.accentBg, border: "1px dashed " + th.accent + "55", color: th.accent, borderRadius: th.radius, padding: "10px", cursor: "pointer", fontSize: 12, fontWeight: 700, fontFamily: FONT_B, width: "100%", marginBottom: 14 }}>+ Nouveau devoir</button>

          {/* Students */}
          <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 15, fontWeight: 700, fontFamily: FONT }}>{"Eleves (" + students.length + ")"}</span>
              <div style={{ flex: 1 }} />
              <button onClick={function() { setShowGroupes(!showGroupes); }} style={{ background: showGroupes ? th.accentBg : th.surface, border: "1px solid " + (showGroupes ? th.accent + "33" : th.border), color: showGroupes ? th.accent : th.textMuted, borderRadius: th.radiusSm, padding: "4px 8px", cursor: "pointer", fontSize: 11, fontWeight: 600, fontFamily: FONT_B }}>Groupes</button>
              <button onClick={function() { csvRef.current && csvRef.current.click(); }} style={{ background: th.accentBg, border: "1px solid " + th.accent + "33", color: th.accent, borderRadius: th.radiusSm, padding: "4px 8px", cursor: "pointer", fontSize: 11, fontWeight: 600, fontFamily: FONT_B }}>{"\uD83D\uDCC2 CSV"}</button>
              <input ref={csvRef} type="file" accept=".csv,.txt,.tsv" onChange={handleCSV} style={{ display: "none" }} />
            </div>
            <div style={{ fontSize: 10, color: th.textDim, marginBottom: 8, fontFamily: FONT_B }}>NOM;Prenom — un par ligne</div>
            <div style={{ maxHeight: 400, overflowY: "auto" }}>
              {students.map(function(st, idx) { return (
                <div key={st.id} style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 2 }}>
                  <span style={{ fontFamily: MONO, fontSize: 9, color: th.textDim, minWidth: 18, textAlign: "right" }}>{idx + 1}</span>
                  <input value={st.nom} onChange={function(e) { var n2 = students.slice(); n2[idx] = { ...n2[idx], nom: e.target.value }; setStudents(n2); }} placeholder="NOM" style={{ ...inp, flex: 1, fontSize: 12 }} />
                  <input value={st.prenom} onChange={function(e) { var n2 = students.slice(); n2[idx] = { ...n2[idx], prenom: e.target.value }; setStudents(n2); }} placeholder="Prenom" style={{ ...inp, flex: 1, fontSize: 12 }} />
                  {showGroupes && [TT_GROUPE].concat(groupesDef).map(function(g) {
                    var inG = (groupes[g.id] || []).indexOf(st.id) >= 0;
                    return <button key={g.id} onClick={function() { var cur = groupes[g.id] || []; var n2 = {}; for (var k in groupes) n2[k] = groupes[k]; n2[g.id] = inG ? cur.filter(function(id) { return id !== st.id; }) : cur.concat([st.id]); setGroupes(n2); }} style={{ padding: "0px 5px", fontSize: 8, fontWeight: 700, borderRadius: 3, cursor: "pointer", fontFamily: FONT_B, border: "1px solid " + (inG ? compColor(g, dark) + "55" : th.border), background: inG ? compColor(g, dark) + "22" : "transparent", color: inG ? compColor(g, dark) : th.textDim }}>{g.label}</button>;
                  })}
                  <button onClick={function() { askConfirm((st.prenom + " " + st.nom).trim() || "cet élève", function() { setStudents(students.filter(function(_, j) { return j !== idx; })); if (sycomoreMap[st.id] !== undefined) { var m = Object.assign({}, sycomoreMap); delete m[st.id]; setSycomoreMap(m); } }); }} style={{ background: "none", border: "none", color: th.textDim, cursor: "pointer", fontSize: 10 }}>{"\u2715"}</button>
                </div>
              ); })}
            </div>
            <button onClick={function() { setStudents(students.concat([{ id: uid(), nom: "", prenom: "" }])); }} style={{ marginTop: 4, background: "none", border: "1px dashed " + th.border, color: th.textMuted, borderRadius: th.radiusSm, padding: "4px 8px", cursor: "pointer", fontSize: 11, fontFamily: FONT_B, width: "100%" }}>+ Eleve</button>
          </div>
        </div>}

        {/* ═══ CORRECTION ═══ */}
        {mode === "correct" && exam && students.length > 0 && <div style={{ maxWidth: 760, margin: "0 auto", paddingBottom: 80 }}>
          {/* Search overlay */}
          {showSearch && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 150, display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: 80 }} onClick={function() { setShowSearch(false); setSearchTerm(""); }}>
            <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 12, width: 340, boxShadow: "0 8px 32px rgba(0,0,0,0.2)" }} onClick={function(e) { e.stopPropagation(); }}>
              <input ref={searchInputRef} value={searchTerm} onChange={function(e) { setSearchTerm(e.target.value); }} placeholder="Chercher un élève" style={{ background: th.card, border: "1px solid " + th.border, color: th.text, borderRadius: 4, padding: "10px 12px", fontSize: 15, fontFamily: FONT_B, outline: "none", width: "100%", marginBottom: 6, boxSizing: "border-box" }} />
              {searchResults.map(function(o) { return (
                <button key={o.st.id} onClick={function() { setSi(o.idx); setEi(0); setShowSearch(false); setSearchTerm(""); }}
                  style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "10px 12px", marginBottom: 2, borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 14, textAlign: "left", background: o.idx === si ? th.accentBg : "transparent", border: "1px solid " + (o.idx === si ? th.accent + "30" : th.border), color: th.text }}>
                  <span style={{ fontWeight: 600 }}>{o.st.prenom}</span> <span style={{ fontVariant: "small-caps" }}>{o.st.nom}</span>
                  {examAbsentsFlat[o.st.id] && <span style={{ fontSize: 10, color: th.danger, marginLeft: "auto" }}>absent</span>}
                </button>); })}
              {searchTerm.trim().length > 0 && searchResults.length === 0 && <div style={{ padding: 10, textAlign: "center", color: th.textDim, fontSize: 13 }}>Aucun r\u00E9sultat</div>}
            </div>
          </div>}

          {/* Student card */}
          <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: "14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 10, boxShadow: th.shadow, overflow: "hidden" }}>
            <div onClick={function() { if (si > 0) { setSi(si - 1); setEi(0); } }} style={{ fontSize: 18, color: si === 0 ? th.textDim : th.textMuted, cursor: "pointer", padding: "0 4px", userSelect: "none" }}>{"\u25C2"}</div>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ fontSize: 18, fontWeight: 700, fontFamily: FONT }}>{s.prenom} <span style={{ fontVariant: "small-caps", letterSpacing: "0.5px" }}>{s.nom}</span></div>
                <button onClick={function() { setShowSearch(true); }} style={{ background: "none", border: "1px solid " + th.border, borderRadius: 4, padding: "2px 6px", cursor: "pointer", fontSize: 10, color: th.textDim, fontFamily: FONT_B }}>{"\uD83D\uDD0D"}</button>
              </div>
              <div style={{ fontSize: 13, color: th.textMuted, fontFamily: FONT_B, marginTop: 2 }}>
                {"Rang "}<b style={{ color: th.accent }}>{rang}</b>{"/" + presents.length}
                {(groupes.tt || []).indexOf(s.id) >= 0 && <span style={{ color: th.warning, marginLeft: 6 }}>{"\u23F1 TT"}</span>}
              </div>
            </div>
            <RadarChart compValues={cpVals} exAbsValues={eAbsVals} exRelValues={eRelVals} size={105} dark={dark} />
            <div style={{ textAlign: "right", minWidth: 70 }}>
              <div style={{ fontFamily: MONO, fontSize: 24, fontWeight: 700, color: curNote >= 14 ? th.success : curNote >= 10 ? th.warning : th.danger }}>{curNote.toFixed(1)}<span style={{ fontSize: 11, color: th.textDim }}>/20</span></div>
              {isNorm && <div style={{ fontFamily: MONO, fontSize: 11, color: th.textDim }}>{(activeExamSettings.normGel ? "🔒 " : "") + "brut " + curBrut.toFixed(1)}</div>}
              <div style={{ fontFamily: MONO, fontSize: 12, color: th.textDim }}>{stuTot + "/" + et + " pts"}</div>
            </div>
            <div onClick={function() { if (si < students.length - 1) { setSi(si + 1); setEi(0); } }} style={{ fontSize: 18, color: si === students.length - 1 ? th.textDim : th.textMuted, cursor: "pointer", padding: "0 4px", userSelect: "none" }}>{"\u25B8"}</div>
          </div>

          {/* Competences */}
          {ft.competences && <div style={{ display: "flex", gap: 5, marginBottom: 8 }}>
            {COMPETENCES.map(function(c) { return (
              <div key={c.id} style={{ flex: 1, padding: "5px", borderRadius: th.radiusSm, border: "2px solid " + compColor(c, dark), background: compColor(c, dark) + "08", textAlign: "center" }}>
                <div style={{ fontSize: 9, color: th.textMuted, textTransform: "uppercase", letterSpacing: "0.5px", fontFamily: FONT_B }}>{c.label}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: compColor(c, dark), fontFamily: MONO }}>{cnVals[c.id]}</div>
              </div>); })}
            <button onClick={function() { setAbsents(function(p) { var n = {}; for (var k in p) n[k] = p[k]; var ak = absentKey(exam.id, s.id); if (p[ak]) { delete n[ak]; } else { n[ak] = true; } return n; }); }} style={{ padding: "4px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 10, fontWeight: 600, background: examAbsentsFlat[s.id] ? th.dangerBg : th.surface, border: "1px solid " + (examAbsentsFlat[s.id] ? th.danger + "40" : th.border), color: examAbsentsFlat[s.id] ? th.danger : th.textMuted }}>
              {examAbsentsFlat[s.id] ? "\u2717 Abs." : "Abs.?"}
            </button>
          </div>}

          {/* Malus */}
          {ft.malusAuto && showMalusBar && <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, padding: "6px 10px", borderRadius: th.radiusSm, background: hasMalus ? th.dangerBg : th.surface, border: "1px solid " + (hasMalus ? th.danger + "30" : th.border) }}>
            <span style={{ fontSize: 11, fontFamily: FONT_B, color: hasMalus ? th.danger : th.textMuted }}>
              {remCount + " remarque" + (remCount > 1 ? "s" : "")}
              {autoMalusVal > 0 && <span style={{ fontWeight: 700 }}>{" malus " + autoMalusVal + "%"}</span>}
            </span>
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 10, color: th.textMuted, fontFamily: FONT_B }}>Manuel :</span>
            <input type="number" min="0" max="100" step="1" value={manMalus}
              onChange={function(e) { var v = Math.max(0, +e.target.value || 0); setMalusManuel(function(p) { var n = {}; for (var k in p) n[k] = p[k]; n[s.id] = v; return n; }); }}
              style={{ background: th.card, border: "1px solid " + th.border, color: th.text, borderRadius: 4, width: 40, textAlign: "center", fontFamily: MONO, fontSize: 11, padding: "2px 4px", outline: "none" }} />
            <span style={{ fontSize: 10, color: th.textDim }}>%</span>
            {totalMalusVal > 0 && <span style={{ fontSize: 11, fontWeight: 700, fontFamily: MONO, color: th.danger }}>{"Total: -" + totalMalusVal + "%"}</span>}
          </div>}

          {/* TOGGLE COMMENTAIRES */}
          {!examAbsentsFlat[s.id] && (function() {
            var hasComment = !!(commentaires[s.id] && commentaires[s.id].trim());
            var hasNote = !!(notesPrivees[s.id] && notesPrivees[s.id].trim());
            var perleCount = (perles[s.id] || []).length;
            var hasContent = hasComment || hasNote || perleCount > 0;
            return (
              <div style={{ marginBottom: 6 }}>
                <button
                  onClick={function() { setShowComments(function(v) { return !v; }); }}
                  style={{ display: "flex", alignItems: "center", gap: 6, width: "100%",
                    background: "none", border: "none", cursor: "pointer", padding: "2px 0",
                    fontFamily: FONT_B, fontSize: 11, color: th.textMuted, textAlign: "left" }}>
                  <span style={{ fontSize: 10 }}>{showComments ? "\u25be" : "\u25b8"}</span>
                  <span style={{ fontWeight: 600, letterSpacing: 0.2 }}>{"Commentaires & notes"}</span>
                  {!showComments && hasContent && (
                    <span style={{ marginLeft: 4, fontSize: 10, fontWeight: 700,
                      background: th.accentBg, color: th.accent,
                      borderRadius: 8, padding: "1px 6px", border: "1px solid " + th.accent + "30" }}>
                      {[hasComment && "\ud83d\udcac", hasNote && "\ud83d\udd12", perleCount > 0 && ("\ud83d\udc8e" + perleCount)].filter(Boolean).join("  ")}
                    </span>
                  )}
                </button>
              </div>
            );
          })()}

          {/* Commentaire libre */}
          {!examAbsentsFlat[s.id] && showComments && <div style={{ marginBottom: 8 }}>
            <textarea
              value={commentaires[s.id] || ""}
              onChange={function(e) {
                var v = e.target.value;
                setCommentaires(function(p) { var n = {}; for (var k in p) n[k] = p[k]; n[s.id] = v; return n; });
              }}
              placeholder={"Commentaire pour " + s.prenom + "\u2026"}
              rows={2}
              style={{ width: "100%", background: th.card, border: "1px solid " + th.border, color: th.text, borderRadius: th.radiusSm, padding: "7px 10px", fontSize: 12, fontFamily: FONT_B, outline: "none", resize: "vertical", boxSizing: "border-box", lineHeight: 1.5 }}
            />
          </div>}

          {/* NOTE PRIVÉE */}
          {!examAbsentsFlat[s.id] && showComments && <div style={{
            marginTop: 0, marginBottom: 8,
            borderLeft: "3px solid #b45309",
            background: th.surface,
            borderRadius: th.radiusSm,
            padding: "10px 12px 10px 14px"
          }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#b45309",
              marginBottom: 6, letterSpacing: 0.3 }}>
              {"🔒 Note privée — non exportée"}
            </div>
            <textarea
              value={notesPrivees[s.id] || ""}
              onChange={function(e) {
                var val = e.target.value;
                setNotesPrivees(function(prev) {
                  var next = Object.assign({}, prev);
                  if (val === "") delete next[s.id];
                  else next[s.id] = val;
                  return next;
                });
              }}
              placeholder={"Observations personnelles, suivi, rappels…"}
              rows={3}
              style={{
                width: "100%", boxSizing: "border-box", resize: "vertical",
                background: "transparent", border: "1px solid " + th.border,
                borderRadius: th.radiusSm, color: th.text, fontFamily: FONT_B,
                fontSize: 12, padding: "6px 8px", outline: "none"
              }}
            />
          </div>}

          {/* PERLES */}
          {!examAbsentsFlat[s.id] && showComments && <div style={{
            marginBottom: 8,
            borderLeft: "3px solid #7c3aed",
            background: th.surface,
            borderRadius: th.radiusSm,
            padding: "10px 12px 10px 14px"
          }}>
            <div style={{ display: "flex", alignItems: "center",
              justifyContent: "space-between", marginBottom: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#7c3aed", letterSpacing: 0.3 }}>
                {"💎 Perles — non exportées"}
              </div>
              {!ajoutPerle && (
                <button onClick={function() { setAjoutPerle(true); }}
                  style={{ fontSize: 11, padding: "2px 8px", borderRadius: th.radiusSm,
                    border: "1px solid #7c3aed", background: "transparent",
                    color: "#7c3aed", cursor: "pointer", fontFamily: FONT_B }}>
                  {"+ Ajouter"}
                </button>
              )}
            </div>

            {(perles[s.id] || []).map(function(p) {
              return (
                <div key={p.id} style={{ display: "flex", alignItems: "flex-start",
                  gap: 8, marginBottom: 6, padding: "6px 8px",
                  background: th.card, borderRadius: th.radiusSm,
                  border: "1px solid " + th.border }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: th.text, fontStyle: "italic" }}>
                      {"“" + p.texte + "”"}
                    </div>
                    {p.contexte && (
                      <div style={{ fontSize: 10, color: th.textMuted, marginTop: 2 }}>
                        {p.contexte}
                      </div>
                    )}
                  </div>
                  <button onClick={function() {
                    setPerles(function(prev) {
                      var next = Object.assign({}, prev);
                      next[s.id] = (next[s.id] || []).filter(function(x) { return x.id !== p.id; });
                      if (next[s.id].length === 0) delete next[s.id];
                      return next;
                    });
                  }}
                    style={{ background: "none", border: "none", cursor: "pointer",
                      color: th.textMuted, fontSize: 14, padding: "0 2px",
                      lineHeight: 1, flexShrink: 0 }}>
                    {"✕"}
                  </button>
                </div>
              );
            })}

            {ajoutPerle && (
              <div style={{ marginTop: 6 }}>
                <textarea
                  autoFocus
                  value={perleTexte}
                  onChange={function(e) { setPerleTexte(e.target.value); }}
                  placeholder={"La perle exacte, entre guillemets de préférence…"}
                  rows={2}
                  style={{ width: "100%", boxSizing: "border-box", resize: "none",
                    background: "transparent", border: "1px solid " + th.border,
                    borderRadius: th.radiusSm, color: th.text, fontFamily: FONT_B,
                    fontSize: 12, padding: "6px 8px", outline: "none", marginBottom: 4 }}
                />
                <input
                  value={perleContexte}
                  onChange={function(e) { setPerleContexte(e.target.value); }}
                  placeholder={"Contexte optionnel (ex. DS3, Ex2)"}
                  style={{ width: "100%", boxSizing: "border-box",
                    background: "transparent", border: "1px solid " + th.border,
                    borderRadius: th.radiusSm, color: th.text, fontFamily: FONT_B,
                    fontSize: 11, padding: "5px 8px", outline: "none", marginBottom: 6 }}
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={function() {
                    if (!perleTexte.trim()) return;
                    var newPerle = { id: Math.random().toString(36).slice(2, 10), texte: perleTexte.trim(), contexte: perleContexte.trim() };
                    setPerles(function(prev) {
                      var next = Object.assign({}, prev);
                      next[s.id] = (next[s.id] || []).concat(newPerle);
                      return next;
                    });
                    setPerleTexte(""); setPerleContexte(""); setAjoutPerle(false);
                  }}
                    style={{ padding: "5px 14px", borderRadius: th.radiusSm, border: "none",
                      background: "#7c3aed", color: "#fff", fontFamily: FONT_B,
                      fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                    {"Ajouter"}
                  </button>
                  <button onClick={function() { setAjoutPerle(false); setPerleTexte(""); setPerleContexte(""); }}
                    style={{ padding: "5px 14px", borderRadius: th.radiusSm,
                      border: "1px solid " + th.border, background: "transparent",
                      color: th.textMuted, fontFamily: FONT_B, fontSize: 12, cursor: "pointer" }}>
                    {"Annuler"}
                  </button>
                </div>
              </div>
            )}
          </div>}

          {/* Exercise tabs */}
          <div style={{ display: "flex", gap: 3, marginBottom: 8 }}>
            {exam.exercises.map(function(x, i) {
              var sc = exerciseScore(grades, s.id, x, defaultBonusCompletConfig, activeExamSettings.clampQuestion);
              var xt = x.questions.reduce(function(ss, q) { return ss + q.items.reduce(function(si2, it) { return it.negative ? si2 : si2 + (+it.points || 0); }, 0); }, 0);
              return (
                <button key={x.id} onClick={function() { setEi(i); }} style={{ flex: 1, padding: "6px 3px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 10, fontWeight: 600, background: i === ei ? th.accent + "15" : "transparent", border: "1.5px solid " + (i === ei ? th.accent + "50" : th.border), color: i === ei ? th.accent : th.textMuted }}>
                  <div>{x.title.length > 20 ? x.title.slice(0, 18) + "\u2026" : x.title}</div>
                  <div style={{ fontSize: 9, fontFamily: MONO, opacity: 0.7 }}>{sc.earned + "/" + xt}{sc.bonus > 0 ? " 🏆" : ""}</div>
                </button>); })}
          </div>

          {/* Questions */}
          {!examAbsentsFlat[s.id] && exCur && exCur.questions.map(function(q) {
            var sc = questionScore(grades, s.id, q, activeExamSettings.clampQuestion);
            var qr = remarks[remarkKey(s.id, q.id)] || [];
            return (
              <div key={q.id} style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, marginBottom: 6, overflow: "hidden", boxShadow: th.shadow }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 10px", borderBottom: "1px solid " + th.border, background: th.surface }}>
                  <span style={{ fontWeight: 700, fontSize: 13, fontFamily: FONT }}>{"Q. " + q.label}</span>
                  {q.bonus && <span title="Question bonus" style={{ fontSize: 10, padding: "0 4px", borderRadius: 6, border: "1px solid " + th.warning + "55", background: th.warningBg, color: th.warning }}>{"\uD83C\uDF81 bonus"}</span>}
                  {ft.competences && q.competences.map(function(cid) { var c = COMPETENCES.find(function(x) { return x.id === cid; }); return c ? <span key={c.id} style={{ fontSize: 8, fontWeight: 700, padding: "0 4px", borderRadius: 6, border: "1.5px solid " + compColor(c, dark), color: compColor(c, dark), fontFamily: MONO }}>{c.short}</span> : null; })}
                  <div style={{ flex: 1 }} />
                  <AudioRecorder
                    nomDS={examNomDS}
                    studentNom={s.nom}
                    exTitle={exCur ? exCur.title : ""}
                    qLabel={q.label}
                    th={th}
                    FONT_B={FONT_B}
                    MONO={MONO}
                  />
                  <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: sc.earned === sc.total ? th.success : sc.earned > 0 ? th.warning : th.textDim }}>{sc.earned + "/" + sc.total}</span>
                </div>
                <div style={{ padding: 6 }}>
                  {q.items.map(function(it) {
                    var ch = !!grades[gradeKey(s.id, it.id)];
                    var isNeg = !!it.negative;
                    return (
                      <button key={it.id} onClick={function() { setGrades(function(p) { var n = {}; for (var k in p) n[k] = p[k]; n[gradeKey(s.id, it.id)] = !p[gradeKey(s.id, it.id)]; return n; }); }} style={{ display: "flex", alignItems: "center", gap: isMobile ? 10 : 8, width: "100%", padding: isMobile ? "14px 12px" : "11px 10px", marginBottom: 2, borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: isMobile ? 15 : 13, textAlign: "left", background: isNeg ? (ch ? th.negBg : "transparent") : (ch ? th.success + "0a" : "transparent"), border: "1.5px solid " + (isNeg ? th.negBorder : (ch ? th.success + "35" : th.border)), color: isNeg ? th.negText : (ch ? th.text : th.textMuted), WebkitTapHighlightColor: "transparent" }} onMouseEnter={!isTouch ? function() { hintTimerRef.current = setTimeout(function() { if (it.hint) setItemHintVisible(it.id); }, 200); } : undefined} onMouseLeave={!isTouch ? function() { clearTimeout(hintTimerRef.current); setItemHintVisible(null); } : undefined}>
                        <div style={{ width: isMobile ? 28 : 22, height: isMobile ? 28 : 22, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", fontSize: isMobile ? 16 : 13, fontWeight: 800, background: isNeg ? (ch ? th.negCheckBg : "transparent") : (ch ? th.success : "transparent"), border: "2px solid " + (isNeg ? th.negBorder : (ch ? th.success : th.textDim)), color: isNeg ? (ch ? th.negText : th.negBorder) : (ch ? (dark ? "#1a1814" : "#fff") : "transparent"), flexShrink: 0 }}>{isNeg ? (ch ? "\u2713" : "\u2212") : "\u2713"}</div>
                        <span style={{ flex: 1, fontWeight: 500 }}>{it.label}</span>
                        {it.hint && (
                          <span
                            onClick={isTouch ? function(e) { e.stopPropagation(); setItemHintVisible(function(prev) { return prev === it.id ? null : it.id; }); } : undefined}
                            style={{ position: "relative", display: "inline-flex", alignItems: "center", cursor: isTouch ? "pointer" : "default", flexShrink: 0 }}>
                            <span style={{ width: 15, height: 15, borderRadius: "50%", border: "1px solid " + th.accent + "88", fontSize: 9, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", color: th.accent, background: th.accentBg, userSelect: "none" }}>{"ⓘ"}</span>
                            {itemHintVisible === it.id && (
                              <span style={{ position: "absolute", bottom: "calc(100% + 6px)", right: 0, minWidth: 160, maxWidth: 260, background: th.card, border: "1px solid " + th.accent + "55", borderRadius: th.radiusSm, padding: "6px 10px", fontSize: 11, fontFamily: FONT_B, color: th.text, boxShadow: "0 4px 16px rgba(0,0,0,0.18)", zIndex: 50, lineHeight: 1.5, whiteSpace: "pre-wrap", pointerEvents: "none" }}>
                                {it.hint}
                              </span>
                            )}
                          </span>
                        )}
                        <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, color: isNeg ? th.negText : (ch ? th.success : th.textDim) }}>{it.points}</span>
                      </button>); })}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 4, marginBottom: isTouch ? 8 : 4 }}>
                    {allRemarques.map(function(rem) {
                      var act = qr.indexOf(rem.id) >= 0;
                      return <button key={rem.id} onClick={function() { setRemarks(function(p) { var k = remarkKey(s.id, q.id); var c = p[k] || []; var n = {}; for (var kk in p) n[kk] = p[kk]; n[k] = c.indexOf(rem.id) >= 0 ? c.filter(function(r) { return r !== rem.id; }) : c.concat([rem.id]); return n; }); }} style={{ padding: isMobile ? "8px 12px" : "5px 9px", borderRadius: 14, cursor: "pointer", fontFamily: FONT_B, fontSize: isMobile ? 12 : 10, fontWeight: 600, background: act ? th.warningBg : "transparent", border: "1px solid " + (act ? th.warning + "40" : th.border), color: act ? th.warning : th.textMuted }}>{rem.icon + " " + rem.label}</button>; })}
                  </div>
                  {/* Case "traitée" — visible seulement si aucun item n'est coché */}
                  <div style={{ display: "flex", gap: 4, alignItems: "center", marginTop: 4 }}>
                  {q.items.length >= 2 && (function() {
                    var positiveItems = q.items.filter(function(it) { return !it.negative; });
                    var allChecked = positiveItems.length > 0 && positiveItems.every(function(it) { return !!grades[gradeKey(s.id, it.id)]; });
                    return (
                      <button
                        onClick={function(e) {
                          e.stopPropagation();
                          setGrades(function(p) {
                            var ng = {}; for (var k in p) ng[k] = p[k];
                            positiveItems.forEach(function(it) { ng[gradeKey(s.id, it.id)] = !allChecked; });
                            return ng;
                          });
                        }}
                        title={allChecked ? "Tout décocher" : "Tout cocher"}
                        style={{
                          background: "none",
                          border: "1px solid " + th.border,
                          borderRadius: 3,
                          cursor: "pointer",
                          fontSize: 9,
                          color: allChecked ? th.success : th.textDim,
                          padding: "2px 8px",
                          fontFamily: FONT_B,
                          fontWeight: 700,
                          opacity: 0.8,
                        }}>
                        {allChecked ? "✓✓" : "☐→✓"}
                      </button>
                    );
                  })()}
                  {sc.earned === 0 && (
                    <button
                      onClick={function() {
                        var key = treatedKey(s.id, q.id);
                        setGrades(function(g) {
                          var ng = Object.assign({}, g);
                          if (ng[key]) delete ng[key]; else ng[key] = true;
                          return ng;
                        });
                      }}
                      style={{
                        padding: "2px 8px",
                        fontSize: 9,
                        borderRadius: 3,
                        cursor: "pointer",
                        border: "2px solid " + (grades[treatedKey(s.id, q.id)] ? th.warning : th.warning + "88"),
                        background: grades[treatedKey(s.id, q.id)] ? th.warning + "22" : "transparent",
                        color: grades[treatedKey(s.id, q.id)] ? th.warning : th.warning,
                        fontFamily: FONT_B,
                        fontWeight: 700,
                      }}
                    >
                      {grades[treatedKey(s.id, q.id)] ? "✓ traitée (0 pt)" : "marquer traitée"}
                    </button>
                  )}
                  </div>

                </div>
              </div>); })}

          

          {/* Bottom nav — navigation par exercice avec wrap vers élève suivant/précédent */}
          <div style={{ display: "flex", gap: 6, marginTop: 12, position: "sticky", bottom: isMobile ? "calc(64px + env(safe-area-inset-bottom))" : 8 }}>
            <button onClick={function() {
              if (ei > 0) {
                setEi(ei - 1);
              } else if (si > 0) {
                setSi(si - 1);
                setEi(exam.exercises.length - 1);
              }
              if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
            }} style={{ flex: 1, padding: isMobile ? "16px" : "14px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: isMobile ? 14 : 13, fontWeight: 700, background: th.card, border: "1px solid " + th.border, color: (si === 0 && ei === 0) ? th.textDim : th.text, boxShadow: th.shadow }}>{"◄ Ex. pr\u00E9c."}</button>
            <button onClick={function() {
              if (ei < exam.exercises.length - 1) {
                setEi(ei + 1);
              } else if (si < students.length - 1) {
                setSi(si + 1);
                setEi(0);
              }
              if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
            }} style={{ flex: 1, padding: isMobile ? "16px" : "14px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: isMobile ? 14 : 13, fontWeight: 700, background: th.accent, border: "none", color: "#fff", boxShadow: th.shadow }}>{"Ex. suiv. \u25BA"}</button>
          </div>
        </div>}




        {/* ═══ STATS ═══ */}
        {mode === "stats" && exam && <div style={{ maxWidth: 760, margin: "0 auto" }}>
          <div style={{ display: "flex", gap: 4, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
            {statGroups.length > 1 && statGroups.map(function(g) { return (
              <button key={g.id} onClick={function() { setStatGroup(g.id); }} style={{ padding: "4px 10px", borderRadius: 12, cursor: "pointer", fontFamily: FONT_B, fontSize: 10, fontWeight: 700, background: statGroup === g.id ? th.accent + "18" : "transparent", border: "1px solid " + (statGroup === g.id ? th.accent + "40" : th.border), color: statGroup === g.id ? th.accent : th.textMuted }}>
                {g.label}
              </button>); })}
            <div style={{ flex: 1 }} />
            {["general", "exercices", "classement", "progression"].map(function(t) { return (
              <button key={t} onClick={function() { setTab(t); }} style={{ padding: "6px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 600, background: tab === t ? th.accent + "18" : "transparent", border: "1px solid " + (tab === t ? th.accent + "40" : th.border), color: tab === t ? th.accent : th.textMuted }}>{t === "general" ? "G\u00E9n\u00E9ral" : t === "exercices" ? "Exercices" : t === "classement" ? "Classement" : "Progression"}</button>); })}
          </div>

          {tab === "general" && <div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 5, marginBottom: 8 }}>
            {[{ l: "Moy", v: statMoy, c: th.accent }, { l: "Méd", v: statMed, c: th.violet }, { l: "Min", v: statMin, c: th.danger }, { l: "Max", v: statMax, c: th.success }, { l: "σ", v: statSigma, c: th.textMuted }].map(function(x) { return (
                <div key={x.l} style={{ background: th.card, borderRadius: th.radiusSm, border: "1px solid " + th.border, padding: "7px 5px", textAlign: "center", boxShadow: th.shadow }}>
                  <div style={{ fontSize: 9, color: th.textMuted, fontFamily: FONT_B }}>{x.l}</div>
                  <div style={{ fontSize: 18, fontWeight: 800, fontFamily: MONO, color: x.c }}>{x.v.toFixed(1)}<span style={{ fontSize: 9, color: th.textDim }}>/20</span></div>
                </div>); })}
            </div>
            <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 12, marginBottom: 8, boxShadow: th.shadow }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, fontFamily: FONT }}>{"Distribution /20" + (isNorm ? " (norm.)" : "")}</div>
              <Histo bins={Array.from({ length: 21 }, function(_, i) {
                return { note: i, count: statNotes.filter(function(nn) { return Math.min(20, Math.floor(nn)) === i; }).length };
              })} colorFn={function(nn) { return nn < 8 ? th.danger + "aa" : nn < 12 ? th.warning + "aa" : th.success + "aa"; }} th={th}
                moyLine={statMoy} medLine={statMed} />
            </div>
            {ft.competences && <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 12, boxShadow: th.shadow }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, fontFamily: FONT }}>{"Comp\u00E9tences"}</div>
              {COMPETENCES.map(function(c) {
                var tp = 0, ep = 0;
                exam.exercises.forEach(function(ex) { ex.questions.forEach(function(q) { if (q.competences.indexOf(c.id) < 0) return; q.items.forEach(function(it) { if (it.negative) return; var pts = +it.points || 0; tp += pts * filteredCorriges.length; filteredCorriges.forEach(function(ss) { if (grades[ss.id + "__" + it.id]) ep += pts; }); }); }); });
                var pct = tp > 0 ? (ep / tp) * 100 : 0;
                return (
                  <div key={c.id} style={{ marginBottom: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2, fontFamily: FONT_B }}>
                      <span style={{ color: compColor(c, dark), fontWeight: 600 }}>{c.label}</span>
                      <span style={{ fontFamily: MONO, color: th.textMuted }}>{pct.toFixed(0) + "%"}</span>
                    </div>
                    <PBar value={pct} max={100} color={compColor(c, dark)} th={th} />
                  </div>); })}
            </div>}
          </div>}
          {tab === "exercices" && exam.exercises.map((exx, i) => {
            const exT = exx.questions.reduce((s, q) =>
              s + (q.items || []).reduce((si2, it) => it.negative ? si2 : si2 + (parseFloat(it.points) || 0), 0), 0);
            const enotes = filteredCorriges
              .map(s => exerciseScore(grades, s.id, exx).earned)
              .sort((a, b) => a - b);
            const copies = filteredCorriges.filter(s =>
              exx.questions.some(q =>
                !!grades[treatedKey(s.id, q.id)] ||
                (q.items || []).some(it => grades[gradeKey(s.id, it.id)])
              )
            ).length;
            const emoy = enotes.length ? enotes.reduce((a, b) => a + b, 0) / enotes.length : 0;
            const bins = Array.from({ length: Math.ceil(exT) + 1 }, (_, j) => ({ note: j, count: 0 }));
            filteredCorriges.forEach(s => {
              const sc = exerciseScore(grades, s.id, exx).earned;
              bins[Math.min(bins.length - 1, Math.floor(sc))].count++;
            });
            const qStats = exx.questions.map(q => {
              const tot = (q.items || []).reduce((s, it) => it.negative ? s : s + (parseFloat(it.points) || 0), 0);
              let nb = 0, obt = 0;
              for (const ss of filteredCorriges) {
                const qTraitee = !!grades[treatedKey(ss.id, q.id)]
                  || (q.items || []).some(it => grades[gradeKey(ss.id, it.id)]);
                if (qTraitee) {
                  nb++;
                  for (const it of (q.items || []))
                    if (!it.negative && grades[gradeKey(ss.id, it.id)]) obt += parseFloat(it.points) || 0;
                }
              }
              const n = filteredCorriges.length;
              const tauxTraitement = n > 0 ? (nb / n) * 100 : 0;
              const tauxReussite   = nb > 0 && tot > 0 ? (obt / (nb * tot)) * 100 : 0;
              return {
                q, tot, nb,
                tauxTraitement,
                tauxReussite,
                difficile: tauxTraitement < activeExamSettings.seuilDifficile,
                piege: tauxTraitement >= 50 && tauxReussite < activeExamSettings.seuilPiege,
              };
            });
            return (
              <div key={exx.id} style={{ background: th.card, borderRadius: th.radius, border: `1px solid ${th.border}`, padding: 12, marginBottom: 8, boxShadow: th.shadow }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, fontFamily: FONT }}>{exx.title}</span>
                  <span style={{ fontFamily: MONO, fontSize: 10, color: th.textMuted }}>{"/" + exT}</span>
                  <div style={{ flex: 1 }} />
                  <span style={{ fontSize: 10, color: th.textMuted, fontFamily: FONT_B }}>{copies + " copies"}</span>
                </div>
                <div style={{ display: "flex", gap: 10, marginBottom: 6, fontSize: 11, fontFamily: FONT_B }}>
                  <span>Moy: <b style={{ fontFamily: MONO, color: th.accent }}>{emoy.toFixed(1)}</b></span>
                  <span>Min: <b style={{ fontFamily: MONO, color: th.danger }}>{enotes[0] != null ? enotes[0].toFixed(1) : "—"}</b></span>
                  <span>Max: <b style={{ fontFamily: MONO, color: th.success }}>{enotes[enotes.length - 1] != null ? enotes[enotes.length - 1].toFixed(1) : "—"}</b></span>
                </div>
                <Histo bins={bins} th={th} />
                <div style={{ marginTop: 8 }}>
                  <div style={{ display: "flex", gap: 16, fontSize: 9, fontWeight: 600,
                      color: th.textMuted, marginBottom: 3, fontFamily: FONT_B }}>
                    <span style={{ minWidth: 28 }}></span>
                    <span style={{ flex: 1 }}>Traitement (% classe)</span>
                    <span style={{ flex: 1 }}>Réussite (parmi traités)</span>
                  </div>
                  {qStats.map((qs, j) => (
                    <div key={j} style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 3 }}>
                      <span style={{ fontWeight: (qs.difficile || qs.piege) ? 700 : 500, fontSize: 10, minWidth: 28,
                          color: qs.difficile ? th.danger : qs.piege ? th.warning : th.text, fontFamily: FONT_B }}>
                        {"Q." + qs.q.label}{ft.questionPiege && qs.piege ? " ⚠️" : ""}
                      </span>
                      {/* Barre traitement — rouge si question difficile */}
                      <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 3 }}>
                        <PBar value={qs.tauxTraitement} max={100}
                          color={qs.difficile ? th.danger : qs.piege ? th.warning : th.textMuted} h={5} th={th} />
                        <span style={{ fontFamily: MONO, fontSize: 9,
                            color: qs.difficile ? th.danger : th.textMuted, minWidth: 26, textAlign: "right" }}>
                          {qs.tauxTraitement.toFixed(0) + "%"}
                        </span>
                      </div>
                      {/* Barre réussite — colorée selon le score */}
                      <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 3 }}>
                        <PBar value={qs.tauxReussite} max={100}
                          color={qs.tauxReussite < 33 ? th.danger : qs.tauxReussite < 66 ? th.warning : th.success}
                          h={5} th={th} />
                        <span style={{ fontFamily: MONO, fontSize: 9, color: th.textMuted,
                            minWidth: 26, textAlign: "right" }}>
                          {qs.tauxReussite.toFixed(0) + "%"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}


        {tab === "classement" && (function() {
          var withNotes = filteredCorriges.map(function(ss) { return { student: ss, note20: getNote20(ss.id) }; });
          var byNote = withNotes.slice().sort(function(a, b) { return b.note20 - a.note20; });
          var rangMap2 = {}; var rr = 1;
          byNote.forEach(function(r, i) { if (i > 0 && r.note20 < byNote[i-1].note20) rr = i + 1; rangMap2[r.student.id] = rr; });
          var sorted = withNotes.slice().sort(csortMode === "alpha"
            ? function(a, b) { var na = (a.student.nom + a.student.prenom).toLowerCase(); var nb = (b.student.nom + b.student.prenom).toLowerCase(); return na < nb ? -1 : na > nb ? 1 : 0; }
            : function(a, b) { return b.note20 - a.note20; });
          return (
            <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 12, boxShadow: th.shadow }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, fontFamily: FONT, flex: 1 }}>{"Classement (" + filteredCorriges.length + " \u00E9l.)"}</div>
                {["rang", "alpha"].map(function(m) { return (
                  <button key={m} onClick={function() { setCsortMode(m); }}
                    style={{ padding: "3px 9px", borderRadius: 10, cursor: "pointer", fontFamily: FONT_B, fontSize: 10, fontWeight: 600, background: csortMode === m ? th.accent + "18" : "transparent", border: "1px solid " + (csortMode === m ? th.accent + "40" : th.border), color: csortMode === m ? th.accent : th.textMuted }}>
                    {m === "rang" ? "Par rang" : "A \u2192 Z"}
                  </button>); })}
              </div>
              {sorted.map(function(r, i) {
                var rang2 = rangMap2[r.student.id];
                var cn2 = notesParCompetence(grades, r.student.id, exam, activeExamSettings.seuilsComp);
                var exVals = exam.exercises.map(function(ex) { var s = exerciseScore(grades, r.student.id, ex); return s.total > 0 ? s.earned / s.total : 0; });
                return (
                  <div key={r.student.id} style={{ display: "flex", alignItems: "center", gap: 5, padding: "5px 2px", borderBottom: i < sorted.length - 1 ? "1px solid " + th.border : "none" }}>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: th.textDim, minWidth: 18, textAlign: "right" }}>{rang2}</span>
                    <MiniRadarEx values={exVals} size={30} dark={dark} />
                    <span style={{ flex: 1, fontSize: 11, fontWeight: 500, fontFamily: FONT_B }}>{r.student.prenom} <span style={{ fontVariant: "small-caps" }}>{r.student.nom}</span></span>
                    <div style={{ display: "flex", gap: 1 }}>
                      {COMPETENCES.map(function(c) { return <span key={c.id} style={{ fontSize: 7, fontWeight: 700, padding: "0 3px", borderRadius: 2, background: compColor(c, dark) + "15", color: compColor(c, dark), fontFamily: MONO }}>{cn2[c.id]}</span>; })}
                    </div>
                    <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, minWidth: 34, textAlign: "right", color: r.note20 < 8 ? th.danger : r.note20 < 12 ? th.warning : th.success }}>{r.note20.toFixed(1)}</span>
                  </div>
                );
              })}
            </div>
          );
        })()}
        {tab === "progression" && (function() {
          if (!synthese.length) return (
            <div style={{ textAlign: "center", padding: 40, color: th.textMuted, fontFamily: FONT_B, fontSize: 13 }}>
              {"Aucune donnée de progression. Utilisez la Synthèse multi-DS dans l'onglet Export pour alimenter cet historique."}
            </div>
          );
          // Élèves ayant au moins une entrée dans synthese
          var progStudents = students.filter(function(s) {
            return synthese.some(function(r) { return r.studentId === s.id; });
          });
          var selId = progressionStudentId || (progStudents[0] ? progStudents[0].id : null);
          // Données de l'élève sélectionné : une entrée par DS (trié par date)
          var examIds = [];
          var sansDate = [];
          trierParDate(synthese, function(r) { return r.dsDate; }).forEach(function(r) {
            if (examIds.indexOf(r.examId) >= 0) return;
            examIds.push(r.examId);
            if (!dateIsoDepuisSaisie(r.dsDate)) sansDate.push(r.dsNom || "DS sans nom");
          });
          var progData = examIds.map(function(eid) {
            var rowEleve = synthese.find(function(r) { return r.examId === eid && r.studentId === selId; });
            var rowsDS = synthese.filter(function(r) { return r.examId === eid; });
            var moyBrute = rowsDS.length ? rowsDS.reduce(function(s, r) { return s + (r.noteBrute || 0); }, 0) / rowsDS.length : null;
            var moyNorm = rowsDS.length ? rowsDS.reduce(function(s, r) { return s + (r.noteNorm || 0); }, 0) / rowsDS.length : null;
            var dsNom = rowsDS[0] ? (rowsDS[0].dsNom || eid) : eid;
            return {
              dsNom: dsNom,
              noteEleve: rowEleve ? (progressionShowNorm ? rowEleve.noteNorm : rowEleve.noteBrute) : null,
              moyClasse: progressionShowNorm ? moyNorm : moyBrute,
            };
          });
          return (
            <div>
              {/* Sélecteur élève + toggle */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <select value={selId || ""} onChange={function(e) { setProgressionStudentId(e.target.value); }}
                  style={{ flex: 1, minWidth: 160, padding: "5px 8px", borderRadius: th.radiusSm, border: "1px solid " + th.border, background: th.card, color: th.text, fontFamily: FONT_B, fontSize: 12 }}>
                  {progStudents.map(function(s) { return (
                    <option key={s.id} value={s.id}>{s.nom + " " + s.prenom}</option>
                  ); })}
                </select>
                <button onClick={function() { setProgressionShowNorm(function(v) { return !v; }); }}
                  style={{ padding: "5px 12px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 600, background: progressionShowNorm ? th.accent + "18" : "transparent", border: "1px solid " + (progressionShowNorm ? th.accent + "40" : th.border), color: progressionShowNorm ? th.accent : th.textMuted }}>
                  {progressionShowNorm ? "Normalisée" : "Brute"}
                </button>
                {["courbe", "radar"].map(function(m) { return (
                  <button key={m} onClick={function() { setProgressionViewMode(m); }}
                    style={{ padding: "5px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, background: progressionViewMode === m ? th.accent + "18" : "transparent", border: "1px solid " + (progressionViewMode === m ? th.accent + "40" : th.border), color: progressionViewMode === m ? th.accent : th.textMuted }}>
                    {m === "courbe" ? "📈" : "🕸️"}
                  </button>); })}
              </div>
              {/* Graphe */}
              <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: 12, boxShadow: th.shadow }}>
                {progressionViewMode === "radar" && progData.length <= 8
                  ? <ProgressionRadar data={progData} th={th} />
                  : progressionViewMode === "radar"
                    ? <div style={{ textAlign: "center", padding: 16, color: th.textMuted, fontFamily: FONT_B, fontSize: 11 }}>{"Trop de DS pour un radar (> 8) — affichage en courbe."}<br /><ProgressionChart data={progData} th={th} /></div>
                    : <ProgressionChart data={progData} th={th} />
                }
              </div>
              {sansDate.length > 0 && <div style={{ marginTop: 6, fontSize: 11, color: th.warning, fontFamily: FONT_B }}>
                {"⚠ Sans date lisible, placé(s) en fin : " + sansDate.join(", ") + " — renseignez la date puis ajoutez de nouveau le DS à la synthèse."}
              </div>}
            </div>
          );
        })()}
        </div>}

        {/* ═══ VUE D'ENSEMBLE ═══ */}
        {mode === "overview" && (function() {
          if (!exam) return <div style={{ textAlign: "center", padding: 40, color: th.textMuted, fontFamily: FONT_B }}>{"Créez d'abord un devoir dans l'onglet Préparation."}</div>;
          return (
            <OverviewTab
              exam={exam}
              students={students}
              grades={grades}
              absents={examAbsentsFlat}
              th={th}
              FONT={FONT}
              FONT_B={FONT_B}
              MONO={MONO}
              onNavigate={function(studentIdx, exIdx) { setSi(studentIdx); setEi(exIdx); setMode("correct"); }}
            />
          );
        })()}

        {/* ═══ AIDE ═══ */}
        {mode === "aide" && <HelpTab th={th} FONT={FONT} FONT_B={FONT_B} MONO={MONO} />}

        {/* ═══ SAUVEGARDE ═══ */}
        {mode === "sauvegarde" && <SauvegardeTab
          th={th} FONT={FONT} FONT_B={FONT_B}
          exportOpen={exportOpen} setExportOpen={setExportOpen}
          githubPat={githubPat} githubRepo={githubRepo}
          githubSave={syncHook.push} githubLoad={syncHook.pull}
          syncLoading={syncHook.status === "pushing" || syncHook.status === "pulling"}
          syncStatus={
            syncHook.status === "error" ? "❌ " + syncHook.error :
            syncHook.status === "synced" && syncHook.lastSyncAt ? "✅ Synchronisé à " + syncHook.lastSyncAt.toLocaleTimeString("fr-FR") :
            ""
          }
          syncDate={syncHook.lastSyncAt ? syncHook.lastSyncAt.toLocaleString("fr-FR") : ""}
          syncDailySnapshot={syncDailySnapshot} setSyncDailySnapshot={setSyncDailySnapshot}
          loadSnapshotList={loadSnapshotList} snapshotLoading={snapshotLoading}
          onFullBackup={saveFullBackup}
          onOpenRestore={function() { backupFileRef.current && backupFileRef.current.click(); }}
          backupBusy={backupBusy}
          linkedFileSupported={isFileLinkSupported()}
          linkedFileName={linkedFileName}
          linkedFilePerm={linkedFilePerm}
          linkedFileBusy={linkedFileBusy}
          onLinkFile={linkFile}
          onUnlinkFile={unlinkFile}
          onReauthorize={reauthorizeLinkedFile}
          syncBackend={syncBackend}
          syncConfigured={syncConfigured}
          sycomore={{
            sycomoreUrl: sycomoreUrl, setSycomoreUrl: setSycomoreUrl,
            sycomoreUser: sycomoreUser, setSycomoreUser: setSycomoreUser,
            sycomoreToken: sycomoreToken,
            sycomorePass: sycomorePass, setSycomorePass: setSycomorePass,
            sycomoreLogin: sycomoreLogin,
            sycomoreBusy: sycomoreBusy, sycomoreMsg: sycomoreMsg,
            sycomoreClasses: sycomoreClasses, sycomoreChargerClasses: sycomoreChargerClasses,
            sycomoreClasseId: sycomoreClasseId, setSycomoreClasseId: setSycomoreClasseId,
            sycomoreImporterPack: sycomoreImporterPack,
            sycomoreImporterClasse: sycomoreImporterClasse,
            sycomoreFusionPlan: sycomoreFusionPlan,
            sycomoreValiderFusion: sycomoreValiderFusion,
            sycomoreAnnulerFusion: function() { setSycomoreFusionPlan(null); },
            sycomoreAppariement: sycomoreAppariement,
            sycomoreMap: sycomoreMap,
            sycomoreTrousseauActif: sycomoreTrousseauActif,
            sycomoreTrousseauPack: sycomoreTrousseauPack,
            trousseauPhraseInput: trousseauPhraseInput, setTrousseauPhraseInput: setTrousseauPhraseInput,
            trousseauDeverrouillageBusy: trousseauDeverrouillageBusy,
            sycomoreDeverrouillerTrousseau: sycomoreDeverrouillerTrousseau,
            sycomoreDefinirMapping: sycomoreDefinirMapping,
            profilsDistants: profilsDistants, profilsDistantsBusy: profilsDistantsBusy,
            sycomoreChercherProfilsDistants: sycomoreChercherProfilsDistants,
            rejoindreProfilDistant: rejoindreProfilDistant,
            sycomorePousserSynthese: sycomorePousserSynthese,
            students: students,
            examNomDS: examNomDS,
          }}
        />}
       

        {/* ═══ EXPORT ═══ */}
        {mode === "export" && exam && <ExportTab
          th={th} FONT={FONT} FONT_B={FONT_B} MONO={MONO}
          exam={exam} et={et}
          examNomDS={examNomDS} examDateDS={examDateDS}
          presents={presents} corriges={corriges}
          students={students} grades={grades} remarks={remarks} absents={examAbsentsFlat}
          exams={exams} absentsAll={absents} groupes={groupes} allRemarquesBase={allRemarquesBase}
          seuils={activeExamSettings.seuilsComp} seuilDifficile={activeExamSettings.seuilDifficile} seuilReussite={activeExamSettings.seuilReussite} seuilPiege={activeExamSettings.seuilPiege} bonusCompletConfig={activeExamSettings.bonusCompletConfig} clampQuestion={activeExamSettings.clampQuestion}
          features={ft}
          malusPaliers={activeExamSettings.malusPaliers} malusManuel={malusManuel}
          commentaires={commentaires} allRemarques={allRemarques}
          htmlConfig={htmlConfig} setHtmlConfig={setHtmlConfig} htmlStudentId={htmlStudentId}
          soundLinksEnabled={soundLinksEnabled} soundBaseUrl={soundBaseUrl} soundAudioExt={soundAudioExt}
          gabaritTex={gabaritTex} setGabaritTex={setGabaritTex}
          etablissement={etablissement}
          synthese={synthese}
          exportOpen={exportOpen} setExportOpen={setExportOpen}
          activeExamId={activeExamId}
          commentaireDS={commentaireDS} setCommentaireDS={setCommentaireDS}
          rapportClasseConfig={rapportClasseConfig} setRapportClasseConfig={setRapportClasseConfig}
          githubPat={githubPat} githubRepo={githubRepo}
          githubSave={syncHook.push} githubLoad={syncHook.pull}
          syncLoading={syncHook.status === "pushing" || syncHook.status === "pulling"}
          syncStatus={
            syncHook.status === "error" ? "❌ " + syncHook.error :
            syncHook.status === "synced" && syncHook.lastSyncAt ? "✅ Synchronisé à " + syncHook.lastSyncAt.toLocaleTimeString("fr-FR") :
            ""
          }
          syncDate={syncHook.lastSyncAt ? syncHook.lastSyncAt.toLocaleString("fr-FR") : ""}
          syncDailySnapshot={syncDailySnapshot} setSyncDailySnapshot={setSyncDailySnapshot}
          loadSnapshotList={loadSnapshotList} snapshotLoading={snapshotLoading}
          getNote20={getNote20} getBrut20={getBrut20}
          exportCSV={exportCSV}
          nomFichierSynthese={nomFichierSynthese}
          exporterVersSynthese={exporterVersSynthese}
          retirerDsSynthese={retirerDsSynthese}
          telechargerSynthese={telechargerSynthese}
          onFullBackup={saveFullBackup}
          onOpenRestore={function() { backupFileRef.current && backupFileRef.current.click(); }}
          backupBusy={backupBusy}
        />}
        {mode === "export" && !exam && <div style={{ textAlign: "center", padding: 40, color: th.textMuted }}>{"Créez d'abord un devoir dans l'onglet Préparation."}</div>}
        {mode === "accueil" && (
          <AccueilTab
            th={th} FONT_B={FONT_B} MONO={MONO}
            profiles={profiles}
            activeProfileId={activeProfileId}
            PROFILE_COLORS={PROFILE_COLORS}
            exams={exams}
            students={students}
            grades={grades}
            perles={perles}
            setMode={setMode}
            switchProfile={switchProfile}
            setShowProfileMenu={setShowProfileMenu}
            setActiveExamId={setActiveExamId}
            askConfirm={askConfirm}
            onChangelog={function() {
              if (!changelogText) {
                fetch(process.env.PUBLIC_URL + "/CHANGELOG.md").then(function(r) { return r.text(); }).then(function(t) { setChangelogText(t); }).catch(function() { setChangelogText("_(changelog non disponible)_"); });
              }
              setShowApropos(true);
              setShowChangelog(true);
            }}
            onFullBackup={saveFullBackup}
            onOpenRestore={function() { backupFileRef.current && backupFileRef.current.click(); }}
            backupBusy={backupBusy}
            linkedFileSupported={isFileLinkSupported()}
            linkedFileName={linkedFileName}
            linkedFilePerm={linkedFilePerm}
            onLinkFile={linkFile}
            onUnlinkFile={unlinkFile}
            onReauthorize={reauthorizeLinkedFile}
          />
        )}

        </main>
        )}
        </div>
      </div>

      {showMore && <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={function() { setShowMore(false); }} />}

{/* MODAL RESTAURATION BACKUP COMPLET (multi-profils) */}
{backupRestoreModal && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 240, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={function() { setBackupRestoreModal(null); }}>
  <div style={{ background: th.card, borderRadius: 12, border: "1px solid " + th.border, padding: "24px 28px", width: 420, maxWidth: "95vw", boxShadow: "0 8px 32px rgba(0,0,0,0.25)", fontFamily: FONT_B }} onClick={function(e) { e.stopPropagation(); }}>
    <div style={{ fontSize: 16, fontWeight: 700, color: th.text, marginBottom: 8 }}>{"💾 Restaurer une sauvegarde"}</div>
    <div style={{ fontSize: 12, color: th.textMuted, marginBottom: 8 }}>{backupRestoreModal.validation.summary.profileCount + " profil(s) dans le fichier."}</div>
    <ul style={{ fontSize: 12, margin: "6px 0 10px", paddingLeft: 18, color: th.text }}>
      {backupRestoreModal.validation.summary.profiles.map(function(p, i) {
        return <li key={i}>{p.name + " "}{p.empty ? "(vide)" : "(" + p.dsCount + " DS)"}</li>;
      })}
    </ul>
    {backupRestoreModal.validation.warnings.length > 0 && (
      <div style={{ fontSize: 11, color: th.warning, background: th.warningBg, padding: "6px 10px", borderRadius: th.radiusSm, border: "1px solid " + th.warning + "33", marginBottom: 10 }}>
        {"⚠ " + backupRestoreModal.validation.warnings.join(" ")}
      </div>
    )}
    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12, color: th.text, margin: "8px 0", cursor: "pointer" }}>
      <input type="radio" name="restoreMode" checked={restoreMode === "replace"} onChange={function() { setRestoreMode("replace"); }} style={{ marginTop: 2 }} />
      <span><strong>{"Remplacer tout"}</strong>{" — efface les profils actuels."}</span>
    </label>
    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12, color: th.text, margin: "8px 0", cursor: "pointer" }}>
      <input type="radio" name="restoreMode" checked={restoreMode === "merge"} onChange={function() { setRestoreMode("merge"); }} style={{ marginTop: 2 }} />
      <span><strong>{"Fusionner"}</strong>{" — le fichier écrase les profils de même identifiant ; les profils locaux absents du fichier sont conservés."}</span>
    </label>
    <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
      <button onClick={function() { setBackupRestoreModal(null); }} style={{ padding: "7px 14px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, background: "transparent", border: "1px solid " + th.border, color: th.textMuted }}>{"Annuler"}</button>
      <button onClick={confirmRestore} style={{ padding: "7px 14px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.accent, border: "none", color: "#fff" }}>{"Restaurer"}</button>
    </div>
  </div>
</div>}

{/* MODAL RESTAURATION SNAPSHOT */}
{showRestoreModal && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 240, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={function() { setShowRestoreModal(false); setRestoreConfirm(null); }}>
  <div style={{ background: th.card, borderRadius: 12, border: "1px solid " + th.border, padding: "24px 28px", width: 400, maxWidth: "95vw", boxShadow: "0 8px 32px rgba(0,0,0,0.25)", fontFamily: FONT_B }} onClick={function(e) { e.stopPropagation(); }}>
    <div style={{ fontSize: 16, fontWeight: 700, color: th.text, marginBottom: 12 }}>{"🕐 Restaurer un snapshot"}</div>
    {snapshotList.length === 0
      ? <div style={{ fontSize: 12, color: th.textMuted }}>{"Aucun snapshot disponible."}</div>
      : <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {snapshotList.map(function(item) {
            var isConfirming = restoreConfirm === item.slug;
            return (
              <div key={item.slug} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", background: th.surface, borderRadius: th.radiusSm, border: "1px solid " + th.border }}>
                <div style={{ fontSize: 12, color: th.text, fontWeight: 600 }}>{item.slug}</div>
                {isConfirming
                  ? <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={function() { restoreFromSnapshot(item.slug); }} style={{ padding: "4px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 700, background: th.danger, border: "none", color: "#fff" }}>{"Confirmer"}</button>
                      <button onClick={function() { setRestoreConfirm(null); }} style={{ padding: "4px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, background: "transparent", border: "1px solid " + th.border, color: th.textMuted }}>{"Annuler"}</button>
                    </div>
                  : <button onClick={function() { setRestoreConfirm(item.slug); }} style={{ padding: "4px 10px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 700, background: th.accentBg, border: "1px solid " + th.accent + "40", color: th.accent }}>{"Restaurer"}</button>
                }
              </div>
            );
          })}
        </div>
    }
    <button onClick={function() { setShowRestoreModal(false); setRestoreConfirm(null); }} style={{ marginTop: 14, display: "block", width: "100%", padding: "7px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, background: "transparent", border: "1px solid " + th.border, color: th.textMuted }}>{"Fermer"}</button>
  </div>
</div>}


{showLayoutModal && (function() {
  var BLOC_LABELS = {
    stats:   "Stats élève / classe",
    starMap: "✦ Carte Stellaire",
  };
  var BLOC_ACTIF = {
    stats:   true,
    starMap: !!htmlConfig.starMap,
  };
  var order  = (htmlConfig.blockOrder  && htmlConfig.blockOrder.length)  ? htmlConfig.blockOrder  : DEFAULT_HTML_CONFIG.blockOrder;
  var layout = htmlConfig.blockLayout || DEFAULT_HTML_CONFIG.blockLayout;

  function moveBloc(idx, dir) {
    var o = order.slice();
    var target = idx + dir;
    if (target < 0 || target >= o.length) return;
    var tmp = o[idx]; o[idx] = o[target]; o[target] = tmp;
    setHtmlConfig(Object.assign({}, htmlConfig, { blockOrder: o }));
  }

  function toggleLayout(key) {
    var next = (layout[key] === "half") ? "full" : "half";
    setHtmlConfig(Object.assign({}, htmlConfig, {
      blockLayout: Object.assign({}, DEFAULT_HTML_CONFIG.blockLayout, layout, { [key]: next }),
    }));
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 220, display: "flex", alignItems: "center", justifyContent: "center" }}
      onClick={function() { setShowLayoutModal(false); }}>
      <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, padding: "20px 24px", width: 320, boxShadow: "0 8px 32px rgba(0,0,0,0.25)" }}
        onClick={function(e) { e.stopPropagation(); }}>
        <div style={{ fontSize: 14, fontWeight: 700, fontFamily: FONT, color: th.text, marginBottom: 16 }}>{"⊞ Mise en page du rapport"}</div>
        {order.map(function(key, i) {
          var actif = !!BLOC_ACTIF[key];
          var isHalf = layout[key] === "half";
          return (
            <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: "1px solid " + th.border + "55", opacity: actif ? 1 : 0.38 }}>
              {/* Boutons ▲▼ */}
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <button onClick={function() { moveBloc(i, -1); }} disabled={i === 0}
                  style={{ fontSize: 9, lineHeight: 1, padding: "2px 5px", border: "1px solid " + th.border, borderRadius: 3, background: th.surface, color: th.text, cursor: i === 0 ? "default" : "pointer", opacity: i === 0 ? 0.25 : 1 }}>{"▲"}</button>
                <button onClick={function() { moveBloc(i, 1); }} disabled={i === order.length - 1}
                  style={{ fontSize: 9, lineHeight: 1, padding: "2px 5px", border: "1px solid " + th.border, borderRadius: 3, background: th.surface, color: th.text, cursor: i === order.length - 1 ? "default" : "pointer", opacity: i === order.length - 1 ? 0.25 : 1 }}>{"▼"}</button>
              </div>
              {/* Libellé */}
              <span style={{ flex: 1, fontSize: 12, color: th.text, fontFamily: FONT_B }}>{BLOC_LABELS[key] || key}</span>
              {/* Toggle Plein / Demi */}
              <div style={{ display: "flex", borderRadius: 4, overflow: "hidden", border: "1px solid " + th.border }}>
                <button onClick={function() { if (isHalf && actif) toggleLayout(key); }}
                  style={{ padding: "3px 10px", fontSize: 11, fontWeight: !isHalf ? 700 : 400, background: !isHalf ? th.accent : th.surface, color: !isHalf ? "#fff" : th.textMuted, border: "none", cursor: (isHalf && actif) ? "pointer" : "default" }}>{"Plein"}</button>
                <button onClick={function() { if (!isHalf && actif) toggleLayout(key); }}
                  style={{ padding: "3px 10px", fontSize: 11, fontWeight: isHalf ? 700 : 400, background: isHalf ? th.accent : th.surface, color: isHalf ? "#fff" : th.textMuted, border: "none", cursor: (!isHalf && actif) ? "pointer" : "default" }}>{"Demi"}</button>
              </div>
            </div>
          );
        })}
        <div style={{ fontSize: 10, color: th.textDim, fontFamily: FONT_B, marginTop: 12, lineHeight: 1.5 }}>
          {"Les autres blocs (Compétences, Commentaire, Histogramme, Exercices) s'affichent dans un ordre fixe sous ces deux blocs."}
        </div>
        <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
          <button
            onClick={function() { setShowLayoutModal(false); setSettingsTab("export"); setShowSettings(true); }}
            style={{ flex: 1, padding: "8px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 600, background: th.surface, border: "1px solid " + th.border, color: th.textMuted }}>
            {"⚙ Réglages export"}
          </button>
          <button onClick={function() { setShowLayoutModal(false); }}
            style={{ flex: 1, padding: "8px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 600, background: th.accent, border: "none", color: "#fff" }}>
            {"Fermer"}
          </button>
        </div>
      </div>
    </div>
  );
})()}

{/* MODAL CONFLIT DE SYNCHRONISATION */}
{showConflictModal && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 250, display: "flex", alignItems: "center", justifyContent: "center" }}>
  <div style={{ background: th.card, borderRadius: 12, border: "1px solid " + th.border, padding: "24px 28px", width: 440, maxWidth: "95vw", boxShadow: "0 8px 32px rgba(0,0,0,0.3)", fontFamily: FONT_B }}>
    <div style={{ fontSize: 18, fontWeight: 700, color: th.danger, marginBottom: 8 }}>{"⚠ Conflit de synchronisation"}</div>
    <div style={{ fontSize: 12, color: th.textMuted, lineHeight: 1.6, marginBottom: 16 }}>{"Les deux versions ont été modifiées depuis la dernière synchronisation. Choisissez quelle version conserver."}</div>
    <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
      <div style={{ flex: 1, background: th.accentBg, border: "1px solid " + th.accent + "40", borderRadius: th.radiusSm, padding: "10px 12px" }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: th.accent, marginBottom: 4 }}>{"Version locale"}</div>
        <div style={{ fontSize: 10, color: th.textMuted }}>{"Cet appareil · " + (deviceName || "Appareil inconnu")}</div>
      </div>
      <div style={{ flex: 1, background: th.dangerBg, border: "1px solid " + th.danger + "40", borderRadius: th.radiusSm, padding: "10px 12px" }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: th.danger, marginBottom: 4 }}>{"Version distante"}</div>
        <div style={{ fontSize: 10, color: th.textMuted }}>
          {syncHook.remoteMeta
            ? (syncHook.remoteMeta.pushedByName || syncHook.remoteMeta.pushedBy || "Appareil inconnu") + (syncHook.remoteMeta.pushedAt ? " · " + new Date(syncHook.remoteMeta.pushedAt).toLocaleString("fr-FR") : "")
            : "Appareil inconnu"}
        </div>
      </div>
    </div>
    <button onClick={downloadRemoteSnapshot} style={{ display: "block", width: "100%", marginBottom: 12, padding: "7px 12px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, fontWeight: 700, background: "transparent", border: "1px solid " + th.border, color: th.textMuted }}>
      {"⬇ Télécharger la version distante (JSON)"}
    </button>
    <div style={{ display: "flex", gap: 8 }}>
      <button onClick={function() { syncHook.forceRemote(); setShowConflictModal(false); }} style={{ flex: 1, padding: "8px 12px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.dangerBg, border: "1px solid " + th.danger + "40", color: th.danger }}>
        {"⬇ Garder la distante"}
      </button>
      <button onClick={function() { syncHook.forceLocal(); setShowConflictModal(false); }} style={{ flex: 1, padding: "8px 12px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.accent, border: "none", color: "#fff" }}>
        {"☁ Garder la locale"}
      </button>
    </div>
    {/* Annuler : ferme sans rien modifier. Le statut reste « conflit » (aucun envoi auto),
        le heartbeat ne rouvre pas la modale ; la pastille de synchro permet d'y revenir. */}
    <button onClick={function() { setShowConflictModal(false); }} style={{ display: "block", width: "100%", marginTop: 8, padding: "8px 12px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: "transparent", border: "1px solid " + th.border, color: th.text }}>
      {"Annuler — ne rien modifier"}
    </button>
  </div>
</div>}

{/* MODALE CRÉATION DE PROFIL */}
{showCreateProfile && (
  <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 280, display: "flex", alignItems: "center", justifyContent: "center" }}>
    <div style={{ background: th.card, border: "1px solid " + th.border, borderRadius: 12, padding: 24, width: 400, maxWidth: "92vw", fontFamily: FONT_B }} onClick={function(e) { e.stopPropagation(); }}>
      <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 16, color: th.text }}>{"✦ Nouveau profil"}</div>

      {/* Champ nom */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ fontSize: 13, color: th.textMuted, display: "block", marginBottom: 4 }}>{"Nom du profil"}</label>
        <input
          type="text"
          value={newProfileName}
          onChange={function(e) { setNewProfileName(e.target.value); }}
          onKeyDown={function(e) { if (e.key === "Enter") createProfileWithImport(); }}
          placeholder="Ex : MP2I 2025-2026"
          autoFocus
          style={{ width: "100%", boxSizing: "border-box", padding: "7px 10px", borderRadius: 7, border: "1px solid " + th.border, background: th.surface, color: th.text, fontFamily: FONT_B, fontSize: 14 }}
        />
      </div>

      {/* Section import — masquée si profil unique */}
      {profiles.length > 1 && (
        <div style={{ borderTop: "1px solid " + th.border, paddingTop: 14, marginBottom: 16 }}>
          <div style={{ fontSize: 12, color: th.textMuted, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}>{"Importer depuis un profil existant"}</div>
          <div style={{ marginBottom: 12 }}>
            <select
              value={newProfileSourceId}
              onChange={function(e) { setNewProfileSourceId(e.target.value); }}
              style={{ padding: "6px 10px", borderRadius: 7, border: "1px solid " + th.border, background: th.surface, color: th.text, fontFamily: FONT_B, fontSize: 13, width: "100%" }}
            >
              {profiles.map(function(p) {
                return <option key={p.id} value={p.id}>{p.name + (p.id === activeProfileId ? " (actif)" : "")}</option>;
              })}
            </select>
          </div>
          {[
            { key: "students", label: "Liste d'élèves", sub: null },
            { key: "export", label: "Réglages d'export (HTML, CSV)", sub: null },
            { key: "remarques", label: "Remarques personnalisées", sub: null },
            { key: "etablissement", label: "Infos établissement", sub: null },
            { key: "calcul", label: "Valeurs par défaut — Calcul", sub: "normalisation, malus, bonus complet" },
            { key: "evaluation", label: "Valeurs par défaut — Évaluation", sub: "seuils compétences, difficulté, piège" }
          ].map(function(item) {
            return (
              <label key={item.key} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={newProfileImport[item.key]}
                  onChange={function(e) { var checked = e.target.checked; setNewProfileImport(function(prev) { return Object.assign({}, prev, { [item.key]: checked }); }); }}
                  style={{ marginTop: 2 }}
                />
                <span>
                  <span style={{ fontSize: 13, color: th.text }}>{item.label}</span>
                  {item.sub && <span style={{ fontSize: 11, color: th.textMuted, display: "block" }}>{item.sub}</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {/* Boutons */}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button
          onClick={function() { setShowCreateProfile(false); setNewProfileName(""); }}
          style={{ padding: "7px 16px", borderRadius: 7, border: "1px solid " + th.border, background: "transparent", color: th.text, fontFamily: FONT_B, fontSize: 13, cursor: "pointer" }}>
          {"Annuler"}
        </button>
        <button
          onClick={createProfileWithImport}
          disabled={!newProfileName.trim()}
          style={{ padding: "7px 16px", borderRadius: 7, border: "none", background: newProfileName.trim() ? th.accent : th.border, color: newProfileName.trim() ? "#fff" : th.textMuted, fontFamily: FONT_B, fontSize: 13, cursor: newProfileName.trim() ? "pointer" : "default" }}>
          {"✓ Créer le profil"}
        </button>
      </div>
    </div>
  </div>
)}

{/* MODAL À PROPOS */}
{showApropos && <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={function() { setShowApropos(false); }}>
        <div style={{ background: th.card, borderRadius: 12, border: "1px solid " + th.border, padding: "28px 32px", width: showChangelog ? 580 : 360, maxWidth: "95vw", transition: "width 0.2s", boxShadow: "0 8px 32px rgba(0,0,0,0.2)", textAlign: "center" }} onClick={function(e) { e.stopPropagation(); }}>
          <div style={{ fontSize: 13, fontFamily: MONO, color: th.textDim, marginBottom: 4, letterSpacing: 2 }}>{"v\u00A0" + APP_VERSION}</div>
          <div style={{ fontSize: 26, fontWeight: 700, fontFamily: FONT, color: th.text, marginBottom: 6 }}>{"C.H.E.C.K."}</div>
          <div style={{ fontSize: 11, color: th.textMuted, fontFamily: FONT_B, lineHeight: 1.6, marginBottom: 20 }}>
            {"Correcteur Hautement Efficace avec Cases à Kocher"}
            <br />
            {"Application de correction de copies et de génération de rapports individuels, conçue pour les enseignants."}
          </div>
          <button onClick={function() {
            if (!changelogText) {
              fetch(process.env.PUBLIC_URL + "/CHANGELOG.md").then(function(r) { return r.text(); }).then(function(t) { setChangelogText(t); }).catch(function() { setChangelogText("_(changelog non disponible)_"); });
            }
            setShowChangelog(!showChangelog);
          }} style={{ width: "100%", padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.accentBg, border: "1px solid " + th.accent + "30", color: th.accent, marginBottom: 8 }}>
            {"📋 Nouveautés récentes"}
          </button>
          {showChangelog && <div style={{ textAlign: "left", background: th.surface, border: "1px solid " + th.border, borderRadius: th.radiusSm, padding: "10px 14px", marginBottom: 8, maxHeight: 260, overflowY: "auto", fontSize: 12, fontFamily: FONT_B, color: th.text, lineHeight: 1.7 }}>
            {changelogText.split("\n").map(function(line, i) {
              var inlineBold = function(s) {
                var parts = s.split(/\*\*(.+?)\*\*/g);
                return parts.map(function(p, j) { return j % 2 === 1 ? <strong key={j}>{p}</strong> : p; });
              };
              if (line.startsWith("### ")) return <div key={i} style={{ fontWeight: 700, color: th.accent, marginTop: 6, marginBottom: 1 }}>{line.slice(4)}</div>;
              if (line.startsWith("## "))  return <div key={i} style={{ fontWeight: 700, fontSize: 13, color: th.text, marginTop: 10, marginBottom: 2 }}>{line.slice(3)}</div>;
              if (line.startsWith("- "))   return <div key={i} style={{ paddingLeft: 12 }}>{"• "}{inlineBold(line.slice(2))}</div>;
              if (line.trim() === "" || line.trim() === "---") return <div key={i} style={{ height: 4 }} />;
              return <div key={i}>{inlineBold(line)}</div>;
            })}
          </div>}
          <button onClick={function() { setShowApropos(false); setMode("aide"); }} style={{ width: "100%", padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.surface, border: "1px solid " + th.border, color: th.textMuted, marginBottom: 8 }}>
            {"ℹ️ Ouvrir le guide d'utilisation"}
          </button>
          <button onClick={function() { setShowApropos(false); }} style={{ width: "100%", padding: "9px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 13, fontWeight: 700, background: th.accent, border: "none", color: "#fff" }}>
            {"Fermer"}
          </button>
        </div>
      </div>}


{/* CARTE STELLAIRE */}
{starMapOpen && exam && students.length > 0 && (
  <StarMapModal
    exam={exam}
    student={s}
    grades={grades}
    students={students}
    theme={th}
    onClose={function() { setStarMapOpen(false); }}
  />
)}

{/* SETTINGS */}
{showSettings && <SettingsModal
        th={th} FONT={FONT} FONT_B={FONT_B} MONO={MONO}
        settingsTab={settingsTab} setSettingsTab={setSettingsTab}
        etablissement={etablissement} setEtablissement={setEtablissement}
        activeExamSettings={activeExamSettings}
        activeExamNom={activeExam ? (activeExam.nomDS || activeExam.name || "DS sans nom") : ""}
        onExamSetting={setExamSetting}
        onResetExamSettings={resetExamSettings}
        gelProps={gelProps}
        defaultSeuilsComp={defaultSeuilsComp} setDefaultSeuilsComp={setDefaultSeuilsComp}
        defaultNormMethod={defaultNormMethod} setDefaultNormMethod={setDefaultNormMethod}
        defaultNormParams={defaultNormParams} setDefaultNormParams={setDefaultNormParams}
        defaultSeuilDifficile={defaultSeuilDifficile} setDefaultSeuilDifficile={setDefaultSeuilDifficile}
        defaultSeuilReussite={defaultSeuilReussite} setDefaultSeuilReussite={setDefaultSeuilReussite}
        defaultSeuilPiege={defaultSeuilPiege} setDefaultSeuilPiege={setDefaultSeuilPiege}
        defaultBonusCompletConfig={defaultBonusCompletConfig} setDefaultBonusCompletConfig={setDefaultBonusCompletConfig}
        defaultMalusPaliers={defaultMalusPaliers} setDefaultMalusPaliers={setDefaultMalusPaliers}
        defaultMalusMode={defaultMalusMode} setDefaultMalusMode={setDefaultMalusMode}
        remarquesCustom={remarquesCustom} setRemarquesCustom={setRemarquesCustom}
        remarquesOrdre={remarquesOrdre} setRemarquesOrdre={setRemarquesOrdre}
        remarquesActives={remarquesActives} setRemarquesActives={setRemarquesActives}
        correctionOpen={correctionOpen} setCorrectionOpen={setCorrectionOpen}
        newRemIcon={newRemIcon} setNewRemIcon={setNewRemIcon}
        newRemLabel={newRemLabel} setNewRemLabel={setNewRemLabel}
        newRemMalus={newRemMalus} setNewRemMalus={setNewRemMalus}
        groupesDef={groupesDef} setGroupesDef={setGroupesDef}
        groupes={groupes} setGroupes={setGroupes}
        exportOpen={exportOpen} setExportOpen={setExportOpen}
        csvConfig={csvConfig} setCsvConfig={setCsvConfig}
        htmlConfig={htmlConfig} setHtmlConfig={setHtmlConfig}
        htmlPresets={htmlPresets} setHtmlPresets={setHtmlPresets}
        soundLinksEnabled={soundLinksEnabled} setSoundLinksEnabled={setSoundLinksEnabled}
        soundBaseUrl={soundBaseUrl} setSoundBaseUrl={setSoundBaseUrl}
        soundAudioExt={soundAudioExt} setSoundAudioExt={setSoundAudioExt}
        githubPat={githubPat} setGithubPat={setGithubPat}
        githubRepo={githubRepo} setGithubRepo={setGithubRepo}
        syncBackend={syncBackend} setSyncBackend={setSyncBackend}
        deviceName={deviceName} setDeviceNameLocal={setDeviceName} activeProfileId={activeProfileId}
        onSave={settingsSaveSignal}
        onClose={function() { setShowSettings(false); }}
        onOpenDebug={function() { setShowDebug(true); }}
      />}


      {/* DEBUG */}
      {showDebug && (function() {
        // Forme réellement persistée (déshydratée) : c'est aussi ce qui permet
        // de vérifier d'un coup d'œil qu'aucun nom ne part vers le serveur.
        var debugSections = buildPersistedState();
        return (
          <DebugModal
            sections={debugSections}
            th={th} FONT={FONT} FONT_B={FONT_B} MONO={MONO}
            onClose={function() { setShowDebug(false); }}
          />
        );
      })()}

      {/* MOBILE BOTTOM NAV */}
      {isMobile && <nav style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 100, background: th.card, borderTop: "2px solid " + th.headerBorder, display: "flex", padding: "4px 0 calc(4px + env(safe-area-inset-bottom)) 0", boxShadow: "0 -2px 8px rgba(0,0,0,0.1)" }}>
        {[{ id: "correct", l: "Correction", ic: "\u270F\uFE0F" }, { id: "stats", l: "Stats", ic: "\uD83D\uDCCA" }].map(function(nn) { return (
          <button key={nn.id} onClick={function() { setMode(nn.id); setShowMore(false); }}
            style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "8px 4px", cursor: "pointer", fontFamily: FONT_B, background: "transparent", border: "none", color: mode === nn.id ? th.accent : th.textMuted, fontSize: 18 }}>
            <span>{nn.ic}</span>
            <span style={{ fontSize: 10, fontWeight: 600 }}>{nn.l}</span>
          </button>); })}
      </nav>}
    </div>
  );
}