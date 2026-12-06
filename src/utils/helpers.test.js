// ═══════════════════════════════════════════════════════════════════
// TESTS UNITAIRES — helpers.js (rapprochement d'identités Sycomore)
// ═══════════════════════════════════════════════════════════════════
//
// Exécution Jest :  npx react-scripts test -- --watchAll=false helpers.test
//
// ═══════════════════════════════════════════════════════════════════

import assert from "assert";
import {
  apparierIdentites,
  cleIdentite,
  dateIsoDepuisSaisie,
  deshydraterEtat,
  expirationJeton,
  identiteTrousseau,
  iosInstallationRecommandee,
  messageRefusSycomore,
  optionsRattachement,
  rattacherEleve,
  rehydraterEtat, trierParDate,
  planFusionClasse, appliquerFusionClasse, fusionnerListeCSV } from "./helpers";

// ─── cleIdentite ─────────────────────────────────────────────────

test("cleIdentite: insensible à la casse, aux accents et aux espaces", function() {
  assert.strictEqual(cleIdentite("Dupont", "Élodie"), cleIdentite("DUPONT", "elodie"));
  assert.strictEqual(cleIdentite("Le Goff", "Jean-Luc"), cleIdentite("legoff", "jeanluc"));
});

test("cleIdentite: distingue deux personnes différentes", function() {
  assert.notStrictEqual(cleIdentite("Dupont", "Alice"), cleIdentite("Dupont", "Bob"));
});

test("cleIdentite: tolère les champs absents", function() {
  assert.strictEqual(cleIdentite(null, undefined), "|");
});

// ─── apparierIdentites ───────────────────────────────────────────

const PACK = {
  identities: {
    "12": { nom: "Dupont", prenom: "Alice" },
    "13": { nom: "Le Goff", prenom: "Jean-Luc" },
    "14": { nom: "Martin", prenom: "Bob" },
  },
};

test("apparier: rapprochement nominal, ids serveur en entiers", function() {
  const students = [
    { id: "s1", nom: "DUPONT", prenom: "alice" },
    { id: "s2", nom: "le goff", prenom: "Jean Luc" },
  ];
  const res = apparierIdentites(students, PACK);
  assert.deepStrictEqual(res.map, { s1: 12, s2: 13 });
  assert.strictEqual(res.nonApparies.length, 0);
  assert.strictEqual(res.ambigus.length, 0);
});

test("apparier: élève absent du pack → non apparié, jamais deviné", function() {
  const students = [{ id: "s9", nom: "Inconnu", prenom: "Zoé" }];
  const res = apparierIdentites(students, PACK);
  assert.deepStrictEqual(res.map, {});
  assert.deepStrictEqual(res.nonApparies.map(function(s) { return s.id; }), ["s9"]);
});

test("apparier: homonymes dans le pack → ambigu, jamais rapproché d'office", function() {
  const packHomonymes = {
    identities: {
      "20": { nom: "Martin", prenom: "Bob" },
      "21": { nom: "MARTIN", prenom: "bob" },
    },
  };
  const res = apparierIdentites([{ id: "s3", nom: "Martin", prenom: "Bob" }], packHomonymes);
  assert.deepStrictEqual(res.map, {});
  assert.deepStrictEqual(res.ambigus.map(function(s) { return s.id; }), ["s3"]);
});

test("apparier: pack vide ou absent → tout le monde non apparié", function() {
  const students = [{ id: "s1", nom: "Dupont", prenom: "Alice" }];
  assert.strictEqual(apparierIdentites(students, null).nonApparies.length, 1);
  assert.strictEqual(apparierIdentites(students, { identities: {} }).nonApparies.length, 1);
});

test("apparier: liste d'élèves vide → résultat vide, pas d'exception", function() {
  const res = apparierIdentites([], PACK);
  assert.deepStrictEqual(res.map, {});
  assert.deepStrictEqual(res.nonApparies, []);
});

// ─── iosInstallationRecommandee (P-H3) ────────────────────────────

test("iosInstallationRecommandee: plateforme non iOS (standalone undefined) → null", function() {
  assert.strictEqual(iosInstallationRecommandee({}), null);
});

test("iosInstallationRecommandee: iOS, déjà installé en PWA → false", function() {
  assert.strictEqual(iosInstallationRecommandee({ standalone: true }), false);
});

test("iosInstallationRecommandee: iOS, onglet Safari classique → true", function() {
  assert.strictEqual(iosInstallationRecommandee({ standalone: false }), true);
});

// ─── Déshydratation / réhydratation des identités (P-H4) ──────────

const TROUSSEAU = {
  version: 2,
  identities: {
    "42": { nom: "Testeau", prenom: "Alice" },
    "43": { nom: "Second", prenom: "Bob" },
  },
  secrets: { checkSyncPassphrase: "x" },
};

// s1 rapproché et présent au trousseau ; s2 rapproché mais absent du
// trousseau ; s3 pas rapproché du tout.
const ETAT_CLAIR = {
  students: [
    { id: "s1", nom: "Testeau", prenom: "Alice" },
    { id: "s2", nom: "Fantome", prenom: "Carol" },
    { id: "s3", nom: "Manuel", prenom: "Dave" },
  ],
  synthese: [
    { examId: "e1", studentId: "s1", nom: "Testeau", prenom: "Alice", noteNorm: 15 },
    { examId: "e1", studentId: "s3", nom: "Manuel", prenom: "Dave", noteNorm: 12 },
  ],
  sycomoreMap: { s1: 42, s2: 99 },
};

test("identiteTrousseau: résout un id rapproché, null partout ailleurs", function() {
  assert.deepStrictEqual(identiteTrousseau(TROUSSEAU, 42), { nom: "Testeau", prenom: "Alice" });
  assert.strictEqual(identiteTrousseau(TROUSSEAU, 99), null);
  assert.strictEqual(identiteTrousseau(TROUSSEAU, undefined), null);
  assert.strictEqual(identiteTrousseau(null, 42), null);
});

test("deshydrater: ne retire QUE les noms récupérables", function() {
  const out = deshydraterEtat(ETAT_CLAIR, TROUSSEAU);
  // s1 rapproché ET présent au trousseau → vidé
  assert.deepStrictEqual(out.students[0], { id: "s1", nom: "", prenom: "" });
  // s2 rapproché mais absent du trousseau → nom conservé (sinon perte sèche)
  assert.strictEqual(out.students[1].nom, "Fantome");
  // s3 non rapproché → nom conservé
  assert.strictEqual(out.students[2].nom, "Manuel");
});

test("deshydrater: traite aussi les lignes de synthese", function() {
  const out = deshydraterEtat(ETAT_CLAIR, TROUSSEAU);
  assert.strictEqual(out.synthese[0].nom, "");
  assert.strictEqual(out.synthese[0].prenom, "");
  assert.strictEqual(out.synthese[0].noteNorm, 15); // le reste de la ligne intact
  assert.strictEqual(out.synthese[1].nom, "Manuel"); // s3 non rapproché
});

test("deshydrater: aucun nom ne subsiste pour un élève récupérable", function() {
  const out = deshydraterEtat(ETAT_CLAIR, TROUSSEAU);
  const serialise = JSON.stringify(out);
  assert.strictEqual(serialise.includes("Alice"), false);
  assert.strictEqual(serialise.includes("Testeau"), false);
});

test("deshydrater: sans trousseau, l'état est rendu tel quel (par référence)", function() {
  assert.strictEqual(deshydraterEtat(ETAT_CLAIR, null), ETAT_CLAIR);
});

test("rehydrater: round-trip complet, égal à l'original", function() {
  const out = rehydraterEtat(deshydraterEtat(ETAT_CLAIR, TROUSSEAU), TROUSSEAU);
  assert.deepStrictEqual(out.students, ETAT_CLAIR.students);
  assert.deepStrictEqual(out.synthese, ETAT_CLAIR.synthese);
});

test("rehydrater: n'écrase jamais un nom déjà présent (backup nominatif)", function() {
  const backupNominatif = {
    students: [{ id: "s1", nom: "SaisiALaMain", prenom: "Zoé" }],
    synthese: [],
    sycomoreMap: { s1: 42 },
  };
  const out = rehydraterEtat(backupNominatif, TROUSSEAU);
  assert.strictEqual(out.students[0].nom, "SaisiALaMain");
  assert.strictEqual(out, backupNominatif); // rien à faire → même référence
});

test("rehydrater: stabilité référentielle quand rien ne change (anti-boucle)", function() {
  const deshydrate = deshydraterEtat(ETAT_CLAIR, TROUSSEAU);
  const une = rehydraterEtat(deshydrate, TROUSSEAU);
  const deux = rehydraterEtat(une, TROUSSEAU);
  assert.strictEqual(deux, une);
});

test("rehydrater: sans trousseau, l'état reste anonyme sans exception", function() {
  const deshydrate = deshydraterEtat(ETAT_CLAIR, TROUSSEAU);
  const out = rehydraterEtat(deshydrate, null);
  assert.strictEqual(out, deshydrate);
  assert.strictEqual(out.students[0].nom, "");
});

test("deshydrater/rehydrater: état vide ou champs absents, pas d'exception", function() {
  // Rien à changer → l'objet est rendu par référence, sans clés inventées.
  const vide = { sycomoreMap: {} };
  assert.strictEqual(deshydraterEtat(vide, TROUSSEAU), vide);
  assert.strictEqual(rehydraterEtat(vide, TROUSSEAU), vide);
  assert.strictEqual(deshydraterEtat(null, TROUSSEAU), null);
  assert.strictEqual(rehydraterEtat(undefined, TROUSSEAU), undefined);
});

// ─── dateIsoDepuisSaisie ─────────────────────────────────────────

test("dateIsoDepuisSaisie: formats français et ISO convertis en aaaa-mm-jj", function() {
  assert.strictEqual(dateIsoDepuisSaisie("06/10/2026"), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie("6/10/2026"), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie("06-10-2026"), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie("06.10.2026"), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie("6/10/26"), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie(" 2026-10-06 "), "2026-10-06");
  assert.strictEqual(dateIsoDepuisSaisie("2026-1-6"), "2026-01-06");
});

test("dateIsoDepuisSaisie: vide → chaîne vide (date du jour côté appelant)", function() {
  assert.strictEqual(dateIsoDepuisSaisie(""), "");
  assert.strictEqual(dateIsoDepuisSaisie("   "), "");
  assert.strictEqual(dateIsoDepuisSaisie(undefined), "");
});

test("dateIsoDepuisSaisie: illisible ou impossible → null (envoi bloqué)", function() {
  assert.strictEqual(dateIsoDepuisSaisie("6 octobre"), null);
  assert.strictEqual(dateIsoDepuisSaisie("31/02/2026"), null);
  assert.strictEqual(dateIsoDepuisSaisie("10/13/2026"), null);
  assert.strictEqual(dateIsoDepuisSaisie("06/10"), null);
});

// ─── messageRefusSycomore ────────────────────────────────────────

test("messageRefusSycomore: validation FastAPI → champ et raison, pas « non inscrit »", function() {
  const msg = messageRefusSycomore([{ loc: ["body", "date_ds"], msg: "Input should be a valid date" }], {});
  assert.strictEqual(msg, "Envoi refusé par le serveur : date_ds — Input should be a valid date");
  assert.ok(msg.indexOf("inscrit") === -1);
});

test("messageRefusSycomore: non inscrits → noms retrouvés, repli sur l'id", function() {
  const msg = messageRefusSycomore(
    "Étudiant(s) non inscrit(s) dans cette classe : [12, 99]",
    { "12": "Marie Curie" }
  );
  assert.strictEqual(msg, "Non inscrit(s) dans cette classe Sycomore : Marie Curie, id 99 — vérifiez la classe choisie.");
});

test("messageRefusSycomore: détail inattendu ou absent → message générique", function() {
  assert.strictEqual(messageRefusSycomore("Autre refus", {}), "Envoi refusé par le serveur : Autre refus");
  assert.strictEqual(messageRefusSycomore(undefined, {}), "Envoi refusé par le serveur.");
});

// ─── expirationJeton ─────────────────────────────────────────────

function jetonAvec(charge) {
  const b64url = Buffer.from(JSON.stringify(charge)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return "eyJhbGciOiJIUzI1NiJ9." + b64url + ".signature";
}

test("expirationJeton: lit exp (secondes) et le rend en millisecondes", function() {
  assert.strictEqual(expirationJeton(jetonAvec({ sub: "samuel", exp: 1791348139 })), 1791348139000);
});

test("expirationJeton: jeton absent, malformé ou sans exp → null", function() {
  assert.strictEqual(expirationJeton(""), null);
  assert.strictEqual(expirationJeton(null), null);
  assert.strictEqual(expirationJeton("pas-un-jwt"), null);
  assert.strictEqual(expirationJeton("a.@@@.c"), null);
  assert.strictEqual(expirationJeton(jetonAvec({ sub: "samuel" })), null);
});

// ─── rattacherEleve ──────────────────────────────────────────────

test("rattacherEleve: rattache en entier sans toucher aux autres", function() {
  assert.deepStrictEqual(rattacherEleve({ a: 1 }, "b", "2"), { a: 1, b: 2 });
});

test("rattacherEleve: un etudiant_id déjà pris est retiré à l'autre élève (jamais deux notes)", function() {
  assert.deepStrictEqual(rattacherEleve({ a: 1, b: 2 }, "c", "2"), { a: 1, c: 2 });
});

test("rattacherEleve: valeur vide → détache", function() {
  assert.deepStrictEqual(rattacherEleve({ a: 1, b: 2 }, "b", ""), { a: 1 });
});

// ─── optionsRattachement ─────────────────────────────────────────

test("optionsRattachement: triées par nom, ligne de l'élève qui porte déjà l'identité", function() {
  const trousseau = { identities: {
    "1": { nom: "Curie", prenom: "Marie" },
    "2": { nom: "Arago", prenom: "François" },
    "3": { nom: "Dirac", prenom: "Paul" },
  } };
  const students = [{ id: "x" }, { id: "y" }];
  // "z" : rattachement orphelin (élève supprimé) — l'identité 3 reste libre
  const opts = optionsRattachement(trousseau, { y: 1, z: 3 }, students);
  assert.deepStrictEqual(opts.map(function(o) { return o.label; }), ["Arago François", "Curie Marie", "Dirac Paul"]);
  assert.deepStrictEqual(opts.map(function(o) { return o.ligne; }), [null, 2, null]);
});

// ─── Tri des DS par date ─────────────────────────────────────────
describe("trierParDate", function() {
  test("ordre chronologique réel, sans date à la fin dans l'ordre d'origine", function() {
    var d = ["", "05/11/2026", "bientôt", "12/09/2026", "2026-10-10"];
    expect(trierParDate(d, function(x) { return x; }))
      .toEqual(["12/09/2026", "2026-10-10", "05/11/2026", "", "bientôt"]);
  });
});

// ─── Fusion des élèves (backlog 1.3) ─────────────────────────────
describe("planFusionClasse", function() {
  var TROUSSEAU = { identities: {
    "1": { nom: "Curie", prenom: "Marie" },
    "2": { nom: "Dirac", prenom: "Paul" },
    "3": { nom: "Noether", prenom: "Emmy" },
    "4": { nom: "Martin", prenom: "Lucas" },
    "5": { nom: "Martin", prenom: "Lucas" },
  } };
  function compteur() { var n = 0; return function() { n++; return "n" + n; }; }

  test("déjà rapproché : intact ; non rattaché de même nom : rattaché ; reste : ajouté", function() {
    var students = [{ id: "a", nom: "", prenom: "" }, { id: "b", nom: "DIRAC", prenom: "paul" }];
    var plan = planFusionClasse(students, { a: 1 }, [{ id: 1 }, { id: 2 }, { id: 3 }], TROUSSEAU, compteur());
    expect(plan.dejaPresents).toBe(1);
    expect(plan.rattachements).toEqual([{ studentId: "b", etudiantId: 2, nom: "DIRAC", prenom: "paul" }]);
    expect(plan.ajouts).toEqual([{ id: "n1", nom: "Noether", prenom: "Emmy", etudiantId: 3 }]);
    expect(plan.horsSycomore).toEqual([]);
    expect(plan.ambigus).toEqual([]);
  });

  test("élèves CHECK absents de la classe : conservés et signalés", function() {
    var students = [{ id: "a", nom: "Curie", prenom: "Marie" }, { id: "z", nom: "Ancien", prenom: "Élève" }, { id: "y", nom: "Parti", prenom: "X" }];
    var plan = planFusionClasse(students, { a: 1, y: 99 }, [{ id: 1 }], TROUSSEAU, compteur());
    expect(plan.horsSycomore.map(function(s) { return s.id; })).toEqual(["z", "y"]);
    expect(plan.ajouts).toEqual([]);
  });

  test("homonymes : ni rattachés ni ajoutés, signalés", function() {
    var students = [{ id: "m", nom: "Martin", prenom: "Lucas" }];
    var plan = planFusionClasse(students, {}, [{ id: 4 }, { id: 5 }], TROUSSEAU, compteur());
    expect(plan.rattachements).toEqual([]);
    expect(plan.ajouts).toEqual([]);
    expect(plan.ambigus.map(function(s) { return s.id; })).toEqual(["m"]);
    expect(plan.horsSycomore).toEqual([]);
  });

  test("inscrit sans identité dans le trousseau : ajouté sans nom, jamais rapproché par nom", function() {
    var plan = planFusionClasse([{ id: "x", nom: "", prenom: "" }], {}, [{ id: 42 }], TROUSSEAU, compteur());
    expect(plan.ajouts).toEqual([{ id: "n1", nom: "", prenom: "", etudiantId: 42 }]);
    expect(plan.horsSycomore.map(function(s) { return s.id; })).toEqual(["x"]);
  });

  test("appliquerFusionClasse : ajoute en fin de liste, complète le rapprochement, ne retire rien", function() {
    var students = [{ id: "a", nom: "Curie", prenom: "Marie" }, { id: "b", nom: "Dirac", prenom: "Paul" }, { id: "z", nom: "Hors", prenom: "Classe" }];
    var plan = planFusionClasse(students, { a: 1, orphelin: 3 }, [{ id: 1 }, { id: 2 }, { id: 3 }], TROUSSEAU, compteur());
    var res = appliquerFusionClasse(students, { a: 1, orphelin: 3 }, plan);
    expect(res.students.map(function(s) { return s.id; })).toEqual(["a", "b", "z", "n1"]);
    expect(res.map).toEqual({ a: 1, b: 2, n1: 3 });
  });
});

describe("fusionnerListeCSV", function() {
  test("existants gardés, nouveaux ajoutés une fois, absents signalés", function() {
    var students = [{ id: "a", nom: "Curie", prenom: "Marie" }, { id: "b", nom: "Dirac", prenom: "Paul" }];
    var lignes = [
      { id: "c1", nom: "CURIE", prenom: "marie" },
      { id: "c2", nom: "Noether", prenom: "Emmy" },
      { id: "c3", nom: "Noether", prenom: "Emmy" },
    ];
    var r = fusionnerListeCSV(students, lignes);
    expect(r.dejaPresents).toBe(1);
    expect(r.ajouts.map(function(l) { return l.id; })).toEqual(["c2"]);
    expect(r.doublonsCSV).toBe(1);
    expect(r.absents.map(function(s) { return s.id; })).toEqual(["b"]);
  });
});
