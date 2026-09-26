# Ce qu'on te demande — exigences des stages à échéance proche (2026-09-26)

Généré par `scraper/requirements_report.py` à partir de **162 annonces** analysées par `requirements.py` (stages dont la deadline tombe dans les 60 jours, hors écartées). Chaque exigence dure a été **citée mot pour mot** dans l'annonce (sinon jetée) ; les statuts viennent de `scraper/me.yaml` (à confirmer par Ben — après modification : `uv run python requirements.py --refit` puis régénérer ce rapport). Ce rapport est **informatif** : il ne touche ni au score, ni au tri, ni aux écrans de l'app.

## En bref

- **162 annonces** analysées · **78 bloquantes** (administratif / calendaire, dont 13 par préavis seul : début avant février 2027) · 84 ok.
- **607 exigences distinctes** : 37 acquises (cursus ou techno), 3 en cours ce semestre, 6 au programme BA5/BA6, 2 partielles, **559 manquantes** (technos à coder).
- À aller chercher en priorité (offres concernées) : **SQL** (37), **Javascript** (29), **C++** (28), **Go** (23), **AWS** (17), **Data Science** (14).
- ⚠ **Relevé de notes demandé par 31 annonces** — pas de relevé de notes EPFL disponible : trou à combler avant de candidater.

## Ce qu'on te demande le plus

Toutes catégories, par nombre d'offres (« dont exigée » = formulée comme obligatoire, le reste est souhaité).

| # | Exigence | Offres | dont exigée | Toi | Exemple |
|---|---|---:|---:|---|---|
| 1 | **Python** <small>langage</small> | 84 | 60 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 2 | **English (professional working proficiency)** <small>langue parlée</small> | 69 | 68 | acquis ✓ | « English proficiency is a requirement for this internship program. » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **SQL** <small>langage</small> | 37 | 24 | manquant ✗ <br><small>absent de me.yaml</small> | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 4 | **Machine Learning** <small>domaine</small> | 35 | 12 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 5 | **Java** <small>outil</small> | 34 | 24 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 6 | **Javascript** <small>outil</small> | 29 | 18 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 7 | **C++** <small>langage</small> | 28 | 21 | manquant ✗ <br><small>explicitement pas encore fait</small> | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **computer science** <small>domaine</small> | 23 | 19 | acquis ✓ | « Currently enrolled in a Bachelor's or Master's degree in Computer Science or a related technical field » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 9 | **Go** <small>langage</small> | 23 | 7 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 10 | **git** <small>outil</small> | 17 | 9 | acquis ✓ | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 11 | **AWS** <small>outil</small> | 17 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Knowledge of cloud platforms such as AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 12 | **C** <small>outil</small> | 16 | 13 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 13 | **Data Science** <small>domaine</small> | 14 | 11 | manquant ✗ <br><small>absent de me.yaml</small> | « Currently enrolled at a Canadian post-secondary institution with a focus on Data/Computer Science, Mathematic… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 14 | **infrastructure** <small>domaine</small> | 14 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 15 | **Dutch** <small>langue parlée</small> | 13 | 11 | manquant ✗ <br><small>langue non parlée</small> | « Fluency in Dutch is required » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 16 | **software development** <small>domaine</small> | 13 | 10 | acquis ✓ | « Pursuing a Bachelor's degree or post secondary or training experience with a focus on subjects in software de… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 17 | **Cybersecurity** <small>domaine</small> | 13 | 8 | au programme 📅 <br><small>COM-301 Computer security and privacy</small> | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 18 | **C#** <small>outil</small> | 13 | 4 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 19 | **Web Application Development** <small>domaine</small> | 13 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 20 | **AI/ML** <small>domaine</small> | 13 | 0 | acquis ✓ | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 21 | **R** <small>langage</small> | 11 | 5 | manquant ✗ <br><small>absent de me.yaml</small> | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 22 | **TypeScript** <small>langage</small> | 11 | 4 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 23 | **Natural language processing** <small>domaine</small> | 11 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 24 | **mathematics** <small>domaine</small> | 10 | 7 | acquis ✓ | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 25 | **Mechanical Engineering** <small>domaine</small> | 10 | 7 | manquant ✗ <br><small>absent de me.yaml</small> | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 26 | **statistics** <small>domaine</small> | 10 | 6 | en cours 📘 <br><small>MATH-232 Probabilités et statistique (pour IC)</small> | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 27 | **Docker** <small>outil</small> | 10 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 28 | **Networking** <small>domaine</small> | 10 | 1 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 29 | **Power BI** <small>outil</small> | 10 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 30 | **Artificial Intelligence** <small>domaine</small> | 9 | 6 | acquis ✓ | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 31 | **DevOps** <small>domaine</small> | 9 | 6 | manquant ✗ <br><small>absent de me.yaml</small> | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 32 | **Azure** <small>outil</small> | 9 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 33 | **React** <small>langage</small> | 9 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Frontend Engineering Interns should have experience with the TypeScript programming language, and experience … » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 34 | **Distributed and parallel systems** <small>domaine</small> | 9 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 35 | **Mobile application development** <small>domaine</small> | 9 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 36 | **Security software development** <small>domaine</small> | 9 | 0 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 37 | **Software Engineering** <small>domaine</small> | 8 | 6 | acquis ✓ | « Experience writing or shipping software as part of coursework, personal projects, internships, coding competi… » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 38 | **Linux** <small>outil</small> | 8 | 2 | acquis ✓ | « Linux environment and shell scripting is a plus » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 39 | **AI** <small>domaine</small> | 8 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience applying machine learning, AI or advanced statistical techniques to real-world quantitative or fin… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 40 | **information retrieval** <small>domaine</small> | 8 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |

## À aller chercher (manquant) — quoi coder ensuite

Technos demandées que ni le cursus ni tes projets ne couvrent : c'est à coder toi-même. En haut : ce qui ouvre le plus d'offres.

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **SQL** <small>langage</small> | 37 | 24 | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 2 | **Javascript** <small>outil</small> | 29 | 18 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **C++** <small>langage</small> | 28 | 21 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 4 | **Go** <small>langage</small> | 23 | 7 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 5 | **AWS** <small>outil</small> | 17 | 1 | « Knowledge of cloud platforms such as AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 6 | **Data Science** <small>domaine</small> | 14 | 11 | « Currently enrolled at a Canadian post-secondary institution with a focus on Data/Computer Science, Mathematic… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 7 | **infrastructure** <small>domaine</small> | 14 | 2 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **Dutch** <small>langue parlée</small> | 13 | 11 | « Fluency in Dutch is required » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 9 | **C#** <small>outil</small> | 13 | 4 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 10 | **Web Application Development** <small>domaine</small> | 13 | 1 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 11 | **R** <small>langage</small> | 11 | 5 | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 12 | **TypeScript** <small>langage</small> | 11 | 4 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 13 | **Natural language processing** <small>domaine</small> | 11 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 14 | **Mechanical Engineering** <small>domaine</small> | 10 | 7 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 15 | **Docker** <small>outil</small> | 10 | 2 | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 16 | **Power BI** <small>outil</small> | 10 | 0 | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 17 | **DevOps** <small>domaine</small> | 9 | 6 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 18 | **Azure** <small>outil</small> | 9 | 1 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 19 | **React** <small>langage</small> | 9 | 1 | « Frontend Engineering Interns should have experience with the TypeScript programming language, and experience … » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 20 | **Distributed and parallel systems** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 21 | **Mobile application development** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 22 | **AI** <small>domaine</small> | 8 | 1 | « Experience applying machine learning, AI or advanced statistical techniques to real-world quantitative or fin… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 23 | **information retrieval** <small>domaine</small> | 8 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 24 | **Tableau** <small>langage</small> | 8 | 0 | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 25 | **Unix/Linux** <small>outil</small> | 8 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 26 | **Data Engineering** <small>domaine</small> | 7 | 6 | « Interest in data engineering, analytics engineering, AI/ML, or large-scale data platforms » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 27 | **Electrical engineering** <small>domaine</small> | 7 | 5 | « Currently pursuing a bachelor's degree or higher in Statistics, Mathematics, Computer Science, Physics, Elect… » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 28 | **Excel** <small>outil</small> | 7 | 3 | « Exposure to tools like Excel, Power BI, Tableau or similar » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)) |
| 29 | **Kubernetes** <small>outil</small> | 7 | 3 | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 30 | **MATLAB** <small>langage</small> | 7 | 3 | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 31 | **Engineering** <small>domaine</small> | 6 | 5 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 32 | **Computer Vision** <small>domaine</small> | 6 | 4 | « Experience with Computer Vision and Machine Learning with understanding of their underlying theory » — Sony ([annonce](https://ch.indeed.com/viewjob?jk=7acf03175d5d4943)) |
| 33 | **Data Analytics** <small>domaine</small> | 6 | 4 | « Exposure to quantitative, analytical or data-related disciplines such as statistics, probability, data analyt… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 34 | **Data Analysis** <small>domaine</small> | 6 | 3 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 35 | **quantitative finance** <small>domaine</small> | 6 | 3 | « Experience with numerical methods, stochastic modelling and computational finance techniques. Knowledge of fi… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 36 | **CSS** <small>outil</small> | 6 | 0 | « Experience with common web development languages, such as JavaScript, HTML, and CSS » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 37 | **developing large software systems** <small>domaine</small> | 6 | 0 | « Experience with AI/ML, Infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 38 | **Bash** <small>outil</small> | 5 | 4 | « SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 39 | **Risk Management** <small>domaine</small> | 5 | 3 | « Interest in how financial institutions identify, measure, monitor, and manage risk using data, models, and an… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 40 | **Insurance** <small>domaine</small> | 5 | 2 | « Joining our P&C Insurance team » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)) |
| 41 | **REST APIs** <small>outil</small> | 5 | 2 | « Familiarity with REST APIs » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 42 | **HTML** <small>langage</small> | 5 | 0 | « Experience with common web development languages, such as JavaScript, HTML, and CSS » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 43 | **Microsoft Office Suite** <small>outil</small> | 4 | 4 | « Proficiency in Microsoft Office Suite » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 44 | **CI/CD** <small>langage</small> | 4 | 3 | « CI/CD tools » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 45 | **Microsoft Excel** <small>outil</small> | 4 | 3 | « Proficiency in the use of Microsoft Office » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 46 | **SAS** <small>outil</small> | 4 | 2 | « Prior experience with Python, R or SAS is beneficial » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 47 | **Finance** <small>domaine</small> | 4 | 1 | « An appreciation of different areas of finance and how they interact is useful » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)) |
| 48 | **Generative AI** <small>domaine</small> | 4 | 1 | « Understanding of Generative AI concepts, appropriate use contexts, and prompt based workflows. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 49 | **Robotics** <small>domaine</small> | 4 | 1 | « we are looking for a student with a background in Artificial Intelligence, Computer Science, Data Science, Ro… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 50 | **Angular** <small>outil</small> | 4 | 0 | « Experience with Python, JavaScript, Django Web Framework, Angular » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 51 | **Business Intelligence** <small>domaine</small> | 4 | 0 | « Familiarity with data analytics, reporting, or business intelligence concepts would be beneficial » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)) |
| 52 | **GCP** <small>outil</small> | 4 | 0 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 53 | **Jira** <small>outil</small> | 4 | 0 | « use Confluence/Jira for collaboration » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 54 | **Microsoft Office** <small>outil</small> | 3 | 3 | « Strong command of Microsoft Office Tools. » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 55 | **Cloud infrastructure** <small>domaine</small> | 3 | 2 | « Foundational understanding of cloud or infrastructure concepts » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 56 | **Compliance** <small>domaine</small> | 3 | 2 | « handle the team's intake requests for cybersecurity risk and compliance related activities » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 57 | **Economics** <small>domaine</small> | 3 | 2 | « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathema… » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 58 | **Pandas** <small>outil</small> | 3 | 2 | « Advanced experience with Pandas for data manipulation and transformation » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 59 | **PowerPoint** <small>outil</small> | 3 | 2 | « Proficiency with MS Office (Excel, Word, PowerPoint) including advanced Excel functions » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 60 | **Agentic AI** <small>domaine</small> | 3 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 61 | **Ansible** <small>outil</small> | 3 | 1 | « Infrastructure-as-Code (bijv. Ansible) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 62 | **Claude** <small>outil</small> | 3 | 1 | « Hands-on experience building with LLMs beyond casual chatting: class projects, hackathons, or personal projec… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 63 | **Claude Code** <small>outil</small> | 3 | 1 | « Fluency with AI-assisted development tools (e.g., Claude Code, Cursor) is a strong plus. » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 64 | **Containers** <small>outil</small> | 3 | 1 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 65 | **Copilot** <small>outil</small> | 3 | 1 | « build AI proficiency by leveraging tools like Copilot to boost productivity and code quality » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 66 | **embedded software** <small>domaine</small> | 3 | 1 | « This is a great opportunity to learn how to develop embedded software in a commercial environment » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 67 | **Kotlin** <small>langage</small> | 3 | 1 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 68 | **Rust** <small>langage</small> | 3 | 1 | « familiarity with C, C++, Python, and/or Rust is preferred » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 69 | **SQL Server** <small>outil</small> | 3 | 1 | « DB2, SQL Server » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 70 | **Airflow** <small>outil</small> | 3 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 71 | **Confluence** <small>outil</small> | 3 | 0 | « use Confluence/Jira for collaboration » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 72 | **Deep Learning** <small>domaine</small> | 3 | 0 | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 73 | **Distributed Systems** <small>domaine</small> | 3 | 0 | « Distributed systems & integration - APIs, event-driven architectures, microservices and modern integration pa… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 74 | **Penetration testing** <small>outil</small> | 3 | 0 | « Familiarity with vulnerability scanning tools and/or penetration testing techniques » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 75 | **Snowflake** <small>outil</small> | 3 | 0 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 76 | **Spark** <small>outil</small> | 3 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 77 | **Unix/Linux environments** <small>domaine</small> | 3 | 0 | « Experience with AI/ML, Infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 78 | **Windows** <small>outil</small> | 3 | 0 | « Familiarity with fundamentals of operating systems, including Linux, macOS, or Windows. » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 79 | **Biostatistics** <small>domaine</small> | 2 | 2 | « Role 1 – Biostatistics & Data Science » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=3e823e042753a050)) |
| 80 | **Business Strategy** <small>domaine</small> | 2 | 2 | « Strong interest in the intersection of business strategy, technology and AI » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 81 | **chemistry** <small>langage</small> | 2 | 2 | « Currently undertaking an undergraduate chemistry degree » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 82 | **DNS** <small>domaine</small> | 2 | 2 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 83 | **Electrical/Avionics Engineering** <small>domaine</small> | 2 | 2 | « Electrical/Avionics, Mechanical, or Structural engineer » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 84 | **Electronic or Electrical Engineering** <small>domaine</small> | 2 | 2 | « if you are studying one of the below degrees apply now; Electronic or Electrical Engineering » — Siemens ([annonce](https://uk.indeed.com/viewjob?jk=dc4001b328e48558)) |
| 85 | **financial markets** <small>domaine</small> | 2 | 2 | « is familiar with financial markets and products » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 86 | **GitHub** <small>outil</small> | 2 | 2 | « Technical Skills required: Java, GitHub » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=8ad2441b69b67be6)) |
| 87 | **Infrastructure-as-Code** <small>outil</small> | 2 | 2 | « Infrastructure-as-Code (bijv. Ansible) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 88 | **Network infrastructure** <small>domaine</small> | 2 | 2 | « kennis van cybersecurity, core internetinfrastructuur » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 89 | **network protocols** <small>domaine</small> | 2 | 2 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 90 | **Oracle** <small>outil</small> | 2 | 2 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 91 | **Programming Languages** <small>outil</small> | 2 | 2 | « Applies deep knowledge of algorithms, data structures and programming languages » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1511a0e04a9f43a8)) |
| 92 | **quantitative analysis** <small>domaine</small> | 2 | 2 | « Clear motivation for exploring a quantitative, data or analytical career within risk management » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 93 | **Structural Engineering** <small>domaine</small> | 2 | 2 | « Electrical/Avionics, Mechanical, or Structural engineer » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 94 | **Word** <small>outil</small> | 2 | 2 | « Proficiency with MS Office (Excel, Word, PowerPoint) including advanced Excel functions » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 95 | **Agile methodologies** <small>outil</small> | 2 | 1 | « Agile Methodologies (Scrum, Kanban, XP. etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 96 | **AI tools** <small>outil</small> | 2 | 1 | « Familiarity with AI tools and interest in applying them to real-world business challenges » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 97 | **API** <small>langage</small> | 2 | 1 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 98 | **Artifactory** <small>outil</small> | 2 | 1 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 99 | **Azure DevOps** <small>outil</small> | 2 | 1 | « CI/CD (Azure DevOps) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 100 | **blockchain** <small>domaine</small> | 2 | 1 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 101 | **ChatGPT** <small>outil</small> | 2 | 1 | « Hands-on experience using AI tools like ChatGPT, Copilot, or Claude in everyday work, projects, or learning » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)) |
| 102 | **cloud computing** <small>domaine</small> | 2 | 1 | « Familiarity with cloud computing platforms such as AWS, Azure, or Google Cloud. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 103 | **computer programming** <small>domaine</small> | 2 | 1 | « Applied experience with multiple computer programming languages. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 104 | **data pipelines** <small>domaine</small> | 2 | 1 | « Experience implementing data pipelines and dashboards » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 105 | **Experimental Design** <small>domaine</small> | 2 | 1 | « Knowledge of statistics and experimental design. » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 106 | **Figma** <small>outil</small> | 2 | 1 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 107 | **GitHub Copilot** <small>outil</small> | 2 | 1 | « Knowledge and strong interest in AI concepts, such as LLMS, Agents, MCPs, AI Skills, Context Engineering, and… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)) |
| 108 | **incident response** <small>domaine</small> | 2 | 1 | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 109 | **Jenkins** <small>outil</small> | 2 | 1 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 110 | **Linux/Unix** <small>outil</small> | 2 | 1 | « Working knowledge of Linux/Unix operating systems » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 111 | **MS Excel** <small>outil</small> | 2 | 1 | « Additionally, you will be asked to complete a comprehensive Excel assessment. » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)) |
| 112 | **NoSQL** <small>outil</small> | 2 | 1 | « Database technologies (SQL, NoSQL, relational databases) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 113 | **operations management** <small>domaine</small> | 2 | 1 | « Enrolled in post-secondary program such as mechanical engineering, operations management, or other program re… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)) |
| 114 | **Polars** <small>outil</small> | 2 | 1 | « Exposure to Pandas, Polars, DuckDB, Spark, or similar data-processing frameworks. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 115 | **political science** <small>domaine</small> | 2 | 1 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 116 | **project management** <small>domaine</small> | 2 | 1 | « project coordination » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 117 | **PyTorch** <small>outil</small> | 2 | 1 | « some experience with machine learning frameworks such as PyTorch or TensorFlow, or the motivation to quickly … » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 118 | **Quantitative Trading** <small>domaine</small> | 2 | 1 | « You are a full-time undergraduate student graduating between fall 2028 and summer 2030 in a technical or quan… » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 119 | **Salesforce** <small>outil</small> | 2 | 1 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 120 | **Solidworks** <small>outil</small> | 2 | 1 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 121 | **AutoCAD** <small>outil</small> | 2 | 0 | « Ervaring met AutoCAD is een pré » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 122 | **automation** <small>domaine</small> | 2 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 123 | **CAD** <small>outil</small> | 2 | 0 | « Produce precise surfaces in CAD » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 124 | **Chemical Engineering** <small>domaine</small> | 2 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 125 | **cloud** <small>domaine</small> | 2 | 0 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 126 | **Cloud platforms** <small>domaine</small> | 2 | 0 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 127 | **COGNOS** <small>outil</small> | 2 | 0 | « Background experience in Tableau, Spotfire, COGNOS, Power BI or other data visualization software would be ad… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 128 | **Dart** <small>outil</small> | 2 | 0 | « Basic competency in one or more programming languages (Python, Java, SQL, Go, and/or Dart) » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 129 | **Databricks** <small>domaine</small> | 2 | 0 | « Familiarity with cloud platforms, distributed data processing, or modern data engineering technologies is a p… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 130 | **digital forensics** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 131 | **Digital Transformation** <small>domaine</small> | 2 | 0 | « Strong curiosity about how technology enables business strategy and how cybersecurity and digital risk affect… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 132 | **Enterprise Architecture** <small>domaine</small> | 2 | 0 | « Technical fluency across modern enterprise architecture » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 133 | **ERP systems** <small>outil</small> | 2 | 0 | « You will support the transition of historical surgery and booking data from legacy ERP environments into a mo… » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)) |
| 134 | **financial technology** <small>domaine</small> | 2 | 0 | « designed to provide you with experience in the Financial Technology (FinTech) sector » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 135 | **Google App Engine** <small>outil</small> | 2 | 0 | « Familiarity with Amazon Web Services (AWS) and/or Google App Engine (GAE) » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 136 | **Google Cloud Platform** <small>outil</small> | 2 | 0 | « Public cloud platforms (e.g. Google Cloud Platform) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 137 | **HTML/CSS** <small>outil</small> | 2 | 0 | « It would be helpful (though not required) if you have some of the following experience: + Front End: HTML/CSS… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)) |
| 138 | **international relations** <small>domaine</small> | 2 | 0 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 139 | **IT** <small>domaine</small> | 2 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 140 | **JavaScript/TypeScript** <small>langage</small> | 2 | 0 | « It would be helpful (though not required) if you have some of the following experience: + Front End: HTML/CSS… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)) |
| 141 | **macOS** <small>outil</small> | 2 | 0 | « Familiarity with fundamentals of operating systems, including Linux, macOS, or Windows. » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 142 | **malware analysis** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 143 | **MongoDB** <small>outil</small> | 2 | 0 | « Database systems (e.g., SQL, PostgreSQL, or MongoDB) » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 144 | **PostgreSQL** <small>outil</small> | 2 | 0 | « Database systems (e.g., SQL, PostgreSQL, or MongoDB) » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 145 | **red teaming** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 146 | **Security Incident Response** <small>domaine</small> | 2 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 147 | **SOC analysis** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 148 | **Spotfire** <small>outil</small> | 2 | 0 | « Background experience in Tableau, Spotfire, COGNOS, Power BI or other data visualization software would be ad… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 149 | **Spring Boot** <small>outil</small> | 2 | 0 | « Nice to have: Spring Boot » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=8ad2441b69b67be6)) |
| 150 | **threat hunting** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 151 | **vulnerability research** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 152 | **Actuarial Science** <small>domaine</small> | 1 | 1 | « studying Mathematics, Data Science, Statistics, Economics, Risk Management, Operational Research or related d… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 153 | **Aerospace** <small>domaine</small> | 1 | 1 | « Working towards a relevant technical degree, such as AeroSpace, MechEng, CompSci etc. » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 154 | **AI coding assistants (GitHub Copilot, Claude Code)** <small>outil</small> | 1 | 1 | « Familiarity with AI coding assistants (e.g., GitHub Copilot, Claude Code) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 155 | **AI for Chemistry** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 156 | **AI Integration** <small>domaine</small> | 1 | 1 | « develops AI-driven systems that generate and feed structured data into it » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 157 | **Algorithmic Skills** <small>outil</small> | 1 | 1 | « has strong programming and algorithmic skills » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 158 | **Analytical Platforms** <small>outil</small> | 1 | 1 | « Analytical Platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 159 | **Analytics** <small>domaine</small> | 1 | 1 | « Analytical Platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 160 | **API management** <small>domaine</small> | 1 | 1 | « API-management capabilities » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 161 | **applied AI** <small>domaine</small> | 1 | 1 | « Strong interest in applied AI and how organizations, not just individuals, adopt it » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 162 | **applied cryptography/security protocols** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 163 | **ARM microcontroller** <small>outil</small> | 1 | 1 | « Design and implement features in modern C++ on an ARM microcontroller » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 164 | **authentication control** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 165 | **autonomous systems** <small>domaine</small> | 1 | 1 | « genuine interest in computer vision and autonomous systems » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 166 | **Backend Data Processing** <small>domaine</small> | 1 | 1 | « Backend Data Processing: Develop robust Python backend services using Pandas and other libraries to handle co… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 167 | **backend development** <small>domaine</small> | 1 | 1 | « Work across the full stack including backend, frontend, APIs, and data » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 168 | **BI development** <small>domaine</small> | 1 | 1 | « flerårig aktuell och relevant arbetslivserfarenhet som data engineer/BI-utvecklare » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 169 | **Bioinformatics** <small>outil</small> | 1 | 1 | « Apply coding, bioinformatics, and data science approaches to analyse complex biological datasets, supporting … » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 170 | **Biomedical Sciences** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 171 | **Biotechnology** <small>domaine</small> | 1 | 1 | « Bachelor or Master in Biology, Biotechnology, Biochemistry or comparable field » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 172 | **brand design** <small>domaine</small> | 1 | 1 | « As a Brand Design Intern, you'll get hands-on experience inside that team, contributing real work to real bra… » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 173 | **Civil Engineering** <small>domaine</small> | 1 | 1 | « Students enrolled in the Electrical or Civil Engineering Tech Programs » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 174 | **Cognitive Science** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 175 | **Collaboration tools** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 176 | **Complex application landscape** <small>domaine</small> | 1 | 1 | « Kennis en ervaring met het werken in een complex (keten)applicatielandschap » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 177 | **Compliance/Governance** <small>domaine</small> | 1 | 1 | « Toezicht houden op aanvragen en actualiteit van Verklaringen van Geen Bezwaar » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ce197082ff4b79f6)) |
| 178 | **computational chemistry** <small>domaine</small> | 1 | 1 | « We are looking to recruit for a 12-Month Industrial Placement in Computational Chemistry » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 179 | **CRM platform customization** <small>outil</small> | 1 | 1 | « Build custom workflows, triggers, and objects inside the CRM » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 180 | **CRM Systems** <small>domaine</small> | 1 | 1 | « programs and customizes the firm's customer relationship management platform » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 181 | **Customer Experience (CX)** <small>domaine</small> | 1 | 1 | « Ervaring met het verbeteren van dienstverlening via service design en design thinking methodes (o.a. opstelle… » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 182 | **cybersecurity fundamentals** <small>domaine</small> | 1 | 1 | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3f4722d7d0018d15)) |
| 183 | **dashboard tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 184 | **Data and Financial Markets** <small>domaine</small> | 1 | 1 | « Interest in Data and Financial Markets (or demonstrated willingness to develop this knowledge) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 185 | **data centers** <small>domaine</small> | 1 | 1 | « Als expert volg je de ontwikkelingen op het gebied van cybersecurity, in het bijzonder op het gebied van topl… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=2c029d451dab1f3a)) |
| 186 | **Data databases** <small>outil</small> | 1 | 1 | « Understanding of data, databases, and software development concepts » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=f35db66a4888add6)) |
| 187 | **Data integration** <small>domaine</small> | 1 | 1 | « Data integration. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 188 | **Data Manipulation** <small>domaine</small> | 1 | 1 | « Advanced experience with Pandas for data manipulation and transformation » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 189 | **Data Mining** <small>outil</small> | 1 | 1 | « Uses data mining and extracting usable data from valuable data sources » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=46b66b60bb5ef7d9)) |
| 190 | **Data Quality** <small>domaine</small> | 1 | 1 | « automating data quality checks » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 191 | **Data Sciences** <small>domaine</small> | 1 | 1 | « Currently pursuing a Master's degree in a quantitative field (e.g., Statistics, Computer Science, Engineering… » — Google ([annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)) |
| 192 | **Data warehousing** <small>domaine</small> | 1 | 1 | « je hebt kennis van datawarehouse-omgevingen, datamodellering, relationele databases en data-architectuurprinc… » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 193 | **Database** <small>domaine</small> | 1 | 1 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 194 | **Database management** <small>domaine</small> | 1 | 1 | « Database management. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 195 | **Database systems** <small>outil</small> | 1 | 1 | « Database / repository design. Database management. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 196 | **Database technology** <small>outil</small> | 1 | 1 | « Experience of working with database technology (non-relational preferred e.g. MongoDB) » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 197 | **Datacenter infrastructure** <small>outil</small> | 1 | 1 | « aanbieders van datacenters » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 198 | **derivatives modeling** <small>domaine</small> | 1 | 1 | « You should expect a challenging derivatives modeling project that includes numerical implementation and analy… » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 199 | **Derivatives Modelling** <small>domaine</small> | 1 | 1 | « has academic familiarity with quantitative finance, derivatives modelling, pricing or Machine Learning techni… » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 200 | **Derivatives pricing** <small>domaine</small> | 1 | 1 | « edge of derivatives pricing and option theory » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 201 | **Design Thinking** <small>domaine</small> | 1 | 1 | « Ervaring met het verbeteren van dienstverlening via service design en design thinking methodes » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 202 | **development tools** <small>outil</small> | 1 | 1 | « passion for programming languages, development tools, and systems architecture » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)) |
| 203 | **Digital Technologies** <small>domaine</small> | 1 | 1 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 204 | **Displays or IT industry** <small>domaine</small> | 1 | 1 | « Prior work experience in Displays or IT industry, or equivalent related experience » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 205 | **DNS systems** <small>outil</small> | 1 | 1 | « topleveldomeinnamen, DNS-dienstverleners » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 206 | **Docker/Kubernetes** <small>outil</small> | 1 | 1 | « containerisatie (Docker/Kubernetes) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 207 | **drug discovery** <small>domaine</small> | 1 | 1 | « will be involved in a range of computational chemistry research activities relevant to drug discovery » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 208 | **Dynatrace** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 209 | **ELK Stack** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 210 | **endpoint technology** <small>domaine</small> | 1 | 1 | « Foundational knowledge of endpoint technology, information security, compliance, or infrastructure concepts » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 211 | **EPLAN** <small>outil</small> | 1 | 1 | « Ervaring met EPLAN, bij voorkeur EPLAN P8 » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 212 | **ERP** <small>domaine</small> | 1 | 1 | « 3-4 years of practical experience in technology or ERP/CRM/HCM/Enterprise Technology consulting with a focus … » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 213 | **ETL** <small>domaine</small> | 1 | 1 | « Ervaring met datapipelines, integraties, ETL-processen en datamodellering » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 214 | **ETL/ELT** <small>domaine</small> | 1 | 1 | « Exposure to ETL/ELT concepts and data transformation logic » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 215 | **financial analysis** <small>outil</small> | 1 | 1 | « You will research and analyse financial statements » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 216 | **Financial Crime Technology** <small>domaine</small> | 1 | 1 | « Our Financial Crime Technology practice, operating under Forensic Services, focuses on enabling businesses wi… » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 217 | **financial services** <small>domaine</small> | 1 | 1 | « Clear motivation for exploring a quantitative, data or analytical career within risk management and financial… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 218 | **firmware** <small>domaine</small> | 1 | 1 | « You are enthusiastic about working on a Firmware team. » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 219 | **Food Science** <small>domaine</small> | 1 | 1 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 220 | **frontend development** <small>domaine</small> | 1 | 1 | « Work across the full stack including backend, frontend, APIs, and data » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 221 | **full stack development** <small>domaine</small> | 1 | 1 | « Build and iterate on product features » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 222 | **Gen AI** <small>domaine</small> | 1 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 223 | **Genetics** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 224 | **Genomics** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 225 | **Governance, Risk, Compliance & Awareness** <small>domaine</small> | 1 | 1 | « The Governance, Risk, Compliance & Awareness (GRC&A) Intern » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=adc28dcba4883292)) |
| 226 | **Grafana** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 227 | **Haskell** <small>langage</small> | 1 | 1 | « Backend Engineering Interns should have experience using the Haskell programming language, or a strong desire… » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 228 | **HTTPS** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 229 | **Human Computer Interaction** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 230 | **Human Factors** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 231 | **Information Science** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 232 | **Information Systems** <small>domaine</small> | 1 | 1 | « Computer Science, Software Engineering, Information Systems, or a related technical field » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 233 | **Information Technology** <small>domaine</small> | 1 | 1 | « Studying towards a Degree in Computer Science, Software Engineering, Information Technology or related field » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 234 | **Infrastructure management** <small>domaine</small> | 1 | 1 | « Ervaring met monitoring, observability en beheer van productieomgevingen » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 235 | **Insider Threat** <small>domaine</small> | 1 | 1 | « Je werkt in het insider threat intelligence team waar hoogwaardige detectie en analyse technieken ingezet wor… » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 236 | **Integrale Beveiliging / Security** <small>domaine</small> | 1 | 1 | « bij voorkeur een opleiding op het gebied van integrale veiligheidskunde of security management » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=96b9d1187df3c31d)) |
| 237 | **Integration architecture** <small>domaine</small> | 1 | 1 | « Ervaring met integratie en integratiearchitectuur » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 238 | **Integriteit** <small>domaine</small> | 1 | 1 | « affiniteit met integriteitsvraagstukken en integrale beveiliging » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=96b9d1187df3c31d)) |
| 239 | **international affairs** <small>domaine</small> | 1 | 1 | « A demonstrated interest in communications, international affairs, or political science » — APCO Worldwide ([annonce](https://www.indeed.com/viewjob?jk=66926b1999fe4b9f)) |
| 240 | **intrusion detection** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 241 | **IoT** <small>domaine</small> | 1 | 1 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 242 | **Lab equipment / sterile conditions** <small>outil</small> | 1 | 1 | « Experience working with cells under sterile conditions is required » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 243 | **Laboratory automation systems** <small>domaine</small> | 1 | 1 | « 3 or more years of field service experience supporting complex automation systems » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 244 | **Life Sciences** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 245 | **Linux / MacOS / Unix-like environments** <small>outil</small> | 1 | 1 | « Knowledge of Linux / MacOS / Unix-like environments » — INSTITUT TEKNOLOGI BANDUNG ([annonce](https://jp.indeed.com/viewjob?jk=1b5397cb26dab586)) |
| 246 | **Linux/Windows Server** <small>outil</small> | 1 | 1 | « Linux/Windows Server » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 247 | **LLMs** <small>domaine</small> | 1 | 1 | « Hands-on experience building with LLMs beyond casual chatting: class projects, hackathons, or personal projec… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 248 | **Machine Learning methodologies** <small>outil</small> | 1 | 1 | « Toepassen van verschillende machine learning methodieken » — Nederlandse Voedsel- en Warenautoriteit (NVWA) ([annonce](https://nl.indeed.com/viewjob?jk=56d45cc7400a54c3)) |
| 249 | **Manufacturing Engineering** <small>domaine</small> | 1 | 1 | « Enrolled in post-secondary program such as Manufacturing Engineering, Mechanical Engineering, Operations Mana… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)) |
| 250 | **Maven** <small>outil</small> | 1 | 1 | « Development tools (Jenkins, Maven, Artifactory, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 251 | **Mechanical Simulation** <small>domaine</small> | 1 | 1 | « Appreciation of mechanical simulation software » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=60c161b96dd09ee6)) |
| 252 | **Mendix** <small>outil</small> | 1 | 1 | « Minimaal 1 jaar ervaring hebt met Mendix, Intermediate Developer certificaat in bezit of bezig deze te behalen » — Hogeschool Utrecht ([annonce](https://nl.indeed.com/viewjob?jk=adc6cce94cab9be3)) |
| 253 | **MLOps** <small>langage</small> | 1 | 1 | « Solides connaissances en Docker, Kubernetes, Ansible, réseaux, DevOps, MLOps » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 254 | **Molecular Biology** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 255 | **Monte Carlo simulations** <small>outil</small> | 1 | 1 | « Perform Monte Carlo simulations for structured notes, options, and path-dependent investment strategies. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 256 | **multilingual context (basic)** <small>langue parlée</small> | 1 | 1 | « Comfortable working in a multilingual, global, cross-cultural environment and incorporating feedback from mul… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 257 | **Natural Language Understanding/Processing** <small>domaine</small> | 1 | 1 | « Experience in one or more Research areas: Natural Language Understanding/Processing » — Google ([annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)) |
| 258 | **network engineering** <small>domaine</small> | 1 | 1 | « Pursuing a bachelor's degree in network engineering » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=375d4b256893608f)) |
| 259 | **NGS library preparation** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 260 | **NLP/LLM** <small>langage</small> | 1 | 1 | « Technical skills: Python, NLP/LLM. » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 261 | **Object Oriented Programming (OOP)** <small>langage</small> | 1 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 262 | **Operational Research** <small>domaine</small> | 1 | 1 | « Currently enrolled in a college or university, studying Mathematics, Data Science, Statistics, Economics, Ris… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)) |
| 263 | **operations research** <small>domaine</small> | 1 | 1 | « Currently enrolled in a PhD program in statistics, biostatistics, computer science, mathematics, operations r… » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 264 | **Oracle eBS** <small>domaine</small> | 1 | 1 | « Minimaal 3 jaar aantoonbare ervaring als Oracle eBS Applicatiebeheerder » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 265 | **Outlook** <small>outil</small> | 1 | 1 | « Ability to use Excel, PowerPoint, Word, and Outlook » — British Columbia Investment Management Corporation (BCI) ([annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)) |
| 266 | **OWASP** <small>outil</small> | 1 | 1 | « kennis van OWASP, secure coding principles en Secure Software Development Lifecycle (SSDLC) » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 267 | **Perl** <small>outil</small> | 1 | 1 | « Experience with scripting languages such as Bash, Python, or Perl. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 268 | **platform engineering** <small>domaine</small> | 1 | 1 | « Je hebt een stevige technische basis in data- en platformontwikkeling » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 269 | **Postgres** <small>outil</small> | 1 | 1 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 270 | **PowerShell** <small>outil</small> | 1 | 1 | « Experience with scripting languages such as Python or PowerShell » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 271 | **Presentations** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 272 | **Pricing** <small>domaine</small> | 1 | 1 | « has academic familiarity with quantitative finance, derivatives modelling, pricing or Machine Learning techni… » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 273 | **Procurement modules** <small>domaine</small> | 1 | 1 | « Kennis en ervaring met de inkoopmodules van Oracle eBS » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 274 | **Product Planning** <small>domaine</small> | 1 | 1 | « Product Planning - Graduate Intern » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 275 | **Psychology** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 276 | **qPCR** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 277 | **Quantum Chemistry** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 278 | **Regulatory oversight** <small>domaine</small> | 1 | 1 | « ben je gemotiveerd om toezicht uit te voeren en te verbeteren » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 279 | **reporting tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 280 | **réseaux** <small>langage</small> | 1 | 1 | « Solides connaissances en Docker, Kubernetes, Ansible, réseaux, DevOps, MLOps » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 281 | **SAP** <small>outil</small> | 1 | 1 | « SAP, Salesforce, Oracle (Financials, NetSuite, Fusion, JD Edwards, PeopleSoft, etc.), Workday, or similar sys… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 282 | **SciPy** <small>outil</small> | 1 | 1 | « Hands-on experience working with large datasets, particularly within the Python ecosystem (e.g., NumPy, SciPy… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 283 | **scRNA-seq** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 284 | **secure network design** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 285 | **Security/Cybersecurity** <small>domaine</small> | 1 | 1 | « Beveiligingscoördinator die zich integraal bezig gaat houden met de beveiliging binnen het NCSC » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ce197082ff4b79f6)) |
| 286 | **Service Design** <small>domaine</small> | 1 | 1 | « Je bent een ervaren service designer » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 287 | **Solidity** <small>langage</small> | 1 | 1 | « Foundational programming experience in one or more languages such as Java, JavaScript, TypeScript, Python, Go… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 288 | **spreadsheet tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 289 | **Spreadsheets** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 290 | **Stata** <small>outil</small> | 1 | 1 | « Experience working with statistical packages (e.g., R, SAS, Stata, MATLAB, etc.) » — Google ([annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)) |
| 291 | **statistical data analysis** <small>domaine</small> | 1 | 1 | « Experience with methods of statistical data analysis (e.g., linear models, hypothesis testing, multi-level mo… » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 292 | **stochastic calculus** <small>domaine</small> | 1 | 1 | « The team puts the heaviest emphasis on stochastic calculus. » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 293 | **Streaming & messaging** <small>domaine</small> | 1 | 1 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 294 | **Structural Analysis** <small>domaine</small> | 1 | 1 | « Understanding of the fundamental principles of structural analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=60c161b96dd09ee6)) |
| 295 | **Swedish** <small>langage</small> | 1 | 1 | « uttrycka dig väl i tal och skrift på svenska » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 296 | **Swift** <small>langage</small> | 1 | 1 | « Programming experience in one or more of the following languages: Java, Python, Kotlin, or Swift » — Duolingo ([annonce](https://www.indeed.com/viewjob?jk=d9a80fa35cbdda50)) |
| 297 | **System integration** <small>domaine</small> | 1 | 1 | « System and technology integration. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 298 | **systems architecture** <small>outil</small> | 1 | 1 | « passion for programming languages, development tools, and systems architecture » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)) |
| 299 | **Technical documentation** <small>domaine</small> | 1 | 1 | « Affiniteit met standaardisatie en technische documentatie » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 300 | **Technology Project Management** <small>domaine</small> | 1 | 1 | « Experience in Technology project management or coordination through internships, student organizations, or pr… » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 301 | **TensorFlow** <small>outil</small> | 1 | 1 | « some experience with machine learning frameworks such as PyTorch or TensorFlow, or the motivation to quickly … » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 302 | **testing** <small>outil</small> | 1 | 1 | « Build production-quality analytical and ML code (Python), using modern libraries and best practices (testing,… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 303 | **Thermal Engineering** <small>domaine</small> | 1 | 1 | « An interest in space is essential » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 304 | **TLD management** <small>domaine</small> | 1 | 1 | « Met anderen ga jij inspecties verrichten naar de (cyberweerbaarheid van) NIS-systemen van beheerders van regi… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=2c029d451dab1f3a)) |
| 305 | **TLS** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 306 | **Toxicology** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 307 | **TypeScript/JavaScript** <small>outil</small> | 1 | 1 | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 308 | **User Research** <small>domaine</small> | 1 | 1 | « Internship, work, or project experience with research design utilizing various methods (e.g., usability studi… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 309 | **VBA** <small>outil</small> | 1 | 1 | « VBA programming experience. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 310 | **visual design** <small>domaine</small> | 1 | 1 | « Support the creation of visually engaging brand work across campaigns, launches, and storytelling moments » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 311 | **web application/browser security** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 312 | **Workday** <small>outil</small> | 1 | 1 | « SAP, Salesforce, Oracle (Financials, NetSuite, Fusion, JD Edwards, PeopleSoft, etc.), Workday, or similar sys… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 313 | **3D Vision** <small>domaine</small> | 1 | 0 | « experience with 3D vision (point clouds, depth, camera geometry), vision-language models, or robotics/simulat… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)) |
| 314 | **accounting** <small>domaine</small> | 1 | 0 | « Strong coursework and/or experience in finance, economics, accounting, statistical analysis/econometrics, and… » — Marsh ([annonce](https://www.indeed.com/viewjob?jk=7d30237bb518c750)) |
| 315 | **Agile** <small>outil</small> | 1 | 0 | « Knowledge or experience working in an Agile environment is a plus » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 316 | **Agile methodology** <small>outil</small> | 1 | 0 | « Awareness of Software Development Lifecycle and Agile methodology concepts. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 317 | **AI governance** <small>domaine</small> | 1 | 0 | « Strong interest in applied AI and how organizations, not just individuals, adopt it: workflows, governance, c… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 318 | **AI/GenAI** <small>domaine</small> | 1 | 0 | « AI-native and agentic architectures - GenAI application patterns, RAG, agent orchestration, model selection, … » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 319 | **AI/ML Integration** <small>domaine</small> | 1 | 0 | « Familiarity with AI/ML concepts and libraries (scikit-learn, TensorFlow, etc.) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 320 | **Aircraft maintenance and repair** <small>domaine</small> | 1 | 0 | « Knowledge and experience of aircraft maintenance and repair » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=045fbe4ce8ee9764)) |
| 321 | **AirSim** <small>outil</small> | 1 | 0 | « you'll set up a simulated environment (e.g., Isaac Sim or AirSim) » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 322 | **Amazon EC2** <small>outil</small> | 1 | 0 | « Additional exposure to client frameworks like React or Angular, Google App Engine, Amazon EC2 » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=920389fc8c4a9231)) |
| 323 | **AML/Sanctions screening** <small>domaine</small> | 1 | 0 | « Familiarity with AML/Sanctions screening applications or financial crime concepts » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 324 | **analytics engineering** <small>domaine</small> | 1 | 0 | « Interest in data engineering, analytics engineering, AI/ML, or large-scale data platforms » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 325 | **AngularJS** <small>outil</small> | 1 | 0 | « Frontend: AngularJS, JavaScript, HTML and CSS » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 326 | **APIs** <small>outil</small> | 1 | 0 | « Proven ability to learn and use third party APIs and libraries » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 327 | **application development** <small>domaine</small> | 1 | 0 | « You will work in application development, data, security, business analyst or other areas. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 328 | **Applied Statistics** <small>domaine</small> | 1 | 0 | « Skills Applied Statistics, Data Analysis, Data Engineering, Data Science » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=3e823e042753a050)) |
| 329 | **authoring systems** <small>outil</small> | 1 | 0 | « research and integrate engineering inputs to create airplane maintenance, modification and repair information… » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 330 | **automated research tools** <small>outil</small> | 1 | 0 | « research and integrate engineering inputs to create airplane maintenance, modification and repair information… » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 331 | **Automation and control systems** <small>outil</small> | 1 | 0 | « Work with automation, control systems and digital technologies to support manufacturing improvements. » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 332 | **Automotive Ethernet** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 333 | **Azure Data Factory** <small>domaine</small> | 1 | 0 | « Affiniteit met Azure Data Factory, Databricks of vergelijkbare tooling » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 334 | **Backend** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 335 | **Big Data Technologies** <small>domaine</small> | 1 | 0 | « You have knowledge/experience in: Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 336 | **Biochemistry** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 337 | **Biology** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 338 | **BitBucket** <small>outil</small> | 1 | 0 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 339 | **Bloomberg** <small>outil</small> | 1 | 0 | « Experience with Bloomberg, FactSet, or other financial data platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 340 | **Business Analysis** <small>domaine</small> | 1 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 341 | **Business Continuity** <small>domaine</small> | 1 | 0 | « Supporting business continuity planning and operational resilience activities » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=adc28dcba4883292)) |
| 342 | **Cable locates** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 343 | **CAD tools** <small>outil</small> | 1 | 0 | « Experience in one or more of the following areas: board layout (e.g., working with CAD/PCB design), CAD tools… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 344 | **Cadmatic** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 345 | **CAN** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 346 | **carpentry** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 347 | **causal inference** <small>domaine</small> | 1 | 0 | « Experience with causal inference methods. » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 348 | **CFD** <small>domaine</small> | 1 | 0 | « Analysis of Computational Fluid Dynamic and Wind Tunnel simulations » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 349 | **cheminformatics** <small>domaine</small> | 1 | 0 | « Develop a knowledge of programming and cheminformatics workflows » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 350 | **Cloud Architecture** <small>domaine</small> | 1 | 0 | « Modern cloud & platform engineering - Cloud-native architecture across AWS, Azure or GCP: containers, Kuberne… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 351 | **Cloud Data Warehousing** <small>domaine</small> | 1 | 0 | « Cloud data warehouse experience (e.g., Snowflake) for querying and transforming large datasets » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 352 | **cloud technologies** <small>domaine</small> | 1 | 0 | « Cloud Managed Services teams » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 353 | **Commercial insurance** <small>domaine</small> | 1 | 0 | « Demonstrated interest in the energy industry, commercial insurance, or risk management » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 354 | **Computational Agentic Frameworks** <small>domaine</small> | 1 | 0 | « or computational agentic frameworks » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 355 | **Computer Forensic Software** <small>outil</small> | 1 | 0 | « Computer Forensic Software » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 356 | **consumer electronics** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 357 | **Control Theory** <small>domaine</small> | 1 | 0 | « Coursework or project experience with embedded systems, control theory, or real time operating systems » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 358 | **corporate finance** <small>domaine</small> | 1 | 0 | « An understanding of valuation theory, methodologies and applications » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 359 | **Creo** <small>outil</small> | 1 | 0 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 360 | **Cucumber** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 361 | **Cybersecurity risk management tools** <small>outil</small> | 1 | 0 | « Oversee documentation, implementation and testing for the organization's cybersecurity risk management tools » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 362 | **cybersécurité** <small>langage</small> | 1 | 0 | « Une certaine exposition au domaine de la blockchain et de la cybersécurité (facultatif) » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 363 | **Dash** <small>outil</small> | 1 | 0 | « Hands-on experience building web applications with Dash or similar frameworks (Flask, Django) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 364 | **Dashboard and visualization tools** <small>outil</small> | 1 | 0 | « interest and/or experience in building dashboards and visualizations a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 365 | **data** <small>domaine</small> | 1 | 0 | « You will work in application development, data, security, business analyst or other areas. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 366 | **Data analysis and visualization tools** <small>outil</small> | 1 | 0 | « Use data analysis and visualisation tools to identify » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 367 | **data and AI** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 368 | **Data Architecture** <small>domaine</small> | 1 | 0 | « Data architecture for AI and analytics - Modern data platforms, lakehouse/data mesh/data products patterns » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 369 | **data center systems** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 370 | **Data governance** <small>domaine</small> | 1 | 0 | « Ervaring met data governance, de AVG of coördinerende werkzaamheden binnen datastromen is een pré » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 371 | **Data Storage** <small>domaine</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 372 | **Data tools** <small>outil</small> | 1 | 0 | « Some exposure to coding, AI platforms, or data tools - willingness to learn counts » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 373 | **data visualization** <small>outil</small> | 1 | 0 | « experience with scripting, automation, or data visualization is preferred » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 374 | **Data/AI Architecture** <small>domaine</small> | 1 | 0 | « experience in aspects of digital transformation such as enterprise or data/AI architecture » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 375 | **Database Architecture** <small>domaine</small> | 1 | 0 | « Experience of working with database technology (non-relational preferred e.g. MongoDB) » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 376 | **DB2** <small>outil</small> | 1 | 0 | « DB2, SQL Server » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 377 | **Design** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 378 | **Design/CAD** <small>domaine</small> | 1 | 0 | « Ideally candidates would be undertaking a degree in one of the following areas (or similar): Physics, Enginee… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 379 | **Development Studies** <small>domaine</small> | 1 | 0 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 380 | **device manufacturing** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 381 | **digital assets** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 382 | **digital products** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 383 | **Digital voltmeters (DVMs)** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 384 | **Django** <small>outil</small> | 1 | 0 | « Coursework or experience with Python (bonus if you have touched Django) » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 385 | **Django Web Framework** <small>outil</small> | 1 | 0 | « Experience with Python, JavaScript, Django Web Framework, Angular » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 386 | **DLP** <small>outil</small> | 1 | 0 | « DLP and Secure Data Transmission, Storage, and Access » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 387 | **DuckDB** <small>outil</small> | 1 | 0 | « Exposure to Pandas, Polars, DuckDB, Spark, or similar data-processing frameworks. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 388 | **ECAD** <small>outil</small> | 1 | 0 | « CAD and/or ECAD design experience desirable » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 389 | **econometrics** <small>domaine</small> | 1 | 0 | « Strong coursework and/or experience in finance, economics, accounting, statistical analysis/econometrics, and… » — Marsh ([annonce](https://www.indeed.com/viewjob?jk=7d30237bb518c750)) |
| 390 | **electrical** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 391 | **EnCase** <small>outil</small> | 1 | 0 | « EnCase (Investigation Software) » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 392 | **endpoint management** <small>domaine</small> | 1 | 0 | « Relevant coursework or project experience in systems administration, endpoint management, automation, data an… » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 393 | **Energy industry** <small>domaine</small> | 1 | 0 | « Demonstrated interest in the energy industry, commercial insurance, or risk management » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 394 | **energy systems** <small>domaine</small> | 1 | 0 | « Interest in energy systems and advanced optimization methods » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 395 | **Enterprise Systems Management** <small>domaine</small> | 1 | 0 | « Potential Internship Areas: Software Engineering Infrastructure Engineering DevOps Enterprise Systems Managem… » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 396 | **enterprise technology** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 397 | **Ethereum** <small>outil</small> | 1 | 0 | « Exposure to Ethereum, EVM-compatible or permissioned blockchain platforms, token standards, wallets or digita… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 398 | **Fact-based analysis** <small>outil</small> | 1 | 0 | « Demonstrated skills in fact-based analysis, presentation, and interpersonal interaction » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 399 | **FactSet** <small>outil</small> | 1 | 0 | « Experience with Bloomberg, FactSet, or other financial data platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 400 | **FastAPI** <small>outil</small> | 1 | 0 | « Building APIs or backend services using frameworks such as FastAPI or Flask. » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=267f49d7ec171f7e)) |
| 401 | **FEA** <small>outil</small> | 1 | 0 | « Complete FEA simulations on components to be tested in the Wind Tunnel » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 402 | **finance and capital markets** <small>domaine</small> | 1 | 0 | « Knowledge of finance and capital markets is desirable » — British Columbia Investment Management Corporation (BCI) ([annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)) |
| 403 | **Finance/Risk Management** <small>domaine</small> | 1 | 0 | « Knowledge of the financial and/or risk management domain » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 404 | **Financial crime prevention** <small>domaine</small> | 1 | 0 | « Knowledge of financial services, compliance, or risk management » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 405 | **financial products** <small>domaine</small> | 1 | 0 | « A good understanding of financial products will give you an edge. » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 406 | **Financial Risk Management** <small>domaine</small> | 1 | 0 | « Knowledge of financial markets, balance sheet management, or risk management. » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 407 | **fixed income** <small>domaine</small> | 1 | 0 | « Foundational understanding of financial markets, and a motivation to deepen knowledge of fixed income and qua… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 408 | **Food & Nutrition** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 409 | **Food / Bioconversion / Flavours** <small>domaine</small> | 1 | 0 | « Fascination for or previous experience with food, bioconversion and flavours » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 410 | **FPGAs** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 411 | **Frontend** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 412 | **full-stack web application development** <small>domaine</small> | 1 | 0 | « At least meet three of the following: Experience in cloud computing platforms, especially AWS Experience in f… » — INSTITUT TEKNOLOGI BANDUNG ([annonce](https://jp.indeed.com/viewjob?jk=1b5397cb26dab586)) |
| 413 | **Functional Safety** <small>domaine</small> | 1 | 0 | « Interest or coursework in functional safety concepts such as ISO 26262 » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 414 | **Geb** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 415 | **GenAI** <small>outil</small> | 1 | 0 | « Basic understanding of GenAI technologies (Copilot, etc.) and knowledge of LLMs is a plus » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 416 | **General Hydrostatics (GHS)** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 417 | **Generative Models for Chemistry** <small>domaine</small> | 1 | 0 | « generative models for chemistry » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 418 | **geomatics** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 419 | **geospatial analytics** <small>domaine</small> | 1 | 0 | « Explore and evaluate cutting-edge methods across the fast-evolving AI landscape (e.g., machine learning, deep… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 420 | **German** <small>langue parlée</small> | 1 | 0 | « German skills welcomed » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 421 | **GIS** <small>domaine</small> | 1 | 0 | « GIS of geo-data » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 422 | **Google Cloud** <small>outil</small> | 1 | 0 | « Familiarity with cloud computing platforms such as AWS, Azure, or Google Cloud. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 423 | **GPU Computing** <small>domaine</small> | 1 | 0 | « Background with GPU computing. » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 424 | **Groovy** <small>outil</small> | 1 | 0 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 425 | **hardware system integration** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 426 | **HDFS** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 427 | **High-Performance Computing** <small>domaine</small> | 1 | 0 | « Hands-on experience in scientific computing, high-performance computing, applied machine learning, or deep le… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 428 | **Hive/Beeline** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 429 | **Hydraulic systems** <small>outil</small> | 1 | 0 | « This involves a wide range of practical activities such as wrenching, welding, drilling, working with hydraul… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 430 | **Identity & Access Management** <small>domaine</small> | 1 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 431 | **image data processing** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 432 | **imitation learning** <small>domaine</small> | 1 | 0 | « prior experience with deep learning frameworks (e.g., PyTorch), simulation environments, or reinforcement/imi… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 433 | **Infrastructure as Code** <small>domaine</small> | 1 | 0 | « Docker, Infrastructure as Code of DevOps-principes » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 434 | **Infrastructure Engineering** <small>domaine</small> | 1 | 0 | « Potential Internship Areas: Software Engineering Infrastructure Engineering DevOps Enterprise Systems Managem… » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 435 | **IntelliJ** <small>outil</small> | 1 | 0 | « Desirable: Intellij » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 436 | **Investment Management** <small>domaine</small> | 1 | 0 | « Interest in quantitative finance, investment management, financial markets, or the application of technology … » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 437 | **Isaac Sim** <small>outil</small> | 1 | 0 | « you'll set up a simulated environment (e.g., Isaac Sim or AirSim) » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 438 | **IT / digitale dienstverlening / cybersecurity** <small>domaine</small> | 1 | 0 | « Je hebt affiniteit met IT, digitale dienstverlening of cybersecurity en bent nieuwsgierig naar ontwikkelingen… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=6244cf9d510beab1)) |
| 439 | **IT Operations** <small>domaine</small> | 1 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 440 | **IT service management** <small>domaine</small> | 1 | 0 | « provide IT service management and support to Deloitte's employees » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 441 | **Job Scheduling** <small>domaine</small> | 1 | 0 | « Job scheduling or workflow orchestration (e.g., Airflow) for automating recurring processes » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 442 | **Kafka** <small>outil</small> | 1 | 0 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 443 | **Korn shell** <small>outil</small> | 1 | 0 | « SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 444 | **LangChain** <small>outil</small> | 1 | 0 | « AI/LLM frameworks such as Google ADK, LangChain, or similar technologies. » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=267f49d7ec171f7e)) |
| 445 | **Lean Manufacturing** <small>domaine</small> | 1 | 0 | « Understanding of Lean Manufacturing/Continuous Improvement methodologies » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)) |
| 446 | **LIN** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 447 | **LlamaIndex** <small>outil</small> | 1 | 0 | « Help integrate tools such as LlamaIndex and LlamaParse into existing workflows » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 448 | **LlamaParse** <small>outil</small> | 1 | 0 | « Help integrate tools such as LlamaIndex and LlamaParse into existing workflows » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 449 | **low-level or systems programming** <small>outil</small> | 1 | 0 | « You are experienced with C++ (use in low-level or systems programming is a bonus). » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 450 | **Lower-level languages** <small>outil</small> | 1 | 0 | « an understanding of lower-level languages is a bonus » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)) |
| 451 | **Maestro** <small>outil</small> | 1 | 0 | « Usage of modern commercial software packages such as Maestro and MOE » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 452 | **manufacturing** <small>domaine</small> | 1 | 0 | « Enrolled in post-secondary program such as mechanical engineering, operations management, or other program re… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)) |
| 453 | **Mapping** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 454 | **Materials Science** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 455 | **mathematical optimization** <small>domaine</small> | 1 | 0 | « Preferred qualifications: Solid background in mathematical optimization (e.g. MILP, operations research, conv… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 456 | **Mechatronic** <small>domaine</small> | 1 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 457 | **Media Asset Management** <small>domaine</small> | 1 | 0 | « Je affiniteit hebt met (Media) Asset Management en video (bewerking) » — Hogeschool Utrecht ([annonce](https://nl.indeed.com/viewjob?jk=adc6cce94cab9be3)) |
| 458 | **medical device software** <small>domaine</small> | 1 | 0 | « working with truly innovative technology » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 459 | **Medical/healthcare automation systems** <small>domaine</small> | 1 | 0 | « Experience supporting medical, laboratory, or healthcare automation systems » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 460 | **mergers and acquisitions** <small>domaine</small> | 1 | 0 | « Some knowledge or understanding of the financial services industry » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 461 | **Micrometers** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 462 | **microservices** <small>outil</small> | 1 | 0 | « Experience building or consuming REST APIs, or working with microservices, messaging platforms, cloud service… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 463 | **Microsoft 365** <small>outil</small> | 1 | 0 | « Familiarity with Microsoft 365 tools » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 464 | **Microsoft Intune** <small>outil</small> | 1 | 0 | « Exposure to Microsoft Intune, Power BI, Azure, Nexthink, or similar enterprise platforms is a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 465 | **Microsoft PowerPoint** <small>outil</small> | 1 | 0 | « Excellent digital literacy including programs that are a part of the Microsoft Office Suite such as Excel, Wo… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 466 | **Microsoft SQL Server** <small>outil</small> | 1 | 0 | « Meewerken aan de ontwikkeling van ons nieuwe Dataplatform op basis van SAS Viya en Microsoft SQL Server » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 467 | **Microsoft Word** <small>outil</small> | 1 | 0 | « Excellent digital literacy including programs that are a part of the Microsoft Office Suite such as Excel, Wo… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 468 | **MinIO** <small>outil</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 469 | **Miro** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 470 | **Mobile** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 471 | **MOE** <small>outil</small> | 1 | 0 | « Usage of modern commercial software packages such as Maestro and MOE » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 472 | **molecular dynamics simulations** <small>outil</small> | 1 | 0 | « Running physics-based modelling including docking, free energy perturbation and molecular dynamics simulations » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 473 | **motion or animation tools** <small>outil</small> | 1 | 0 | « While it's not required, it's an added plus if you also have: Exposure to motion or animation tools (e.g., Fi… » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 474 | **NAPA** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 475 | **Naval and Offshore Structures** <small>domaine</small> | 1 | 0 | « The SD lab is part of the Naval and Offshore Structures (NOS) department » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 476 | **Nexthink** <small>outil</small> | 1 | 0 | « Exposure to Microsoft Intune, Power BI, Azure, Nexthink, or similar enterprise platforms is a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 477 | **NLP** <small>domaine</small> | 1 | 0 | « Explore and evaluate cutting-edge methods across the fast-evolving AI landscape (e.g., machine learning, deep… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 478 | **Node.js** <small>outil</small> | 1 | 0 | « Familiarity with backend development (Node.js is a plus) » — Frontapp ([annonce](https://fr.indeed.com/viewjob?jk=c93a3c343cbeda3c)) |
| 479 | **Notion** <small>outil</small> | 1 | 0 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 480 | **NX** <small>outil</small> | 1 | 0 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 481 | **open source software development** <small>outil</small> | 1 | 0 | « kennis van open source softwareontwikkeling » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ab917d366a7cfa37)) |
| 482 | **OpenAI Codex** <small>outil</small> | 1 | 0 | « Knowledge and strong interest in AI concepts, such as LLMS, Agents, MCPs, AI Skills, Context Engineering, and… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)) |
| 483 | **Oscilloscopes** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 484 | **payments** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 485 | **PCB design** <small>outil</small> | 1 | 0 | « Experience in one or more of the following areas: board layout (e.g., working with CAD/PCB design) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 486 | **PHP** <small>outil</small> | 1 | 0 | « Front End - HTML/CSS, JavaScript, PHP and Python » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 487 | **Physical Sciences** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 488 | **Piwik** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 489 | **Plant cell cultures** <small>domaine</small> | 1 | 0 | « Previous experience with plant cell cultures is considered a strong asset » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 490 | **plumbing** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 491 | **Portfolio management** <small>domaine</small> | 1 | 0 | « Exposure to financial markets, portfolio management, or quantitative investing. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 492 | **Postman** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 493 | **Prefect** <small>outil</small> | 1 | 0 | « Exposure to Airflow, Prefect, Docker, or similar orchestration and containerization technologies. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 494 | **product data management** <small>domaine</small> | 1 | 0 | « Enhancing and extending existing Product Data Management and Product Lifecycle Management systems using their… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 495 | **product design** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 496 | **Project Coordination** <small>domaine</small> | 1 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 497 | **PyHive** <small>outil</small> | 1 | 0 | « Python (PyHive, PySpark), R, SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 498 | **PySpark** <small>outil</small> | 1 | 0 | « Python (PyHive, PySpark), R, SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 499 | **Quantitative analytical skills** <small>outil</small> | 1 | 0 | « Expert problem solving and quantitative analytical skills » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 500 | **RAG** <small>outil</small> | 1 | 0 | « Exposure to concepts such as Retrieval-Augmented Generation ("RAG") and Agentic AI would be beneficial but is… » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)) |
| 501 | **Red Hat OpenShift** <small>outil</small> | 1 | 0 | « Utvecklingsmiljön omfattar bland annat Red Hat OpenShift, Linux, Kubernetes, Docker, Java, Spring Boot, Pytho… » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 502 | **reinforcement learning** <small>domaine</small> | 1 | 0 | « prior experience with deep learning frameworks (e.g., PyTorch), simulation environments, or reinforcement/imi… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 503 | **Relativity E-Discovery** <small>outil</small> | 1 | 0 | « Relativity E-Discovery » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 504 | **research** <small>domaine</small> | 1 | 0 | « Experience as a researcher, including internships, full-time, or at a lab. » — Google ([annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)) |
| 505 | **Retrieval-Augmented Generation (RAG)** <small>outil</small> | 1 | 0 | « Exposure to concepts such as Retrieval-Augmented Generation ("RAG") and Agentic AI would be beneficial but is… » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=86b439aaa3e22735)) |
| 506 | **Rhino 3D** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 507 | **Risk Management & Insurance** <small>domaine</small> | 1 | 0 | « Preferred majors include Risk Management & Insurance » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 508 | **SAS Viya** <small>outil</small> | 1 | 0 | « Meewerken aan de ontwikkeling van ons nieuwe Dataplatform op basis van SAS Viya en Microsoft SQL Server » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 509 | **scripting** <small>outil</small> | 1 | 0 | « experience with scripting, automation, or data visualization is preferred » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 510 | **Security Awareness** <small>domaine</small> | 1 | 0 | « ervaring met bewustwording-, kennis- of cultuurprogramma's is een pré » — Stedin ([annonce](https://nl.indeed.com/viewjob?jk=9d1701d263910e95)) |
| 511 | **Selenium** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 512 | **Self-driving Labs Robotics** <small>domaine</small> | 1 | 0 | « robotics for self-driving labs » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 513 | **ServiceNow** <small>outil</small> | 1 | 0 | « administer the ServiceNow "Projects" module » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 514 | **Shell** <small>outil</small> | 1 | 0 | « Development or scripting languages (Go, Python, Shell, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 515 | **ShipMo** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 516 | **ShipWeight** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 517 | **Shock testing / UNDEX** <small>domaine</small> | 1 | 0 | « shock machines used to simulate the loading effects of an underwater explosion (UNDEX) on a ship » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 518 | **SIEM** <small>outil</small> | 1 | 0 | « Monitor & analyze events from various SOC intake sources (SIEM, ticketing system, email, chat, phone) » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 519 | **signal and power integrity** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 520 | **Simulink** <small>outil</small> | 1 | 0 | « Exposure to MATLAB and Simulink for controls modeling » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 521 | **smart contracts** <small>outil</small> | 1 | 0 | « Coursework or projects involving blockchain, distributed systems, smart contracts or event-driven application… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 522 | **SOAP APIs** <small>outil</small> | 1 | 0 | « additional exposure to REST/SOAP APIs, Google App Engine, Amazon AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=920389fc8c4a9231)) |
| 523 | **Software Systems Development** <small>outil</small> | 1 | 0 | « Experience in software systems development. » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 524 | **Space** <small>domaine</small> | 1 | 0 | « Curious and interested in Space » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=27ab499d20430a22)) |
| 525 | **Space physics software** <small>outil</small> | 1 | 0 | « Gaining experience with using tools such as Microsoft Excel, Python, and a range of dedicated thermal and spa… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 526 | **Splunk** <small>outil</small> | 1 | 0 | « Familiarity with data visualization tools (Tableau, Splunk) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 527 | **Spock** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 528 | **Sqoop** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 529 | **Staking** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 530 | **Statistical modeling** <small>domaine</small> | 1 | 0 | « Experience with statistical modeling or machine learning concepts » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 531 | **system validation** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 532 | **systems administration** <small>domaine</small> | 1 | 0 | « Relevant coursework or project experience in systems administration, endpoint management, automation, data an… » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 533 | **Tech/Digital Strategy** <small>domaine</small> | 1 | 0 | « Experience with a wide breadth of tech and digital offerings: + Tech/Digital Strategy » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=493097a8b12f7f13)) |
| 534 | **Technical documentation authoring systems** <small>outil</small> | 1 | 0 | « authoring systems » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=045fbe4ce8ee9764)) |
| 535 | **technical privacy issues** <small>domaine</small> | 1 | 0 | « Understanding of technical privacy issues and experience with the software development lifecycle. » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 536 | **Technology** <small>domaine</small> | 1 | 0 | « You'll also bring a keen interest — or hands-on experience — in Cybersecurity or a technology-related field » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=0bbc87cb3b582800)) |
| 537 | **telematics** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 538 | **Terraform** <small>outil</small> | 1 | 0 | « Infrastructure-as-code tools such as Terraform » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 539 | **test automation** <small>domaine</small> | 1 | 0 | « Authoring and executing manual and automated test plans » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 540 | **Test equipment** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 541 | **test-driven development** <small>outil</small> | 1 | 0 | « Experience with test-driven development and unit testing frameworks » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 542 | **testing automation** <small>domaine</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 543 | **textual data processing** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 544 | **Thermal software** <small>outil</small> | 1 | 0 | « Gaining experience with using tools such as Microsoft Excel, Python, and a range of dedicated thermal and spa… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 545 | **TheyDo** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 546 | **Tibco** <small>outil</small> | 1 | 0 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 547 | **Trino** <small>outil</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 548 | **unit testing** <small>outil</small> | 1 | 0 | « Experience with test-driven development and unit testing frameworks » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 549 | **User Research Integration** <small>domaine</small> | 1 | 0 | « Experience integrating user research into product designs and design practices. » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 550 | **UX Design** <small>domaine</small> | 1 | 0 | « Aantoonbare werkervaring in een dergelijke rol (bijv. Service Designer, UX Designer, UX Researcher) » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 551 | **Vision-Language Models** <small>domaine</small> | 1 | 0 | « experience with 3D vision (point clouds, depth, camera geometry), vision-language models, or robotics/simulat… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)) |
| 552 | **Visual Basic** <small>outil</small> | 1 | 0 | « Experience of programming; e.g. Python, Visual Basic » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 553 | **VMware** <small>outil</small> | 1 | 0 | « Cloud & Virtualization: AWS, VMware, hybrid environments » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=375d4b256893608f)) |
| 554 | **Vue.JS** <small>outil</small> | 1 | 0 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 555 | **Vulnerability scanning tools** <small>outil</small> | 1 | 0 | « Familiarity with vulnerability scanning tools and/or penetration testing techniques » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 556 | **Web Application Firewall** <small>outil</small> | 1 | 0 | « Network/Perimeter Security, including Next-Gen firewalls, intrusion prevention systems, proxies, and Web Appl… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 557 | **Web Development** <small>domaine</small> | 1 | 0 | « Knowledge of one or more of the following: Web development frameworks (e.g., React or Angular) » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 558 | **Web technologies** <small>domaine</small> | 1 | 0 | « Experience or coursework involving web technologies (e.g., RESTful APIs, JSON, SDKs, Webhooks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 559 | **Welding** <small>outil</small> | 1 | 0 | « This involves a wide range of practical activities such as wrenching, welding, drilling, working with hydraul… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |

## À approfondir (partiel)

Une partie d'une exigence composée est couverte : un projet ciblé en fait un « acquis ».

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **C/C++** <small>outil</small> | 6 | 4 | « Experience with programming or scripting in one or more languages (e.g., Python, C/C++, Go, Bash, or SQL). » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 2 | **C++/Java** <small>langage</small> | 1 | 0 | « experience with other languages like JavaScript/TypeScript, C++/Java, MATLAB, R, or Rust is an asset » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |

## En cours ce semestre (automne 2026)

Domaines académiques dont le cours est en cours : à mentionner comme tels, pas à coder.

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **statistics** <small>domaine</small> | 10 | 6 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 2 | **computer architecture** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 3 | **statistical analysis** <small>domaine</small> | 1 | 0 | « Strong coursework and/or experience in finance, economics, accounting, statistical analysis/econometrics, and… » — Marsh ([annonce](https://www.indeed.com/viewjob?jk=7d30237bb518c750)) |

## Au programme (BA5/BA6)

Domaines académiques au plan d'études SC : « je l'aurai », pas « je ne l'ai pas ».

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **Cybersecurity** <small>domaine</small> | 13 | 8 | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 2 | **Information Security** <small>domaine</small> | 7 | 6 | « The Security Intern is an integral part of the Information Security team at Workiva » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 3 | **communications** <small>domaine</small> | 1 | 1 | « A demonstrated interest in communications, international affairs, or political science » — APCO Worldwide ([annonce](https://www.indeed.com/viewjob?jk=66926b1999fe4b9f)) |
| 4 | **Data security and privacy** <small>domaine</small> | 1 | 1 | « Data security and privacy control. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 5 | **Network Security** <small>domaine</small> | 1 | 0 | « Familiarity with operating systems, applications, and security concepts in at least two of the following doma… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 6 | **security** <small>domaine</small> | 1 | 0 | « You will work in application development, data, security, business analyst or other areas. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |

## Ce que le cursus et tes projets couvrent déjà (acquis) — à mettre en avant sur le CV

Demandé par les annonces ET couvert (cours validé ou techno pratiquée) : ce sont les lignes à rendre visibles.

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **Python** <small>langage</small> | 84 | 60 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 2 | **English (professional working proficiency)** <small>langue parlée</small> | 69 | 68 | « English proficiency is a requirement for this internship program. » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **Machine Learning** <small>domaine</small> | 35 | 12 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 4 | **Java** <small>outil</small> | 34 | 24 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 5 | **computer science** <small>domaine</small> | 23 | 19 | « Currently enrolled in a Bachelor's or Master's degree in Computer Science or a related technical field » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 6 | **git** <small>outil</small> | 17 | 9 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 7 | **C** <small>outil</small> | 16 | 13 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **software development** <small>domaine</small> | 13 | 10 | « Pursuing a Bachelor's degree or post secondary or training experience with a focus on subjects in software de… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 9 | **AI/ML** <small>domaine</small> | 13 | 0 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 10 | **mathematics** <small>domaine</small> | 10 | 7 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 11 | **Networking** <small>domaine</small> | 10 | 1 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 12 | **Artificial Intelligence** <small>domaine</small> | 9 | 6 | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 13 | **Security software development** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 14 | **Software Engineering** <small>domaine</small> | 8 | 6 | « Experience writing or shipping software as part of coursework, personal projects, internships, coding competi… » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 15 | **Linux** <small>outil</small> | 8 | 2 | « Linux environment and shell scripting is a plus » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 16 | **Physics** <small>domaine</small> | 7 | 4 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 17 | **algorithms** <small>domaine</small> | 5 | 5 | « Experience with data structures or algorithms gathered from inside or outside of school or work. » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 18 | **data structures** <small>domaine</small> | 4 | 4 | « Experience with data structures or algorithms gathered from inside or outside of school or work. » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 19 | **Data structures and algorithms** <small>domaine</small> | 4 | 4 | « Experience working with data structures or algorithms during coursework/projects, research, internships or pr… » — Google ([annonce](https://ie.indeed.com/viewjob?jk=f5c614bea99f505a)) |
| 20 | **Programming** <small>outil</small> | 3 | 2 | « Demonstrated experience in programming » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 21 | **data structures or algorithms** <small>domaine</small> | 2 | 2 | « Experience working with data structures or algorithms during coursework/projects, research, internships or pr… » — Google ([annonce](https://uk.indeed.com/viewjob?jk=73ace686b99a592f)) |
| 22 | **Computer Engineering** <small>domaine</small> | 2 | 1 | « preferably in Computer Engineering, Computer Science, Management Information Systems, or a similar degree » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 23 | **French** <small>langue parlée</small> | 2 | 0 | « Ce poste jouera un rôle essentiel au sein de notre équipe. \| This position will fill an essential role in our… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 24 | **software development lifecycle** <small>domaine</small> | 2 | 0 | « Awareness of Software Development Lifecycle and Agile methodology concepts. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 25 | **AI & Machine Learning** <small>domaine</small> | 1 | 1 | « Knowledge and strong interest in AI concepts, such as LLMS, Agents, MCPs, AI Skills, Context Engineering, and… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)) |
| 26 | **AI/Machine Learning** <small>domaine</small> | 1 | 1 | « Hands-on experience with AI/ML development » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 27 | **Coding** <small>outil</small> | 1 | 1 | « Apply coding, bioinformatics, and data science approaches to analyse complex biological datasets, supporting … » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 28 | **Français (fluent)** <small>langue parlée</small> | 1 | 1 | « Français parlé et écrit » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 29 | **NumPy** <small>outil</small> | 1 | 1 | « Hands-on experience working with large datasets, particularly within the Python ecosystem (e.g., NumPy, SciPy… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 30 | **Object-Oriented Programming** <small>domaine</small> | 1 | 1 | « Basic understanding of software development principles, data structures, algorithms, and object-oriented prog… » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 31 | **Quantum Machine Learning** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 32 | **TCP/IP** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 33 | **AI and machine learning** <small>domaine</small> | 1 | 0 | « investigate emerging AI and machine learning techniques » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 34 | **cryptography** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 35 | **Real-time Operating Systems** <small>domaine</small> | 1 | 0 | « Coursework or project experience with embedded systems, control theory, or real time operating systems » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 36 | **Software development and digital products** <small>domaine</small> | 1 | 0 | « Support digital transformation efforts by developing strategy, approaches, and methods around: + Software dev… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=493097a8b12f7f13)) |
| 37 | **Unix** <small>outil</small> | 1 | 0 | « general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |

## Documents demandés

| Document | Offres | Toi | Note |
|---|---:|---|---|
| CV / résumé | 42 | acquis ✓ | CV de juillet 2026 (calibré « stage été 2026 »), à refaire |
| Relevé de notes / transcript | 31 | manquant ✗ | pas de relevé de notes EPFL (seul le relevé du bac est disponible) |
| Lettre de motivation | 27 | partiel ~ | à rédiger pour chaque candidature |
| Autre | 16 | partiel ~ | à préparer |

## Éligibilité — 78 annonce(s) bloquante(s)

Purement informatif (aucun écran existant ne s'en sert). Bloquant de principe = niveau de diplôme exigé au-dessus du tien, inscription impossible. Préavis = début que même un décalage de semestre ne rattrape pas (avant février 2027 : assistanat signé jusqu'à fin janvier). Un temps plein pendant un semestre n'est plus bloquant en soi.

| Raison | Annonces |
|---|---:|
| Droit au travail exigé sans sponsoring (États-Unis) | 16 |
| Niveau d'études : master minimum | 15 |
| Inscrit dans un programme : États-Unis | 8 |
| Droit au travail exigé sans sponsoring | 8 |
| Inscrit dans un programme : Royaume-Uni | 8 |
| Inscrit dans un programme : Canada | 5 |
| Préavis — Engagement : temps plein · 4 mois · début 2027-01 | 4 |
| Niveau d'études : doctorat minimum | 4 |
| Préavis — Engagement : temps plein · 8 mois · début 2027-01 | 4 |
| Niveau d'études : dernière année de bachelor minimum | 4 |
| Préavis — Engagement : temps plein · début 2026-11 | 4 |
| Droit au travail exigé sans sponsoring (Pays-Bas) | 4 |
| Droit au travail exigé sans sponsoring (Canada) | 3 |
| Préavis — Engagement : temps plein · début 2027-01 | 3 |
| Droit au travail exigé sans sponsoring (Royaume-Uni) | 2 |
| Préavis — Engagement : temps plein · 12 mois · début 2027-01 | 1 |
| Inscrit dans un programme : France | 1 |
| Inscrit dans un programme : Israël | 1 |
| Droit au travail exigé sans sponsoring (Israël) | 1 |

- **Computer Vision Research Intern (m/f)** — Sony · deadline 2026-09-18 · score 88 · [annonce](https://ch.indeed.com/viewjob?jk=7acf03175d5d4943)
  - ✗ Niveau d'études : master minimum — « Currently pursuing an MSc degree or equivalent experience in Computer Science or Engineering »
- **2027 Winter - ECCO, Data Scientist Intern (4 Months)** — RBC · deadline 2026-09-20 · score 86 · [annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)
  - ⏳ préavis · Engagement : temps plein · 4 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **2027 Winter - GRM, ALM Risk Data & Automation Analyst Intern (4 Months)** — RBC · deadline 2026-09-20 · score 48 · [annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)
  - ⏳ préavis · Engagement : temps plein · 4 mois · début 2027-01 — « Work hours/week: 37.5 ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date of Apr… »
- **Winter 2027 - GRM, BSLR Liquidity Data & AI Intern (4 Months)** — RBC · deadline 2026-09-20 · score 80 · [annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)
  - ⏳ préavis · Engagement : temps plein · 4 mois · début 2027-01 — « Work hours/week: 37.5 Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of Januar… »
- **PhD Research Intern, Quantum and AI for Chemistry - 2027** — NVIDIA · deadline 2026-09-20 · score 28 · [annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)
  - ✗ Niveau d'études : doctorat minimum — « Pursuing a PhD Degree in Chemistry, Physics, Computer Science, Applied Mathematics, Engineering, or related engineering field. »
- **2027 Winter - GRM, FC Insights and Analytics Intern (4 Months)** — RBC · deadline 2026-09-20 · score 79 · [annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)
  - ⏳ préavis · Engagement : temps plein · 4 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **2027 Winter - GRM, Data Analyst Developer Intern (8 Months)** — RBC · deadline 2026-09-20 · score 79 · [annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)
  - ⏳ préavis · Engagement : temps plein · 8 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 8-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **Software Engineering Intern, BS, Summer 2027** — Google · deadline 2026-09-25 · score 92 · [annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 52 · [annonce](https://au.indeed.com/viewjob?jk=0af625aa9376a806)
  - ✗ Niveau d'études : dernière année de bachelor minimum — « We welcome applications from students who have recently completed or are entering the final year of their studies »
  - ⏳ préavis · Engagement : temps plein · début 2026-11 — « Paid internship ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 –… »
- **Co-op/Intern Project Coordinator, Product Delivery & Execution** — Kinaxis · deadline 2026-09-25 · score 38 · [annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)
  - ⏳ préavis · Engagement : temps plein · 12 mois · début 2027-01 — « This is a full-time, 12-month position, starting January 2027. ; This is a full-time, 12-month position, starting January 2027. ; This is a… »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 71 · [annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)
  - ⏳ préavis · Engagement : temps plein · début 2026-11 — « Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 … »
- **Internship \| Health-aware operation for renewable hybrid power plant** — TNO · deadline 2026-09-25 · score 72 · [annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)
  - ✗ Niveau d'études : master minimum — « This internship vacancy seeks an enthusiastic Master's student »
- **Software Developer Intern, MS, Summer 2027** — Google · deadline 2026-09-25 · score 88 · [annonce](https://ca.indeed.com/viewjob?jk=0ba4c7fede3be826)
  - ✗ Niveau d'études : master minimum — « This internship is intended for students in all academic years who are pursuing a Master's degree program in Computer Science or a related … »
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 62 · [annonce](https://au.indeed.com/viewjob?jk=f35db66a4888add6)
  - ⏳ préavis · Engagement : temps plein · début 2026-11 — « This is a unique opportunity to gain hands-on experience in the medical technology field ; Tentative Program Dates: 30 November 2026 – 5 Ma… »
- **Software Engineering Intern, MS, Summer 2027** — Google · deadline 2026-09-25 · score 90 · [annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)
  - ✗ Niveau d'études : master minimum — « This internship is intended for students in all academic years who are pursuing a Master's degree program in Computer Science or a related … »
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 68 · [annonce](https://au.indeed.com/viewjob?jk=3e320920e64c849d)
  - ✗ Niveau d'études : dernière année de bachelor minimum — « We welcome applications from students who have recently completed or are entering the final year of their studies »
  - ⏳ préavis · Engagement : temps plein · début 2026-11 — « 12 working weeks ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 … »
- **Software Developer Intern, BS, Summer 2027** — Google · deadline 2026-09-25 · score 89 · [annonce](https://ca.indeed.com/viewjob?jk=d8637bb20758666b)
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
- **Software Developer (Co-op)** — Zaber Technologies · deadline 2026-09-26 · score 78 · [annonce](https://ca.indeed.com/viewjob?jk=b389cf7065cae824)
  - ⏳ préavis · Engagement : temps plein · 8 mois · début 2027-01 — « This role is primarily on site with some flexibility for working from home ; Length of position: 8 months preferred ; Start Date: January 4… »
- **Embedded Software Developer (Co-op)** — Zaber Technologies · deadline 2026-09-26 · score 82 · [annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)
  - ⏳ préavis · Engagement : temps plein · 8 mois · début 2027-01 — « Length of position: 8 months preferred ; Length of position: 8 months preferred ; Start Date: January 4, 2027 »
- **Internship \| Smart surveillance: AI-Based Suspicious Behaviour Detection** — TNO · deadline 2026-09-27 · score 76 · [annonce](https://nl.indeed.com/viewjob?jk=522b136704860473)
  - ✗ Niveau d'études : master minimum — « You are in the final stages of a master's degree in Artificial Intelligence, Computer Science, Robotics, Data Science, or a related field. »
  - ✗ Droit au travail exigé sans sponsoring (Pays-Bas) — « Interns at TNO must have a registered residential address in the Netherlands at the start of the internship. Carrying out internship activi… »
- **2027 Technology Cyber & Security Summer Internship Program Whippany** — Barclays · deadline 2026-09-28 · score 81 · [annonce](https://www.indeed.com/viewjob?jk=0bbc87cb3b582800)
  - ✗ Niveau d'études : dernière année de bachelor minimum — « you must be graduating between December 2027 and June 2028 »
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Barclays will not offer or consider offering sponsorship for work visas or offer any employment-based immigration sponsorship for individua… »
- **2027 Technology Developer Summer Internship Program Whippany** — Barclays · deadline 2026-09-28 · score 76 · [annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)
  - ✗ Niveau d'études : dernière année de bachelor minimum — « you must be graduating between December 2027 and June 2028 »
- **Graduate Intern** — Dell Technologies · deadline 2026-09-30 · score 48 · [annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)
  - ✗ Niveau d'études : master minimum — « MBA Class of 2026 »
- **Summer 2027 Information Technology Intern** — Mutual of Omaha · deadline 2026-09-30 · score 55 · [annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants for this position must not now, nor at any point in the future, require sponsorship for employment. »
- **Internship \| Teaching a Drone Where to Look for Better 3D Reconstructions** — TNO · deadline 2026-10-01 · score 79 · [annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)
  - ✗ Niveau d'études : master minimum — « This internship suits a student in a Master's programme like Artificial Intelligence, Computer Science, Robotics, or a related technical fi… »
- **BCG Platinion \| AI Tech Architect (Internship)** — Boston Consulting Group · deadline 2026-10-01 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)
  - ✗ Niveau d'études : master minimum — « Master's degree in information technology, computer science, information systems, business management, engineering management or system con… »
- **Internship \| Learning to Chase Objects with a Drone VLA** — TNO · deadline 2026-10-01 · score 79 · [annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)
  - ✗ Niveau d'études : master minimum — « This internship suits a student in a Master's programme like Artificial Intelligence, Computer Science, Robotics, or a related technical fi… »
  - ✗ Droit au travail exigé sans sponsoring (Pays-Bas) — « Interns at TNO must have a registered residential address in the Netherlands at the start of the internship. Carrying out internship activi… »
- **Software Engineer Co-op/Internship (Winter 2027)** — British Columbia Investment Management Corporation (BCI) · deadline 2026-10-01 · score 75 · [annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)
  - ✗ Droit au travail exigé sans sponsoring (Canada) — « You will need to be legally authorized to work in the country where this job is located. If you currently do not have authorization or if y… »
  - ⏳ préavis · Engagement : temps plein · début 2027-01 — « All co-ops/internships will need to be completed in person at our Victoria office ; Work term: Winter 2027 (January to April) ; Work term: … »
- **BCG Platinion \| AI Tech Consultant, Enterprise Solutions (Internship)** — Boston Consulting Group · deadline 2026-10-01 · score 71 · [annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)
  - ✗ Niveau d'études : master minimum — « Pursuing master's degree in business or a STEM field, with MIS or similar preferred »
- **Geo-Commerce Internship - Winter/Spring '27** — APCO Worldwide · deadline 2026-10-02 · score 26 · [annonce](https://www.indeed.com/viewjob?jk=66926b1999fe4b9f)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Requires US Work Authorization, unable to consider candidates with CPT/OPT/Post-OPT status »
- **Actuarial Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 18 · [annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) at an… »
- **Internship \| Technicus Engineering Graduation Internship** — TNO · deadline 2026-10-02 · score 77 · [annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)
  - ✗ Droit au travail exigé sans sponsoring (Pays-Bas) — « Please note that you must have a BSN (Dutch citizen service number) before the start of your internship »
- **Actuarial Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 38 · [annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) at an… »
- **AI Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) after… »
- **Tech Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **AI Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=68f68e50911d2e63)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) after… »
- **Sales Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 28 · [annonce](https://www.indeed.com/viewjob?jk=7df9b8c9671849da)
  - ✗ Droit au travail exigé sans sponsoring — « Visa sponsorship is not available for internship positions. Applicants must be legally authorized to work in the country of employment with… »
- **Sales Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 15 · [annonce](https://www.indeed.com/viewjob?jk=39d01ed6efc31437)
  - ✗ Droit au travail exigé sans sponsoring — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **Tech Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=9c8742fec3e1e98d)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **Internship \| Computer Vision in Limited Data Real-World Settings** — TNO · deadline 2026-10-02 · score 81 · [annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)
  - ✗ Droit au travail exigé sans sponsoring (Pays-Bas) — « you must have a BSN (Dutch citizen service number) before the start of your internship »
- **Intern, Naval Architecture - 4 Months** — Seaspan ULC · deadline 2026-10-04 · score 8 · [annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)
  - ✗ Droit au travail exigé sans sponsoring (Canada) — « Be eligible to meet the criteria for Reliability and Controlled Goods Security Clearance. »
- **Manufacturing Engineering Co-op (Onsite) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 40 · [annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)
  - ⏳ préavis · Engagement : temps plein · début 2027-01 — « onsite work arrangement, located in Burnaby, BC ; Term: January 2027 »
- **Equipment Engineering Co-op (Hybrid) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 35 · [annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)
  - ⏳ préavis · Engagement : temps plein · 8 mois · début 2027-01 — « Co-op/Intern term experience ; Duration: 8 months ; Term: January 2027 »
- **Engineering (Multiple Roles and Locations) Industrial Placement, 2027** — GSK · deadline 2026-10-06 · score 78 · [annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)
  - ✗ Inscrit dans un programme : Royaume-Uni — « You must be enrolled at a UK (United Kingdom) or ROI (Republic of Ireland) University for the duration of your placement. »
- **AI Engineer Internship \| Undergraduate or Graduate - Summer 2027** — Endeavor · deadline 2026-10-07 · score 92 · [annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Must be legally eligible to work in the U.S. We will not be able to interview or select candidates without valid U.S. work authorization fo… »
- **Data Scientist, Product Intern, MS, Summer 2027** — Google · deadline 2026-10-09 · score 35 · [annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)
  - ✗ Niveau d'études : master minimum — « Currently pursuing a Master's degree in a quantitative field »
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
- **Security Consultant Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 82 · [annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
- **Hardware Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 68 · [annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US and available to work full time for 12 weeks outside of university term time. »
- **Security Consultant Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 79 · [annonce](https://www.indeed.com/viewjob?jk=3f4722d7d0018d15)
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
- **User Experience Research Intern, MS, Summer 2027** — Google · deadline 2026-10-09 · score 68 · [annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)
  - ✗ Niveau d'études : master minimum — « This internship is intended for students in their penultimate academic year, who are pursuing a Master's degree program in Human Factors, P… »
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
- **Customer and Partner Solutions Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 81 · [annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
- **Security Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 83 · [annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US and available to work full time for 12 weeks outside of university term time. »
- **Software Engineering Intern - Vehicle Controls (January - August 2027)** — Rivian and Volkswagen Group Technologies · deadline 2026-10-09 · score 77 · [annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)
  - ✗ Inscrit dans un programme : Canada — « Currently enrolled in a Bachelor's or Master's program at an accredited Canadian university »
- **College Co-Op Student - Area Distribution Engineering Technician - 4 Months - Winter 2027 -Newmarket** — Hydro One · deadline 2026-10-12 · score 28 · [annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)
  - ✗ Inscrit dans un programme : Canada — « Students enrolled in the Electrical or Civil Engineering Tech Programs »
  - ✗ Droit au travail exigé sans sponsoring (Canada) — « If you are an international student, please ensure you have obtained a proper work permit and a Social Insurance Number (SIN) »
- **R&D Global Research Internship - Taste The Future Program Reading, UK** — Mondelēz International · deadline 2026-10-12 · score 32 · [annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)
  - ✗ Droit au travail exigé sans sponsoring (Royaume-Uni) — « have the right to work in the UK »
- **Computational Sciences (Multiple Roles) Industrial Placement, 2027** — GSK · deadline 2026-10-13 · score 64 · [annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)
  - ✗ Inscrit dans un programme : Royaume-Uni — « You must be enrolled at a UK (United Kingdom) or ROI (Republic of Ireland) University for the duration of your placement. »
- **Software Engineering Intern - Spring/Summer 2027** — Frontapp · deadline 2026-10-14 · score 83 · [annonce](https://fr.indeed.com/viewjob?jk=c93a3c343cbeda3c)
  - ✗ Inscrit dans un programme : France — « Currently pursuing an engineering degree or equivalent in Computer Science in France (end-of-studies internship) »
- **On-Site Service Engineer, 3rd Shift** — Labcorp · deadline 2026-10-15 · score 10 · [annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « This position requires permanent authorization to work in the United States without employer sponsorship now or in the future. Sponsorship … »
- **Women in Trading and Technology Internship (WiTTI) – Winter 2027** — Hudson River Trading · deadline 2026-10-16 · score 88 · [annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)
  - ⏳ préavis · Engagement : temps plein · début 2027-01 — « You are a full-time undergraduate student ; This program begins on January 4, 2027 »
- **2027 Data Scientist Internship Programme - P&C Insurance - London/Reigate** — WTW · deadline 2026-10-19 · score 72 · [annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)
  - ✗ Inscrit dans un programme : Royaume-Uni — « On course to achieve a 2:1 degree, as well as A-level Mathematics at grade A or above, and at least 136 UCAS points across three A levels »
- **2027 Data Scientist Internship Programme - P&C Insurance - London/Reigate** — WTW · deadline 2026-10-19 · score 78 · [annonce](https://uk.indeed.com/viewjob?jk=86b439aaa3e22735)
  - ✗ Inscrit dans un programme : Royaume-Uni — « On course to achieve a 2:1 degree, as well as A-level Mathematics at grade A or above, and at least 136 UCAS points »
- **Research Scientist PhD Intern, 2027** — Google · deadline 2026-10-23 · score 12 · [annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD degree in Computer Science or a related technical field in the EMEA region, and in your penultimate/final year … »
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 79 · [annonce](https://ch.indeed.com/viewjob?jk=d6c3bda301294405)
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering or SRE, PhD Intern, 2027** — Google · deadline 2026-10-23 · score 28 · [annonce](https://uk.indeed.com/viewjob?jk=4c5979da187938f4)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD degree in Computer Science or a related technical field in the EMEA region, and in your penultimate/final year … »
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Data Science PhD Intern, 2027** — Google · deadline 2026-10-23 · score 35 · [annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD program in statistics, biostatistics, computer science, mathematics, operations research, or a related technica… »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 91 · [annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Part-Time Software Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 78 · [annonce](https://il.indeed.com/viewjob?jk=df62f5112fcbc4be)
  - ✗ Inscrit dans un programme : Israël — « This internship is intended for students in their penultimate/final year of education in an accredited full-time Bachelors or Masters degre… »
  - ✗ Droit au travail exigé sans sponsoring (Israël) — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 89 · [annonce](https://ie.indeed.com/viewjob?jk=f5c614bea99f505a)
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 88 · [annonce](https://uk.indeed.com/viewjob?jk=73ace686b99a592f)
  - ✗ Inscrit dans un programme : Royaume-Uni — « Participation in the internship program requires that you are located in the UK for the duration of the internship program. »
  - ✗ Droit au travail exigé sans sponsoring (Royaume-Uni) — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 89 · [annonce](https://se.indeed.com/viewjob?jk=b89952e0586e271d)
  - ✗ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Deutsche Bank Quantitative GSA Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 84 · [annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)
  - ✗ Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
- **Deutsche Bank Quantitative QRD Lab Sales and Trading Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 88 · [annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)
  - ✗ Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
- **Deutsche Bank Quantitative FIC Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 87 · [annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)
  - ✗ Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
- **2027 Guardian Summer Intern, Digital & Technology, Cybersecurity** — Guardian Life · deadline 2026-11-13 · score 76 · [annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Guardian Life is not currently or in the foreseeable future sponsoring employment-based visas (e.g., such as an H-1B). In order to be a suc… »
- **2027 Guardian Summer Intern, Digital & Technology – Data Engineering** — Guardian Life · deadline 2026-11-13 · score 85 · [annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »
- **2027 Guardian Summer Intern, Digital & Technology - Application Development** — Guardian Life · deadline 2026-11-13 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »
- **Broadridge Summer 2027 Technology Internship Program** — Broadridge · deadline 2026-11-13 · score 84 · [annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « For this opportunity Broadridge will only consider candidates who are presently authorized to work in the United States and who will not re… »
- **2027 Guardian Summer Intern, Digital & Technology – AI & Machine Learning** — Guardian Life · deadline 2026-11-13 · score 73 · [annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)
  - ✗ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »

## Méthode et garanties

- Extraction : `scraper/requirements.py`, CLI Claude Code locale (abonnement, aucun appel facturé), une annonce par appel, schéma fixe (niveau, inscription, durée, fenêtre de début, engagement, langages, domaines, outils, documents, langues). Chaque exigence dure sans citation retrouvée mot pour mot dans l'annonce est jetée ; un champ absent reste null.
- Verdict et statuts : `scraper/fit.py`, déterministe, testé, contre `scraper/me.yaml`. Éligibilité et compétences sont deux sorties séparées ; aucune n'écrit dans `score`.
- Régénérer : `cd scraper && uv run python requirements_report.py` ; élargir le périmètre : `uv run python requirements.py --days 90 --kind all`.
