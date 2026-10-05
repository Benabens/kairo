# Plan multi-utilisateur — remplacé

Ce plan (septembre 2026) est remplacé par **`docs/TENANCY.md`**, le contrat du lancement public
(chantier 1 de `docs/prompts/LAUNCH-PUBLIC.md`).

Ce qui a changé par rapport à l'ancien plan :
- le catalogue d'offres est **partagé** (pas de `user_id` sur `opportunity`, pas d'unicité par
  utilisateur) ; la note et l'éligibilité vivent dans `opportunity_user` ;
- l'inscription s'ouvre par un drapeau (`kairo_config.signup_open` + `KAIRO_SIGNUP_OPEN`), le
  trigger d'allowlist n'est pas retiré ;
- le propriétaire est reconnu par son identifiant de compte, plus par l'adresse du jeton.
