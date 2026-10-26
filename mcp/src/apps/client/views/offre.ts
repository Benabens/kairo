/** Vue `ui://kairo/offre` — fiche de l'offre rendue par l'outil `offre`. */
import { fiche } from "../fiche.js";
import { mount } from "../shell.js";
import { parseOffer } from "../types.js";

mount({
  name: "kairo-offre",
  title: "Fiche de l'offre",
  parse: parseOffer,
  render(root, d, api) {
    root.append(fiche(d, api));
  },
});
