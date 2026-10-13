# Banque de réponses — textes libres des formulaires (versionnée)

Chaque bloc est un **brouillon — à valider par Ben**, tiré UNIQUEMENT de la fiche CV
(`Brain/CV/CV.md`, V5, §9) et de ses règles d'honnêteté (§8). Le planificateur peut
adapter un bloc à une offre (claude-cli local), mais seulement à partir de ces blocs et des
faits du CV ; chaque texte généré cite ses sources (`answers:<id>` et `cv:<section>`).
Règles §8 rappelées : pas de « solo / built alone », pas de « RAG », diplôme = Communication
Systems, aucun résultat Biosynex avant d'avoir commencé, jamais « fondateur de Flare AIO ».

Relue contre le CV en vigueur (§9, passes des 29/09, 30/09 et 08/10) le 13/10/2026, après le
test réel (point 23 : un brouillon citait des chiffres retirés du CV) : plus de « 16,000+ », de
« 35 career boards », d'« Indeed/LinkedIn » ni de nombre de lignes pour Kairo ; camp d'été à 80
enfants et 15 animateurs. Quand le CV change, cette banque change avec lui : le copilote liste
les chiffres que cite un brouillon, il ne sait pas les comparer au PDF.

## why_company — brouillon — à valider par Ben
<!-- id: why_company · sources: cv:§9 PROJECTS (Kairo), cv:§9 EDUCATION -->
I am a third-year Communication Systems student at EPFL who spends most of his free time
building systems end to end — a daily pipeline that crawls career boards and scores every
opening against a user's profile, a public-transport journey planner over 258 MB of real
timetables, an
ML classifier written from scratch in NumPy. What attracts me to {{company}} is the
combination of hard technical problems and small teams where an intern's code ships. I
want to spend a summer learning from engineers who care about correctness and performance
as much as I do.

## why_role — brouillon — à valider par Ben
<!-- id: why_role · sources: cv:§9 EDUCATION (coursework), cv:§9 PROJECTS (ReCHor, Gaming Addiction) -->
The role matches what I have enjoyed most in my degree: algorithms (Algorithms I, 5.5/6),
machine learning (Introduction to ML, 5.75/6) and systems programming (Computer Systems,
networking in C). In ReCHor I implemented the Connection Scan Algorithm with memory-mapped,
bit-packed storage and 3,600 lines of tests; in the CS-233 project I wrote KNN, logistic
regression and an MLP with hand-written backpropagation. I am looking for an internship
where that mix of rigor and pragmatism is the daily standard.

## project — brouillon — à valider par Ben
<!-- id: project · sources: cv:§9 PROJECTS (Kairo), cv:§8 (règle « pas de solo ») -->
Kairo is an internship search and application platform I designed and shipped: a daily
pipeline (Python, Supabase, GitHub Actions) crawls career boards, programme and free-credit
feeds, deduplicates every opening and scores it against the user's profile, and extracts
deadlines and eligibility with verbatim quotes so nothing is invented. It tracks every
deadline and pre-fills application forms, with 160+ tests, CI and a Next.js front end on
Vercel; the code is written with AI agents, which I say openly, and I own every design
decision and every test.

## anything_else — brouillon — à valider par Ben
<!-- id: anything_else · sources: cv:§9 WORK EXPERIENCE (EPFL TA), cv:§9 LEADERSHIP -->
Alongside my studies I am a Teaching Assistant for a 1,000+ student Mechanics course at
EPFL (weekly 2-hour exercise session, Ed forum), and I co-directed a one-month summer camp
for 80 children with a team of 15 counsellors. I am available for a full summer
internship in 2027, or a full semester from February 2027.

## availability — brouillon — à valider par Ben
<!-- id: availability · sources: scraper/me.yaml availability -->
Available from February 2027 for a full semester, or for the summer of 2027 (June to
September). I cannot start before February 2027 because of a teaching-assistant commitment
that runs until the end of January 2027.

## degree_program — brouillon — à valider par Ben
<!-- id: degree_program · sources: ben:2026-10-05 (brief Pinterest), cv:§9 EDUCATION -->
I am currently a BSc student in Communication Systems at EPFL (Lausanne); I plan to start an MSc in Computer Science / Data Science in 2028.
