-- Correction qualité #1 (suite) : un hackathon n'a pas de « date limite
-- d'inscription » au sens de l'app — on peut rejoindre jusqu'à la fin. Sa
-- fenêtre de soumission reste dans la description, mais ne doit plus alimenter
-- les « Échéances » d'Aujourd'hui (Devpost la posait comme deadline, ce qui
-- noyait la page de hackathons à 0-2 jours). MLH était déjà passé NULL en 006.
-- Les CONFÉRENCES gardent leur CFP (vraie date limite pour proposer un talk).

update opportunity set deadline = null where kind = 'hackathon';
