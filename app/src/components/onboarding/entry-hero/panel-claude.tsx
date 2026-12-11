"use client";

/**
 * Panneau 4 : Kairo dans Claude. Une conversation où Claude appelle les vrais outils du
 * connecteur Kairo (MCP : meilleures_offres, echeances, ajouter_wishlist, preparer_candidature).
 * Les messages arrivent l'un après l'autre ; en mouvement réduit, tout est déjà là.
 */
export function PanelClaude() {
  return (
    <div className="eh-win eh-chat">
      <div className="eh-win-bar">
        <span className="eh-app-dots"><i /><i /><i /></span>
        <b>Claude</b>
        <span className="eh-win-sub">Connecteur Kairo activé</span>
      </div>
      <div className="eh-chat-body">
        <p className="eh-msg eh-msg-me">Qu&apos;est-ce que je regarde en premier aujourd&apos;hui&nbsp;?</p>
        <p className="eh-tool"><span>Kairo</span> meilleures_offres <span>Kairo</span> echeances</p>
        <div className="eh-msg eh-msg-ai">
          <p>Trois offres sortent du lot ce matin&nbsp;:</p>
          <ol>
            <li><b>Mistral AI</b>, LLM Research Intern <em>96</em></li>
            <li><b>Hugging Face</b>, Open-Source ML Intern <em>93</em></li>
            <li><b>Google DeepMind</b>, Research Engineering Intern <em>91</em></li>
          </ol>
          <p>La plus pressée&nbsp;: Meta ferme dans 4 jours.</p>
        </div>
        <p className="eh-msg eh-msg-me">Mets Mistral dans ma wishlist et prépare la candidature.</p>
        <p className="eh-tool"><span>Kairo</span> ajouter_wishlist <span>Kairo</span> preparer_candidature</p>
        <p className="eh-msg eh-msg-ai">C&apos;est fait. Le dossier Mistral AI t&apos;attend dans Kairo&nbsp;; rien ne part sans toi.</p>
      </div>
    </div>
  );
}
