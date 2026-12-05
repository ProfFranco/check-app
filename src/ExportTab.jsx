// ═══════════════════════════════════════════════════════════════════
// ExportTab — onglet Export
// ═══════════════════════════════════════════════════════════════════

import { genererGabarit, genererDocumentComplet, genererDocumentsIndividuels, genererScriptCompilation, genererArticleClasse } from "./utils/latex";
import { genererHtmlEleve, genererHtmlTous, genererHtmlTousPrintable, genererScriptsConversionPdf, DEFAULT_RAPPORT_CLASSE_CONFIG, genererRapportClasse } from "./utils/html";
import { downloadFile, examAbsents, copieCorrigee } from "./utils/calculs";
import { dateIsoDepuisSaisie, trierParDate } from "./utils/helpers";
import { examsPrecedents } from "./utils/statsClasse";
import GelNormalisation from "./components/GelNormalisation";

// Défini hors du composant, et non dans son corps : là, ce serait un nouveau
// type de composant à chaque rendu — React démonterait puis remonterait tout
// son contenu à chaque frappe, et le champ en cours de saisie (gabarit LaTeX,
// commentaire du DS) perdrait le focus.
function Section(props) {
  var c = props.ctx;
  var th = c.th; var FONT = c.FONT; var exportOpen = c.exportOpen; var setExportOpen = c.setExportOpen;
  var key = props.skey;
  var isOpen = exportOpen[key] !== false; // ouvert par défaut sauf synthèse
  return (
    <div style={{ background: th.card, borderRadius: th.radius, border: "1px solid " + th.border, marginBottom: 10, boxShadow: th.shadow, overflow: "hidden" }}>
      <div onClick={function() { setExportOpen(function(prev) { var n = Object.assign({}, prev); n[key] = !isOpen; return n; }); }}
        style={{ display: "flex", alignItems: "center", gap: 10, padding: "13px 16px", cursor: "pointer", userSelect: "none" }}>
        <span style={{ fontSize: 16 }}>{props.icon}</span>
        <span style={{ fontSize: 14, fontWeight: 700, fontFamily: FONT, flex: 1 }}>{props.title}</span>
        <span style={{ fontSize: 11, color: th.textMuted, display: "inline-block", transition: "transform 0.28s ease", transform: isOpen ? "rotate(180deg)" : "rotate(0deg)" }}>{"▼"}</span>
      </div>
      <div style={{
        maxHeight: isOpen ? 2400 : 0,
        overflow: "hidden",
        transition: "max-height 0.38s ease",
      }}>
        <div style={{ borderTop: "1px solid " + th.border, padding: "0 16px 16px" }}>
          {props.children}
        </div>
      </div>
    </div>
  );
}

export default function ExportTab({
  th, FONT, FONT_B, MONO,
  exam, et,
  examNomDS, examDateDS,
  presents, corriges,
  students, grades, remarks, absents,
  exams, absentsAll, groupes, allRemarquesBase,
  seuils, seuilDifficile, seuilReussite, seuilPiege, bonusCompletConfig, clampQuestion,
  features,
  malusPaliers, malusManuel,
  commentaires, allRemarques,
  htmlConfig, setHtmlConfig, htmlStudentId,
  soundLinksEnabled, soundBaseUrl, soundAudioExt,
  gabaritTex, setGabaritTex,
  etablissement,
  synthese,
  exportOpen, setExportOpen,
  activeExamId,
  commentaireDS, setCommentaireDS,
  rapportClasseConfig, setRapportClasseConfig,
  githubPat, githubRepo,
  githubSave, githubLoad,
  syncLoading, syncStatus, syncDate,
  syncDailySnapshot, setSyncDailySnapshot,
  loadSnapshotList, snapshotLoading,
  getNote20, getBrut20,
  gelProps,
  exportCSV,
  nomFichierSynthese,
  exporterVersSynthese,
  retirerDsSynthese,
  telechargerSynthese,
  onFullBackup,
  onOpenRestore,
  backupBusy,
}) {
  var ft = features || { competences: true, coefficients: true, questionBonus: true, bonusComplet: true, malusAuto: true, questionPiege: true };
  // ── Helpers locaux ──────────────────────────────────────────
  var htmlStudent = corriges.find(function(s) { return s.id === htmlStudentId; }) || corriges[0];
  var htmlRankMap = {};
  if (corriges.length) {
    var htmlRanked = corriges.slice().sort(function(a, b) { return getNote20(b.id) - getNote20(a.id); });
    var htmlRg = 1;
    htmlRanked.forEach(function(r, i) {
      if (i > 0 && getNote20(r.id) < getNote20(htmlRanked[i - 1].id)) htmlRg = i + 1;
      htmlRankMap[r.id] = htmlRg;
    });
  }

  // ── Métadonnées du DS ───────────────────────────────────────
  var dsMeta = (
    <div style={{ fontSize: 12, color: th.textMuted, fontFamily: FONT_B, marginBottom: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
      <span>{examNomDS || "\u2014"}</span>
      <span>{"\u00B7"}</span>
      <span>{examDateDS || "\u2014"}</span>
      <span>{"\u00B7"}</span>
      <span>{presents.length + " \u00e9l\u00e8ves"}</span>
      <span>{"\u00B7"}</span>
      <span>{exam.exercises.length + " exercices"}</span>
      <span>{"\u00B7"}</span>
      <span>{et + " pts"}</span>
    </div>
  );

  // ── Accordéon générique (défini hors du composant, cf. Section) ──
  var sectionCtx = { th: th, FONT: FONT, exportOpen: exportOpen, setExportOpen: setExportOpen };

  // ── Ligne d'export ──────────────────────────────────────────
  function ExportRow(props) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid " + th.border + "66", gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, color: th.text, fontFamily: FONT_B }}>{props.label}</div>
          {props.sub && <div style={{ fontSize: 11, color: th.textMuted, fontFamily: FONT_B, marginTop: 2 }}>{props.sub}</div>}
        </div>
        <button onClick={props.onClick} disabled={props.disabled}
          style={{ flexShrink: 0, padding: "6px 14px", borderRadius: th.radiusSm, cursor: props.disabled ? "not-allowed" : "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: props.disabled ? th.surface : props.color || th.accent, border: "none", color: props.disabled ? th.textDim : "#fff", whiteSpace: "nowrap" }}>
          {props.btnLabel}
        </button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 760, margin: "0 auto" }}>
      <GelNormalisation {...gelProps} />

      {/* ── 📄 Pour les élèves ── */}
      <Section ctx={sectionCtx} skey="eleves" icon="📄" title="Pour les élèves">
        <div style={{ padding: "8px 0 0" }}>{dsMeta}</div>
        <ExportRow
          label={"Rapport HTML — " + (htmlStudent ? htmlStudent.prenom + " " + htmlStudent.nom : "—")}
          sub={"Élève affiché dans l'onglet Résultats"}
          btnLabel={"Télécharger .html"}
          color={th.accent}
          disabled={!htmlStudent}
          onClick={function() {
            if (!htmlStudent) return;
            var content = genererHtmlEleve({
              student: htmlStudent, exam: exam, grades: grades, remarks: remarks, absents: absents,
              allStudents: students, nomDS: examNomDS, dateDS: examDateDS, seuils: seuils,
              seuilDifficile: seuilDifficile, seuilReussite: seuilReussite, seuilPiege: seuilPiege,
              getNote20: getNote20, getBrut20: getBrut20, rankMap: htmlRankMap,
              malusPaliers: malusPaliers, malusManuel: malusManuel,
              commentaires: commentaires, allRemarques: allRemarques, htmlConfig: htmlConfig,
              soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
              bonusCompletConfig: bonusCompletConfig, clampQuestion: clampQuestion,
              features: ft,
            });
            var slug = (htmlStudent.nom + "_" + htmlStudent.prenom).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]/g, "_");
            downloadFile(content, "CR_" + (examNomDS || "DS").replace(/\s+/g, "_") + "_" + slug + ".html", "text/html;charset=utf-8;");
          }}
        />
        <ExportRow
          label={"Tous les rapports HTML"}
          sub={corriges.length + " fichiers · + impression groupée · + scripts PDF"}
          btnLabel={"Télécharger .zip"}
          color={th.success}
          disabled={!corriges.length}
          onClick={function() {
            if (!corriges.length) return;
            var htmlOpts = {
              exam: exam, students: students, grades: grades, remarks: remarks, absents: absents,
              nomDS: examNomDS, dateDS: examDateDS, seuils: seuils,
              seuilDifficile: seuilDifficile, seuilReussite: seuilReussite, seuilPiege: seuilPiege,
              getNote20: getNote20, getBrut20: getBrut20,
              malusPaliers: malusPaliers, malusManuel: malusManuel,
              commentaires: commentaires, allRemarques: allRemarques, htmlConfig: htmlConfig,
              soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
              bonusCompletConfig: bonusCompletConfig, clampQuestion: clampQuestion,
              features: ft,
            };
            var docs = genererHtmlTous(htmlOpts);
            var printable = genererHtmlTousPrintable(htmlOpts);
            var scripts = genererScriptsConversionPdf(examNomDS);
            var el = document.createElement("script");
            el.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
            el.onload = function() {
              var zip = new window.JSZip();
              docs.forEach(function(f) { zip.file(f.filename, f.content); });
              zip.file("IMPRIMER_TOUT.html", printable);
              zip.file("convertir_en_pdf.sh", scripts.sh);
              zip.file("convertir_en_pdf.py", scripts.py);
              zip.generateAsync({ type: "blob" }).then(function(blob) {
                var url = URL.createObjectURL(blob);
                var a = document.createElement("a"); a.href = url;
                a.download = "CR_" + (examNomDS || "DS").replace(/\s+/g, "_") + "_html.zip";
                document.body.appendChild(a); a.click();
                document.body.removeChild(a); URL.revokeObjectURL(url);
              });
            };
            el.onerror = function() { alert("Impossible de charger JSZip. Vérifiez votre connexion."); };
            document.head.appendChild(el);
          }}
        />
        {/* baremeLatex déplacé dans Réglages → Export → LaTeX */}
        <ExportRow
          label={"Rapport LaTeX — " + (htmlStudent ? htmlStudent.prenom + " " + htmlStudent.nom : "—")}
          sub={"Élève affiché dans l'onglet Résultats"}
          btnLabel={"Télécharger .tex"}
          color={th.accent}
          disabled={!htmlStudent}
          onClick={function() {
            if (!htmlStudent) return;
            var currentGab = gabaritTex || genererGabarit(examNomDS, examDateDS, etablissement);
            var docs = genererDocumentsIndividuels({
              gabarit: currentGab, exam: exam, students: students, grades: grades, remarks: remarks, absents: absents,
              nomDS: examNomDS, dateDS: examDateDS, seuils: seuils,
              seuilDifficile: seuilDifficile, seuilReussite: seuilReussite, seuilPiege: seuilPiege, getNote20: getNote20,
              malusPaliers: malusPaliers, malusManuel: malusManuel,
              commentaires: commentaires, allRemarques: allRemarques,
              soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
              bonusCompletConfig: bonusCompletConfig, clampQuestion: clampQuestion,
              features: ft,
              baremeLatex: htmlConfig.baremeLatex !== false,
              nonTraitees: htmlConfig.nonTraitees !== false,
            });
            var doc = docs.find(function(d) { return d.filename.indexOf(
              (htmlStudent.nom + "_" + htmlStudent.prenom).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30)
            ) !== -1; }) || docs[0];
            if (doc) downloadFile(doc.content, doc.filename, "text/x-tex");
          }}
        />
        <div style={{ borderBottom: "none" }}>
          <ExportRow
            label={"Tous les rapports LaTeX individuels"}
            sub={corriges.length + " fichiers .tex + script de compilation"}
            btnLabel={"Télécharger .zip"}
            color={th.success}
            disabled={!corriges.length}
            onClick={function() {
              if (!corriges.length) return;
              var currentGab = gabaritTex || genererGabarit(examNomDS, examDateDS, etablissement);
              var docs = genererDocumentsIndividuels({
                gabarit: currentGab, exam: exam, students: students, grades: grades, remarks: remarks, absents: absents,
                nomDS: examNomDS, dateDS: examDateDS, seuils: seuils,
                seuilDifficile: seuilDifficile, seuilReussite: seuilReussite, seuilPiege: seuilPiege, getNote20: getNote20,
                malusPaliers: malusPaliers, malusManuel: malusManuel,
                commentaires: commentaires, allRemarques: allRemarques,
                soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
                bonusCompletConfig: bonusCompletConfig, clampQuestion: clampQuestion,
                features: ft,
                baremeLatex: htmlConfig.baremeLatex !== false,
                nonTraitees: htmlConfig.nonTraitees !== false,
              });
              var script = genererScriptCompilation(examNomDS);
              var el = document.createElement("script");
              el.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
              el.onload = function() {
                var zip = new window.JSZip();
                docs.forEach(function(f) { zip.file(f.filename, f.content); });
                var scriptName = "compiler_" + (examNomDS || "DS").replace(/\s+/g, "_") + ".sh";
                zip.file(scriptName, script);
                zip.generateAsync({ type: "blob" }).then(function(blob) {
                  var url = URL.createObjectURL(blob);
                  var a = document.createElement("a"); a.href = url;
                  a.download = "CR_" + (examNomDS || "DS") + "_individuels.zip";
                  document.body.appendChild(a); a.click();
                  document.body.removeChild(a); URL.revokeObjectURL(url);
                });
              };
              el.onerror = function() { alert("Impossible de charger JSZip. Vérifiez votre connexion."); };
              document.head.appendChild(el);
            }}
          />
        </div>
      </Section>

      {/* ── 🗂️ Pour l'enseignant ── */}
      <Section ctx={sectionCtx} skey="enseignant" icon="🗂️" title="Pour l'enseignant">
        <div style={{ padding: "8px 0 0" }}>{dsMeta}</div>
        <ExportRow
          label={"Document LaTeX complet"}
          sub={"Tous les élèves en un seul fichier"}
          btnLabel={"Télécharger .tex"}
          color={th.accent}
          disabled={!corriges.length}
          onClick={function() {
            var currentGab = gabaritTex || genererGabarit(examNomDS, examDateDS, etablissement);
            var tex = genererDocumentComplet({
              gabarit: currentGab, exam: exam, students: students, grades: grades, remarks: remarks, absents: absents,
              nomDS: examNomDS, dateDS: examDateDS, seuils: seuils,
              seuilDifficile: seuilDifficile, seuilReussite: seuilReussite, seuilPiege: seuilPiege, getNote20: getNote20,
              malusPaliers: malusPaliers, malusManuel: malusManuel,
              commentaires: commentaires, allRemarques: allRemarques,
              soundLinksEnabled: soundLinksEnabled, soundBaseUrl: soundBaseUrl, soundAudioExt: soundAudioExt,
              bonusCompletConfig: bonusCompletConfig, clampQuestion: clampQuestion,
              features: ft,
              baremeLatex: htmlConfig.baremeLatex !== false,
              nonTraitees: htmlConfig.nonTraitees !== false,
            });
            downloadFile(tex, "CR_" + (examNomDS || "DS") + ".tex", "text/x-tex");
          }}
        />
        <ExportRow
          label={"Notes et compétences"}
          sub={"Récapitulatif CSV · colonnes configurables dans Réglages → 📤 Export"}
          btnLabel={"Télécharger .csv"}
          color={th.violet}
          disabled={!corriges.length}
          onClick={exportCSV}
        />

        {/* Sous-accordéon gabarit */}
        {(function() {
          var gabOpen = exportOpen["gabarit"] === true;
          return (
            <div style={{ marginTop: 10, border: "1px solid " + th.border, borderRadius: th.radiusSm, overflow: "hidden" }}>
              <div onClick={function() { setExportOpen(function(prev) { var n = Object.assign({}, prev); n["gabarit"] = !gabOpen; return n; }); }}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", cursor: "pointer", background: th.surface, userSelect: "none" }}>
                <span style={{ fontSize: 12, fontWeight: 700, fontFamily: FONT_B, flex: 1, color: th.text }}>{"Gabarit LaTeX"}</span>
                <span style={{ fontSize: 10, color: th.textMuted, fontFamily: FONT_B }}>{"Préambule et mise en forme"}</span>
                <span style={{ fontSize: 10, color: th.textMuted, display: "inline-block", transition: "transform 0.25s ease", transform: gabOpen ? "rotate(180deg)" : "rotate(0deg)", marginLeft: 6 }}>{"▼"}</span>
              </div>
              <div style={{ maxHeight: gabOpen ? 600 : 0, overflow: "hidden", transition: "max-height 0.32s ease" }}>
                <div style={{ borderTop: "1px solid " + th.border, padding: "10px 12px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
                    <button onClick={function() { setGabaritTex(genererGabarit(examNomDS, examDateDS, etablissement)); }}
                      style={{ fontSize: 10, color: th.textMuted, background: "none", border: "1px solid " + th.border, borderRadius: 4, padding: "2px 8px", cursor: "pointer", fontFamily: FONT_B }}>
                      {"Réinitialiser"}
                    </button>
                  </div>
                  <textarea
                    value={gabaritTex || genererGabarit(examNomDS, examDateDS, etablissement)}
                    onChange={function(e) { setGabaritTex(e.target.value); }}
                    style={{ width: "100%", minHeight: 200, background: th.surface, border: "1px solid " + th.border, borderRadius: th.radiusSm, padding: 10, fontSize: 10, fontFamily: MONO, color: th.text, resize: "vertical", outline: "none", lineHeight: 1.5, boxSizing: "border-box" }}
                  />
                  <div style={{ fontSize: 9, color: th.textDim, fontFamily: FONT_B, marginTop: 4 }}>
                    {"Préambule du document LaTeX. Ajoutez des packages, modifiez les en-têtes, etc."}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── Rapport de classe ── */}
        <div style={{ marginTop: 10 }}>
          <button onClick={function() { setExportOpen(Object.assign({}, exportOpen, { rapportClasse: !exportOpen.rapportClasse })); }}
            style={{ background: "none", border: "none", cursor: "pointer", color: th.text, fontFamily: FONT_B, fontSize: 13, fontWeight: 700, padding: "4px 0", display: "flex", alignItems: "center", gap: 6 }}>
            {exportOpen.rapportClasse ? "▾" : "▸"} 📊 Rapport de classe
          </button>
          {exportOpen.rapportClasse && (
            <div style={{ paddingLeft: 16, paddingTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
              {/* Commentaire DS */}
              <div>
                <div style={{ fontSize: 11, color: th.textMuted, marginBottom: 4 }}>Commentaire (affiché en tête de rapport)</div>
                <textarea
                  value={(commentaireDS && commentaireDS[activeExamId]) || ""}
                  onChange={function(e) {
                    var updated = Object.assign({}, commentaireDS, { [activeExamId]: e.target.value });
                    setCommentaireDS(updated);
                  }}
                  rows={3}
                  placeholder="Bilan général du devoir, points saillants…"
                  style={{ width: "100%", fontFamily: FONT, fontSize: 12, background: th.card, border: "1px solid " + th.border, color: th.text, borderRadius: 6, padding: "6px 8px", resize: "vertical", outline: "none" }}
                />
              </div>
              {/* Blocs */}
              <div>
                <div style={{ fontSize: 11, color: th.textMuted, marginBottom: 4 }}>Blocs à inclure</div>
                {[
                  { key: "commentaire",   label: "Commentaire" },
                  { key: "statsGlobales", label: "Statistiques globales" },
                  { key: "distribution",  label: "Distribution" },
                  { key: "parCompetence", label: "Par compétence (radar)" },
                  { key: "parExercice",   label: "Par exercice / question" },
                ].map(function(item) {
                  return (
                    <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginBottom: 3, cursor: "pointer" }}>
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
              {/* Bouton export */}
              <button
                disabled={!exam}
                onClick={function() {
                  var html = genererRapportClasse({
                    exam: exam,
                    students: students,
                    grades: grades,
                    absents: absents,
                    seuils: seuils,
                    seuilDifficile: seuilDifficile,
                    seuilReussite: seuilReussite,
                    seuilPiege: seuilPiege,
                    getNote20: getNote20,
                    htmlConfig: htmlConfig,
                    rapportClasseConfig: rapportClasseConfig,
                    commentaire: (commentaireDS && commentaireDS[activeExamId]) || "",
                    bonusCompletConfig: bonusCompletConfig,
                    features: ft,
                  });
                  var blob = new Blob([html], { type: "text/html" });
                  var url = URL.createObjectURL(blob);
                  var a = document.createElement("a");
                  a.href = url;
                  a.download = "rapport_classe_" + (exam.nomDS || "DS").replace(/\s+/g, "_") + ".html";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                style={{ alignSelf: "flex-start", padding: "7px 16px", borderRadius: 7, background: th.accent, color: "#fff", border: "none", cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, opacity: exam ? 1 : 0.5 }}>
                ⬇️ HTML rapport classe
              </button>

              {/* Article de classe LaTeX (faux article de recherche) */}
              {(function() {
                var tirages = (rapportClasseConfig && rapportClasseConfig.tirages) || {};
                var tirage = tirages[activeExamId] || 0;
                var nbDsPrec = examsPrecedents(exams || [], exam.id).filter(function(x) {
                  var abs = examAbsents(absentsAll || {}, x.id);
                  return students.some(function(st) { return !abs[st.id] && copieCorrigee(grades, st.id, x); });
                }).length;
                var incomplet = corriges.length < presents.length;
                function changerTirage(t) {
                  var n = Object.assign({}, tirages);
                  n[activeExamId] = t;
                  setRapportClasseConfig(Object.assign({}, rapportClasseConfig, { tirages: n }));
                }
                return (
                  <div style={{ borderTop: "1px solid " + th.border, paddingTop: 10, marginTop: 2, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: th.text, fontFamily: FONT_B }}>{"📰 Article de classe (LaTeX)"}</div>
                    <div style={{ fontSize: 11, color: th.textMuted, fontFamily: FONT_B, lineHeight: 1.5 }}>
                      {"Faux article de recherche pour toute la classe : statistiques collectives, aucune note individuelle. Les cases Commentaire, Par compétence et Par exercice ci-dessus s'appliquent aussi."}
                    </div>
                    {[
                      { key: "coauteurs", label: "Co-auteurs honoraires (top 5, sans note)" },
                      { key: "evolution", label: "Étude longitudinale (DS précédents)" },
                      { key: "annexe",    label: "Annexe : indicateurs par question" },
                    ].map(function(item) {
                      return (
                        <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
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
                    <div style={{ fontSize: 11, fontFamily: FONT_B, color: incomplet ? th.warning : th.textMuted }}>
                      {corriges.length + " copie" + (corriges.length > 1 ? "s" : "") + " corrigée" + (corriges.length > 1 ? "s" : "") + " sur " + presents.length
                        + (incomplet ? " — le classement (co-auteurs) peut encore changer" : "")
                        + " · " + (nbDsPrec ? nbDsPrec + " DS précédent" + (nbDsPrec > 1 ? "s" : "") : "aucun DS précédent")}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        disabled={!corriges.length}
                        onClick={function() {
                          var tex = genererArticleClasse({
                            exams: exams, examId: exam.id, students: students, grades: grades, absents: absentsAll || {},
                            groupes: groupes, remarks: remarks, malusManuel: malusManuel, allRemarques: allRemarquesBase,
                            etablissement: etablissement, nomDS: examNomDS, dateDS: examDateDS,
                            commentaire: (commentaireDS && commentaireDS[activeExamId]) || "",
                            config: rapportClasseConfig, articleTextes: htmlConfig.articleTextes || null,
                          });
                          downloadFile(tex, "Article_classe_" + (examNomDS || "DS").replace(/\s+/g, "_") + ".tex", "text/x-tex");
                        }}
                        style={{ padding: "7px 16px", borderRadius: 7, background: corriges.length ? th.accent : th.surface, color: corriges.length ? "#fff" : th.textDim, border: "none", cursor: corriges.length ? "pointer" : "not-allowed", fontFamily: FONT_B, fontSize: 12, fontWeight: 700 }}>
                        {"⬇️ Article .tex"}
                      </button>
                      <button onClick={function() { changerTirage(tirage + 1); }}
                        title={"Tire d'autres phrases pour ce DS (le même tirage redonne toujours le même texte)"}
                        style={{ padding: "7px 12px", borderRadius: 7, background: "transparent", color: th.text, border: "1px solid " + th.border, cursor: "pointer", fontFamily: FONT_B, fontSize: 12 }}>
                        {"🎲 Autre tirage" + (tirage ? " (n°" + tirage + ")" : "")}
                      </button>
                      {tirage > 0 && (
                        <button onClick={function() { changerTirage(0); }}
                          style={{ background: "none", border: "none", color: th.textMuted, cursor: "pointer", fontFamily: FONT_B, fontSize: 11, textDecoration: "underline" }}>
                          {"↺ Tirage initial"}
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 10, color: th.textDim, fontFamily: FONT_B }}>
                      {"Compiler avec xelatex, deux passes (renvois et références)."}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </Section>

      {/* ── 📊 Synthèse multi-DS ── */}
      {(function() {
        var dsDansSynthese = (function() {
          var seen = {}; var result = [];
          synthese.forEach(function(row) {
            if (!seen[row.examId]) {
              seen[row.examId] = true;
              result.push({ examId: row.examId, dsNom: row.dsNom, dsDate: row.dsDate, nb: synthese.filter(function(r) { return r.examId === row.examId; }).length });
            }
          });
          return trierParDate(result, function(d) { return d.dsDate; });
        })();
        var totalLignes = synthese.length;
        var dsActifDejaDedans = exam && dsDansSynthese.some(function(d) { return d.examId === exam.id; });
        return (
          <Section ctx={sectionCtx} skey="synthese" icon="📊" title={"Synthèse multi-DS" + (totalLignes > 0 ? " · " + dsDansSynthese.length + " DS" : "")}>
            <div style={{ fontSize: 12, color: th.textMuted, fontFamily: FONT_B, padding: "10px 0 6px" }}>
              {"CSV cumulatif · colonnes fixes : DS · Date · Nom · Prénom · Groupe · Note brute · Note normalisée · Rang · A · N · R · V"}
            </div>

            {dsDansSynthese.length > 0 && (
              <div style={{ marginBottom: 10, padding: "8px 10px", background: th.surface, borderRadius: th.radiusSm, border: "1px solid " + th.border }}>
                {dsDansSynthese.map(function(d) { return (
                  <div key={d.examId} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 0", borderBottom: "1px solid " + th.border + "44" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, fontFamily: FONT_B, color: th.text, flex: 1 }}>{d.dsNom || "—"}</span>
                    {d.dsDate && <span style={{ fontSize: 10, color: th.textMuted, fontFamily: FONT_B }}>{d.dsDate}</span>}
                    {!dateIsoDepuisSaisie(d.dsDate) && <span style={{ fontSize: 10, color: th.warning, fontFamily: FONT_B }}
                      title="Classé en fin de liste. Renseignez la date du DS (jj/mm/aaaa), puis ajoutez-le de nouveau à la synthèse.">{d.dsDate ? "⚠ date illisible" : "⚠ sans date"}</span>}
                    <span style={{ fontSize: 10, fontFamily: MONO, color: th.textDim }}>{d.nb + " él."}</span>
                    <button onClick={function() { retirerDsSynthese(d.examId); }}
                      style={{ background: "none", border: "none", color: th.textDim, cursor: "pointer", fontSize: 11, padding: "0 2px" }}
                      title={"Retirer " + (d.dsNom || "ce DS") + " de la synthèse"}>{"✕"}</button>
                  </div>
                ); })}
              </div>
            )}

            {totalLignes === 0 && (
              <div style={{ textAlign: "center", padding: "12px 0", color: th.textDim, fontSize: 12, fontFamily: FONT_B, fontStyle: "italic" }}>
                {"Aucun DS dans la synthèse. Commencez par ajouter le DS actuel."}
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={exporterVersSynthese} disabled={!corriges.length}
                style={{ flex: 1, padding: "11px", borderRadius: th.radiusSm, cursor: corriges.length ? "pointer" : "not-allowed", fontFamily: FONT_B, fontSize: 13, fontWeight: 700, background: dsActifDejaDedans ? th.warningBg : th.accentBg, border: "1px solid " + (dsActifDejaDedans ? th.warning + "55" : th.accent + "55"), color: dsActifDejaDedans ? th.warning : th.accent }}>
                {dsActifDejaDedans ? "🔄 Remplacer le DS actuel" : "💾 Ajouter le DS actuel"}
              </button>
              <button onClick={telechargerSynthese} disabled={!totalLignes}
                style={{ flex: 1, padding: "11px", borderRadius: th.radiusSm, cursor: totalLignes ? "pointer" : "not-allowed", fontFamily: FONT_B, fontSize: 13, fontWeight: 700, background: totalLignes ? th.success : th.surface, border: "1px solid " + (totalLignes ? th.success + "55" : th.border), color: totalLignes ? "#fff" : th.textDim }}>
                {"📥 Télécharger " + nomFichierSynthese()}
              </button>
            </div>
          </Section>
        );
      })()}



    </div>
  );
}
