# Audit dépendances et CI — 2 octobre 2026

## Périmètre et méthode

Cet audit porte uniquement sur les manifests, lockfiles et contrôles CI. Aucune
base Supabase distante, aucun secret et aucune migration de production ne sont
utilisés. Les versions installées sont celles des lockfiles, via `npm ci` et
`uv sync --frozen`.

Les avis ont été recoupés avec les sources primaires accessibles : GitHub
Advisory Database / avis GitHub, changelogs des projets et métadonnées des
registres. Dans cet environnement, l'endpoint bulk officiel de `npm audit`
renvoie HTTP 403 ; ce contrôle doit donc être relancé dans un environnement qui
y a accès. Aucun `audit fix --force` n'a été employé.

Sources de versions et de procédure conservées pour rendre la vérification
reproductible : [release Next.js 15.5.26](https://github.com/vercel/next.js/releases/tag/v15.5.26),
[documentation officielle `npm audit`](https://docs.npmjs.com/cli/v11/commands/npm-audit/),
[documentation uv des contraintes](https://docs.astral.sh/uv/concepts/resolution/#dependency-constraints),
et index PyPI officiels de [cryptography](https://pypi.org/project/cryptography/),
[h2](https://pypi.org/project/h2/), [PyJWT](https://pypi.org/project/PyJWT/),
[soupsieve](https://pypi.org/project/soupsieve/) et
[urllib3](https://pypi.org/project/urllib3/).

## Correctifs minimaux

- Next.js et `eslint-config-next` restent strictement verrouillés en `15.5.26` ;
  le lockfile contient bien cette version, ce qui supprime la divergence entre
  manifest et installation locale constatée avant l'audit.
- `shadcn` est un outil de génération utilisé au développement, pas une
  dépendance du serveur : il passe en `devDependencies`. Ses dépendances de CLI
  ne font ainsi plus partie de l'arbre de production (`npm ci --omit=dev`).
- Le minimum de `python-jobspy` devient `1.1.82`. Les planchers de `[tool.uv]
  constraint-dependencies` sont les versions **corrigées** relevées par `pip-audit` le
  04/10/2026 (la première version de ce document posait comme planchers les versions
  signalées elles-mêmes : elle ne corrigeait rien). Le lock retient `cryptography 50.0.2`,
  `h2 4.4.1`, `PyJWT 2.15.1`, `soupsieve 2.10`, `urllib3 2.8.0` : 24 alertes → 2.
- `markdownify 0.13.1` reste imposé par `python-jobspy 1.1.82` (correctif en 0.14.1) :
  seule alerte Python résiduelle, à réévaluer quand JobSpy relâchera sa contrainte.
- npm (`npm audit --omit=dev`, 04/10) : `nanoid` et `sharp` corrigés par `npm audit fix` ;
  reste `postcss` embarqué par Next 15.5.26 (correctif = montée majeure de Next, non faite).
- `package-lock.json` et `uv.lock` sont régénérés depuis les manifests (`uv lock --check`
  passe ; les paquets de `shadcn` portent leur marqueur `dev`).

## CI reproductible et isolée

La CI utilise explicitement **Node.js 22**, **Python 3.12** et
**PostgreSQL 17**. Chaque
job possède un conteneur PostgreSQL vierge et indépendant. Il reçoit seulement
le stub local minimal `auth`, puis toutes les migrations versionnées.

Le job scraper exécute ainsi aussi les tests Python marqués SQL, qui ne sont
plus ignorés faute de `KAIRO_TEST_DB_URL`. Le job app lance désormais `npm test`
avant le typage, le lint et le build ; `inbox-view-sql.test.mts` utilise la même
base jetable. L'URL contient uniquement le mot de passe local du conteneur CI et
ne peut pointer vers Supabase production.

## Validation et limites

Commandes de référence :

```bash
cd app && npm ci && npm test && npx tsc --noEmit && npm run lint && npm run build
cd scraper && uv sync --frozen && uv run --frozen ruff check . && uv run --frozen pytest -q
cd app && npm audit --omit=dev
```

Les tests SQL complets exigent `psql` et un serveur PostgreSQL local. Ils sont
garantis dans GitHub Actions par le service PostgreSQL ; hors CI, le script
`scraper/tests/pg/embedded.sh` fournit la même initialisation. L'audit réseau
n'est pas considéré concluant tant que `npm audit --omit=dev` reste bloqué par
le proxy HTTP 403 de l'environnement d'exécution.
