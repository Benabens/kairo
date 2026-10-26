import { kairoApp } from "../../apps/define.js";
import html from "../../apps/generated/offre.js";

export default kairoApp({
  uri: "ui://kairo/offre",
  name: "offre",
  title: "Fiche de l'offre",
  description: "Fiche d'une offre : note et sa raison, éligibilité citée, propriétés, description, liens.",
  tools: ["offre"],
  html,
});
