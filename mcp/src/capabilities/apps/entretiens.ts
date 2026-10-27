import { kairoApp } from "../../apps/define.js";
import html from "../../apps/generated/entretiens.js";

export default kairoApp({
  uri: "ui://kairo/entretiens",
  name: "entretiens",
  title: "Entretiens",
  description: "Entretiens et tests passés, filtrables par résultat ; les exercices de chacun se déplient.",
  tools: ["entretiens"],
  html,
});
