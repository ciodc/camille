import { createRoot } from "react-dom/client";
import "./styles.css";

function StandaloneApp() {
  return (
    <main className="standalone">
      <p className="eyebrow">Standalone mode</p>
      <h1>Camille React Users</h1>
      <p>This entry is for framework-local development. Camille uses the exported MicroAppModule from <code>./integrated</code>.</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StandaloneApp />);
