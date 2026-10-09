# Kairo — app (Next.js)

[![CI](https://github.com/Benabens/kairo/actions/workflows/ci.yml/badge.svg)](https://github.com/Benabens/kairo/actions/workflows/ci.yml)

Poste de pilotage du CRM de carrière **Kairo** : une inbox d'opportunités
triées par score, un kanban de candidatures et une page « Aujourd'hui » qui
remonte échéances, relances et signaux à trier. Dark, dense, façon Linear,
pilotable au clavier (`j`/`k`, `s` wishlist, `e` ignorer, `↵` détail, `⌘K`).

Le scraper Python (`../scraper/`) alimente la base ; cette app ne fait que la
lire, la trier et y consigner tes décisions.

## Captures

| Aujourd'hui | Inbox | Pipeline |
|---|---|---|
| ![Aujourd'hui](../mockups/screens/claude-v3-aujourdhui.png) | ![Inbox](../mockups/screens/claude-v2-inbox.png) | ![Pipeline](../mockups/screens/claude-v3-pipeline.png) |

## Stack

- **Next.js 15** (App Router, React 19, TypeScript, Turbopack) · **Tailwind 4**
- **Supabase** : Postgres + Auth (**magic link** et Google) + RLS par compte
  (`authenticated` uniquement — la clé anon seule ne peut rien lire ;
  inscriptions fermées au 09/10 : un seul compte, `docs/TENANCY.md`)
- `sonner` (toasts), `cmdk` (palette ⌘K), `@dnd-kit` (kanban)
- Déploiement **Vercel**

## Lancer en local

```bash
npm install
npm run dev          # http://localhost:3000
```

Sans aucune variable d'environnement, l'app tourne sur des **fixtures**
(`src/lib/mock-data.ts`) : tout fonctionne, rien n'est écrit nulle part.

Avec Supabase, copie `.env.example` en `.env.local` :

| Variable | Rôle |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | projet Supabase |
| `ALLOWED_EMAIL` | seule adresse autorisée à se connecter (doublé d'un trigger en base) |
| `GITHUB_TOKEN` / `GITHUB_REPO` | optionnel — bouton « Scanner maintenant » (dispatch du workflow) |
| `DEV_SKIP_AUTH=true` | optionnel, **dev local uniquement** : saute le magic link. Inopérant en production et dès que l'hôte n'est pas `localhost` |

## Scripts

```bash
npm run dev      # serveur de dev (Turbopack)
npm run build    # build de production (celui de la CI)
npm run lint     # eslint
npx tsc --noEmit # types
```

## Structure

```
src/app/            routes App Router — (shell)/ = pages authentifiées, login/, auth/, api/scan
src/components/     today · inbox · pipeline (kanban) · modal (détail) · settings · shell (sidebar, ⌘K)
src/lib/data.ts     couche d'accès aux données (Supabase ou fixtures) — l'UI ne voit jamais le client
src/lib/store.tsx   store de session : mutations optimistes + écriture en base avec rollback/« Réessayer »
src/lib/types.ts    modèle (aligné sur supabase/migrations/)
```

Conventions : dark mode uniquement, tokens dans `globals.css`, aucune
dépendance UI lourde, accessibilité clavier partout.
