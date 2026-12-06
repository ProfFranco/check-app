// ═══════════════════════════════════════════════════════════════════
// UTILITAIRES PARTAGÉS
// ═══════════════════════════════════════════════════════════════════

/**
 * Construit le nom de fichier audio pour un commentaire question/élève.
 * Logique identique à la fonction slug() locale de AudioRecorder.
 * Résultat : {nomDS}_{NOM_ELEVE}_{exTitle}_{qLabel}.{ext}
 */
export function buildAudioFilename(nomDS, studentNom, exTitle, qLabel, ext) {
  function slug(s) {
    if (!s) return "x";
    return s.normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 20);
  }
  return slug(nomDS || "DS") + "_" +
         slug(studentNom || "eleve").toUpperCase() + "_" +
         slug(exTitle || "Ex") + "_" +
         slug(qLabel || "Q") + "." + ext;
}

/**
 * Transforme une chaîne en slug ASCII sûr pour les noms de fichiers.
 * Utilisé par les générateurs LaTeX et HTML pour nommer les rapports.
 */
export function slugify(str) {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 60);
}

/**
 * Cl\u00e9 de rapprochement d'une identit\u00e9 : minuscules, sans accents ni
 * ponctuation ni espaces. \u00ab Le Goff \u00bb et \u00ab LEGOFF \u00bb donnent la m\u00eame cl\u00e9,
 * de m\u00eame que \u00ab Jean-Luc \u00bb et \u00ab jean luc \u00bb.
 */
export function cleIdentite(nom, prenom) {
  function norm(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }
  return norm(nom) + "|" + norm(prenom);
}

/**
 * Rapproche les \u00e9l\u00e8ves CHECK des identit\u00e9s d'un pack Sycomore.
 *
 * students : [{ id, nom, prenom }]  (c\u00f4t\u00e9 CHECK)
 * pack     : { identities: { "<etudiantId>": { nom, prenom } } }  (c\u00f4t\u00e9 Sycomore)
 *
 * Retourne { map, nonApparies, ambigus } :
 *   map         \u2192 { checkStudentId: etudiantIdServeur }
 *   nonApparies \u2192 \u00e9l\u00e8ves CHECK sans correspondance
 *   ambigus     \u2192 \u00e9l\u00e8ves CHECK dont la cl\u00e9 correspond \u00e0 plusieurs identit\u00e9s
 *                 (jamais rapproch\u00e9s automatiquement : \u00e0 trancher \u00e0 la main)
 */
// ═══════════════════════════════════════════════════════════════════
// DÉSHYDRATATION / RÉHYDRATATION DES IDENTITÉS (P-H4)
// ═══════════════════════════════════════════════════════════════════
// Le serveur Sycomore ne doit jamais recevoir de nom d'élève. Plutôt que de
// changer la forme de `students` partout (64 sites de lecture de .nom/.prenom
// répartis sur 10 fichiers), on ne touche QUE la frontière de persistance :
//
//   buildPersistedState()  →  deshydraterEtat()  →  IndexedDB / blob serveur
//   IndexedDB / pull       →  rehydraterEtat()   →  état React (forme intacte)
//
// La forme en mémoire est donc rigoureusement identique à avant : exports,
// LaTeX, HTML, noms de fichiers audio et carte stellaire ne changent pas.
//
// ─── RÈGLE DE SÛRETÉ, NON NÉGOCIABLE ────────────────────────────────
// Un nom n'est retiré QUE s'il est récupérable, c'est-à-dire si l'élève est
// rapproché (sycomoreMap) ET que cet identifiant résout dans le trousseau.
// Sinon le nom reste inline, en clair. Un élève saisi à la main, absent du
// pack, ou d'un profil non rattaché à Sycomore garde donc toujours son nom :
// aucune perte de donnée n'est possible par construction. C'est aussi ce qui
// rend inutile une notion de « profil autonome » — la règle est par élève.
//
// Les deux fonctions renvoient l'objet d'origine PAR RÉFÉRENCE quand rien ne
// change : la stabilité référentielle évite les rendus inutiles et empêche
// l'effet de réhydratation de boucler sur lui-même.
// ═══════════════════════════════════════════════════════════════════

/**
 * Identité {nom, prenom} d'un etudiantId serveur dans le trousseau, ou null.
 * null couvre indifféremment : pas de trousseau, élève non rapproché,
 * identifiant absent du trousseau, entrée malformée.
 */
export function identiteTrousseau(trousseau, etudiantId) {
  if (!trousseau || !trousseau.identities || etudiantId === undefined || etudiantId === null) return null;
  var ident = trousseau.identities[String(etudiantId)];
  if (!ident || typeof ident.nom !== "string" || typeof ident.prenom !== "string") return null;
  return { nom: ident.nom, prenom: ident.prenom };
}

/**
 * Retire les noms récupérables de `students` ET des lignes de `synthese`
 * (elles portent aussi nom/prenom inline, cf. exporterVersSynthese).
 * Les champs sont vidés ("") plutôt que supprimés : la forme des objets reste
 * stable, ce qui évite les inputs React passant de contrôlés à non contrôlés.
 */
export function deshydraterEtat(state, trousseau) {
  if (!state || !trousseau) return state;
  var map = state.sycomoreMap || {};
  var change = false;

  var students = (state.students || []).map(function(s) {
    if (!s.nom && !s.prenom) return s;
    if (!identiteTrousseau(trousseau, map[s.id])) return s;
    change = true;
    return Object.assign({}, s, { nom: "", prenom: "" });
  });

  var synthese = (state.synthese || []).map(function(row) {
    if (!row.nom && !row.prenom) return row;
    if (!identiteTrousseau(trousseau, map[row.studentId])) return row;
    change = true;
    return Object.assign({}, row, { nom: "", prenom: "" });
  });

  if (!change) return state;
  return Object.assign({}, state, { students: students, synthese: synthese });
}

/**
 * Remplit les noms vides de `students` et `synthese` depuis le trousseau.
 * Ne touche jamais un nom déjà présent : un état restauré depuis une
 * sauvegarde nominative (backup .json, snapshot d'avant P-H4) traverse cette
 * fonction sans être modifié.
 */
export function rehydraterEtat(state, trousseau) {
  if (!state || !trousseau) return state;
  var map = state.sycomoreMap || {};
  var change = false;

  var students = (state.students || []).map(function(s) {
    if (s.nom || s.prenom) return s;
    var ident = identiteTrousseau(trousseau, map[s.id]);
    if (!ident) return s;
    change = true;
    return Object.assign({}, s, { nom: ident.nom, prenom: ident.prenom });
  });

  var synthese = (state.synthese || []).map(function(row) {
    if (row.nom || row.prenom) return row;
    var ident = identiteTrousseau(trousseau, map[row.studentId]);
    if (!ident) return row;
    change = true;
    return Object.assign({}, row, { nom: ident.nom, prenom: ident.prenom });
  });

  if (!change) return state;
  return Object.assign({}, state, { students: students, synthese: synthese });
}

/**
 * Détecte si l'app tourne dans Safari iOS/iPadOS hors mode PWA installé (P-H3).
 * `navigator.standalone` n'existe que sur iOS/iPadOS (Safari et WebViews basés
 * dessus) — undefined ailleurs (desktop, Android) signale "non concerné", pas
 * "non installé" : WebKit y évince le stockage inscriptible par script
 * (IndexedDB, localStorage) après 7 jours d'inactivité, sauf pour un site
 * ajouté à l'écran d'accueil, qui en est exempté.
 *
 * Retourne true (bandeau à afficher), false (installé, rien à afficher) ou
 * null (plateforme non concernée par cette éviction spécifique).
 */
export function iosInstallationRecommandee(nav) {
  var navigateur = nav || (typeof navigator !== "undefined" ? navigator : null);
  if (!navigateur || navigateur.standalone === undefined) return null;
  return navigateur.standalone !== true;
}

export function apparierIdentites(students, pack) {
  var identities = (pack && pack.identities) || {};
  var parCle = {};
  Object.keys(identities).forEach(function(etudiantId) {
    var ident = identities[etudiantId] || {};
    var cle = cleIdentite(ident.nom, ident.prenom);
    if (!parCle[cle]) parCle[cle] = [];
    parCle[cle].push(etudiantId);
  });

  var map = {};
  var nonApparies = [];
  var ambigus = [];
  (students || []).forEach(function(s) {
    var candidats = parCle[cleIdentite(s.nom, s.prenom)] || [];
    if (candidats.length === 1) map[s.id] = parseInt(candidats[0], 10);
    else if (candidats.length > 1) ambigus.push(s);
    else nonApparies.push(s);
  });

  return { map: map, nonApparies: nonApparies, ambigus: ambigus };
}
/**
 * Convertit la date saisie pour un DS (texte libre, modèle « jj/mm/aaaa »)
 * au format ISO « aaaa-mm-jj » attendu par l'API Sycomore. Accepte aussi
 * j/m/aaaa, jj/mm/aa (→ 20aa), les séparateurs - et ., et l'ISO lui-même.
 * Retourne "" pour une saisie vide, null si illisible ou impossible (31/02) :
 * à l'appelant de bloquer plutôt que d'envoyer une date fausse.
 */
export function dateIsoDepuisSaisie(saisie) {
  var s = String(saisie || "").trim();
  if (!s) return "";
  var a, mo, j;
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    a = parseInt(m[1], 10); mo = parseInt(m[2], 10); j = parseInt(m[3], 10);
  } else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
    if (!m) return null;
    j = parseInt(m[1], 10); mo = parseInt(m[2], 10); a = parseInt(m[3], 10);
    if (m[3].length === 2) a += 2000;
  }
  var d = new Date(Date.UTC(a, mo - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== j) return null;
  return a + "-" + (mo < 10 ? "0" : "") + mo + "-" + (j < 10 ? "0" : "") + j;
}

/**
 * Trie une liste par date de DS (texte libre, cf. dateIsoDepuisSaisie), de la
 * plus ancienne à la plus récente. Sans date lisible : en fin de liste, dans
 * l'ordre d'origine. Retourne une copie.
 */
export function trierParDate(liste, lireDate) {
  return (liste || [])
    .map(function(el, i) { return { el: el, i: i, iso: dateIsoDepuisSaisie(lireDate(el)) || "" }; })
    .sort(function(a, b) {
      if (a.iso === b.iso) return a.i - b.i;
      if (!a.iso) return 1;
      if (!b.iso) return -1;
      return a.iso < b.iso ? -1 : 1;
    })
    .map(function(x) { return x.el; });
}

/**
 * Message lisible pour un refus 422 de l'API Sycomore. Le serveur en produit
 * deux sortes, que CHECK confondait :
 *   - detail tableau : validation FastAPI (format d'un champ refusé) ;
 *   - detail chaîne  : refus métier, dont « non inscrit(s) … : [12, 13] ».
 * nomsParEtudiantId : { "<etudiant_id>": "Prénom Nom" } pour traduire les
 * identifiants en noms (repli sur « id N »).
 */
export function messageRefusSycomore(detail, nomsParEtudiantId) {
  var noms = nomsParEtudiantId || {};
  if (Array.isArray(detail)) {
    return "Envoi refusé par le serveur : " + detail.map(function(e) {
      var champ = (e && Array.isArray(e.loc) ? e.loc.filter(function(p) { return p !== "body"; }).join(".") : "") || "?";
      return champ + " — " + ((e && e.msg) || "valeur invalide");
    }).join(" ; ");
  }
  var texte = typeof detail === "string" ? detail : "";
  var m = texte.match(/non inscrit.*\[([\d,\s]+)\]/);
  if (m) {
    var liste = m[1].split(",").map(function(x) {
      var id = x.trim();
      return noms[id] || ("id " + id);
    });
    return "Non inscrit(s) dans cette classe Sycomore : " + liste.join(", ") + " — vérifiez la classe choisie.";
  }
  return "Envoi refusé par le serveur" + (texte ? " : " + texte : ".");
}

/**
 * Instant d'expiration (ms) d'un jeton JWT Sycomore, lu dans sa charge utile
 * — sans vérification de signature : sert uniquement à l'affichage de l'état
 * de connexion, le serveur reste seul juge (401). null si illisible ou sans exp.
 */
export function expirationJeton(jeton) {
  try {
    var partie = String(jeton || "").split(".")[1];
    if (!partie) return null;
    var b64 = partie.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var charge = JSON.parse(atob(b64));
    return typeof charge.exp === "number" ? charge.exp * 1000 : null;
  } catch (_e) { return null; }
}

/**
 * Rattache l'élève CHECK studentId à l'etudiant_id Sycomore (vide = détacher).
 * Unicité garantie : un etudiant_id déjà pris par un autre élève CHECK lui est
 * retiré — sinon le même élève Sycomore recevrait deux notes au même DS.
 */
export function rattacherEleve(map, studentId, etudiantId) {
  var id = parseInt(etudiantId, 10);
  var res = {};
  Object.keys(map || {}).forEach(function(k) {
    if (k === studentId) return;
    if (!isNaN(id) && Number(map[k]) === id) return;
    res[k] = map[k];
  });
  if (!isNaN(id)) res[studentId] = id;
  return res;
}

/**
 * Choix proposés pour rattacher un élève à la main : toutes les identités du
 * trousseau, triées par nom, chacune avec la ligne (1-based, ordre de la liste
 * Préparation) de l'élève CHECK qui la porte déjà, ou null si libre. Un
 * rattachement orphelin (élève supprimé) ne compte pas comme pris.
 */
export function optionsRattachement(trousseau, map, students) {
  var identities = (trousseau && trousseau.identities) || {};
  var ligneParEtudiant = {};
  (students || []).forEach(function(st, i) {
    var eid = (map || {})[st.id];
    if (eid !== undefined && eid !== null) ligneParEtudiant[String(eid)] = i + 1;
  });
  return Object.keys(identities).map(function(eid) {
    var ident = identities[eid] || {};
    var label = ((ident.nom || "") + " " + (ident.prenom || "")).trim() || ("id " + eid);
    return { etudiantId: eid, label: label, ligne: ligneParEtudiant[eid] || null };
  }).sort(function(a, b) { return a.label.localeCompare(b.label, "fr"); });
}

/**
 * Plan de fusion d'une classe Sycomore dans la liste d'élèves CHECK (backlog
 * 1.3). Fonction pure : rien n'est appliqué, l'aperçu le présente d'abord.
 *
 * students : [{ id, nom, prenom }]  (côté CHECK)
 * map      : sycomoreMap { "<id CHECK>": etudiant_id }
 * inscrits : [{ id, ... }]  réponse de GET /classes/{id}/etudiants (ids seuls)
 * pack     : trousseau local { identities: { "<etudiantId>": { nom, prenom } } }
 * genId    : fabrique d'identifiants CHECK pour les ajouts
 *
 * Correspondance, dans cet ordre :
 *   1. par etudiant_id (map) : élève déjà présent, laissé intact ;
 *   2. élève CHECK non rattaché ↔ inscrit libre de même nom (trousseau local),
 *      correspondance unique seulement : rattachement, l'élève garde son id,
 *      donc ses notes et ses groupes ;
 *   3. inscrits restants : ajoutés.
 * Homonymes (plusieurs candidats d'un côté ou de l'autre) : ni rattachés ni
 * ajoutés, signalés pour un rattachement manuel. Élèves CHECK sans inscrit
 * dans cette classe : conservés et signalés. Jamais de suppression.
 */
export function planFusionClasse(students, map, inscrits, pack, genId) {
  var m = map || {};
  var identities = (pack && pack.identities) || {};
  var idsInscrits = {};
  (inscrits || []).forEach(function(e) { idsInscrits[String(e.id)] = true; });

  var dejaMappes = {};
  (students || []).forEach(function(st) {
    if (m[st.id] !== undefined && m[st.id] !== null) dejaMappes[String(m[st.id])] = st.id;
  });

  var libres = (inscrits || []).filter(function(e) { return !dejaMappes[String(e.id)]; });
  var dejaPresents = (inscrits || []).length - libres.length;

  // Clés de nom des deux côtés ; un nom vide ne rapproche jamais rien.
  var inscritsParCle = {};
  libres.forEach(function(e) {
    var ident = identities[String(e.id)];
    if (!ident) return;
    var cle = cleIdentite(ident.nom, ident.prenom);
    if (cle === "|") return;
    (inscritsParCle[cle] = inscritsParCle[cle] || []).push(e);
  });
  var nonRattaches = (students || []).filter(function(st) { return m[st.id] === undefined || m[st.id] === null; });
  var checkParCle = {};
  nonRattaches.forEach(function(st) {
    var cle = cleIdentite(st.nom, st.prenom);
    if (cle === "|") return;
    (checkParCle[cle] = checkParCle[cle] || []).push(st);
  });

  var rattachements = [];
  var ambigus = [];
  var inscritsReserves = {};
  var studentsTraites = {};
  Object.keys(checkParCle).forEach(function(cle) {
    var cands = inscritsParCle[cle];
    if (!cands) return;
    var sts = checkParCle[cle];
    if (cands.length === 1 && sts.length === 1) {
      rattachements.push({ studentId: sts[0].id, etudiantId: cands[0].id, nom: sts[0].nom, prenom: sts[0].prenom });
    } else {
      sts.forEach(function(st) { ambigus.push(st); });
    }
    cands.forEach(function(e) { inscritsReserves[String(e.id)] = true; });
    sts.forEach(function(st) { studentsTraites[st.id] = true; });
  });

  var ajouts = [];
  libres.forEach(function(e) {
    if (inscritsReserves[String(e.id)]) return;
    var ident = identities[String(e.id)];
    ajouts.push({ id: genId(), nom: ident ? ident.nom : "", prenom: ident ? ident.prenom : "", etudiantId: e.id });
  });

  var horsSycomore = (students || []).filter(function(st) {
    if (studentsTraites[st.id]) return false;
    var eid = m[st.id];
    return eid === undefined || eid === null || !idsInscrits[String(eid)];
  });

  return { ajouts: ajouts, rattachements: rattachements, dejaPresents: dejaPresents, horsSycomore: horsSycomore, ambigus: ambigus };
}

/**
 * Applique un plan de planFusionClasse : ajoute les nouveaux élèves en fin de
 * liste et complète le rapprochement (rattacherEleve garantit l'unicité d'un
 * etudiant_id, y compris face à un rattachement orphelin). Ne retire rien.
 */
export function appliquerFusionClasse(students, map, plan) {
  var fusion = Object.assign({}, map || {});
  plan.rattachements.forEach(function(r) { fusion = rattacherEleve(fusion, r.studentId, r.etudiantId); });
  plan.ajouts.forEach(function(a) { fusion = rattacherEleve(fusion, a.id, a.etudiantId); });
  var nouveaux = plan.ajouts.map(function(a) { return { id: a.id, nom: a.nom, prenom: a.prenom }; });
  return { students: (students || []).concat(nouveaux), map: fusion };
}

/**
 * Fusion d'une liste importée par CSV dans la liste existante (backlog 1.3).
 * Le CSV n'a pas d'identifiant : correspondance par cleIdentite. Les élèves
 * existants gardent leur id (notes, groupes) ; les lignes inconnues sont
 * ajoutées une seule fois ; les élèves absents du CSV sont conservés et
 * signalés. Jamais de suppression.
 */
export function fusionnerListeCSV(students, lignes) {
  var existants = {};
  (students || []).forEach(function(st) { existants[cleIdentite(st.nom, st.prenom)] = true; });
  var vusCSV = {};
  var ajouts = [];
  var dejaPresents = 0;
  var doublonsCSV = 0;
  (lignes || []).forEach(function(l) {
    var cle = cleIdentite(l.nom, l.prenom);
    if (vusCSV[cle]) { doublonsCSV++; return; }
    vusCSV[cle] = true;
    if (existants[cle]) dejaPresents++;
    else ajouts.push(l);
  });
  var absents = (students || []).filter(function(st) { return !vusCSV[cleIdentite(st.nom, st.prenom)]; });
  return { ajouts: ajouts, dejaPresents: dejaPresents, absents: absents, doublonsCSV: doublonsCSV };
}
