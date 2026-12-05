// ═══════════════════════════════════════════════════════════════════
// GelNormalisation — bandeau « figer / défiger la normalisation » du DS
// ═══════════════════════════════════════════════════════════════════
//
// Affiché en Correction, en Export et dans Réglages → Notes. Rien à afficher
// pour un DS sans normalisation.

export default function GelNormalisation(props) {
  var th = props.th; var FONT_B = props.FONT_B;
  var gel = props.gel;
  if (props.normMethod === "none") return null;

  var nbFigees = gel ? Object.keys(gel.notes).length : 0;
  var aucune = !gel && props.nbCorriges === 0;
  var restantes = props.nbPresents - props.nbCorriges;
  var couleur = gel ? th.success : th.warning;

  var titre = gel ? "🔒 Normalisation figée" : "🔓 Normalisation non figée";
  var detail = gel
    ? "Depuis le " + gel.date + " (" + nbFigees + " copies). Retoucher une copie ne change que sa note."
    : aucune
      ? "Aucune copie corrigée à figer."
      : "Une retouche modifie aussi les notes des autres."
        + (restantes > 0 ? " Attention : " + restantes + " copie(s) pas encore corrigée(s)." : "");

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px", marginBottom: 10, borderRadius: th.radius, border: "2px solid " + couleur, background: couleur + "14", fontFamily: FONT_B }}>
      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: th.text }}>{titre}</div>
        <div style={{ fontSize: 11, color: th.textMuted, marginTop: 2, lineHeight: 1.4 }}>{detail}</div>
      </div>
      {gel
        ? <button type="button" onClick={props.onDefiger}
            style={{ padding: "8px 14px", borderRadius: th.radiusSm, cursor: "pointer", fontFamily: FONT_B, fontSize: 12, fontWeight: 700, background: th.card, border: "1px solid " + th.border, color: th.text, whiteSpace: "nowrap" }}>
            {"Défiger"}
          </button>
        : <button type="button" onClick={props.onFiger} disabled={aucune}
            style={{ padding: "10px 18px", borderRadius: th.radiusSm, cursor: aucune ? "not-allowed" : "pointer", fontFamily: FONT_B, fontSize: 14, fontWeight: 700, background: aucune ? th.surface : th.accent, border: "none", color: aucune ? th.textDim : "#fff", whiteSpace: "nowrap" }}>
            {"🔒 Figer la normalisation"}
          </button>}
    </div>
  );
}
