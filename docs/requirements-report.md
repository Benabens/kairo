# Ce qu'on te demande — exigences des stages à échéance proche (2026-09-28)

Généré par `scraper/requirements_report.py` à partir de **169 annonces** analysées par `requirements.py` (stages dont la deadline tombe dans les 60 jours, hors écartées). Chaque exigence dure a été **citée mot pour mot** dans l'annonce (sinon jetée) ; les statuts viennent de `scraper/me.yaml` (à confirmer par Ben — après modification : `uv run python requirements.py --refit` puis régénérer ce rapport). Ce rapport est **informatif** : il ne touche ni au score, ni au tri, ni aux écrans de l'app.

## En bref

- **169 annonces** analysées · **71 ok · 69 à risque · 29 hors cible** (administratif / calendaire, non négociable ; à risque = négociable, il postule quand même).
- **630 exigences distinctes** : 37 acquises (cursus ou techno), 3 en cours ce semestre, 6 au programme BA5/BA6, 2 partielles, **582 manquantes** (technos à coder).
- À aller chercher en priorité (offres concernées) : **SQL** (38), **Javascript** (32), **C++** (28), **Go** (23), **AWS** (19), **Data Science** (17).
- ⚠ **Relevé de notes demandé par 33 annonces** — pas de relevé de notes EPFL disponible : trou à combler avant de candidater.

## Ce qu'on te demande le plus

Toutes catégories, par nombre d'offres (« dont exigée » = formulée comme obligatoire, le reste est souhaité).

| # | Exigence | Offres | dont exigée | Toi | Exemple |
|---|---|---:|---:|---|---|
| 1 | **Python** <small>langage</small> | 86 | 60 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 2 | **English (professional working proficiency)** <small>langue parlée</small> | 75 | 73 | acquis ✓ | « English proficiency is a requirement for this internship program. » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **SQL** <small>langage</small> | 38 | 24 | manquant ✗ <br><small>absent de me.yaml</small> | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 4 | **Java** <small>outil</small> | 37 | 25 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 5 | **Machine Learning** <small>domaine</small> | 37 | 12 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 6 | **Javascript** <small>outil</small> | 32 | 19 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 7 | **C++** <small>langage</small> | 28 | 21 | manquant ✗ <br><small>explicitement pas encore fait</small> | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **computer science** <small>domaine</small> | 26 | 22 | acquis ✓ | « Currently enrolled in a Bachelor's or Master's degree in Computer Science or a related technical field » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 9 | **Go** <small>langage</small> | 23 | 7 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 10 | **AWS** <small>outil</small> | 19 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Knowledge of cloud platforms such as AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 11 | **git** <small>outil</small> | 18 | 9 | acquis ✓ | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 12 | **Data Science** <small>domaine</small> | 17 | 12 | manquant ✗ <br><small>absent de me.yaml</small> | « Currently enrolled at a Canadian post-secondary institution with a focus on Data/Computer Science, Mathematic… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 13 | **C** <small>outil</small> | 16 | 13 | acquis ✓ | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 14 | **infrastructure** <small>domaine</small> | 14 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 15 | **Dutch** <small>langue parlée</small> | 13 | 11 | manquant ✗ <br><small>langue non parlée</small> | « Fluency in Dutch is required » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 16 | **software development** <small>domaine</small> | 13 | 10 | acquis ✓ | « Pursuing a Bachelor's degree or post secondary or training experience with a focus on subjects in software de… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 17 | **Cybersecurity** <small>domaine</small> | 13 | 8 | au programme 📅 <br><small>COM-301 Computer security and privacy</small> | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 18 | **TypeScript** <small>langage</small> | 13 | 5 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 19 | **C#** <small>outil</small> | 13 | 4 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 20 | **Web Application Development** <small>domaine</small> | 13 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 21 | **AI/ML** <small>domaine</small> | 13 | 0 | acquis ✓ | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 22 | **Software Engineering** <small>domaine</small> | 12 | 8 | acquis ✓ | « Experience writing or shipping software as part of coursework, personal projects, internships, coding competi… » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 23 | **R** <small>langage</small> | 11 | 5 | manquant ✗ <br><small>absent de me.yaml</small> | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 24 | **Docker** <small>outil</small> | 11 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 25 | **React** <small>langage</small> | 11 | 2 | manquant ✗ <br><small>absent de me.yaml</small> | « Frontend Engineering Interns should have experience with the TypeScript programming language, and experience … » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 26 | **Natural language processing** <small>domaine</small> | 11 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 27 | **Power BI** <small>outil</small> | 11 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 28 | **mathematics** <small>domaine</small> | 10 | 7 | acquis ✓ | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 29 | **Mechanical Engineering** <small>domaine</small> | 10 | 7 | manquant ✗ <br><small>absent de me.yaml</small> | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 30 | **statistics** <small>domaine</small> | 10 | 6 | en cours 📘 <br><small>MATH-232 Probabilités et statistique (pour IC)</small> | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 31 | **Azure** <small>outil</small> | 10 | 1 | manquant ✗ <br><small>absent de me.yaml</small> | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 32 | **Networking** <small>domaine</small> | 10 | 1 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 33 | **Artificial Intelligence** <small>domaine</small> | 9 | 6 | acquis ✓ | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 34 | **DevOps** <small>domaine</small> | 9 | 6 | manquant ✗ <br><small>absent de me.yaml</small> | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 35 | **Distributed and parallel systems** <small>domaine</small> | 9 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 36 | **Mobile application development** <small>domaine</small> | 9 | 0 | manquant ✗ <br><small>absent de me.yaml</small> | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 37 | **Security software development** <small>domaine</small> | 9 | 0 | acquis ✓ | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 38 | **C/C++** <small>outil</small> | 8 | 4 | partiel ~ <br><small>en partie — c : acquis, c++ : manquant</small> | « Experience with programming or scripting in one or more languages (e.g., Python, C/C++, Go, Bash, or SQL). » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 39 | **Computer Vision** <small>domaine</small> | 8 | 4 | manquant ✗ <br><small>explicitement pas encore fait</small> | « Experience with Computer Vision and Machine Learning with understanding of their underlying theory » — Sony ([annonce](https://ch.indeed.com/viewjob?jk=7acf03175d5d4943)) |
| 40 | **Linux** <small>outil</small> | 8 | 2 | acquis ✓ | « Linux environment and shell scripting is a plus » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |

## À aller chercher (manquant) — quoi coder ensuite

Technos demandées que ni le cursus ni tes projets ne couvrent : c'est à coder toi-même. En haut : ce qui ouvre le plus d'offres.

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **SQL** <small>langage</small> | 38 | 24 | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 2 | **Javascript** <small>outil</small> | 32 | 19 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **C++** <small>langage</small> | 28 | 21 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 4 | **Go** <small>langage</small> | 23 | 7 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 5 | **AWS** <small>outil</small> | 19 | 2 | « Knowledge of cloud platforms such as AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 6 | **Data Science** <small>domaine</small> | 17 | 12 | « Currently enrolled at a Canadian post-secondary institution with a focus on Data/Computer Science, Mathematic… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 7 | **infrastructure** <small>domaine</small> | 14 | 2 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **Dutch** <small>langue parlée</small> | 13 | 11 | « Fluency in Dutch is required » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 9 | **TypeScript** <small>langage</small> | 13 | 5 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 10 | **C#** <small>outil</small> | 13 | 4 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Go, Python … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 11 | **Web Application Development** <small>domaine</small> | 13 | 1 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 12 | **R** <small>langage</small> | 11 | 5 | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 13 | **Docker** <small>outil</small> | 11 | 2 | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 14 | **React** <small>langage</small> | 11 | 2 | « Frontend Engineering Interns should have experience with the TypeScript programming language, and experience … » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 15 | **Natural language processing** <small>domaine</small> | 11 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 16 | **Power BI** <small>outil</small> | 11 | 0 | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 17 | **Mechanical Engineering** <small>domaine</small> | 10 | 7 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 18 | **Azure** <small>outil</small> | 10 | 1 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 19 | **DevOps** <small>domaine</small> | 9 | 6 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 20 | **Distributed and parallel systems** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 21 | **Mobile application development** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 22 | **Computer Vision** <small>domaine</small> | 8 | 4 | « Experience with Computer Vision and Machine Learning with understanding of their underlying theory » — Sony ([annonce](https://ch.indeed.com/viewjob?jk=7acf03175d5d4943)) |
| 23 | **AI** <small>domaine</small> | 8 | 1 | « Experience applying machine learning, AI or advanced statistical techniques to real-world quantitative or fin… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 24 | **information retrieval** <small>domaine</small> | 8 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 25 | **Tableau** <small>langage</small> | 8 | 0 | « Familiarity with analytical tools or programming languages such as Python, R, C++, MATLAB, SQL, Tableau, Powe… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 26 | **Unix/Linux** <small>outil</small> | 8 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 27 | **Data Engineering** <small>domaine</small> | 7 | 6 | « Interest in data engineering, analytics engineering, AI/ML, or large-scale data platforms » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 28 | **Electrical engineering** <small>domaine</small> | 7 | 5 | « Currently pursuing a bachelor's degree or higher in Statistics, Mathematics, Computer Science, Physics, Elect… » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 29 | **Excel** <small>outil</small> | 7 | 3 | « Exposure to tools like Excel, Power BI, Tableau or similar » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)) |
| 30 | **Kubernetes** <small>outil</small> | 7 | 3 | « Experience with containerization tools such as Docker and Kubernetes » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 31 | **MATLAB** <small>langage</small> | 7 | 3 | « Programming Knowledge - experience with a general-purpose scientific computing language (python, R, MATLAB). » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 32 | **Engineering** <small>domaine</small> | 6 | 5 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 33 | **Data Analytics** <small>domaine</small> | 6 | 4 | « Exposure to quantitative, analytical or data-related disciplines such as statistics, probability, data analyt… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 34 | **Data Analysis** <small>domaine</small> | 6 | 3 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 35 | **quantitative finance** <small>domaine</small> | 6 | 3 | « Experience with numerical methods, stochastic modelling and computational finance techniques. Knowledge of fi… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 36 | **REST APIs** <small>outil</small> | 6 | 3 | « Familiarity with REST APIs » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 37 | **GCP** <small>outil</small> | 6 | 1 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 38 | **CSS** <small>outil</small> | 6 | 0 | « Experience with common web development languages, such as JavaScript, HTML, and CSS » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 39 | **developing large software systems** <small>domaine</small> | 6 | 0 | « Experience with AI/ML, Infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 40 | **Bash** <small>outil</small> | 5 | 4 | « SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 41 | **Microsoft Excel** <small>outil</small> | 5 | 4 | « Proficiency with Microsoft Office applications, including Word, Excel, PowerPoint, and Outlook. » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 42 | **Risk Management** <small>domaine</small> | 5 | 3 | « Interest in how financial institutions identify, measure, monitor, and manage risk using data, models, and an… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 43 | **Insurance** <small>domaine</small> | 5 | 2 | « Joining our P&C Insurance team » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)) |
| 44 | **Deep Learning** <small>domaine</small> | 5 | 0 | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 45 | **HTML** <small>langage</small> | 5 | 0 | « Experience with common web development languages, such as JavaScript, HTML, and CSS » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 46 | **Microsoft Office Suite** <small>outil</small> | 4 | 4 | « Proficiency in Microsoft Office Suite » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 47 | **CI/CD** <small>langage</small> | 4 | 3 | « CI/CD tools » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 48 | **Claude Code** <small>outil</small> | 4 | 2 | « Fluency with AI-assisted development tools (e.g., Claude Code, Cursor) is a strong plus. » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 49 | **SAS** <small>outil</small> | 4 | 2 | « Prior experience with Python, R or SAS is beneficial » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 50 | **embedded software** <small>domaine</small> | 4 | 1 | « For those focused on embedded software, projects may include building and maintaining software that runs dire… » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 51 | **Finance** <small>domaine</small> | 4 | 1 | « An appreciation of different areas of finance and how they interact is useful » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)) |
| 52 | **Generative AI** <small>domaine</small> | 4 | 1 | « Understanding of Generative AI concepts, appropriate use contexts, and prompt based workflows. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 53 | **Robotics** <small>domaine</small> | 4 | 1 | « we are looking for a student with a background in Artificial Intelligence, Computer Science, Data Science, Ro… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 54 | **Angular** <small>outil</small> | 4 | 0 | « Experience with Python, JavaScript, Django Web Framework, Angular » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 55 | **Business Intelligence** <small>domaine</small> | 4 | 0 | « Familiarity with data analytics, reporting, or business intelligence concepts would be beneficial » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)) |
| 56 | **Jira** <small>outil</small> | 4 | 0 | « use Confluence/Jira for collaboration » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 57 | **Microsoft Office** <small>outil</small> | 3 | 3 | « Strong command of Microsoft Office Tools. » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 58 | **Structural Engineering** <small>domaine</small> | 3 | 3 | « Electrical/Avionics, Mechanical, or Structural engineer » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 59 | **Cloud infrastructure** <small>domaine</small> | 3 | 2 | « Foundational understanding of cloud or infrastructure concepts » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 60 | **Compliance** <small>domaine</small> | 3 | 2 | « handle the team's intake requests for cybersecurity risk and compliance related activities » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 61 | **Economics** <small>domaine</small> | 3 | 2 | « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathema… » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)) |
| 62 | **GitHub Copilot** <small>outil</small> | 3 | 2 | « has built full-stack software using AI coding tools such as Cursor, GitHub Copilot, Antigravity, or Claude Co… » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 63 | **Node.js** <small>outil</small> | 3 | 2 | « Familiarity with backend development (Node.js is a plus) » — Frontapp ([annonce](https://fr.indeed.com/viewjob?jk=c93a3c343cbeda3c)) |
| 64 | **Pandas** <small>outil</small> | 3 | 2 | « Advanced experience with Pandas for data manipulation and transformation » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 65 | **PowerPoint** <small>outil</small> | 3 | 2 | « Proficiency with MS Office (Excel, Word, PowerPoint) including advanced Excel functions » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 66 | **Agentic AI** <small>domaine</small> | 3 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 67 | **Ansible** <small>outil</small> | 3 | 1 | « Infrastructure-as-Code (bijv. Ansible) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 68 | **Claude** <small>outil</small> | 3 | 1 | « Hands-on experience building with LLMs beyond casual chatting: class projects, hackathons, or personal projec… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 69 | **Containers** <small>outil</small> | 3 | 1 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 70 | **Copilot** <small>outil</small> | 3 | 1 | « build AI proficiency by leveraging tools like Copilot to boost productivity and code quality » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 71 | **Kotlin** <small>langage</small> | 3 | 1 | « Experience programming in three or more of the following languages: C, C++, C#, Java, JavaScript, Kotlin, Go,… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 72 | **MongoDB** <small>outil</small> | 3 | 1 | « Databases: working knowledge of PostgreSQL and MongoDB » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 73 | **PostgreSQL** <small>outil</small> | 3 | 1 | « Databases: working knowledge of PostgreSQL and MongoDB » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 74 | **Rust** <small>langage</small> | 3 | 1 | « familiarity with C, C++, Python, and/or Rust is preferred » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 75 | **SQL Server** <small>outil</small> | 3 | 1 | « DB2, SQL Server » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 76 | **Airflow** <small>outil</small> | 3 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 77 | **Confluence** <small>outil</small> | 3 | 0 | « use Confluence/Jira for collaboration » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 78 | **Distributed Systems** <small>domaine</small> | 3 | 0 | « Distributed systems & integration - APIs, event-driven architectures, microservices and modern integration pa… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 79 | **Penetration testing** <small>outil</small> | 3 | 0 | « Familiarity with vulnerability scanning tools and/or penetration testing techniques » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 80 | **Snowflake** <small>outil</small> | 3 | 0 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 81 | **Spark** <small>outil</small> | 3 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 82 | **Unix/Linux environments** <small>domaine</small> | 3 | 0 | « Experience with AI/ML, Infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 83 | **Windows** <small>outil</small> | 3 | 0 | « Familiarity with fundamentals of operating systems, including Linux, macOS, or Windows. » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 84 | **Biostatistics** <small>domaine</small> | 2 | 2 | « Role 1 – Biostatistics & Data Science » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=3e823e042753a050)) |
| 85 | **Business Strategy** <small>domaine</small> | 2 | 2 | « Strong interest in the intersection of business strategy, technology and AI » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 86 | **chemistry** <small>langage</small> | 2 | 2 | « Currently undertaking an undergraduate chemistry degree » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 87 | **Civil Engineering** <small>domaine</small> | 2 | 2 | « Students enrolled in the Electrical or Civil Engineering Tech Programs » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 88 | **DNS** <small>domaine</small> | 2 | 2 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 89 | **Electrical/Avionics Engineering** <small>domaine</small> | 2 | 2 | « Electrical/Avionics, Mechanical, or Structural engineer » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 90 | **Electronic or Electrical Engineering** <small>domaine</small> | 2 | 2 | « if you are studying one of the below degrees apply now; Electronic or Electrical Engineering » — Siemens ([annonce](https://uk.indeed.com/viewjob?jk=dc4001b328e48558)) |
| 91 | **financial markets** <small>domaine</small> | 2 | 2 | « is familiar with financial markets and products » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 92 | **GitHub** <small>outil</small> | 2 | 2 | « Technical Skills required: Java, GitHub » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=8ad2441b69b67be6)) |
| 93 | **Information Technology** <small>domaine</small> | 2 | 2 | « Studying towards a Degree in Computer Science, Software Engineering, Information Technology or related field » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 94 | **Infrastructure-as-Code** <small>outil</small> | 2 | 2 | « Infrastructure-as-Code (bijv. Ansible) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 95 | **Network infrastructure** <small>domaine</small> | 2 | 2 | « kennis van cybersecurity, core internetinfrastructuur » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 96 | **network protocols** <small>domaine</small> | 2 | 2 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 97 | **Oracle** <small>outil</small> | 2 | 2 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 98 | **Programming Languages** <small>outil</small> | 2 | 2 | « Applies deep knowledge of algorithms, data structures and programming languages » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1511a0e04a9f43a8)) |
| 99 | **quantitative analysis** <small>domaine</small> | 2 | 2 | « Clear motivation for exploring a quantitative, data or analytical career within risk management » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 100 | **Word** <small>outil</small> | 2 | 2 | « Proficiency with MS Office (Excel, Word, PowerPoint) including advanced Excel functions » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 101 | **Agile methodologies** <small>outil</small> | 2 | 1 | « Agile Methodologies (Scrum, Kanban, XP. etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 102 | **AI tools** <small>outil</small> | 2 | 1 | « Familiarity with AI tools and interest in applying them to real-world business challenges » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 103 | **API** <small>langage</small> | 2 | 1 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 104 | **Artifactory** <small>outil</small> | 2 | 1 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 105 | **Azure DevOps** <small>outil</small> | 2 | 1 | « CI/CD (Azure DevOps) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 106 | **backend development** <small>domaine</small> | 2 | 1 | « an intern may help build the backend infrastructure that powers our IoT platform » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 107 | **blockchain** <small>domaine</small> | 2 | 1 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 108 | **ChatGPT** <small>outil</small> | 2 | 1 | « Hands-on experience using AI tools like ChatGPT, Copilot, or Claude in everyday work, projects, or learning » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)) |
| 109 | **cloud computing** <small>domaine</small> | 2 | 1 | « Familiarity with cloud computing platforms such as AWS, Azure, or Google Cloud. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 110 | **computer programming** <small>domaine</small> | 2 | 1 | « Applied experience with multiple computer programming languages. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 111 | **data pipelines** <small>domaine</small> | 2 | 1 | « Experience implementing data pipelines and dashboards » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 112 | **Experimental Design** <small>domaine</small> | 2 | 1 | « Knowledge of statistics and experimental design. » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 113 | **Figma** <small>outil</small> | 2 | 1 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 114 | **full stack development** <small>domaine</small> | 2 | 1 | « They may also work across the full stack, creating intuitive user experiences » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 115 | **incident response** <small>domaine</small> | 2 | 1 | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 116 | **Jenkins** <small>outil</small> | 2 | 1 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 117 | **Linux/Unix** <small>outil</small> | 2 | 1 | « Working knowledge of Linux/Unix operating systems » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 118 | **Microsoft PowerPoint** <small>outil</small> | 2 | 1 | « Proficiency with Microsoft Office applications, including Word, Excel, PowerPoint, and Outlook. » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 119 | **Microsoft Word** <small>outil</small> | 2 | 1 | « Proficiency with Microsoft Office applications, including Word, Excel, PowerPoint, and Outlook. » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 120 | **MS Excel** <small>outil</small> | 2 | 1 | « Additionally, you will be asked to complete a comprehensive Excel assessment. » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)) |
| 121 | **NoSQL** <small>outil</small> | 2 | 1 | « Database technologies (SQL, NoSQL, relational databases) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 122 | **operations management** <small>domaine</small> | 2 | 1 | « Enrolled in post-secondary program such as mechanical engineering, operations management, or other program re… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)) |
| 123 | **Polars** <small>outil</small> | 2 | 1 | « Exposure to Pandas, Polars, DuckDB, Spark, or similar data-processing frameworks. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 124 | **political science** <small>domaine</small> | 2 | 1 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 125 | **project management** <small>domaine</small> | 2 | 1 | « project coordination » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 126 | **PyTorch** <small>outil</small> | 2 | 1 | « some experience with machine learning frameworks such as PyTorch or TensorFlow, or the motivation to quickly … » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 127 | **Quantitative Trading** <small>domaine</small> | 2 | 1 | « You are a full-time undergraduate student graduating between fall 2028 and summer 2030 in a technical or quan… » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 128 | **Salesforce** <small>outil</small> | 2 | 1 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 129 | **SAP** <small>outil</small> | 2 | 1 | « SAP, Salesforce, Oracle (Financials, NetSuite, Fusion, JD Edwards, PeopleSoft, etc.), Workday, or similar sys… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 130 | **Solidworks** <small>outil</small> | 2 | 1 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 131 | **AutoCAD** <small>outil</small> | 2 | 0 | « Ervaring met AutoCAD is een pré » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 132 | **automation** <small>domaine</small> | 2 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 133 | **CAD** <small>outil</small> | 2 | 0 | « Produce precise surfaces in CAD » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 134 | **Chemical Engineering** <small>domaine</small> | 2 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 135 | **cloud** <small>domaine</small> | 2 | 0 | « You may work with technologies including Java, C++, C#, Python, SQL, JavaScript/TypeScript, containers, DevOp… » — Barclays ([annonce](https://uk.indeed.com/viewjob?jk=34b7d4b11eb78c62)) |
| 136 | **Cloud platforms** <small>domaine</small> | 2 | 0 | « Cloud platforms – GCP, Azure or AWS » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 137 | **COGNOS** <small>outil</small> | 2 | 0 | « Background experience in Tableau, Spotfire, COGNOS, Power BI or other data visualization software would be ad… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 138 | **Dart** <small>outil</small> | 2 | 0 | « Basic competency in one or more programming languages (Python, Java, SQL, Go, and/or Dart) » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 139 | **Databricks** <small>domaine</small> | 2 | 0 | « Familiarity with cloud platforms, distributed data processing, or modern data engineering technologies is a p… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 140 | **digital forensics** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 141 | **Digital Transformation** <small>domaine</small> | 2 | 0 | « Strong curiosity about how technology enables business strategy and how cybersecurity and digital risk affect… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 142 | **Enterprise Architecture** <small>domaine</small> | 2 | 0 | « Technical fluency across modern enterprise architecture » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 143 | **ERP systems** <small>outil</small> | 2 | 0 | « You will support the transition of historical surgery and booking data from legacy ERP environments into a mo… » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)) |
| 144 | **financial technology** <small>domaine</small> | 2 | 0 | « designed to provide you with experience in the Financial Technology (FinTech) sector » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 145 | **Google App Engine** <small>outil</small> | 2 | 0 | « Familiarity with Amazon Web Services (AWS) and/or Google App Engine (GAE) » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 146 | **Google Cloud Platform** <small>outil</small> | 2 | 0 | « Public cloud platforms (e.g. Google Cloud Platform) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 147 | **HTML/CSS** <small>outil</small> | 2 | 0 | « It would be helpful (though not required) if you have some of the following experience: + Front End: HTML/CSS… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)) |
| 148 | **Human Computer Interactions** <small>domaine</small> | 2 | 0 | « Experience in one area of computer science (e.g., Natural Language Understanding, Human Computer Interactions… » — Google ([annonce](https://www.indeed.com/viewjob?jk=54fbbeebfc50bd82)) |
| 149 | **international relations** <small>domaine</small> | 2 | 0 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 150 | **IT** <small>domaine</small> | 2 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 151 | **JavaScript/TypeScript** <small>langage</small> | 2 | 0 | « It would be helpful (though not required) if you have some of the following experience: + Front End: HTML/CSS… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)) |
| 152 | **macOS** <small>outil</small> | 2 | 0 | « Familiarity with fundamentals of operating systems, including Linux, macOS, or Windows. » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 153 | **malware analysis** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 154 | **Microsoft 365** <small>outil</small> | 2 | 0 | « Experience with SharePoint, Microsoft 365 applications, Microsoft Copilot, Power Automate, Power BI, SQL, scr… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 155 | **Natural Language Understanding** <small>domaine</small> | 2 | 0 | « Experience in one area of computer science (e.g., Natural Language Understanding, Human Computer Interactions… » — Google ([annonce](https://www.indeed.com/viewjob?jk=54fbbeebfc50bd82)) |
| 156 | **red teaming** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 157 | **scripting** <small>outil</small> | 2 | 0 | « experience with scripting, automation, or data visualization is preferred » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 158 | **Security Incident Response** <small>domaine</small> | 2 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 159 | **SOC analysis** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 160 | **Spotfire** <small>outil</small> | 2 | 0 | « Background experience in Tableau, Spotfire, COGNOS, Power BI or other data visualization software would be ad… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 161 | **Spring Boot** <small>outil</small> | 2 | 0 | « Nice to have: Spring Boot » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=8ad2441b69b67be6)) |
| 162 | **threat hunting** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 163 | **vulnerability research** <small>domaine</small> | 2 | 0 | « Experience in one or more security disciplines: SOC analysis, threat hunting, malware analysis, digital foren… » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
| 164 | **Actuarial Science** <small>domaine</small> | 1 | 1 | « studying Mathematics, Data Science, Statistics, Economics, Risk Management, Operational Research or related d… » — Verisk ([annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)) |
| 165 | **Aerospace** <small>domaine</small> | 1 | 1 | « Working towards a relevant technical degree, such as AeroSpace, MechEng, CompSci etc. » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 166 | **AI coding assistants (GitHub Copilot, Claude Code)** <small>outil</small> | 1 | 1 | « Familiarity with AI coding assistants (e.g., GitHub Copilot, Claude Code) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 167 | **AI for Chemistry** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 168 | **AI Integration** <small>domaine</small> | 1 | 1 | « develops AI-driven systems that generate and feed structured data into it » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 169 | **AI-assisted development** <small>domaine</small> | 1 | 1 | « AI-assisted development: has built full-stack software using AI coding tools such as Cursor, GitHub Copilot, … » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 170 | **Algorithmic Skills** <small>outil</small> | 1 | 1 | « has strong programming and algorithmic skills » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 171 | **Analytical Platforms** <small>outil</small> | 1 | 1 | « Analytical Platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 172 | **Analytics** <small>domaine</small> | 1 | 1 | « Analytical Platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 173 | **API management** <small>domaine</small> | 1 | 1 | « API-management capabilities » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 174 | **applied AI** <small>domaine</small> | 1 | 1 | « Strong interest in applied AI and how organizations, not just individuals, adopt it » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 175 | **applied cryptography/security protocols** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 176 | **ARM microcontroller** <small>outil</small> | 1 | 1 | « Design and implement features in modern C++ on an ARM microcontroller » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 177 | **authentication control** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 178 | **autonomous systems** <small>domaine</small> | 1 | 1 | « genuine interest in computer vision and autonomous systems » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 179 | **Backend Data Processing** <small>domaine</small> | 1 | 1 | « Backend Data Processing: Develop robust Python backend services using Pandas and other libraries to handle co… » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 180 | **BI development** <small>domaine</small> | 1 | 1 | « flerårig aktuell och relevant arbetslivserfarenhet som data engineer/BI-utvecklare » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 181 | **Bioinformatics** <small>outil</small> | 1 | 1 | « Apply coding, bioinformatics, and data science approaches to analyse complex biological datasets, supporting … » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 182 | **Biomedical Sciences** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 183 | **Biotechnology** <small>domaine</small> | 1 | 1 | « Bachelor or Master in Biology, Biotechnology, Biochemistry or comparable field » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 184 | **brand design** <small>domaine</small> | 1 | 1 | « As a Brand Design Intern, you'll get hands-on experience inside that team, contributing real work to real bra… » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 185 | **Business Technology Management** <small>domaine</small> | 1 | 1 | « Currently enrolled in a degree or diploma program in Computer Science, Software Engineering, Data Science, In… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 186 | **Cognitive Science** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 187 | **Collaboration tools** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 188 | **Complex application landscape** <small>domaine</small> | 1 | 1 | « Kennis en ervaring met het werken in een complex (keten)applicatielandschap » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 189 | **Compliance/Governance** <small>domaine</small> | 1 | 1 | « Toezicht houden op aanvragen en actualiteit van Verklaringen van Geen Bezwaar » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ce197082ff4b79f6)) |
| 190 | **computational chemistry** <small>domaine</small> | 1 | 1 | « We are looking to recruit for a 12-Month Industrial Placement in Computational Chemistry » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 191 | **CRM platform customization** <small>outil</small> | 1 | 1 | « Build custom workflows, triggers, and objects inside the CRM » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 192 | **CRM Systems** <small>domaine</small> | 1 | 1 | « programs and customizes the firm's customer relationship management platform » — (inconnu) ([annonce](https://www.indeed.com/viewjob?jk=18e414e298fe1cf7)) |
| 193 | **Cursor** <small>outil</small> | 1 | 1 | « has built full-stack software using AI coding tools such as Cursor, GitHub Copilot, Antigravity, or Claude Co… » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 194 | **Customer Experience (CX)** <small>domaine</small> | 1 | 1 | « Ervaring met het verbeteren van dienstverlening via service design en design thinking methodes (o.a. opstelle… » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 195 | **cybersecurity fundamentals** <small>domaine</small> | 1 | 1 | « Project, lab, or coursework experience in cybersecurity fundamentals, network protocols, or investigative/inc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3f4722d7d0018d15)) |
| 196 | **dashboard tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 197 | **Data and Financial Markets** <small>domaine</small> | 1 | 1 | « Interest in Data and Financial Markets (or demonstrated willingness to develop this knowledge) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 198 | **data centers** <small>domaine</small> | 1 | 1 | « Als expert volg je de ontwikkelingen op het gebied van cybersecurity, in het bijzonder op het gebied van topl… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=2c029d451dab1f3a)) |
| 199 | **Data databases** <small>outil</small> | 1 | 1 | « Understanding of data, databases, and software development concepts » — Zimmer Biomet ([annonce](https://au.indeed.com/viewjob?jk=f35db66a4888add6)) |
| 200 | **Data integration** <small>domaine</small> | 1 | 1 | « Data integration. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 201 | **Data Manipulation** <small>domaine</small> | 1 | 1 | « Advanced experience with Pandas for data manipulation and transformation » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 202 | **Data Mining** <small>outil</small> | 1 | 1 | « Uses data mining and extracting usable data from valuable data sources » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=46b66b60bb5ef7d9)) |
| 203 | **Data Quality** <small>domaine</small> | 1 | 1 | « automating data quality checks » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 204 | **Data Sciences** <small>domaine</small> | 1 | 1 | « Currently pursuing a Master's degree in a quantitative field (e.g., Statistics, Computer Science, Engineering… » — Google ([annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)) |
| 205 | **Data warehousing** <small>domaine</small> | 1 | 1 | « je hebt kennis van datawarehouse-omgevingen, datamodellering, relationele databases en data-architectuurprinc… » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 206 | **Database** <small>domaine</small> | 1 | 1 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 207 | **Database management** <small>domaine</small> | 1 | 1 | « Database management. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 208 | **Database systems** <small>outil</small> | 1 | 1 | « Database / repository design. Database management. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 209 | **Database technology** <small>outil</small> | 1 | 1 | « Experience of working with database technology (non-relational preferred e.g. MongoDB) » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 210 | **Datacenter infrastructure** <small>outil</small> | 1 | 1 | « aanbieders van datacenters » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 211 | **derivatives modeling** <small>domaine</small> | 1 | 1 | « You should expect a challenging derivatives modeling project that includes numerical implementation and analy… » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 212 | **Derivatives Modelling** <small>domaine</small> | 1 | 1 | « has academic familiarity with quantitative finance, derivatives modelling, pricing or Machine Learning techni… » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 213 | **Derivatives pricing** <small>domaine</small> | 1 | 1 | « edge of derivatives pricing and option theory » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 214 | **Design Thinking** <small>domaine</small> | 1 | 1 | « Ervaring met het verbeteren van dienstverlening via service design en design thinking methodes » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 215 | **development tools** <small>outil</small> | 1 | 1 | « passion for programming languages, development tools, and systems architecture » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)) |
| 216 | **Digital Technologies** <small>domaine</small> | 1 | 1 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 217 | **Displays or IT industry** <small>domaine</small> | 1 | 1 | « Prior work experience in Displays or IT industry, or equivalent related experience » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 218 | **DNS systems** <small>outil</small> | 1 | 1 | « topleveldomeinnamen, DNS-dienstverleners » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 219 | **Docker/Kubernetes** <small>outil</small> | 1 | 1 | « containerisatie (Docker/Kubernetes) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 220 | **drug discovery** <small>domaine</small> | 1 | 1 | « will be involved in a range of computational chemistry research activities relevant to drug discovery » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 221 | **Dynatrace** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 222 | **ELK Stack** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 223 | **endpoint technology** <small>domaine</small> | 1 | 1 | « Foundational knowledge of endpoint technology, information security, compliance, or infrastructure concepts » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 224 | **EPLAN** <small>outil</small> | 1 | 1 | « Ervaring met EPLAN, bij voorkeur EPLAN P8 » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 225 | **ERP** <small>domaine</small> | 1 | 1 | « 3-4 years of practical experience in technology or ERP/CRM/HCM/Enterprise Technology consulting with a focus … » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 226 | **ETL** <small>domaine</small> | 1 | 1 | « Ervaring met datapipelines, integraties, ETL-processen en datamodellering » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 227 | **ETL/ELT** <small>domaine</small> | 1 | 1 | « Exposure to ETL/ELT concepts and data transformation logic » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 228 | **financial analysis** <small>outil</small> | 1 | 1 | « You will research and analyse financial statements » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 229 | **Financial Crime Technology** <small>domaine</small> | 1 | 1 | « Our Financial Crime Technology practice, operating under Forensic Services, focuses on enabling businesses wi… » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 230 | **financial services** <small>domaine</small> | 1 | 1 | « Clear motivation for exploring a quantitative, data or analytical career within risk management and financial… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=7fcbf42d451f683c)) |
| 231 | **Firebase** <small>outil</small> | 1 | 1 | « Demonstrated experience developing production-ready applications using JavaScript/TypeScript, React and Node.… » — Monash University ([annonce](https://au.indeed.com/viewjob?jk=d5f7bea8d8cf69ce)) |
| 232 | **firmware** <small>domaine</small> | 1 | 1 | « You are enthusiastic about working on a Firmware team. » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 233 | **Food Science** <small>domaine</small> | 1 | 1 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 234 | **frontend development** <small>domaine</small> | 1 | 1 | « Work across the full stack including backend, frontend, APIs, and data » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 235 | **Full-stack development** <small>domaine</small> | 1 | 1 | « Full-stack development: hands-on experience with Java and Node.js » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 236 | **Gen AI** <small>domaine</small> | 1 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 237 | **Genetics** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 238 | **Genomics** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 239 | **Governance, Risk, Compliance & Awareness** <small>domaine</small> | 1 | 1 | « The Governance, Risk, Compliance & Awareness (GRC&A) Intern » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=adc28dcba4883292)) |
| 240 | **Grafana** <small>outil</small> | 1 | 1 | « tools zoals Grafana, ELK Stack en Dynatrace » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 241 | **GraphQL APIs** <small>outil</small> | 1 | 1 | « Solid understanding of system design and application architecture, including RESTful/GraphQL APIs, data flows… » — Monash University ([annonce](https://au.indeed.com/viewjob?jk=d5f7bea8d8cf69ce)) |
| 242 | **Haskell** <small>langage</small> | 1 | 1 | « Backend Engineering Interns should have experience using the Haskell programming language, or a strong desire… » — Mercury ([annonce](https://www.indeed.com/viewjob?jk=7f19a7a04edcfb02)) |
| 243 | **HTTPS** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 244 | **Human Computer Interaction** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 245 | **Human Factors** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 246 | **Information Science** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 247 | **Information Systems** <small>domaine</small> | 1 | 1 | « Computer Science, Software Engineering, Information Systems, or a related technical field » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 248 | **Infrastructure management** <small>domaine</small> | 1 | 1 | « Ervaring met monitoring, observability en beheer van productieomgevingen » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 249 | **Insider Threat** <small>domaine</small> | 1 | 1 | « Je werkt in het insider threat intelligence team waar hoogwaardige detectie en analyse technieken ingezet wor… » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 250 | **Integrale Beveiliging / Security** <small>domaine</small> | 1 | 1 | « bij voorkeur een opleiding op het gebied van integrale veiligheidskunde of security management » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=96b9d1187df3c31d)) |
| 251 | **Integration architecture** <small>domaine</small> | 1 | 1 | « Ervaring met integratie en integratiearchitectuur » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 252 | **Integriteit** <small>domaine</small> | 1 | 1 | « affiniteit met integriteitsvraagstukken en integrale beveiliging » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=96b9d1187df3c31d)) |
| 253 | **international affairs** <small>domaine</small> | 1 | 1 | « A demonstrated interest in communications, international affairs, or political science » — APCO Worldwide ([annonce](https://www.indeed.com/viewjob?jk=66926b1999fe4b9f)) |
| 254 | **intrusion detection** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 255 | **IoT** <small>domaine</small> | 1 | 1 | « Basic knowledge of digital technologies, IoT, and data analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)) |
| 256 | **Lab equipment / sterile conditions** <small>outil</small> | 1 | 1 | « Experience working with cells under sterile conditions is required » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 257 | **Laboratory automation systems** <small>domaine</small> | 1 | 1 | « 3 or more years of field service experience supporting complex automation systems » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 258 | **Life Sciences** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 259 | **Linux / MacOS / Unix-like environments** <small>outil</small> | 1 | 1 | « Knowledge of Linux / MacOS / Unix-like environments » — INSTITUT TEKNOLOGI BANDUNG ([annonce](https://jp.indeed.com/viewjob?jk=1b5397cb26dab586)) |
| 260 | **Linux/Windows Server** <small>outil</small> | 1 | 1 | « Linux/Windows Server » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 261 | **LLMs** <small>domaine</small> | 1 | 1 | « Hands-on experience building with LLMs beyond casual chatting: class projects, hackathons, or personal projec… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 262 | **Machine Learning methodologies** <small>outil</small> | 1 | 1 | « Toepassen van verschillende machine learning methodieken » — Nederlandse Voedsel- en Warenautoriteit (NVWA) ([annonce](https://nl.indeed.com/viewjob?jk=56d45cc7400a54c3)) |
| 263 | **Manufacturing Engineering** <small>domaine</small> | 1 | 1 | « Enrolled in post-secondary program such as Manufacturing Engineering, Mechanical Engineering, Operations Mana… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)) |
| 264 | **Maven** <small>outil</small> | 1 | 1 | « Development tools (Jenkins, Maven, Artifactory, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 265 | **Mechanical Simulation** <small>domaine</small> | 1 | 1 | « Appreciation of mechanical simulation software » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=60c161b96dd09ee6)) |
| 266 | **Mendix** <small>outil</small> | 1 | 1 | « Minimaal 1 jaar ervaring hebt met Mendix, Intermediate Developer certificaat in bezit of bezig deze te behalen » — Hogeschool Utrecht ([annonce](https://nl.indeed.com/viewjob?jk=adc6cce94cab9be3)) |
| 267 | **Microsoft Outlook** <small>outil</small> | 1 | 1 | « Proficiency with Microsoft Office applications, including Word, Excel, PowerPoint, and Outlook. » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 268 | **MLOps** <small>langage</small> | 1 | 1 | « Solides connaissances en Docker, Kubernetes, Ansible, réseaux, DevOps, MLOps » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 269 | **Molecular Biology** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 270 | **Monte Carlo simulations** <small>outil</small> | 1 | 1 | « Perform Monte Carlo simulations for structured notes, options, and path-dependent investment strategies. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 271 | **multilingual context (basic)** <small>langue parlée</small> | 1 | 1 | « Comfortable working in a multilingual, global, cross-cultural environment and incorporating feedback from mul… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 272 | **Natural Language Understanding/Processing** <small>domaine</small> | 1 | 1 | « Experience in one or more Research areas: Natural Language Understanding/Processing » — Google ([annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)) |
| 273 | **network engineering** <small>domaine</small> | 1 | 1 | « Pursuing a bachelor's degree in network engineering » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=375d4b256893608f)) |
| 274 | **NGS library preparation** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 275 | **NLP/LLM** <small>langage</small> | 1 | 1 | « Technical skills: Python, NLP/LLM. » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 276 | **Object Oriented Programming (OOP)** <small>langage</small> | 1 | 1 | « Required technical skills: Object Oriented Programming (OOP), Python, CI/CD, knowledge of development design … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=5809df9e5ee51797)) |
| 277 | **Operational Research** <small>domaine</small> | 1 | 1 | « Currently enrolled in a college or university, studying Mathematics, Data Science, Statistics, Economics, Ris… » — Ignite Insurance Systems ([annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)) |
| 278 | **operations research** <small>domaine</small> | 1 | 1 | « Currently enrolled in a PhD program in statistics, biostatistics, computer science, mathematics, operations r… » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 279 | **Oracle eBS** <small>domaine</small> | 1 | 1 | « Minimaal 3 jaar aantoonbare ervaring als Oracle eBS Applicatiebeheerder » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 280 | **Outlook** <small>outil</small> | 1 | 1 | « Ability to use Excel, PowerPoint, Word, and Outlook » — British Columbia Investment Management Corporation (BCI) ([annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)) |
| 281 | **OWASP** <small>outil</small> | 1 | 1 | « kennis van OWASP, secure coding principles en Secure Software Development Lifecycle (SSDLC) » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 282 | **Perl** <small>outil</small> | 1 | 1 | « Experience with scripting languages such as Bash, Python, or Perl. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 283 | **platform engineering** <small>domaine</small> | 1 | 1 | « Je hebt een stevige technische basis in data- en platformontwikkeling » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 284 | **Postgres** <small>outil</small> | 1 | 1 | « Database knowledge (Postgres, Oracle, SQL Server, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=6bb7b58d61ab76ad)) |
| 285 | **PowerShell** <small>outil</small> | 1 | 1 | « Experience with scripting languages such as Python or PowerShell » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 286 | **Presentations** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 287 | **Pricing** <small>domaine</small> | 1 | 1 | « has academic familiarity with quantitative finance, derivatives modelling, pricing or Machine Learning techni… » — UBS ([annonce](https://uk.indeed.com/viewjob?jk=5a81c2835c764373)) |
| 288 | **Procurement modules** <small>domaine</small> | 1 | 1 | « Kennis en ervaring met de inkoopmodules van Oracle eBS » — Rijksvastgoedbedrijf (RVB) ([annonce](https://nl.indeed.com/viewjob?jk=904c40e36a4363b9)) |
| 289 | **Product Planning** <small>domaine</small> | 1 | 1 | « Product Planning - Graduate Intern » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 290 | **Prompt engineering** <small>outil</small> | 1 | 1 | « Good knowledge of prompt engineering, context engineering, harness engineering, and loop engineering » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 291 | **Psychology** <small>domaine</small> | 1 | 1 | « pursuing a Master's degree program in Human Factors, Psychology, Human Computer Interaction, Cognitive Scienc… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 292 | **qPCR** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 293 | **Quantum Chemistry** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 294 | **Regulatory oversight** <small>domaine</small> | 1 | 1 | « ben je gemotiveerd om toezicht uit te voeren en te verbeteren » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=e7340edd541a6300)) |
| 295 | **reporting tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 296 | **RESTful APIs** <small>outil</small> | 1 | 1 | « Solid understanding of system design and application architecture, including RESTful/GraphQL APIs, data flows… » — Monash University ([annonce](https://au.indeed.com/viewjob?jk=d5f7bea8d8cf69ce)) |
| 297 | **réseaux** <small>langage</small> | 1 | 1 | « Solides connaissances en Docker, Kubernetes, Ansible, réseaux, DevOps, MLOps » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 298 | **SciPy** <small>outil</small> | 1 | 1 | « Hands-on experience working with large datasets, particularly within the Python ecosystem (e.g., NumPy, SciPy… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 299 | **scRNA-seq** <small>outil</small> | 1 | 1 | « Perform laboratory-based experiments including cell culture, NGS library preparation, single-cell RNA sequenc… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 300 | **secure network design** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 301 | **Security/Cybersecurity** <small>domaine</small> | 1 | 1 | « Beveiligingscoördinator die zich integraal bezig gaat houden met de beveiliging binnen het NCSC » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ce197082ff4b79f6)) |
| 302 | **Service Design** <small>domaine</small> | 1 | 1 | « Je bent een ervaren service designer » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 303 | **Solidity** <small>langage</small> | 1 | 1 | « Foundational programming experience in one or more languages such as Java, JavaScript, TypeScript, Python, Go… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 304 | **spreadsheet tools** <small>outil</small> | 1 | 1 | « Working knowledge of spreadsheet, reporting, or dashboard tools » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 305 | **Spreadsheets** <small>outil</small> | 1 | 1 | « Comfortable working with spreadsheets, presentations, and collaboration tools. » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 306 | **Stata** <small>outil</small> | 1 | 1 | « Experience working with statistical packages (e.g., R, SAS, Stata, MATLAB, etc.) » — Google ([annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)) |
| 307 | **statistical data analysis** <small>domaine</small> | 1 | 1 | « Experience with methods of statistical data analysis (e.g., linear models, hypothesis testing, multi-level mo… » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 308 | **stochastic calculus** <small>domaine</small> | 1 | 1 | « The team puts the heaviest emphasis on stochastic calculus. » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 309 | **Streaming & messaging** <small>domaine</small> | 1 | 1 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 310 | **Structural Analysis** <small>domaine</small> | 1 | 1 | « Understanding of the fundamental principles of structural analysis » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=60c161b96dd09ee6)) |
| 311 | **Swedish** <small>langage</small> | 1 | 1 | « uttrycka dig väl i tal och skrift på svenska » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 312 | **Swift** <small>langage</small> | 1 | 1 | « Programming experience in one or more of the following languages: Java, Python, Kotlin, or Swift » — Duolingo ([annonce](https://www.indeed.com/viewjob?jk=d9a80fa35cbdda50)) |
| 313 | **system design and application architecture** <small>domaine</small> | 1 | 1 | « Solid understanding of system design and application architecture, including RESTful/GraphQL APIs, data flows… » — Monash University ([annonce](https://au.indeed.com/viewjob?jk=d5f7bea8d8cf69ce)) |
| 314 | **System integration** <small>domaine</small> | 1 | 1 | « System and technology integration. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=a250a2e65802befd)) |
| 315 | **systems architecture** <small>outil</small> | 1 | 1 | « passion for programming languages, development tools, and systems architecture » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)) |
| 316 | **Technical documentation** <small>domaine</small> | 1 | 1 | « Affiniteit met standaardisatie en technische documentatie » — Hoogheemraadschap van Rijnland ([annonce](https://nl.indeed.com/viewjob?jk=250afaea6061cb13)) |
| 317 | **Technology Project Management** <small>domaine</small> | 1 | 1 | « Experience in Technology project management or coordination through internships, student organizations, or pr… » — Kinaxis ([annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)) |
| 318 | **TensorFlow** <small>outil</small> | 1 | 1 | « some experience with machine learning frameworks such as PyTorch or TensorFlow, or the motivation to quickly … » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=8e38c76ca0fb87ca)) |
| 319 | **testing** <small>outil</small> | 1 | 1 | « Build production-quality analytical and ML code (Python), using modern libraries and best practices (testing,… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 320 | **Thermal Engineering** <small>domaine</small> | 1 | 1 | « An interest in space is essential » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 321 | **TLD management** <small>domaine</small> | 1 | 1 | « Met anderen ga jij inspecties verrichten naar de (cyberweerbaarheid van) NIS-systemen van beheerders van regi… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=2c029d451dab1f3a)) |
| 322 | **TLS** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 323 | **Toxicology** <small>domaine</small> | 1 | 1 | « Biomedical/Life Sciences/Genetics/Genomics/Molecular Biology/Toxicology » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 324 | **TypeScript/JavaScript** <small>outil</small> | 1 | 1 | « Working knowledge of Python or TypeScript/JavaScript and basic SQL, enough to build a prototype and query dat… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 325 | **user experience** <small>domaine</small> | 1 | 1 | « Demonstrated ability to translate complex concepts, research prototypes or emerging technologies into practic… » — Monash University ([annonce](https://au.indeed.com/viewjob?jk=d5f7bea8d8cf69ce)) |
| 326 | **User Research** <small>domaine</small> | 1 | 1 | « Internship, work, or project experience with research design utilizing various methods (e.g., usability studi… » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 327 | **VBA** <small>outil</small> | 1 | 1 | « VBA programming experience. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 328 | **visual design** <small>domaine</small> | 1 | 1 | « Support the creation of visually engaging brand work across campaigns, launches, and storytelling moments » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 329 | **web application/browser security** <small>domaine</small> | 1 | 1 | « Experience in one or more of the following: network protocols, secure network design, web application/browser… » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 330 | **Workday** <small>outil</small> | 1 | 1 | « SAP, Salesforce, Oracle (Financials, NetSuite, Fusion, JD Edwards, PeopleSoft, etc.), Workday, or similar sys… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 331 | **3D Vision** <small>domaine</small> | 1 | 0 | « experience with 3D vision (point clouds, depth, camera geometry), vision-language models, or robotics/simulat… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)) |
| 332 | **accounting** <small>domaine</small> | 1 | 0 | « Strong coursework and/or experience in finance, economics, accounting, statistical analysis/econometrics, and… » — Marsh ([annonce](https://www.indeed.com/viewjob?jk=7d30237bb518c750)) |
| 333 | **Advanced design tools and techniques** <small>outil</small> | 1 | 0 | « Using the most advanced design tools and techniques, you will be able to apply and expand your knowledge » — Arcadis ([annonce](https://uk.indeed.com/viewjob?jk=da998bd87556ce43)) |
| 334 | **Agile** <small>outil</small> | 1 | 0 | « Knowledge or experience working in an Agile environment is a plus » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 335 | **Agile methodology** <small>outil</small> | 1 | 0 | « Awareness of Software Development Lifecycle and Agile methodology concepts. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 336 | **AI governance** <small>domaine</small> | 1 | 0 | « Strong interest in applied AI and how organizations, not just individuals, adopt it: workflows, governance, c… » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 337 | **AI/GenAI** <small>domaine</small> | 1 | 0 | « AI-native and agentic architectures - GenAI application patterns, RAG, agent orchestration, model selection, … » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 338 | **AI/ML Integration** <small>domaine</small> | 1 | 0 | « Familiarity with AI/ML concepts and libraries (scikit-learn, TensorFlow, etc.) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 339 | **Aircraft maintenance and repair** <small>domaine</small> | 1 | 0 | « Knowledge and experience of aircraft maintenance and repair » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=045fbe4ce8ee9764)) |
| 340 | **AirSim** <small>outil</small> | 1 | 0 | « you'll set up a simulated environment (e.g., Isaac Sim or AirSim) » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 341 | **Amazon EC2** <small>outil</small> | 1 | 0 | « Additional exposure to client frameworks like React or Angular, Google App Engine, Amazon EC2 » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=920389fc8c4a9231)) |
| 342 | **AML/Sanctions screening** <small>domaine</small> | 1 | 0 | « Familiarity with AML/Sanctions screening applications or financial crime concepts » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 343 | **analytics engineering** <small>domaine</small> | 1 | 0 | « Interest in data engineering, analytics engineering, AI/ML, or large-scale data platforms » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)) |
| 344 | **AngularJS** <small>outil</small> | 1 | 0 | « Frontend: AngularJS, JavaScript, HTML and CSS » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 345 | **APIs** <small>outil</small> | 1 | 0 | « Proven ability to learn and use third party APIs and libraries » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 346 | **application development** <small>domaine</small> | 1 | 0 | « You will work in application development, data, security, business analyst or other areas. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 347 | **Applied Statistics** <small>domaine</small> | 1 | 0 | « Skills Applied Statistics, Data Analysis, Data Engineering, Data Science » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=3e823e042753a050)) |
| 348 | **authoring systems** <small>outil</small> | 1 | 0 | « research and integrate engineering inputs to create airplane maintenance, modification and repair information… » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 349 | **automated research tools** <small>outil</small> | 1 | 0 | « research and integrate engineering inputs to create airplane maintenance, modification and repair information… » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=77368a03e5293771)) |
| 350 | **Automation and control systems** <small>outil</small> | 1 | 0 | « Work with automation, control systems and digital technologies to support manufacturing improvements. » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 351 | **Automotive Ethernet** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 352 | **Azure Data Factory** <small>domaine</small> | 1 | 0 | « Affiniteit met Azure Data Factory, Databricks of vergelijkbare tooling » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 353 | **Backend** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 354 | **Banking, Insurance, or Wealth Management** <small>domaine</small> | 1 | 0 | « Interest in Banking, Insurance, or Wealth Management » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 355 | **Big Data Technologies** <small>domaine</small> | 1 | 0 | « You have knowledge/experience in: Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 356 | **Biochemistry** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 357 | **Biology** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 358 | **BitBucket** <small>outil</small> | 1 | 0 | « CI/CD tech stack (BitBucket, Jenkins, Artifactory) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 359 | **Bloomberg** <small>outil</small> | 1 | 0 | « Experience with Bloomberg, FactSet, or other financial data platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 360 | **Business Analysis** <small>domaine</small> | 1 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 361 | **Business Continuity** <small>domaine</small> | 1 | 0 | « Supporting business continuity planning and operational resilience activities » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=adc28dcba4883292)) |
| 362 | **Cable locates** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 363 | **CAD tools** <small>outil</small> | 1 | 0 | « Experience in one or more of the following areas: board layout (e.g., working with CAD/PCB design), CAD tools… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 364 | **Cadmatic** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 365 | **CAN** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 366 | **carpentry** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 367 | **causal inference** <small>domaine</small> | 1 | 0 | « Experience with causal inference methods. » — Google ([annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)) |
| 368 | **CFD** <small>domaine</small> | 1 | 0 | « Analysis of Computational Fluid Dynamic and Wind Tunnel simulations » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 369 | **cheminformatics** <small>domaine</small> | 1 | 0 | « Develop a knowledge of programming and cheminformatics workflows » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 370 | **Cloud Architecture** <small>domaine</small> | 1 | 0 | « Modern cloud & platform engineering - Cloud-native architecture across AWS, Azure or GCP: containers, Kuberne… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 371 | **Cloud Data Warehousing** <small>domaine</small> | 1 | 0 | « Cloud data warehouse experience (e.g., Snowflake) for querying and transforming large datasets » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 372 | **cloud technologies** <small>domaine</small> | 1 | 0 | « Cloud Managed Services teams » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 373 | **Commercial insurance** <small>domaine</small> | 1 | 0 | « Demonstrated interest in the energy industry, commercial insurance, or risk management » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 374 | **Computational Agentic Frameworks** <small>domaine</small> | 1 | 0 | « or computational agentic frameworks » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 375 | **Computer Forensic Software** <small>outil</small> | 1 | 0 | « Computer Forensic Software » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 376 | **consumer electronics** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 377 | **Control Theory** <small>domaine</small> | 1 | 0 | « Coursework or project experience with embedded systems, control theory, or real time operating systems » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 378 | **corporate finance** <small>domaine</small> | 1 | 0 | « An understanding of valuation theory, methodologies and applications » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 379 | **Creo** <small>outil</small> | 1 | 0 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 380 | **Cucumber** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 381 | **Cybersecurity risk management tools** <small>outil</small> | 1 | 0 | « Oversee documentation, implementation and testing for the organization's cybersecurity risk management tools » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 382 | **cybersécurité** <small>langage</small> | 1 | 0 | « Une certaine exposition au domaine de la blockchain et de la cybersécurité (facultatif) » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 383 | **Dash** <small>outil</small> | 1 | 0 | « Hands-on experience building web applications with Dash or similar frameworks (Flask, Django) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)) |
| 384 | **Dashboard and visualization tools** <small>outil</small> | 1 | 0 | « interest and/or experience in building dashboards and visualizations a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 385 | **data** <small>domaine</small> | 1 | 0 | « You will work in application development, data, security, business analyst or other areas. » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 386 | **Data analysis and visualization tools** <small>outil</small> | 1 | 0 | « Use data analysis and visualisation tools to identify » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 387 | **data and AI** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 388 | **Data Architecture** <small>domaine</small> | 1 | 0 | « Data architecture for AI and analytics - Modern data platforms, lakehouse/data mesh/data products patterns » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)) |
| 389 | **data center systems** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 390 | **Data governance** <small>domaine</small> | 1 | 0 | « Ervaring met data governance, de AVG of coördinerende werkzaamheden binnen datastromen is een pré » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 391 | **Data Storage** <small>domaine</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 392 | **Data tools** <small>outil</small> | 1 | 0 | « Some exposure to coding, AI platforms, or data tools - willingness to learn counts » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=f18aaf53d9380a5c)) |
| 393 | **data visualization** <small>outil</small> | 1 | 0 | « experience with scripting, automation, or data visualization is preferred » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 394 | **Data/AI Architecture** <small>domaine</small> | 1 | 0 | « experience in aspects of digital transformation such as enterprise or data/AI architecture » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)) |
| 395 | **Database Architecture** <small>domaine</small> | 1 | 0 | « Experience of working with database technology (non-relational preferred e.g. MongoDB) » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 396 | **DB2** <small>outil</small> | 1 | 0 | « DB2, SQL Server » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 397 | **Design** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 398 | **Design/CAD** <small>domaine</small> | 1 | 0 | « Ideally candidates would be undertaking a degree in one of the following areas (or similar): Physics, Enginee… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 399 | **Development Studies** <small>domaine</small> | 1 | 0 | « Currently enrolled in, or recently graduated from, a bachelor's or Master's degree in a relevant field such a… » — International Telecommunication Union (ITU) ([annonce](https://ch.indeed.com/viewjob?jk=add42f0399708709)) |
| 400 | **device manufacturing** <small>domaine</small> | 1 | 0 | « Experience with data center systems, consumer electronics or device manufacturing. » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 401 | **digital assets** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 402 | **digital products** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 403 | **Digital voltmeters (DVMs)** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 404 | **Django** <small>outil</small> | 1 | 0 | « Coursework or experience with Python (bonus if you have touched Django) » — Remarcable, Inc. ([annonce](https://ca.indeed.com/viewjob?jk=95111b6a51c6d882)) |
| 405 | **Django Web Framework** <small>outil</small> | 1 | 0 | « Experience with Python, JavaScript, Django Web Framework, Angular » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=16dbc8f8a8aea19d)) |
| 406 | **DLP** <small>outil</small> | 1 | 0 | « DLP and Secure Data Transmission, Storage, and Access » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 407 | **DuckDB** <small>outil</small> | 1 | 0 | « Exposure to Pandas, Polars, DuckDB, Spark, or similar data-processing frameworks. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 408 | **ECAD** <small>outil</small> | 1 | 0 | « CAD and/or ECAD design experience desirable » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 409 | **econometrics** <small>domaine</small> | 1 | 0 | « Strong coursework and/or experience in finance, economics, accounting, statistical analysis/econometrics, and… » — Marsh ([annonce](https://www.indeed.com/viewjob?jk=7d30237bb518c750)) |
| 410 | **electrical** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 411 | **EnCase** <small>outil</small> | 1 | 0 | « EnCase (Investigation Software) » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 412 | **endpoint management** <small>domaine</small> | 1 | 0 | « Relevant coursework or project experience in systems administration, endpoint management, automation, data an… » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 413 | **Energy industry** <small>domaine</small> | 1 | 0 | « Demonstrated interest in the energy industry, commercial insurance, or risk management » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 414 | **energy systems** <small>domaine</small> | 1 | 0 | « Interest in energy systems and advanced optimization methods » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 415 | **Enterprise Systems Management** <small>domaine</small> | 1 | 0 | « Potential Internship Areas: Software Engineering Infrastructure Engineering DevOps Enterprise Systems Managem… » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 416 | **enterprise technology** <small>domaine</small> | 1 | 0 | « Familiarity with modern technology environments such as cloud, software development, data and AI, digital pro… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=7c8bc5218a4b09b4)) |
| 417 | **Ethereum** <small>outil</small> | 1 | 0 | « Exposure to Ethereum, EVM-compatible or permissioned blockchain platforms, token standards, wallets or digita… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 418 | **Fact-based analysis** <small>outil</small> | 1 | 0 | « Demonstrated skills in fact-based analysis, presentation, and interpersonal interaction » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 419 | **FactSet** <small>outil</small> | 1 | 0 | « Experience with Bloomberg, FactSet, or other financial data platforms. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 420 | **FastAPI** <small>outil</small> | 1 | 0 | « Building APIs or backend services using frameworks such as FastAPI or Flask. » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=267f49d7ec171f7e)) |
| 421 | **FEA** <small>outil</small> | 1 | 0 | « Complete FEA simulations on components to be tested in the Wind Tunnel » — Red Bull ([annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)) |
| 422 | **finance and capital markets** <small>domaine</small> | 1 | 0 | « Knowledge of finance and capital markets is desirable » — British Columbia Investment Management Corporation (BCI) ([annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)) |
| 423 | **Finance/Risk Management** <small>domaine</small> | 1 | 0 | « Knowledge of the financial and/or risk management domain » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 424 | **Financial crime prevention** <small>domaine</small> | 1 | 0 | « Knowledge of financial services, compliance, or risk management » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 425 | **financial products** <small>domaine</small> | 1 | 0 | « A good understanding of financial products will give you an edge. » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)) |
| 426 | **Financial Risk Management** <small>domaine</small> | 1 | 0 | « Knowledge of financial markets, balance sheet management, or risk management. » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 427 | **fixed income** <small>domaine</small> | 1 | 0 | « Foundational understanding of financial markets, and a motivation to deepen knowledge of fixed income and qua… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 428 | **Food & Nutrition** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 429 | **Food / Bioconversion / Flavours** <small>domaine</small> | 1 | 0 | « Fascination for or previous experience with food, bioconversion and flavours » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 430 | **FPGAs** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 431 | **Frontend** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 432 | **full-stack web application development** <small>domaine</small> | 1 | 0 | « At least meet three of the following: Experience in cloud computing platforms, especially AWS Experience in f… » — INSTITUT TEKNOLOGI BANDUNG ([annonce](https://jp.indeed.com/viewjob?jk=1b5397cb26dab586)) |
| 433 | **Functional Safety** <small>domaine</small> | 1 | 0 | « Interest or coursework in functional safety concepts such as ISO 26262 » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 434 | **Geb** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 435 | **GenAI** <small>outil</small> | 1 | 0 | « Basic understanding of GenAI technologies (Copilot, etc.) and knowledge of LLMs is a plus » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 436 | **General Hydrostatics (GHS)** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 437 | **Generative Models for Chemistry** <small>domaine</small> | 1 | 0 | « generative models for chemistry » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 438 | **geomatics** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 439 | **geospatial analytics** <small>domaine</small> | 1 | 0 | « Explore and evaluate cutting-edge methods across the fast-evolving AI landscape (e.g., machine learning, deep… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 440 | **German** <small>langue parlée</small> | 1 | 0 | « German skills welcomed » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 441 | **GIS** <small>domaine</small> | 1 | 0 | « GIS of geo-data » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 442 | **Golang** <small>outil</small> | 1 | 0 | « Our engineering teams use Golang for backend development » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 443 | **Google Cloud** <small>outil</small> | 1 | 0 | « Familiarity with cloud computing platforms such as AWS, Azure, or Google Cloud. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)) |
| 444 | **GPU Computing** <small>domaine</small> | 1 | 0 | « Background with GPU computing. » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 445 | **GraphQL** <small>outil</small> | 1 | 0 | « GraphQL for data access » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 446 | **Groovy** <small>outil</small> | 1 | 0 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 447 | **hardware system integration** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 448 | **HDFS** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 449 | **High-Performance Computing** <small>domaine</small> | 1 | 0 | « Hands-on experience in scientific computing, high-performance computing, applied machine learning, or deep le… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 450 | **Hive/Beeline** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 451 | **Hydraulic systems** <small>outil</small> | 1 | 0 | « This involves a wide range of practical activities such as wrenching, welding, drilling, working with hydraul… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 452 | **Identity & Access Management** <small>domaine</small> | 1 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 453 | **image data processing** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 454 | **imitation learning** <small>domaine</small> | 1 | 0 | « prior experience with deep learning frameworks (e.g., PyTorch), simulation environments, or reinforcement/imi… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 455 | **Infrastructure as Code** <small>domaine</small> | 1 | 0 | « Docker, Infrastructure as Code of DevOps-principes » — Brink Management / Advies ([annonce](https://nl.indeed.com/viewjob?jk=9397bbf68d405895)) |
| 456 | **Infrastructure Engineering** <small>domaine</small> | 1 | 0 | « Potential Internship Areas: Software Engineering Infrastructure Engineering DevOps Enterprise Systems Managem… » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 457 | **IntelliJ** <small>outil</small> | 1 | 0 | « Desirable: Intellij » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)) |
| 458 | **Investment Management** <small>domaine</small> | 1 | 0 | « Interest in quantitative finance, investment management, financial markets, or the application of technology … » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 459 | **Isaac Sim** <small>outil</small> | 1 | 0 | « you'll set up a simulated environment (e.g., Isaac Sim or AirSim) » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 460 | **IT / digitale dienstverlening / cybersecurity** <small>domaine</small> | 1 | 0 | « Je hebt affiniteit met IT, digitale dienstverlening of cybersecurity en bent nieuwsgierig naar ontwikkelingen… » — Rijksinspectie Digitale Infrastructuur ([annonce](https://nl.indeed.com/viewjob?jk=6244cf9d510beab1)) |
| 461 | **IT Operations** <small>domaine</small> | 1 | 0 | « e.g. Identity & Access Management, IT operations, Certification & Key Management, Security Platform Administr… » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=1a3cca05c681a039)) |
| 462 | **IT service management** <small>domaine</small> | 1 | 0 | « provide IT service management and support to Deloitte's employees » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 463 | **Job Scheduling** <small>domaine</small> | 1 | 0 | « Job scheduling or workflow orchestration (e.g., Airflow) for automating recurring processes » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)) |
| 464 | **Kafka** <small>outil</small> | 1 | 0 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 465 | **Korn shell** <small>outil</small> | 1 | 0 | « SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 466 | **LangChain** <small>outil</small> | 1 | 0 | « AI/LLM frameworks such as Google ADK, LangChain, or similar technologies. » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=267f49d7ec171f7e)) |
| 467 | **Lean Manufacturing** <small>domaine</small> | 1 | 0 | « Understanding of Lean Manufacturing/Continuous Improvement methodologies » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)) |
| 468 | **LIN** <small>outil</small> | 1 | 0 | « Familiarity with automotive communication protocols such as CAN, LIN, or Automotive Ethernet » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 469 | **LlamaIndex** <small>outil</small> | 1 | 0 | « Help integrate tools such as LlamaIndex and LlamaParse into existing workflows » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 470 | **LlamaParse** <small>outil</small> | 1 | 0 | « Help integrate tools such as LlamaIndex and LlamaParse into existing workflows » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=aa1069dbad388b5b)) |
| 471 | **LLM / AI APIs** <small>outil</small> | 1 | 0 | « Experience building or calling LLM / AI APIs » — CGI ([annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)) |
| 472 | **low-level or systems programming** <small>outil</small> | 1 | 0 | « You are experienced with C++ (use in low-level or systems programming is a bonus). » — Zaber Technologies ([annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)) |
| 473 | **Lower-level languages** <small>outil</small> | 1 | 0 | « an understanding of lower-level languages is a bonus » — Deutsche Bank ([annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)) |
| 474 | **Maestro** <small>outil</small> | 1 | 0 | « Usage of modern commercial software packages such as Maestro and MOE » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 475 | **manufacturing** <small>domaine</small> | 1 | 0 | « Enrolled in post-secondary program such as mechanical engineering, operations management, or other program re… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)) |
| 476 | **Mapping** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 477 | **Materials Science** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 478 | **mathematical optimization** <small>domaine</small> | 1 | 0 | « Preferred qualifications: Solid background in mathematical optimization (e.g. MILP, operations research, conv… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 479 | **Mechatronic** <small>domaine</small> | 1 | 0 | « any Engineering discipline, including (but not limited to) Mechanical, Chemical, Automation, Electrical, Mech… » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)) |
| 480 | **Media Asset Management** <small>domaine</small> | 1 | 0 | « Je affiniteit hebt met (Media) Asset Management en video (bewerking) » — Hogeschool Utrecht ([annonce](https://nl.indeed.com/viewjob?jk=adc6cce94cab9be3)) |
| 481 | **medical device software** <small>domaine</small> | 1 | 0 | « working with truly innovative technology » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 482 | **Medical/healthcare automation systems** <small>domaine</small> | 1 | 0 | « Experience supporting medical, laboratory, or healthcare automation systems » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 483 | **mergers and acquisitions** <small>domaine</small> | 1 | 0 | « Some knowledge or understanding of the financial services industry » — Houlihan Lokey ([annonce](https://uk.indeed.com/viewjob?jk=6af209b3dabeb0da)) |
| 484 | **Micrometers** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 485 | **microservices** <small>outil</small> | 1 | 0 | « Experience building or consuming REST APIs, or working with microservices, messaging platforms, cloud service… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 486 | **Microsoft Copilot** <small>outil</small> | 1 | 0 | « Experience with SharePoint, Microsoft 365 applications, Microsoft Copilot, Power Automate, Power BI, SQL, scr… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 487 | **Microsoft Intune** <small>outil</small> | 1 | 0 | « Exposure to Microsoft Intune, Power BI, Azure, Nexthink, or similar enterprise platforms is a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 488 | **Microsoft SQL Server** <small>outil</small> | 1 | 0 | « Meewerken aan de ontwikkeling van ons nieuwe Dataplatform op basis van SAS Viya en Microsoft SQL Server » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 489 | **MinIO** <small>outil</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 490 | **Miro** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 491 | **Mobile** <small>domaine</small> | 1 | 0 | « You will be assigned to one of the following domains: Frontend, Backend/ API or Mobile. » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)) |
| 492 | **Mobile development** <small>domaine</small> | 1 | 0 | « On the mobile side, an intern could help strengthen the infrastructure behind our React Native app » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 493 | **MOE** <small>outil</small> | 1 | 0 | « Usage of modern commercial software packages such as Maestro and MOE » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 494 | **molecular dynamics simulations** <small>outil</small> | 1 | 0 | « Running physics-based modelling including docking, free energy perturbation and molecular dynamics simulations » — AstraZeneca ([annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)) |
| 495 | **motion or animation tools** <small>outil</small> | 1 | 0 | « While it's not required, it's an added plus if you also have: Exposure to motion or animation tools (e.g., Fi… » — Figma ([annonce](https://boards.greenhouse.io/figma/jobs/6144755004?gh_jid=6144755004)) |
| 496 | **NAPA** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 497 | **Naval and Offshore Structures** <small>domaine</small> | 1 | 0 | « The SD lab is part of the Naval and Offshore Structures (NOS) department » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 498 | **Nexthink** <small>outil</small> | 1 | 0 | « Exposure to Microsoft Intune, Power BI, Azure, Nexthink, or similar enterprise platforms is a plus » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 499 | **NLP** <small>domaine</small> | 1 | 0 | « Explore and evaluate cutting-edge methods across the fast-evolving AI landscape (e.g., machine learning, deep… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 500 | **Notion** <small>outil</small> | 1 | 0 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 501 | **NX** <small>outil</small> | 1 | 0 | « CAD tools (e.g., NX, Creo, or Solidworks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 502 | **open source software development** <small>outil</small> | 1 | 0 | « kennis van open source softwareontwikkeling » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=ab917d366a7cfa37)) |
| 503 | **OpenAI Codex** <small>outil</small> | 1 | 0 | « Knowledge and strong interest in AI concepts, such as LLMS, Agents, MCPs, AI Skills, Context Engineering, and… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)) |
| 504 | **Oscilloscopes** <small>outil</small> | 1 | 0 | « Experience using diagnostic tools and instrumentation such as digital voltmeters (DVMs), oscilloscopes, and m… » — Labcorp ([annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)) |
| 505 | **payments** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 506 | **PCB design** <small>outil</small> | 1 | 0 | « Experience in one or more of the following areas: board layout (e.g., working with CAD/PCB design) » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 507 | **PHP** <small>outil</small> | 1 | 0 | « Front End - HTML/CSS, JavaScript, PHP and Python » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 508 | **Physical Sciences** <small>domaine</small> | 1 | 0 | « Currently pursuing a Bachelor's or Master's Degree in Food Science, Chemistry, or other scientific discipline… » — Mondelēz International ([annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)) |
| 509 | **Piwik** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 510 | **Plant cell cultures** <small>domaine</small> | 1 | 0 | « Previous experience with plant cell cultures is considered a strong asset » — Givaudan ([annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)) |
| 511 | **plumbing** <small>outil</small> | 1 | 0 | « Basic knowledge of repair work (e.g., plumbing, electrical, or carpentry) » — Vertiq Hospitality Partners ([annonce](https://nl.indeed.com/viewjob?jk=81bbbc1bbf805522)) |
| 512 | **Portfolio management** <small>domaine</small> | 1 | 0 | « Exposure to financial markets, portfolio management, or quantitative investing. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=23437d84c51e0de0)) |
| 513 | **Postman** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 514 | **Power Automate** <small>outil</small> | 1 | 0 | « Experience with SharePoint, Microsoft 365 applications, Microsoft Copilot, Power Automate, Power BI, SQL, scr… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 515 | **Prefect** <small>outil</small> | 1 | 0 | « Exposure to Airflow, Prefect, Docker, or similar orchestration and containerization technologies. » — BMO Financial Group ([annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)) |
| 516 | **product data management** <small>domaine</small> | 1 | 0 | « Enhancing and extending existing Product Data Management and Product Lifecycle Management systems using their… » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 517 | **product design** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 518 | **Project Coordination** <small>domaine</small> | 1 | 0 | « Experience through coursework, projects, or prior work terms in business analysis, project coordination, IT, … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=76d8e2de23dbf3eb)) |
| 519 | **PyHive** <small>outil</small> | 1 | 0 | « Python (PyHive, PySpark), R, SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 520 | **PySpark** <small>outil</small> | 1 | 0 | « Python (PyHive, PySpark), R, SQL-Shell (Bash, Korn) & general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 521 | **Quantitative analytical skills** <small>outil</small> | 1 | 0 | « Expert problem solving and quantitative analytical skills » — Dell Technologies ([annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)) |
| 522 | **RAG** <small>outil</small> | 1 | 0 | « Exposure to concepts such as Retrieval-Augmented Generation ("RAG") and Agentic AI would be beneficial but is… » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)) |
| 523 | **React Native** <small>outil</small> | 1 | 0 | « React Native for mobile development » — Samsara ([annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)) |
| 524 | **Red Hat OpenShift** <small>outil</small> | 1 | 0 | « Utvecklingsmiljön omfattar bland annat Red Hat OpenShift, Linux, Kubernetes, Docker, Java, Spring Boot, Pytho… » — Skatteverket ([annonce](https://se.indeed.com/viewjob?jk=409c474695ed885d)) |
| 525 | **reinforcement learning** <small>domaine</small> | 1 | 0 | « prior experience with deep learning frameworks (e.g., PyTorch), simulation environments, or reinforcement/imi… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)) |
| 526 | **Relativity E-Discovery** <small>outil</small> | 1 | 0 | « Relativity E-Discovery » — PwC ([annonce](https://ca.indeed.com/viewjob?jk=b00ee41586f07554)) |
| 527 | **research** <small>domaine</small> | 1 | 0 | « Experience as a researcher, including internships, full-time, or at a lab. » — Google ([annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)) |
| 528 | **Retrieval-Augmented Generation (RAG)** <small>outil</small> | 1 | 0 | « Exposure to concepts such as Retrieval-Augmented Generation ("RAG") and Agentic AI would be beneficial but is… » — WTW ([annonce](https://uk.indeed.com/viewjob?jk=86b439aaa3e22735)) |
| 529 | **Rhino 3D** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 530 | **Risk Management & Insurance** <small>domaine</small> | 1 | 0 | « Preferred majors include Risk Management & Insurance » — AIG ([annonce](https://www.indeed.com/viewjob?jk=64f63f3e5a1033ba)) |
| 531 | **SAS Viya** <small>outil</small> | 1 | 0 | « Meewerken aan de ontwikkeling van ons nieuwe Dataplatform op basis van SAS Viya en Microsoft SQL Server » — Zorginstituut Nederland ([annonce](https://nl.indeed.com/viewjob?jk=d1b8e5c2dda47419)) |
| 532 | **Security Awareness** <small>domaine</small> | 1 | 0 | « ervaring met bewustwording-, kennis- of cultuurprogramma's is een pré » — Stedin ([annonce](https://nl.indeed.com/viewjob?jk=9d1701d263910e95)) |
| 533 | **Selenium** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 534 | **Self-driving Labs Robotics** <small>domaine</small> | 1 | 0 | « robotics for self-driving labs » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 535 | **ServiceNow** <small>outil</small> | 1 | 0 | « administer the ServiceNow "Projects" module » — Deloitte ([annonce](https://ca.indeed.com/viewjob?jk=9d4356fc36cb6f20)) |
| 536 | **SharePoint** <small>outil</small> | 1 | 0 | « Experience with SharePoint, Microsoft 365 applications, Microsoft Copilot, Power Automate, Power BI, SQL, scr… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)) |
| 537 | **Shell** <small>outil</small> | 1 | 0 | « Development or scripting languages (Go, Python, Shell, etc.) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 538 | **ShipMo** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 539 | **ShipWeight** <small>outil</small> | 1 | 0 | « Experience and proficiency with CAD/CAM software such as AutoCAD, Rhino 3D, Cadmatic, General Hydrostatics (G… » — Seaspan ULC ([annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)) |
| 540 | **Shock testing / UNDEX** <small>domaine</small> | 1 | 0 | « shock machines used to simulate the loading effects of an underwater explosion (UNDEX) on a ship » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |
| 541 | **SIEM** <small>outil</small> | 1 | 0 | « Monitor & analyze events from various SOC intake sources (SIEM, ticketing system, email, chat, phone) » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 542 | **signal and power integrity** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 543 | **Simulink** <small>outil</small> | 1 | 0 | « Exposure to MATLAB and Simulink for controls modeling » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 544 | **smart contracts** <small>outil</small> | 1 | 0 | « Coursework or projects involving blockchain, distributed systems, smart contracts or event-driven application… » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 545 | **SOAP APIs** <small>outil</small> | 1 | 0 | « additional exposure to REST/SOAP APIs, Google App Engine, Amazon AWS » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=920389fc8c4a9231)) |
| 546 | **Software Systems Development** <small>outil</small> | 1 | 0 | « Experience in software systems development. » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 547 | **Space** <small>domaine</small> | 1 | 0 | « Curious and interested in Space » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=27ab499d20430a22)) |
| 548 | **Space physics software** <small>outil</small> | 1 | 0 | « Gaining experience with using tools such as Microsoft Excel, Python, and a range of dedicated thermal and spa… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 549 | **Splunk** <small>outil</small> | 1 | 0 | « Familiarity with data visualization tools (Tableau, Splunk) » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 550 | **Spock** <small>outil</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 551 | **Sqoop** <small>outil</small> | 1 | 0 | « Big Data Technologies (Hive/Beeline, HDFS, Sqoop, Spark) » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 552 | **Staking** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 553 | **Statistical modeling** <small>domaine</small> | 1 | 0 | « Experience with statistical modeling or machine learning concepts » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)) |
| 554 | **system validation** <small>domaine</small> | 1 | 0 | « Experience in one or more of the following areas: hardware system integration (board design, board bring-up),… » — Google ([annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)) |
| 555 | **systems administration** <small>domaine</small> | 1 | 0 | « Relevant coursework or project experience in systems administration, endpoint management, automation, data an… » — Moody's ([annonce](https://www.indeed.com/viewjob?jk=c48bafb3af3c36e7)) |
| 556 | **Tech/Digital Strategy** <small>domaine</small> | 1 | 0 | « Experience with a wide breadth of tech and digital offerings: + Tech/Digital Strategy » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=493097a8b12f7f13)) |
| 557 | **Technical documentation authoring systems** <small>outil</small> | 1 | 0 | « authoring systems » — Boeing ([annonce](https://uk.indeed.com/viewjob?jk=045fbe4ce8ee9764)) |
| 558 | **technical privacy issues** <small>domaine</small> | 1 | 0 | « Understanding of technical privacy issues and experience with the software development lifecycle. » — Google ([annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)) |
| 559 | **Technology** <small>domaine</small> | 1 | 0 | « You'll also bring a keen interest — or hands-on experience — in Cybersecurity or a technology-related field » — Barclays ([annonce](https://www.indeed.com/viewjob?jk=0bbc87cb3b582800)) |
| 560 | **telematics** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 561 | **Terraform** <small>outil</small> | 1 | 0 | « Infrastructure-as-code tools such as Terraform » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=dea2957bb7b31737)) |
| 562 | **test automation** <small>domaine</small> | 1 | 0 | « Authoring and executing manual and automated test plans » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 563 | **Test equipment** <small>outil</small> | 1 | 0 | « Cable locates, new line staking, negotiating easements, design of new/upgraded services, voltage conversions,… » — Hydro One ([annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)) |
| 564 | **test-driven development** <small>outil</small> | 1 | 0 | « Experience with test-driven development and unit testing frameworks » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)) |
| 565 | **testing automation** <small>domaine</small> | 1 | 0 | « Testing Automation - Geb/Spock, Cucumber, Selenium, and/or Postman » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 566 | **textual data processing** <small>outil</small> | 1 | 0 | « Gain experience working with various types of data, including geomatics, telematics, textual data, and image … » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=1ff8413c93983a65)) |
| 567 | **Thermal software** <small>outil</small> | 1 | 0 | « Gaining experience with using tools such as Microsoft Excel, Python, and a range of dedicated thermal and spa… » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 568 | **TheyDo** <small>outil</small> | 1 | 0 | « Ervaring met relevante tools binnen het vakgebied, denk aan Miro, Figma, Piwik, TheyDo » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 569 | **Tibco** <small>outil</small> | 1 | 0 | « streaming & messaging (bijv. Tibco en Kafka) » — ProRail ([annonce](https://nl.indeed.com/viewjob?jk=175193243a1ddd5b)) |
| 570 | **Trino** <small>outil</small> | 1 | 0 | « MinIO Data Storage, Airflow, Trino » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |
| 571 | **unit testing** <small>outil</small> | 1 | 0 | « Experience with test-driven development and unit testing frameworks » — Kardium Inc. ([annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)) |
| 572 | **User Research Integration** <small>domaine</small> | 1 | 0 | « Experience integrating user research into product designs and design practices. » — Google ([annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)) |
| 573 | **UX Design** <small>domaine</small> | 1 | 0 | « Aantoonbare werkervaring in een dergelijke rol (bijv. Service Designer, UX Designer, UX Researcher) » — Nationaal Cyber Security Centrum (NCSC) ([annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)) |
| 574 | **Vision-Language Models** <small>domaine</small> | 1 | 0 | « experience with 3D vision (point clouds, depth, camera geometry), vision-language models, or robotics/simulat… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)) |
| 575 | **Visual Basic** <small>outil</small> | 1 | 0 | « Experience of programming; e.g. Python, Visual Basic » — Airbus ([annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)) |
| 576 | **VMware** <small>outil</small> | 1 | 0 | « Cloud & Virtualization: AWS, VMware, hybrid environments » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=375d4b256893608f)) |
| 577 | **Vue.JS** <small>outil</small> | 1 | 0 | « Full Stack - Java, Vue.JS, React, AWS, Groovy, API and JavaScript » — Mutual of Omaha ([annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)) |
| 578 | **Vulnerability scanning tools** <small>outil</small> | 1 | 0 | « Familiarity with vulnerability scanning tools and/or penetration testing techniques » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 579 | **Web Application Firewall** <small>outil</small> | 1 | 0 | « Network/Perimeter Security, including Next-Gen firewalls, intrusion prevention systems, proxies, and Web Appl… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)) |
| 580 | **Web Development** <small>domaine</small> | 1 | 0 | « Knowledge of one or more of the following: Web development frameworks (e.g., React or Angular) » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 581 | **Web technologies** <small>domaine</small> | 1 | 0 | « Experience or coursework involving web technologies (e.g., RESTful APIs, JSON, SDKs, Webhooks) » — Google ([annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)) |
| 582 | **Welding** <small>outil</small> | 1 | 0 | « This involves a wide range of practical activities such as wrenching, welding, drilling, working with hydraul… » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=095142cd227d5eff)) |

## À approfondir (partiel)

Une partie d'une exigence composée est couverte : un projet ciblé en fait un « acquis ».

| # | Exigence | Offres | dont exigée | Exemple |
|---|---|---:|---:|---|
| 1 | **C/C++** <small>outil</small> | 8 | 4 | « Experience with programming or scripting in one or more languages (e.g., Python, C/C++, Go, Bash, or SQL). » — Google ([annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)) |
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
| 1 | **Python** <small>langage</small> | 86 | 60 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 2 | **English (professional working proficiency)** <small>langue parlée</small> | 75 | 73 | « English proficiency is a requirement for this internship program. » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 3 | **Java** <small>outil</small> | 37 | 25 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 4 | **Machine Learning** <small>domaine</small> | 37 | 12 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 5 | **computer science** <small>domaine</small> | 26 | 22 | « Currently enrolled in a Bachelor's or Master's degree in Computer Science or a related technical field » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 6 | **git** <small>outil</small> | 18 | 9 | « Nice to have: familiarity with Git, Snowflake, Salesforce, Notion, or workflow automation tools » — Endeavor ([annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)) |
| 7 | **C** <small>outil</small> | 16 | 13 | « Experience in software development and coding in two or more general purpose programming languages (e.g., C, … » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 8 | **software development** <small>domaine</small> | 13 | 10 | « Pursuing a Bachelor's degree or post secondary or training experience with a focus on subjects in software de… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 9 | **AI/ML** <small>domaine</small> | 13 | 0 | « Experience with AI/ML, infrastructure, web application development, Unix/Linux environments, mobile applicati… » — Google ([annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)) |
| 10 | **Software Engineering** <small>domaine</small> | 12 | 8 | « Experience writing or shipping software as part of coursework, personal projects, internships, coding competi… » — Dropbox ([annonce](https://www.indeed.com/viewjob?jk=68914bb7ec713a51)) |
| 11 | **mathematics** <small>domaine</small> | 10 | 7 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 12 | **Networking** <small>domaine</small> | 10 | 1 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 13 | **Artificial Intelligence** <small>domaine</small> | 9 | 6 | « Previous internship or work experience in data science, artificial intelligence, machine learning, or deep le… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=c01b737c03ff7747)) |
| 14 | **Security software development** <small>domaine</small> | 9 | 0 | « Relevant practical or internship experience with one or more of the following: AI/ML, infrastructure, web app… » — Google ([annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)) |
| 15 | **Linux** <small>outil</small> | 8 | 2 | « Linux environment and shell scripting is a plus » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)) |
| 16 | **Physics** <small>domaine</small> | 7 | 4 | « Degree choices in mathematics, statistics, physics, computer science, engineering or a related quantitative d… » — Bank of America ([annonce](https://uk.indeed.com/viewjob?jk=79b83e0990441e36)) |
| 17 | **algorithms** <small>domaine</small> | 5 | 5 | « Experience with data structures or algorithms gathered from inside or outside of school or work. » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 18 | **data structures** <small>domaine</small> | 4 | 4 | « Experience with data structures or algorithms gathered from inside or outside of school or work. » — Google ([annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)) |
| 19 | **Data structures and algorithms** <small>domaine</small> | 4 | 4 | « Experience working with data structures or algorithms during coursework/projects, research, internships or pr… » — Google ([annonce](https://ie.indeed.com/viewjob?jk=f5c614bea99f505a)) |
| 20 | **Programming** <small>outil</small> | 3 | 2 | « Demonstrated experience in programming » — Hudson River Trading ([annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)) |
| 21 | **data structures or algorithms** <small>domaine</small> | 2 | 2 | « Experience working with data structures or algorithms during coursework/projects, research, internships or pr… » — Google ([annonce](https://uk.indeed.com/viewjob?jk=73ace686b99a592f)) |
| 22 | **Computer Engineering** <small>domaine</small> | 2 | 1 | « preferably in Computer Engineering, Computer Science, Management Information Systems, or a similar degree » — Workiva ([annonce](https://www.indeed.com/viewjob?jk=1d31f0ca036e61e0)) |
| 23 | **AI and machine learning** <small>domaine</small> | 2 | 0 | « investigate emerging AI and machine learning techniques » — TNO ([annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)) |
| 24 | **French** <small>langue parlée</small> | 2 | 0 | « Ce poste jouera un rôle essentiel au sein de notre équipe. \| This position will fill an essential role in our… » — Intact ([annonce](https://ca.indeed.com/viewjob?jk=7a7ddb23ec360156)) |
| 25 | **software development lifecycle** <small>domaine</small> | 2 | 0 | « Awareness of Software Development Lifecycle and Agile methodology concepts. » — Broadridge ([annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)) |
| 26 | **AI & Machine Learning** <small>domaine</small> | 1 | 1 | « Knowledge and strong interest in AI concepts, such as LLMS, Agents, MCPs, AI Skills, Context Engineering, and… » — Guardian Life ([annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)) |
| 27 | **AI/Machine Learning** <small>domaine</small> | 1 | 1 | « Hands-on experience with AI/ML development » — RBC ([annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)) |
| 28 | **Coding** <small>outil</small> | 1 | 1 | « Apply coding, bioinformatics, and data science approaches to analyse complex biological datasets, supporting … » — GSK ([annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)) |
| 29 | **Français (fluent)** <small>langue parlée</small> | 1 | 1 | « Français parlé et écrit » — Institut Mines-Télécom ([annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)) |
| 30 | **NumPy** <small>outil</small> | 1 | 1 | « Hands-on experience working with large datasets, particularly within the Python ecosystem (e.g., NumPy, SciPy… » — Mackenzie Investments ([annonce](https://ca.indeed.com/viewjob?jk=fe186360173504ef)) |
| 31 | **Object-Oriented Programming** <small>domaine</small> | 1 | 1 | « Basic understanding of software development principles, data structures, algorithms, and object-oriented prog… » — Bessemer Trust ([annonce](https://www.indeed.com/viewjob?jk=0654428e52d23ff5)) |
| 32 | **Quantum Machine Learning** <small>domaine</small> | 1 | 1 | « Background in Quantum Information Science, or AI for chemistry with expertise in one of the following: quantu… » — NVIDIA ([annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)) |
| 33 | **TCP/IP** <small>outil</small> | 1 | 1 | « basiskennis van netwerken, DNS, TCP/IP, HTTPS, TLS » — Politie ([annonce](https://nl.indeed.com/viewjob?jk=32ed5c93e0452023)) |
| 34 | **cryptography** <small>domaine</small> | 1 | 0 | « Interest in blockchain, distributed systems, digital assets, payments, financial technology or cryptography. » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=12f942ac512f496b)) |
| 35 | **Real-time Operating Systems** <small>domaine</small> | 1 | 0 | « Coursework or project experience with embedded systems, control theory, or real time operating systems » — Rivian and Volkswagen Group Technologies ([annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)) |
| 36 | **Software development and digital products** <small>domaine</small> | 1 | 0 | « Support digital transformation efforts by developing strategy, approaches, and methods around: + Software dev… » — Boston Consulting Group ([annonce](https://www.indeed.com/viewjob?jk=493097a8b12f7f13)) |
| 37 | **Unix** <small>outil</small> | 1 | 0 | « general Linux/Unix » — Scotiabank ([annonce](https://ca.indeed.com/viewjob?jk=7a440f2f470ab75d)) |

## Documents demandés

| Document | Offres | Toi | Note |
|---|---:|---|---|
| CV / résumé | 45 | acquis ✓ | CV de juillet 2026 (calibré « stage été 2026 »), à refaire |
| Relevé de notes / transcript | 33 | manquant ✗ | pas de relevé de notes EPFL (seul le relevé du bac est disponible) |
| Lettre de motivation | 28 | partiel ~ | à rédiger pour chaque candidature |
| Autre | 17 | partiel ~ | à préparer |

## Éligibilité — 71 ok · 69 à risque · 29 hors cible

Purement informatif (aucun écran, tri ni score ne s'en sert). **Hors cible** = non négociable : doctorat exigé, programme réservé aux inscrits d'une université d'un autre pays, dates objectivement impossibles. **À risque** = négociable, il postule quand même : « MSc or equivalent », qualifications « preferred », début un peu tôt, durée ou calendrier discutable, droit au travail / visa (jamais bloquant). Un temps plein pendant un semestre n'est pas un risque en soi.

| Raison hors cible | Annonces |
|---|---:|
| Inscrit dans un programme : États-Unis | 10 |
| Inscrit dans un programme : Royaume-Uni | 8 |
| Niveau d'études : doctorat minimum | 5 |
| Inscrit dans un programme : Canada | 5 |
| Inscrit dans un programme : France | 1 |
| Inscrit dans un programme : Israël | 1 |

| Raison à risque | Annonces |
|---|---:|
| Droit au travail exigé sans sponsoring (États-Unis) | 17 |
| Niveau d'études : master minimum | 15 |
| Droit au travail exigé sans sponsoring | 8 |
| Engagement : temps plein · 12 mois | 8 |
| Engagement : temps plein · 8 mois · début 2027-01 | 5 |
| Droit au travail exigé sans sponsoring (Canada) | 4 |
| Engagement : temps plein · 4 mois · début 2027-01 | 4 |
| Niveau d'études : dernière année de bachelor minimum | 4 |
| Engagement : temps plein · début 2026-11 | 4 |
| Engagement : temps plein · 12 mois · début 2027-07 | 4 |
| Engagement : temps plein · début 2027-01 | 3 |
| Droit au travail exigé sans sponsoring (Royaume-Uni) | 2 |
| Engagement : temps plein · 13 mois · début 2027-07 | 2 |
| Engagement : 8 mois · début 2027-01 | 2 |
| Droit au travail exigé sans sponsoring (Israël) | 1 |
| Engagement : 6 mois · début 2026-10 → 2026-11 | 1 |
| Engagement : temps plein · 12 mois · début 2027-01 | 1 |
| Engagement : temps plein · 9 mois | 1 |
| Engagement : 4 mois · début 2027-01 | 1 |
| Engagement : 12 mois | 1 |

### Hors cible (29)

- **PhD Research Intern, Quantum and AI for Chemistry - 2027** — NVIDIA · deadline 2026-09-20 · score 28 · [annonce](https://ca.indeed.com/viewjob?jk=b336f8aae6d56906)
  - ✗ Niveau d'études : doctorat minimum — « Pursuing a PhD Degree in Chemistry, Physics, Computer Science, Applied Mathematics, Engineering, or related engineering field. »
- **Software Engineering Intern, BS, Summer 2027** — Google · deadline 2026-09-25 · score 92 · [annonce](https://www.indeed.com/viewjob?jk=3ac4d90ed9ba697a)
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
- **Software Developer Intern, MS, Summer 2027** — Google · deadline 2026-09-25 · score 88 · [annonce](https://ca.indeed.com/viewjob?jk=0ba4c7fede3be826)
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
  - ⚠ à risque · Niveau d'études : master minimum — « This internship is intended for students in all academic years who are pursuing a Master's degree program in Computer Science or a related … »
- **Software Engineering Intern, MS, Summer 2027** — Google · deadline 2026-09-25 · score 90 · [annonce](https://www.indeed.com/viewjob?jk=375b05ec45f530d0)
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
  - ⚠ à risque · Niveau d'études : master minimum — « This internship is intended for students in all academic years who are pursuing a Master's degree program in Computer Science or a related … »
- **Software Developer Intern, BS, Summer 2027** — Google · deadline 2026-09-25 · score 89 · [annonce](https://ca.indeed.com/viewjob?jk=d8637bb20758666b)
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
- **Engineering (Multiple Roles and Locations) Industrial Placement, 2027** — GSK · deadline 2026-10-06 · score 78 · [annonce](https://uk.indeed.com/viewjob?jk=b84dce731a2a1892)
  - ✗ Inscrit dans un programme : Royaume-Uni — « You must be enrolled at a UK (United Kingdom) or ROI (Republic of Ireland) University for the duration of your placement. »
- **Data Scientist, Product Intern, MS, Summer 2027** — Google · deadline 2026-10-09 · score 35 · [annonce](https://www.indeed.com/viewjob?jk=4f93e0689f606e2d)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
  - ⚠ à risque · Niveau d'études : master minimum — « Currently pursuing a Master's degree in a quantitative field »
- **Security Consultant Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 82 · [annonce](https://ca.indeed.com/viewjob?jk=cd32280891a68ffb)
  - ✗ Inscrit dans un programme : Canada — « attending a degree program in Canada »
- **Hardware Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 68 · [annonce](https://www.indeed.com/viewjob?jk=96b070d8966dd0c8)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US and available to work full time for 12 weeks outside of university term time. »
- **Security Consultant Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 79 · [annonce](https://www.indeed.com/viewjob?jk=3f4722d7d0018d15)
  - ✗ Inscrit dans un programme : États-Unis — « attending a degree program in the US »
- **User Experience Research Intern, MS, Summer 2027** — Google · deadline 2026-10-09 · score 68 · [annonce](https://www.indeed.com/viewjob?jk=f363deb49242170f)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
  - ⚠ à risque · Niveau d'études : master minimum — « This internship is intended for students in their penultimate academic year, who are pursuing a Master's degree program in Human Factors, P… »
- **Customer and Partner Solutions Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 81 · [annonce](https://www.indeed.com/viewjob?jk=289565564afc03c2)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US »
- **Security Engineering Intern, BS/MS, Summer 2027** — Google · deadline 2026-10-09 · score 83 · [annonce](https://www.indeed.com/viewjob?jk=203c72391214cf80)
  - ✗ Inscrit dans un programme : États-Unis — « Currently attending a degree program in the US and available to work full time for 12 weeks outside of university term time. »
- **Software Engineering Intern - Vehicle Controls (January - August 2027)** — Rivian and Volkswagen Group Technologies · deadline 2026-10-09 · score 77 · [annonce](https://ca.indeed.com/viewjob?jk=7b50dc7e09a4125f)
  - ✗ Inscrit dans un programme : Canada — « Currently enrolled in a Bachelor's or Master's program at an accredited Canadian university »
- **College Co-Op Student - Area Distribution Engineering Technician - 4 Months - Winter 2027 -Newmarket** — Hydro One · deadline 2026-10-12 · score 28 · [annonce](https://ca.indeed.com/viewjob?jk=a6b1a89581514f06)
  - ✗ Inscrit dans un programme : Canada — « Students enrolled in the Electrical or Civil Engineering Tech Programs »
  - ⚠ à risque · Droit au travail exigé sans sponsoring (Canada) — « If you are an international student, please ensure you have obtained a proper work permit and a Social Insurance Number (SIN) »
- **Computational Sciences (Multiple Roles) Industrial Placement, 2027** — GSK · deadline 2026-10-13 · score 64 · [annonce](https://uk.indeed.com/viewjob?jk=ed34cd4a9dc1dc80)
  - ✗ Inscrit dans un programme : Royaume-Uni — « You must be enrolled at a UK (United Kingdom) or ROI (Republic of Ireland) University for the duration of your placement. »
- **Software Engineering Intern - Spring/Summer 2027** — Frontapp · deadline 2026-10-14 · score 83 · [annonce](https://fr.indeed.com/viewjob?jk=c93a3c343cbeda3c)
  - ✗ Inscrit dans un programme : France — « Currently pursuing an engineering degree or equivalent in Computer Science in France (end-of-studies internship) »
- **2027 Data Scientist Internship Programme - P&C Insurance - London/Reigate** — WTW · deadline 2026-10-19 · score 72 · [annonce](https://uk.indeed.com/viewjob?jk=0b197c19a8e5b1fc)
  - ✗ Inscrit dans un programme : Royaume-Uni — « On course to achieve a 2:1 degree, as well as A-level Mathematics at grade A or above, and at least 136 UCAS points across three A levels »
- **2027 Data Scientist Internship Programme - P&C Insurance - London/Reigate** — WTW · deadline 2026-10-19 · score 78 · [annonce](https://uk.indeed.com/viewjob?jk=86b439aaa3e22735)
  - ✗ Inscrit dans un programme : Royaume-Uni — « On course to achieve a 2:1 degree, as well as A-level Mathematics at grade A or above, and at least 136 UCAS points »
- **Research Scientist PhD Intern, 2027** — Google · deadline 2026-10-23 · score 12 · [annonce](https://fr.indeed.com/viewjob?jk=298b1e8357dbe6a5)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD degree in Computer Science or a related technical field in the EMEA region, and in your penultimate/final year … »
  - ⚠ à risque · Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering or SRE, PhD Intern, 2027** — Google · deadline 2026-10-23 · score 28 · [annonce](https://uk.indeed.com/viewjob?jk=4c5979da187938f4)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD degree in Computer Science or a related technical field in the EMEA region, and in your penultimate/final year … »
  - ⚠ à risque · Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Data Science PhD Intern, 2027** — Google · deadline 2026-10-23 · score 35 · [annonce](https://pl.indeed.com/viewjob?jk=0ab41a2c04019e47)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD program in statistics, biostatistics, computer science, mathematics, operations research, or a related technica… »
- **Part-Time Software Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 78 · [annonce](https://il.indeed.com/viewjob?jk=df62f5112fcbc4be)
  - ✗ Inscrit dans un programme : Israël — « This internship is intended for students in their penultimate/final year of education in an accredited full-time Bachelors or Masters degre… »
  - ⚠ à risque · Droit au travail exigé sans sponsoring (Israël) — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 88 · [annonce](https://uk.indeed.com/viewjob?jk=73ace686b99a592f)
  - ✗ Inscrit dans un programme : Royaume-Uni — « Participation in the internship program requires that you are located in the UK for the duration of the internship program. »
  - ⚠ à risque · Droit au travail exigé sans sponsoring (Royaume-Uni) — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Deutsche Bank Quantitative GSA Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 84 · [annonce](https://uk.indeed.com/viewjob?jk=31bd0d545866bb6f)
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
  - ⚠ à risque · Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
- **Deutsche Bank Quantitative QRD Lab Sales and Trading Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 88 · [annonce](https://uk.indeed.com/viewjob?jk=44060c7a284493d1)
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
  - ⚠ à risque · Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
- **Deutsche Bank Quantitative FIC Internship Programme - London - 2027** — Deutsche Bank · deadline 2026-10-30 · score 87 · [annonce](https://uk.indeed.com/viewjob?jk=0544f3c963073b91)
  - ✗ Inscrit dans un programme : Royaume-Uni — « To be eligible for the 2027 UK Quant Internship programme »
  - ⚠ à risque · Niveau d'études : master minimum — « You must be studying a post-graduate specialist degree (MSc or PhD) in a quantitative subject such as mathematics, engineering, physics, ec… »
- **Student Researcher, PhD, Fall 2026** — Google · deadline 2026-11-27 · score 25 · [annonce](https://www.indeed.com/viewjob?jk=7f4b5897cc9c0c50)
  - ✗ Niveau d'études : doctorat minimum — « Currently enrolled in a PhD degree in Computer Science, Linguistics, Statistics, Biostatistics, Applied Mathematics, Operations Research, E… »
  - ✗ Inscrit dans un programme : États-Unis — « Participation in this program requires that you are located in the United States for the duration of the engagement. »
- **Student Researcher, BS/MS, Fall 2026** — Google · deadline 2026-11-27 · score 81 · [annonce](https://www.indeed.com/viewjob?jk=54fbbeebfc50bd82)
  - ✗ Inscrit dans un programme : États-Unis — « Participation in this program requires that you are located in the United States for the duration of the engagement. »

### À risque (69) — il postule quand même

- **Computer Vision Research Intern (m/f)** — Sony · deadline 2026-09-18 · score 88 · [annonce](https://ch.indeed.com/viewjob?jk=7acf03175d5d4943)
  - ⚠ Niveau d'études : master minimum — « Currently pursuing an MSc degree or equivalent experience in Computer Science or Engineering »
  - ⚠ Engagement : 6 mois · début 2026-10 → 2026-11 — « In general, internship positions should last 6 months ; should preferably start in October or November 2026 »
- **2027 Winter - ECCO, Data Scientist Intern (4 Months)** — RBC · deadline 2026-09-20 · score 86 · [annonce](https://ca.indeed.com/viewjob?jk=d97c1fdf6c14831b)
  - ⚠ Engagement : temps plein · 4 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **2027 Winter - GRM, ALM Risk Data & Automation Analyst Intern (4 Months)** — RBC · deadline 2026-09-20 · score 48 · [annonce](https://ca.indeed.com/viewjob?jk=5236c9e4caf45e06)
  - ⚠ Engagement : temps plein · 4 mois · début 2027-01 — « Work hours/week: 37.5 ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date of Apr… »
- **Winter 2027 - GRM, BSLR Liquidity Data & AI Intern (4 Months)** — RBC · deadline 2026-09-20 · score 80 · [annonce](https://ca.indeed.com/viewjob?jk=5a411be41a66b5e4)
  - ⚠ Engagement : temps plein · 4 mois · début 2027-01 — « Work hours/week: 37.5 Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of Januar… »
- **2027 Winter - GRM, FC Insights and Analytics Intern (4 Months)** — RBC · deadline 2026-09-20 · score 79 · [annonce](https://ca.indeed.com/viewjob?jk=492a94682c509742)
  - ⚠ Engagement : temps plein · 4 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 4-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **2027 Winter - GRM, Data Analyst Developer Intern (8 Months)** — RBC · deadline 2026-09-20 · score 79 · [annonce](https://ca.indeed.com/viewjob?jk=dae96c85bcd558a4)
  - ⚠ Engagement : temps plein · 8 mois · début 2027-01 — « Employment Type: Full time ; This posting is for a 8-months Winter 2027 Student placement with a start date of January 2027, and end date o… »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 52 · [annonce](https://au.indeed.com/viewjob?jk=0af625aa9376a806)
  - ⚠ Niveau d'études : dernière année de bachelor minimum — « We welcome applications from students who have recently completed or are entering the final year of their studies »
  - ⚠ Engagement : temps plein · début 2026-11 — « Paid internship ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 –… »
- **Co-op/Intern Project Coordinator, Product Delivery & Execution** — Kinaxis · deadline 2026-09-25 · score 38 · [annonce](https://ca.indeed.com/viewjob?jk=bd4cf7c02ebdf891)
  - ⚠ Engagement : temps plein · 12 mois · début 2027-01 — « This is a full-time, 12-month position, starting January 2027. ; This is a full-time, 12-month position, starting January 2027. ; This is a… »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 71 · [annonce](https://au.indeed.com/viewjob?jk=aca42d96f1d47d8d)
  - ⚠ Engagement : temps plein · début 2026-11 — « Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 … »
- **Internship \| Health-aware operation for renewable hybrid power plant** — TNO · deadline 2026-09-25 · score 72 · [annonce](https://nl.indeed.com/viewjob?jk=6bb88a0890cf1f07)
  - ⚠ Niveau d'études : master minimum — « This internship vacancy seeks an enthusiastic Master's student »
  - ⚠ Engagement : temps plein · 9 mois — « A monthly internship allowance of € 615 for a full-time internship ; Duration: preferably 9 months, with some flexibility depending on univ… »
- **Service Designer** — Nationaal Cyber Security Centrum (NCSC) · deadline 2026-09-25 · score 62 · [annonce](https://nl.indeed.com/viewjob?jk=d79d1ace0f39d81b)
  - ⚠ Engagement : temps plein · 12 mois — « 32 - 36 uur ; 12 maanden »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 62 · [annonce](https://au.indeed.com/viewjob?jk=f35db66a4888add6)
  - ⚠ Engagement : temps plein · début 2026-11 — « This is a unique opportunity to gain hands-on experience in the medical technology field ; Tentative Program Dates: 30 November 2026 – 5 Ma… »
- **Intern - Data, Analytics & AI** — Zimmer Biomet · deadline 2026-09-25 · score 68 · [annonce](https://au.indeed.com/viewjob?jk=3e320920e64c849d)
  - ⚠ Niveau d'études : dernière année de bachelor minimum — « We welcome applications from students who have recently completed or are entering the final year of their studies »
  - ⚠ Engagement : temps plein · début 2026-11 — « 12 working weeks ; Tentative Program Dates: 30 November 2026 – 5 March 2027 (12 working weeks) ; Tentative Program Dates: 30 November 2026 … »
- **Software Developer (Co-op)** — Zaber Technologies · deadline 2026-09-26 · score 78 · [annonce](https://ca.indeed.com/viewjob?jk=b389cf7065cae824)
  - ⚠ Engagement : temps plein · 8 mois · début 2027-01 — « This role is primarily on site with some flexibility for working from home ; Length of position: 8 months preferred ; Start Date: January 4… »
- **Embedded Software Developer (Co-op)** — Zaber Technologies · deadline 2026-09-26 · score 82 · [annonce](https://ca.indeed.com/viewjob?jk=39332524d68467c5)
  - ⚠ Engagement : temps plein · 8 mois · début 2027-01 — « Length of position: 8 months preferred ; Length of position: 8 months preferred ; Start Date: January 4, 2027 »
- **Mechanical Engineering Placement (12 months)** — Airbus · deadline 2026-09-27 · score 11 · [annonce](https://uk.indeed.com/viewjob?jk=60c161b96dd09ee6)
  - ⚠ Engagement : temps plein · 12 mois · début 2027-07 — « 37 hours per week ; Duration : 12 months ; Start date: 19 July 2027 »
- **Electrical System Digital Transformation Placement (12 months)** — Airbus · deadline 2026-09-27 · score 76 · [annonce](https://uk.indeed.com/viewjob?jk=24b2e29de521b395)
  - ⚠ Engagement : temps plein · 12 mois · début 2027-07 — « 37 hours per week ; Duration : 12 months ; Start date: 19 July 2027 »
- **Software Developer Placement (13 months)** — Airbus · deadline 2026-09-27 · score 72 · [annonce](https://uk.indeed.com/viewjob?jk=cb322869485ad584)
  - ⚠ Engagement : temps plein · 13 mois · début 2027-07 — « 37 hours per week ; Duration : 13 months ; Start date: 19 July 2027 »
- **Space Software Engineering Placement (12 months)** — Airbus · deadline 2026-09-27 · score 74 · [annonce](https://uk.indeed.com/viewjob?jk=27ab499d20430a22)
  - ⚠ Engagement : temps plein · 12 mois · début 2027-07 — « 37 hours per week ; Duration: 12 months ; Start date: 19 July 2027 »
- **Thermal Engineering Placement (12 months)** — Airbus · deadline 2026-09-27 · score 58 · [annonce](https://uk.indeed.com/viewjob?jk=c916abfcdf8bf518)
  - ⚠ Engagement : temps plein · 12 mois · début 2027-07 — « 37 hours per week ; Duration : 12 months ; Start date: 19 July 2027 »
- **Internship \| Smart surveillance: AI-Based Suspicious Behaviour Detection** — TNO · deadline 2026-09-27 · score 76 · [annonce](https://nl.indeed.com/viewjob?jk=522b136704860473)
  - ⚠ Niveau d'études : master minimum — « You are in the final stages of a master's degree in Artificial Intelligence, Computer Science, Robotics, Data Science, or a related field. »
- **2027 Technology Cyber & Security Summer Internship Program Whippany** — Barclays · deadline 2026-09-28 · score 81 · [annonce](https://www.indeed.com/viewjob?jk=0bbc87cb3b582800)
  - ⚠ Niveau d'études : dernière année de bachelor minimum — « you must be graduating between December 2027 and June 2028 »
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Barclays will not offer or consider offering sponsorship for work visas or offer any employment-based immigration sponsorship for individua… »
- **2027 Technology Developer Summer Internship Program Whippany** — Barclays · deadline 2026-09-28 · score 76 · [annonce](https://www.indeed.com/viewjob?jk=f4f497b366cab3d9)
  - ⚠ Niveau d'études : dernière année de bachelor minimum — « you must be graduating between December 2027 and June 2028 »
- **Cybersecurity Specialist Internationale Samenwerking** — Nationaal Cyber Security Centrum (NCSC) · deadline 2026-09-28 · score 49 · [annonce](https://nl.indeed.com/viewjob?jk=ab917d366a7cfa37)
  - ⚠ Engagement : temps plein · 12 mois — « 32 - 36 uur ; 12 maanden »
- **Biotech Intern (m/f/d)** — Givaudan · deadline 2026-09-30 · score 30 · [annonce](https://ch.indeed.com/viewjob?jk=443dc41506b00e13)
  - ⚠ Engagement : temps plein · 12 mois — « 40 hour working week ; This internship is for a period of 12 months »
- **Graduate Intern** — Dell Technologies · deadline 2026-09-30 · score 48 · [annonce](https://sg.indeed.com/viewjob?jk=0b320ef75743954d)
  - ⚠ Niveau d'études : master minimum — « MBA Class of 2026 »
- **Summer 2027 Information Technology Intern** — Mutual of Omaha · deadline 2026-09-30 · score 55 · [annonce](https://www.indeed.com/viewjob?jk=7644535dd11125b6)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants for this position must not now, nor at any point in the future, require sponsorship for employment. »
- **Internship \| Teaching a Drone Where to Look for Better 3D Reconstructions** — TNO · deadline 2026-10-01 · score 79 · [annonce](https://nl.indeed.com/viewjob?jk=ea94feee81060950)
  - ⚠ Niveau d'études : master minimum — « This internship suits a student in a Master's programme like Artificial Intelligence, Computer Science, Robotics, or a related technical fi… »
- **BCG Platinion \| AI Tech Architect (Internship)** — Boston Consulting Group · deadline 2026-10-01 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=c25c9d4a670061aa)
  - ⚠ Niveau d'études : master minimum — « Master's degree in information technology, computer science, information systems, business management, engineering management or system con… »
- **Internship \| Learning to Chase Objects with a Drone VLA** — TNO · deadline 2026-10-01 · score 79 · [annonce](https://nl.indeed.com/viewjob?jk=f7c3938a48b4f94a)
  - ⚠ Niveau d'études : master minimum — « This internship suits a student in a Master's programme like Artificial Intelligence, Computer Science, Robotics, or a related technical fi… »
- **Software Engineer Co-op/Internship (Winter 2027)** — British Columbia Investment Management Corporation (BCI) · deadline 2026-10-01 · score 75 · [annonce](https://ca.indeed.com/viewjob?jk=3177a7bdfa9e4891)
  - ⚠ Engagement : temps plein · début 2027-01 — « All co-ops/internships will need to be completed in person at our Victoria office ; Work term: Winter 2027 (January to April) ; Work term: … »
  - ⚠ Droit au travail exigé sans sponsoring (Canada) — « You will need to be legally authorized to work in the country where this job is located. If you currently do not have authorization or if y… »
- **BCG Platinion \| AI Tech Consultant, Enterprise Solutions (Internship)** — Boston Consulting Group · deadline 2026-10-01 · score 71 · [annonce](https://www.indeed.com/viewjob?jk=316dde629808e275)
  - ⚠ Niveau d'études : master minimum — « Pursuing master's degree in business or a STEM field, with MIS or similar preferred »
- **Geo-Commerce Internship - Winter/Spring '27** — APCO Worldwide · deadline 2026-10-02 · score 26 · [annonce](https://www.indeed.com/viewjob?jk=66926b1999fe4b9f)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Requires US Work Authorization, unable to consider candidates with CPT/OPT/Post-OPT status »
- **Actuarial Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 18 · [annonce](https://www.indeed.com/viewjob?jk=d0238fdf76f28ef1)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) at an… »
- **12 Month University Industrial Placement Student: Computational Chemistry** — AstraZeneca · deadline 2026-10-02 · score 38 · [annonce](https://uk.indeed.com/viewjob?jk=b6f17a81106c639e)
  - ⚠ Engagement : temps plein · 12 mois — « 12 Month University Industrial Placement Student (UIPS): Computational Chemistry ; We are looking to recruit for a 12-Month Industrial Plac… »
- **Actuarial Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 38 · [annonce](https://www.indeed.com/viewjob?jk=2b2c42365393d909)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) at an… »
- **AI Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=10146fd82f776fdf)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) after… »
- **Tech Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=24cf5cfebd3d821f)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **AI Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 82 · [annonce](https://www.indeed.com/viewjob?jk=68f68e50911d2e63)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « The Intern Program is not eligible for work visa sponsorship. If you will require work visa sponsorship (e.g. H1-B following CPT/OPT) after… »
- **Sales Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 28 · [annonce](https://www.indeed.com/viewjob?jk=7df9b8c9671849da)
  - ⚠ Droit au travail exigé sans sponsoring — « Visa sponsorship is not available for internship positions. Applicants must be legally authorized to work in the country of employment with… »
- **Sales Intern \| 2027 Summer Internship Program** — Ignite Insurance Systems · deadline 2026-10-02 · score 15 · [annonce](https://www.indeed.com/viewjob?jk=39d01ed6efc31437)
  - ⚠ Droit au travail exigé sans sponsoring — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **Tech Intern \| 2027 Summer Internship Program** — Verisk · deadline 2026-10-02 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=9c8742fec3e1e98d)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be legally authorized to work in the country of employment without current or future employer sponsorship. Verisk does not … »
- **Velocity - DevOps Engineer- Capital Markets Internship/Co-op 12-16 Months - Winter 2027** — Scotiabank · deadline 2026-10-02 · score 78 · [annonce](https://ca.indeed.com/viewjob?jk=dd2e95699e5024fc)
  - ⚠ Engagement : temps plein · 12 mois — « Work Hours/Week: 37.5 ; 12-16 Months »
- **Winter 2027: WiSE AI Developer Co-op (4 months)** — CGI · deadline 2026-10-02 · score 81 · [annonce](https://ca.indeed.com/viewjob?jk=267f49d7ec171f7e)
  - ⚠ Engagement : 4 mois · début 2027-01 — « Work Term Length: 4 months ; Start Date: January 2027 »
- **Winter 2027: AI Developer Co-op (8 months)** — CGI · deadline 2026-10-02 · score 82 · [annonce](https://ca.indeed.com/viewjob?jk=4c8c413a10beae4b)
  - ⚠ Engagement : temps plein · 8 mois · début 2027-01 — « This is a hands-on, full-stack role ; Work Term Length: 8 months ; Start Date: January 2027 »
- **VCARB F1 Team - Industrial Placement Programme 2027/2028** — Red Bull · deadline 2026-10-04 · score 71 · [annonce](https://uk.indeed.com/viewjob?jk=b4f0f7756a1aaf75)
  - ⚠ Engagement : temps plein · 13 mois · début 2027-07 — « This is a 13-months placement opportunity ; This is a 13-months placement opportunity, starting in July 2027 in Milton Keynes (UK). ; start… »
- **Intern, Naval Architecture - 4 Months** — Seaspan ULC · deadline 2026-10-04 · score 8 · [annonce](https://ca.indeed.com/viewjob?jk=224ba5ffb7ff803d)
  - ⚠ Droit au travail exigé sans sponsoring (Canada) — « Be eligible to meet the criteria for Reliability and Controlled Goods Security Clearance. »
- **Manufacturing Engineering Co-op (Onsite) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 40 · [annonce](https://ca.indeed.com/viewjob?jk=da6eaad337639e87)
  - ⚠ Engagement : temps plein · début 2027-01 — « onsite work arrangement, located in Burnaby, BC ; Term: January 2027 »
- **Equipment Engineering Co-op (Hybrid) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 35 · [annonce](https://ca.indeed.com/viewjob?jk=c461d6ed68590cca)
  - ⚠ Engagement : temps plein · 8 mois · début 2027-01 — « Co-op/Intern term experience ; Duration: 8 months ; Term: January 2027 »
- **Software Engineering Co-op (Hybrid) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 84 · [annonce](https://ca.indeed.com/viewjob?jk=6aaf24609b90dacd)
  - ⚠ Engagement : 8 mois · début 2027-01 — « Duration: 8 months ; Term: January 2027 »
- **Software Developer Co-op (Hybrid) - January 2027** — Kardium Inc. · deadline 2026-10-05 · score 85 · [annonce](https://ca.indeed.com/viewjob?jk=1c5cd03a3c21c392)
  - ⚠ Engagement : 8 mois · début 2027-01 — « Term: January 2027 Duration: 8 months ; Term: January 2027 »
- **AI Engineer Internship \| Undergraduate or Graduate - Summer 2027** — Endeavor · deadline 2026-10-07 · score 92 · [annonce](https://www.indeed.com/viewjob?jk=3e118bd96b186a6c)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Must be legally eligible to work in the U.S. We will not be able to interview or select candidates without valid U.S. work authorization fo… »
- **University Co-Op Student - Distribution Operations Management - 12 months - Winter 2027 - Markham** — Hydro One · deadline 2026-10-12 · score 65 · [annonce](https://ca.indeed.com/viewjob?jk=c0326a46376c3398)
  - ⚠ Droit au travail exigé sans sponsoring (Canada) — « If you are an international student, please ensure you have obtained a proper work permit and a Social Insurance Number (SIN). »
- **R&D Global Research Internship - Taste The Future Program Reading, UK** — Mondelēz International · deadline 2026-10-12 · score 32 · [annonce](https://uk.indeed.com/viewjob?jk=8e135609a684256f)
  - ⚠ Droit au travail exigé sans sponsoring (Royaume-Uni) — « have the right to work in the UK »
  - ⚠ Engagement : 12 mois — « Our R&D Internships - Taste The Future Program UK are 12 months long (although some roles have the flexibility to be shorter) »
- **On-Site Service Engineer, 3rd Shift** — Labcorp · deadline 2026-10-15 · score 10 · [annonce](https://www.indeed.com/viewjob?jk=11b9a2cf9f02a570)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « This position requires permanent authorization to work in the United States without employer sponsorship now or in the future. Sponsorship … »
- **Women in Trading and Technology Internship (WiTTI) – Winter 2027** — Hudson River Trading · deadline 2026-10-16 · score 88 · [annonce](https://www.hudsonrivertrading.com/careers/job/?gh_jid=8188637)
  - ⚠ Engagement : temps plein · début 2027-01 — « You are a full-time undergraduate student ; This program begins on January 4, 2027 »
- **Ingénieur·e Plateforme – CDD 12 mois** — Institut Mines-Télécom · deadline 2026-10-16 · score 71 · [annonce](https://fr.indeed.com/viewjob?jk=7a335debfd4813a1)
  - ⚠ Engagement : temps plein · 12 mois — « CDD de 12 mois ; CDD de 12 mois »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 79 · [annonce](https://ch.indeed.com/viewjob?jk=d6c3bda301294405)
  - ⚠ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Quantitative Developer (Alpha Research Team) - GAM, Summer 2027 (Co-op/Internship) - 12 months** — BMO Financial Group · deadline 2026-10-23 · score 75 · [annonce](https://ca.indeed.com/viewjob?jk=ac70fd8511390e48)
  - ⚠ Engagement : temps plein · 12 mois — « 12-month co-op placement ; 12-month co-op placement »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 91 · [annonce](https://fr.indeed.com/viewjob?jk=de8f87da57c2f9b5)
  - ⚠ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 89 · [annonce](https://ie.indeed.com/viewjob?jk=f5c614bea99f505a)
  - ⚠ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **Software Engineering, Site Reliability Engineering BS/MS Intern, 2027** — Google · deadline 2026-10-23 · score 89 · [annonce](https://se.indeed.com/viewjob?jk=b89952e0586e271d)
  - ⚠ Droit au travail exigé sans sponsoring — « Individuals applying for this position will not be eligible for immigration sponsorship. »
- **12-Month Work Placement - Building Structures Engineer** — Arcadis · deadline 2026-11-06 · score 8 · [annonce](https://uk.indeed.com/viewjob?jk=da998bd87556ce43)
  - ⚠ Engagement : temps plein · 12 mois — « Our paid Intern & Placement programme ; 12-month placement »
- **2027 Guardian Summer Intern, Digital & Technology, Cybersecurity** — Guardian Life · deadline 2026-11-13 · score 76 · [annonce](https://www.indeed.com/viewjob?jk=185df589ed9113a8)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Guardian Life is not currently or in the foreseeable future sponsoring employment-based visas (e.g., such as an H-1B). In order to be a suc… »
- **2027 Guardian Summer Intern, Digital & Technology – Data Engineering** — Guardian Life · deadline 2026-11-13 · score 85 · [annonce](https://www.indeed.com/viewjob?jk=2e21ceef6d890dd6)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »
- **2027 Guardian Summer Intern, Digital & Technology - Application Development** — Guardian Life · deadline 2026-11-13 · score 75 · [annonce](https://www.indeed.com/viewjob?jk=5f056e9d660155ca)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »
- **Broadridge Summer 2027 Technology Internship Program** — Broadridge · deadline 2026-11-13 · score 84 · [annonce](https://www.indeed.com/viewjob?jk=ee1d1a632f8bf56a)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « For this opportunity Broadridge will only consider candidates who are presently authorized to work in the United States and who will not re… »
- **2027 Guardian Summer Intern, Digital & Technology – AI & Machine Learning** — Guardian Life · deadline 2026-11-13 · score 73 · [annonce](https://www.indeed.com/viewjob?jk=6d887685ff9e87d6)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « Applicants must be eligible to work in the U.S. without company sponsorship, now or in the future, for employment-based work authorization.… »
- **Software Engineering Internship - San Francisco** — Samsara · deadline 2026-11-26 · score 84 · [annonce](https://www.samsara.com/company/careers/roles/8082091?gh_jid=8082091)
  - ⚠ Droit au travail exigé sans sponsoring (États-Unis) — « All offers of employment are contingent upon an individual's ability to secure and maintain the legal right to work at the company and in t… »

## Méthode et garanties

- Extraction : `scraper/requirements.py`, CLI Claude Code locale (abonnement, aucun appel facturé), une annonce par appel, schéma fixe (niveau, inscription, durée, fenêtre de début, engagement, langages, domaines, outils, documents, langues). Chaque exigence dure sans citation retrouvée mot pour mot dans l'annonce est jetée ; un champ absent reste null.
- Verdict et statuts : `scraper/fit.py`, déterministe, testé, contre `scraper/me.yaml`. Éligibilité et compétences sont deux sorties séparées ; aucune n'écrit dans `score`.
- Régénérer : `cd scraper && uv run python requirements_report.py` ; élargir le périmètre : `uv run python requirements.py --days 90 --kind all`.
