"""Suivi par e-mail (migration 155) : les messages de recruteurs lus pour un compte.

`message`  ce qu'on garde d'un e-mail le temps de le lire (jamais écrit tel quel) ;
`attach`   le rattachement à UNE candidature, sans jamais deviner ;
`read`     la lecture par le modèle, puis la vérification par le code (citations, dates) ;
`record`   ce qui part en base (`mail_record`) : jamais le corps ;
`gmail`    la boîte du propriétaire, en lecture seule, depuis son Mac ;
`resend`   l'adresse de suivi des autres comptes (migration 156).
"""
