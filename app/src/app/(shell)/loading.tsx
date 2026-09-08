/**
 * Fallback de chargement du shell : le layout `(shell)` lit les données Supabase
 * côté serveur (`getServerBootstrapData`) — ce squelette sobre s'affiche pendant
 * ce fetch au lieu d'un écran blanc. Purement décoratif (aria-hidden).
 */
export default function ShellLoading() {
  return (
    <div className="scroll" aria-hidden="true">
      <div className="sk-page">
        <div className="sk sk-h1" />
        <div className="sk sk-line sk-sub" />
        <div className="sk-cards">
          {Array.from({ length: 6 }).map((_, i) => (
            <div className="sk sk-card" key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
