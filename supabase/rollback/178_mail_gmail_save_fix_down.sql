-- Retour arrière de la 178 : sans objet. Elle ne fait que remettre un WHERE à un UPDATE que
-- pg-safeupdate refusait en prod ; revenir au corps de la 177 recasserait « Connecter Gmail ».
-- Pour retirer toute la fonction, c'est le retour arrière de la 177.
select 1;
