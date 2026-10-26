import { kairoApp } from "../../apps/define.js";
import html from "../../apps/generated/pipeline.js";

export default kairoApp({
  uri: "ui://kairo/pipeline",
  name: "pipeline",
  title: "Candidatures",
  description: "Candidatures suivies, une colonne par étape du Pipeline, filtrables par réponse.",
  tools: ["suivi"],
  html,
});
