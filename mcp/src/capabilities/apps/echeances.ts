import { kairoApp } from "../../apps/define.js";
import html from "../../apps/generated/echeances.js";

export default kairoApp({
  uri: "ui://kairo/echeances",
  name: "echeances",
  title: "Échéances",
  description: "Dates limites à venir, groupées par jour, avec la fenêtre 7 · 14 · 30 jours.",
  tools: ["echeances"],
  html,
});
