# La boîte Gmail n'est lue que pour le propriétaire ; les autres comptes font suivre leurs messages

Lire une boîte Gmail par l'API demande un scope restreint (`gmail.readonly`, et même
`gmail.metadata`) : pour une application publique, c'est une vérification de Google plus un audit
de sécurité CASA à repasser tous les 12 mois. Kairo lit donc Gmail seulement pour le compte de
Ben, depuis son Mac, avec un projet Google à part (usage personnel, moins de 100 utilisateurs :
exempté de vérification) et un jeton gardé dans un fichier local ; les autres comptes font suivre
leurs messages de recruteurs vers une adresse de suivi secrète (réception Resend), sans aucun
accès à leur boîte. Décidé par Ben le 07/10/2026 (Q4, Q5 de `docs/COPILOT-SPEC.md`), mis en œuvre
le 20/10/2026.

## Conséquences

- Le corps d'un message n'entre jamais en base : sur le Mac, il est lu puis oublié ; par
  l'adresse de suivi, la file ne porte que l'identifiant Resend du message, et le worker le relit
  chez Resend au moment de le lire. Restent en base : domaine de l'expéditeur, objet, date,
  la citation vérifiée, l'effet.
- Le projet Google de Ben doit être « In production » (non vérifié) : en « Testing », le jeton
  expire au bout de 7 jours.
- Ouvrir la boîte connectée à tous les comptes reste possible : vérification de la marque,
  vidéo de démonstration, audit CASA (voir `docs/MAILSYNC.md` § Comptes publics).
