import { kairoApp } from "../../apps/define.js";
import html from "../../apps/generated/offres.js";

export default kairoApp({
  uri: "ui://kairo/offres",
  name: "offres",
  title: "Offres",
  description: "Liste d'offres du compte (meilleures offres, recherche) : note, raison, échéance, fiche dépliable.",
  tools: ["meilleures_offres", "chercher"],
  html,
});
