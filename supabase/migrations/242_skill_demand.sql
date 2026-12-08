-- =============================================================================
-- 242 — Compétences demandées par les offres (08/12/2026, chantier « competences-demandees »,
-- plan `docs/plans/competences-demandees.md` ; vocabulaire : CONTEXT.md › Leviers).
--
-- Pour une Fiche cible (« AI Engineer »), ce que demandent les OFFRES RÉELLES de Kairo :
--
--   job_skill              le vocabulaire des compétences lues dans les offres : une clé, un libellé,
--                          une famille et un motif (expression régulière sur le texte en minuscules,
--                          ses autres noms compris : « LLMs », « large language models » → llm ;
--                          « k8s » → kubernetes). Clés alignées sur celles des questions (python,
--                          c++, sql, react…) pour se comparer à Mes compétences. Aucune IA.
--   opportunity_skill      la lecture d'une offre : les mots de son titre normalisés (pour la règle
--                          des Offres du rôle, index GIN) et les compétences que son titre ou son
--                          texte nomment, avec l'empreinte du vocabulaire qui l'a lue. Tenue par un
--                          déclencheur (titre ou texte changé) et rattrapée par
--                          `opportunity_skill_refresh(limite)` (scan quotidien, cron.py) : une
--                          offre jamais lue, ou lue par un autre vocabulaire, est relue. Jamais de
--                          lecture des descriptions à la demande d'un compte.
--   skill_demand(rôle, fiche?)          les Offres du rôle, le nombre d'offres par compétence
--                                       (une fois par offre), les Compétences acquises et la
--                                       Prochaine compétence ;
--   skill_demand_offers(rôle, compétence?, limite)   les offres elles-mêmes (au clic).
--
-- Règle des Offres du rôle : les mots du rôle ⊆ les mots du titre, après la MÊME normalisation
-- des deux côtés (`title_words`) ; années et niveaux (stage, intern, junior…) ne comptent pas.
-- Offres que le compte voit (même règle que `my_opportunity`), ouvertes, hors doublons.
--
-- CONFIDENTIALITÉ : `opportunity_skill` n'est lisible par aucun compte (comme le catalogue brut,
-- elle porterait des offres réservées au propriétaire) : seules les deux fonctions la lisent, au
-- compte de l'appelant, verrou du paywall compris. Elles ne font que lire (vue « voir comme »
-- de la 241 comprise). Mes compétences, CV et fiche : ceux de l'appelant seulement.
--
-- Mesure (prod, lecture seule, 08/12) : 1 965 offres lues en 0,82 s (0,4 ms par offre).
-- Suppose : 030 (kairo_owner_id), 091 (duplicate_of), 125 (expired_at), 165 (cv_line), 221-222
-- (skill_post), 224-227 (Mes compétences), 241 (kairo_has_access). ADDITIVE : deux tables, des
-- fonctions, un déclencheur. Le rattrapage des 43 000 offres se fait par le scan (ou à la main :
-- `select public.opportunity_skill_refresh(50000)` en service_role, ~20 s).
-- Retour arrière : supabase/rollback/242_skill_demand_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Le vocabulaire
-- -----------------------------------------------------------------------------
create table if not exists public.job_skill (
  key      text primary key constraint job_skill_key_check check (key ~ '^[a-z0-9][a-z0-9+#.-]{0,39}$'),
  label    text not null constraint job_skill_label_check check (btrim(label) <> '' and char_length(label) <= 60),
  family   text not null constraint job_skill_family_check
           check (family in ('langages', 'données', 'maths', 'ia', 'infra', 'web', 'fondamentaux', 'systèmes', 'finance', 'pratiques')),
  -- Sur le texte en minuscules, sans groupe capturant (une clé = un groupe de l'expression complète).
  pattern  text not null constraint job_skill_pattern_check check (btrim(pattern) <> '' and pattern !~ '\((?!\?)')
);

-- Lu par les fonctions ci-dessous seulement (aucun compte en direct : pas de politique).
alter table public.job_skill enable row level security;
revoke all on public.job_skill from public, anon, authenticated, service_role;

comment on table public.job_skill is 'Vocabulaire des compétences lues dans les offres (242) : clé, libellé, famille, motif (minuscules, alias compris).';

insert into public.job_skill (key, label, family, pattern) values
  ('python', 'Python', 'langages', 'python'),
  ('c++', 'C++', 'langages', 'c\+\+|cpp'),
  ('c', 'C', 'langages', 'c(?=/c\+\+|,? (?:and|or|et|ou) c\+\+)|(?:langage|programming in|programmation en) c(?![a-z0-9+#])|c programming'),
  ('java', 'Java', 'langages', 'java(?!script)'),
  ('javascript', 'JavaScript', 'langages', 'javascript|node\.?js|ecmascript'),
  ('typescript', 'TypeScript', 'langages', 'typescript'),
  ('go', 'Go', 'langages', 'golang|go(?= (?:language|programming|developer|engineer))|(?<=(?:python|java|rust|c\+\+|typescript|kotlin|scala)(?:, | or | and |/))go(?![a-z0-9+#])|go(?=(?:, | or | and |/)(?:python|java|rust|c\+\+|typescript|kotlin|scala)(?![a-z]))'),
  ('rust', 'Rust', 'langages', 'rust'),
  ('c#', 'C# / .NET', 'langages', 'c#|asp\.net|\.net|dotnet'),
  ('kotlin', 'Kotlin', 'langages', 'kotlin'),
  ('scala', 'Scala', 'langages', 'scala'),
  ('r', 'R', 'langages', 'rstudio|r (?:programming|language)|(?<=(?:python|sql|matlab|stata)(?:, | or | and |/))r(?![a-z0-9+#.])|r(?=(?:, | or | and |/)(?:python|sql|matlab|stata)(?![a-z]))'),
  ('matlab', 'MATLAB', 'langages', 'matlab'),
  ('php', 'PHP', 'langages', 'php'),
  ('sql', 'SQL', 'données', 'sql|postgres(?:ql)?|mysql|sqlite|t-sql|pl/sql'),
  ('nosql', 'NoSQL', 'données', 'nosql|mongodb|cassandra|dynamodb'),
  ('redis', 'Redis', 'données', 'redis'),
  ('elasticsearch', 'Elasticsearch', 'données', 'elastic ?search|opensearch'),
  ('spark', 'Spark', 'données', 'apache spark|pyspark|spark(?=,|/| or | and | sql| streaming)|(?<=(?:, |/|and |or ))spark'),
  ('kafka', 'Kafka', 'données', 'kafka'),
  ('airflow', 'Airflow', 'données', 'airflow'),
  ('dbt', 'dbt', 'données', 'dbt'),
  ('etl', 'Pipelines de données (ETL)', 'données', 'etl|elt|data pipelines?|pipelines? de donn[eé]es'),
  ('snowflake', 'Snowflake', 'données', 'snowflake'),
  ('bigquery', 'BigQuery', 'données', 'bigquery|big query'),
  ('databricks', 'Databricks', 'données', 'databricks'),
  ('big-data', 'Big data (Hadoop)', 'données', 'big data|hadoop'),
  ('pandas', 'pandas', 'données', 'pandas'),
  ('numpy', 'NumPy', 'données', 'numpy'),
  ('data-visualization', 'Visualisation de données', 'données', 'data visuali[sz]ation|tableau (?:software|desktop|server)|power ?bi|looker'),
  ('excel', 'Excel', 'données', 'ms excel|microsoft excel|excel/vba|vba|advanced excel|excel skills|(?:proficien\w*|expertise|experience) (?:in|with) excel'),
  ('statistics', 'Statistiques', 'maths', 'statistics|statistical|statistiques?'),
  ('probability', 'Probabilités', 'maths', 'probabilit(?:y|ies|e|es|é|és)'),
  ('linear-algebra', 'Algèbre linéaire', 'maths', 'linear algebra|alg[eè]bre lin[eé]aire'),
  ('stochastic-calculus', 'Calcul stochastique', 'maths', 'stochastic (?:calculus|processes)|calcul stochastique'),
  ('time-series', 'Séries temporelles', 'maths', 'time[- ]series|s[eé]ries? temporelles?'),
  ('ml', 'Machine learning', 'ia', 'machine[- ]learning|ml|apprentissage automatique'),
  ('deep-learning', 'Deep learning', 'ia', 'deep[- ]learning|neural networks?|r[eé]seaux de neurones'),
  ('llm', 'LLM', 'ia', 'llms?|large language models?'),
  ('genai', 'IA générative', 'ia', 'generative ai|gen ?ai|ia g[eé]n[eé]rative'),
  ('rag', 'RAG', 'ia', 'rag|retrieval[- ]augmented'),
  ('agents', 'Agents IA (outils)', 'ia', 'ai agents?|llm agents?|agentic|multi[- ]agents?|autonomous agents?|function calling|tool calling|tool use'),
  ('prompt-engineering', 'Prompt engineering', 'ia', 'prompt engineering|prompting|prompt design'),
  ('evals', 'Évaluation de LLM (evals)', 'ia', 'evals|llm[- ]evaluation|evaluation (?:harness|frameworks?)|offline evaluation'),
  ('fine-tuning', 'Fine-tuning', 'ia', 'fine[- ]?tun(?:e|es|ed|ing)|lora|qlora|peft'),
  ('rlhf', 'RLHF', 'ia', 'rlhf|reinforcement learning from human feedback'),
  ('reinforcement-learning', 'Apprentissage par renforcement', 'ia', 'reinforcement learning|deep rl|apprentissage par renforcement'),
  ('transformers', 'Transformers', 'ia', 'transformers?'),
  ('hugging-face', 'Hugging Face', 'ia', 'hugging ?face'),
  ('pytorch', 'PyTorch', 'ia', 'py ?torch'),
  ('tensorflow', 'TensorFlow', 'ia', 'tensorflow|keras'),
  ('jax', 'JAX', 'ia', 'jax'),
  ('scikit-learn', 'scikit-learn', 'ia', 'scikit[- ]learn|sklearn'),
  ('nlp', 'Traitement du langage (NLP)', 'ia', 'nlp|natural language processing|traitement (?:automatique )?du langage'),
  ('computer-vision', 'Vision par ordinateur', 'ia', 'computer vision|opencv|vision par ordinateur'),
  ('multimodal', 'Multimodal', 'ia', 'multi-?modal|vision[- ]language'),
  ('diffusion', 'Modèles de diffusion', 'ia', 'diffusion models?|stable diffusion'),
  ('speech', 'Parole (ASR, TTS)', 'ia', 'speech recognition|asr|text[- ]to[- ]speech|tts'),
  ('recommender-systems', 'Systèmes de recommandation', 'ia', 'recommend(?:er|ation) systems?|recsys'),
  ('information-retrieval', 'Recherche d''information', 'ia', 'information retrieval|search ranking|learning to rank|semantic search'),
  ('embeddings', 'Embeddings', 'ia', 'embeddings?'),
  ('vector-db', 'Bases vectorielles', 'ia', 'vector (?:databases?|db|stores?|search)|pinecone|weaviate|qdrant|milvus|pgvector|faiss|chromadb'),
  ('langchain', 'LangChain / LlamaIndex', 'ia', 'langchain|langgraph|llama ?index'),
  ('llm-apis', 'API de LLM (OpenAI, Anthropic…)', 'ia', 'openai|anthropic|gpt-?[345]o?|(?:llm|gemini|claude) apis?'),
  ('mcp', 'MCP (Model Context Protocol)', 'ia', 'model context protocol|mcp'),
  ('mlops', 'MLOps', 'ia', 'ml ?ops|llm ?ops|model serving|mlflow|kubeflow'),
  ('cuda', 'CUDA', 'ia', 'cuda'),
  ('triton', 'Triton', 'ia', 'triton'),
  ('gpu', 'GPU', 'ia', 'gpus?'),
  ('distributed-training', 'Entraînement distribué', 'ia', 'distributed training|deepspeed|fsdp|megatron'),
  ('inference-optimization', 'Optimisation de l''inférence', 'ia', 'vllm|tensorrt|onnx|quantization|quantisation|inference optimi[sz]ation|model compression'),
  ('aws', 'AWS', 'infra', 'aws|amazon web services|sagemaker'),
  ('gcp', 'Google Cloud', 'infra', 'gcp|google cloud|vertex ai'),
  ('azure', 'Azure', 'infra', 'azure'),
  ('docker', 'Docker', 'infra', 'docker|containeri[sz]\w*'),
  ('kubernetes', 'Kubernetes', 'infra', 'kubernetes|k8s'),
  ('terraform', 'Terraform (IaC)', 'infra', 'terraform|pulumi|infrastructure[- ]as[- ]code'),
  ('ci-cd', 'CI/CD', 'infra', 'ci/cd|ci ?cd|continuous (?:integration|delivery|deployment)|github actions|gitlab ci|jenkins'),
  ('linux', 'Linux', 'infra', 'linux|unix|bash|shell scripting'),
  ('git', 'Git', 'infra', 'git|github|gitlab'),
  ('microservices', 'Microservices', 'infra', 'micro-?services?'),
  ('distributed-systems', 'Systèmes distribués', 'infra', 'distributed (?:systems?|computing)|syst[eè]mes? distribu[eé]s'),
  ('system-design', 'System design', 'infra', 'system design|systems design|software architecture|scalable (?:systems|architecture)'),
  ('api', 'API / REST', 'web', 'apis?|rest(?:ful)?(?= api)|graphql|grpc'),
  ('fastapi', 'FastAPI', 'web', 'fastapi'),
  ('django', 'Django', 'web', 'django'),
  ('flask', 'Flask', 'web', 'flask'),
  ('react', 'React', 'web', 'react\.?js|next\.?js|react(?=\s*(?:native|hooks?|query|router|components?|developers?|engineers?|front|apps?|ui|[\x28\x29,/;]|\.(?:\s|$)|$)|\s+(?:and|or|&)\s)|(?<=(?:[,/\x28]|and |or |& ) ?)react'),
  ('vue', 'Vue', 'web', 'vue\.?js|vuejs|vue 3|nuxt(?:\.?js)?'),
  ('angular', 'Angular', 'web', 'angular'),
  ('html-css', 'HTML / CSS', 'web', 'html5?|css3?'),
  ('mobile', 'Mobile (iOS, Android)', 'web', 'ios|android|react native|flutter|swiftui'),
  ('algorithms', 'Algorithmes', 'fondamentaux', 'algorithms?|algorithmique'),
  ('data-structures', 'Structures de données', 'fondamentaux', 'data structures?|structures de donn[eé]es'),
  ('oop', 'Programmation objet', 'fondamentaux', 'object[- ]oriented|oop|orient[eé]e? objet'),
  ('testing', 'Tests', 'fondamentaux', 'unit test\w*|test[- ]driven|tdd|pytest|integration tests?'),
  ('multithreading', 'Multithreading', 'systèmes', 'multi-?thread\w*|concurren(?:cy|t)|lock-?free'),
  ('networking', 'Réseau (TCP/IP)', 'systèmes', 'tcp(?:/ip)?|udp|network programming|sockets?'),
  ('low-latency', 'Faible latence', 'systèmes', 'low[- ]latency|latency[- ]sensitive|faible latence'),
  ('embedded', 'Systèmes embarqués', 'systèmes', 'embedded (?:systems?|software)|firmware|rtos|microcontr[oô]l\w*|syst[eè]mes? embarqu[eé]s'),
  ('fpga', 'FPGA / Verilog', 'systèmes', 'fpga|verilog|vhdl'),
  ('market-microstructure', 'Microstructure de marché', 'finance', 'market microstructure|order books?|market[- ]making'),
  ('derivatives-pricing', 'Pricing de dérivés', 'finance', 'options pricing|derivatives pricing|black[- ]scholes|option pricing'),
  ('ab-testing', 'A/B testing', 'données', 'a/b test\w*|ab testing|experimentation platforms?'),
  ('agile', 'Agile / Scrum', 'pratiques', 'agile|scrum')
on conflict (key) do update
  set label = excluded.label, family = excluded.family, pattern = excluded.pattern;

-- L'expression complète : un groupe par clé, dans l'ordre des clés ; un mot entier seulement.
-- L'empreinte change avec le vocabulaire ET la normalisation des titres (suffixe « t1 ») :
-- une offre lue par une autre empreinte est relue par le rattrapage.
create or replace function public.job_skill_vocab(out re text, out keys text[], out fp text)
language sql
stable
set search_path = ''
as $$
  select r.re, r.keys, md5(r.re) || ':t1'
  from (
    select '(?<![a-z0-9+#])(?:' || string_agg('(' || s.pattern || ')', '|' order by s.key) || ')(?![a-z0-9+#])' as re,
           array_agg(s.key order by s.key) as keys
    from public.job_skill s
  ) r
$$;

-- Les compétences du vocabulaire qu'un texte nomme (clés triées, sans doublon).
create or replace function public.job_skills_in(p_text text) returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array(
    select distinct v.keys[u.i]
    from public.job_skill_vocab() v,
         regexp_matches(lower(coalesce(p_text, '')), v.re, 'g') m,
         unnest(m) with ordinality u(hit, i)
    where u.hit is not null
    order by 1
  ), '{}')
$$;

-- Les compétences qu'un NOM désigne (sujet de Mes compétences, libellé d'une fiche) : le texte lu
-- par le dictionnaire, plus la clé ou le libellé exacts (« Go », « R », « Spark » seuls, que leurs
-- motifs ne lisent qu'en contexte dans une annonce).
create or replace function public.job_skill_keys(p_name text) returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array(
    select k from unnest(public.job_skills_in(p_name)) k
    union
    select s.key from public.job_skill s
    where s.key = lower(btrim(coalesce(p_name, ''))) or lower(s.label) = lower(btrim(coalesce(p_name, '')))
    order by 1
  ), '{}')
$$;

-- -----------------------------------------------------------------------------
-- Les mots d'un titre (ou d'un rôle) : minuscules sans accents, expressions ramenées à un mot
-- (« machine learning » → ml, « artificial intelligence » / « IA » → ai, « large language model »
-- → llm), synonymes (« ingénieur », « engineering » → engineer…), pluriel retiré ; sans années,
-- sans niveaux (stage, intern, junior, senior…) ni petits mots.
-- -----------------------------------------------------------------------------
create or replace function public.title_words(p_text text) returns text[]
language sql
immutable
set search_path = ''
as $$
  with t as (
    select translate(lower(coalesce(p_text, '')),
                     'àáâäãåçèéêëìíîïñòóôöõùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy') as s
  ), p as (
    select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
             t.s,
             '\m(?:artificial[- ]intelligence|intelligence artificielle)\M', ' ai ', 'g'),
             '\m(?:generative[- ]ai|gen[- ]?ai)\M', ' genai ai ', 'g'),
             '\m(?:machine[- ]learning|apprentissage automatique)\M', ' ml ', 'g'),
             '\mlarge[- ]language[- ]models?\M', ' llm ', 'g'),
             '\mia\M', ' ai ', 'g'),
             '\mai/ml\M', ' ai ml ', 'g') as s
    from t
  ), w as (
    select x.word, x.n
    from p, regexp_split_to_table(p.s, '[^a-z0-9+#]+') with ordinality x(word, n)
    where x.word <> ''
  ), syn as (
    select w.n,
           case
             when w.word ~ '^(?:engineers?|engineering|ingenieure?s?)$' then 'engineer'
             when w.word ~ '^(?:developers?|developpeur(?:se)?s?|devs?)$' then 'developer'
             when w.word ~ '^(?:researchers?|research|chercheur(?:se)?s?|recherche)$' then 'researcher'
             when w.word ~ '^(?:quants?|quantitative)$' then 'quant'
             when w.word ~ '^llms?$' then 'llm'
             when w.word ~ '^(?:donnees)$' then 'data'
             when w.word ~ '^(?:logiciels?)$' then 'software'
             when char_length(w.word) > 3 and w.word ~ '[^s]s$' then left(w.word, -1)
             else w.word
           end as word
    from w
  )
  select coalesce(array(
    select s.word from syn s
    where s.word !~ '^(?:19|20)[0-9]{2}$'
      and s.word not in (
        -- niveaux et formes du contrat
        'stage', 'stagiaire', 'intern', 'internship', 'alternance', 'alternant', 'apprenti', 'apprentice',
        'apprenticeship', 'working', 'student', 'werkstudent', 'praktikum', 'praktikant', 'junior', 'jr',
        'senior', 'sr', 'graduate', 'grad', 'new', 'entry', 'level', 'lead', 'principal', 'staff', 'head',
        'i', 'ii', 'iii', 'iv', 'h', 'f', 'm', 'w', 'd', 'x', 'full', 'time', 'part', 'remote', 'hybrid',
        -- petits mots
        'the', 'of', 'and', 'for', 'in', 'at', 'a', 'an', 'to', 'on', 'with', 'or',
        'de', 'du', 'des', 'la', 'le', 'les', 'en', 'et', 'pour', 'un', 'une', 'l', 'au', 'aux')
    group by s.word
    order by min(s.n)
  ), '{}')
$$;

-- -----------------------------------------------------------------------------
-- La lecture des offres
-- -----------------------------------------------------------------------------
-- Hors des schémas sauvegardés (public, reseau : scripts/backup/dump.sh) et de la Data API : une
-- lecture recalculable (`opportunity_skill_refresh`, ~20 s) n'a rien à faire dans les sauvegardes
-- (egress). Pas de clé étrangère vers `opportunity` : la sauvegarde légère garde toute offre
-- qu'une clé étrangère vise (scripts/backup/scope.sql), une lecture de CHAQUE offre y mettrait
-- tout le catalogue. Une offre effacée emporte sa lecture (déclencheur `opportunity_skill_gone`).
-- Les lectures ci-dessus ne servent qu'aux fonctions de cette migration (aucun appel direct).
revoke all on function public.job_skill_vocab() from public, anon, authenticated;
revoke all on function public.job_skills_in(text) from public, anon, authenticated;
revoke all on function public.job_skill_keys(text) from public, anon, authenticated;
revoke all on function public.title_words(text) from public, anon, authenticated;

create schema if not exists kairo_private;

create table if not exists kairo_private.opportunity_skill (
  opportunity_id  uuid primary key,
  title_words     text[] not null default '{}',
  skills          text[] not null default '{}',
  vocab           text not null,
  read_at         timestamptz not null default now()
);
create index if not exists opportunity_skill_title_words on kairo_private.opportunity_skill using gin (title_words);
create index if not exists opportunity_skill_vocab on kairo_private.opportunity_skill (vocab);

alter table kairo_private.opportunity_skill enable row level security;
-- Aucune politique : aucun compte ne la lit en direct (seules les fonctions ci-dessous).
revoke all on kairo_private.opportunity_skill from public, anon, authenticated, service_role;

comment on table kairo_private.opportunity_skill is
  'Lecture d''une offre (242) : mots du titre normalisés, compétences nommées (vocabulaire job_skill), empreinte du vocabulaire. Lue par skill_demand* seulement.';

-- Lit une offre (ou la relit) : titre + texte, par le vocabulaire courant.
create or replace function public.opportunity_skill_read(p_id uuid, p_title text, p_description text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into kairo_private.opportunity_skill (opportunity_id, title_words, skills, vocab, read_at)
  values (p_id,
          public.title_words(p_title),
          public.job_skills_in(coalesce(p_title, '') || E'\n' || coalesce(p_description, '')),
          (select fp from public.job_skill_vocab()),
          now())
  on conflict (opportunity_id) do update
    set title_words = excluded.title_words, skills = excluded.skills,
        vocab = excluded.vocab, read_at = excluded.read_at
$$;
revoke all on function public.opportunity_skill_read(uuid, text, text) from public, anon, authenticated;

create or replace function public.opportunity_skill_touch() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.opportunity_skill_read(new.id, new.title, new.description);
  return null;
end;
$$;
revoke all on function public.opportunity_skill_touch() from public, anon, authenticated;

drop trigger if exists opportunity_skill_ins on public.opportunity;
create trigger opportunity_skill_ins after insert on public.opportunity
  for each row execute function public.opportunity_skill_touch();
-- Une mise à jour du scan réécrit souvent le même texte : relue seulement s'il a changé.
drop trigger if exists opportunity_skill_upd on public.opportunity;
create trigger opportunity_skill_upd after update of title, description on public.opportunity
  for each row
  when (old.title is distinct from new.title or old.description is distinct from new.description)
  execute function public.opportunity_skill_touch();

create or replace function public.opportunity_skill_drop() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from kairo_private.opportunity_skill s using gone g where s.opportunity_id = g.id;
  return null;
end;
$$;
revoke all on function public.opportunity_skill_drop() from public, anon, authenticated;

drop trigger if exists opportunity_skill_gone on public.opportunity;
create trigger opportunity_skill_gone after delete on public.opportunity
  referencing old table as gone
  for each statement execute function public.opportunity_skill_drop();

-- Rattrapage : les offres jamais lues ou lues par un autre vocabulaire, `p_limit` au plus.
-- Rend le nombre d'offres lues (0 = tout est à jour).
create or replace function public.opportunity_skill_refresh(p_limit int default 5000) returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fp text := (select fp from public.job_skill_vocab());
  v_n int := 0;
  r record;
begin
  for r in
    select o.id, o.title, o.description
    from public.opportunity o
    left join kairo_private.opportunity_skill s on s.opportunity_id = o.id
    where s.opportunity_id is null or s.vocab <> v_fp
    order by o.id
    limit greatest(least(coalesce(p_limit, 5000), 100000), 0)
  loop
    perform public.opportunity_skill_read(r.id, r.title, r.description);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.opportunity_skill_refresh(int) from public, anon, authenticated;
grant execute on function public.opportunity_skill_refresh(int) to service_role;

-- -----------------------------------------------------------------------------
-- Les Offres du rôle, au compte de l'appelant
-- -----------------------------------------------------------------------------
create or replace function public.skill_demand_role_offers(p_role text)
returns table (id uuid, skills text[], title text, company text, location text, kind text, posted_at timestamptz, scraped_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, s.skills, o.title, o.company, o.location, o.kind, o.posted_at, o.scraped_at
  from kairo_private.opportunity_skill s
  join public.opportunity o on o.id = s.opportunity_id
  where cardinality(public.title_words(p_role)) > 0
    and s.title_words @> public.title_words(p_role)
    and o.expired_at is null
    and o.duplicate_of is null
    and (o.added_by = (select auth.uid())
         or (o.added_by is null
             and (not o.owner_only or (select auth.uid()) = (select public.kairo_owner_id()))))
$$;
revoke all on function public.skill_demand_role_offers(text) from public, anon, authenticated;

-- Les mots du rôle tels que la personne les a écrits (ceux qui comptent dans la règle).
create or replace function public.skill_demand_role_shown(p_role text) returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(
    select x.tok
    from regexp_split_to_table(btrim(coalesce(p_role, '')), '[^[:alnum:]+#]+') with ordinality x(tok, n)
    where x.tok <> '' and cardinality(public.title_words(x.tok)) > 0
    order by x.n
  ), '{}')
$$;

revoke all on function public.skill_demand_role_shown(text) from public, anon, authenticated;

-- Les Compétences acquises de l'appelant : { clé : 'competences' | 'cv' }.
create or replace function public.skill_demand_held() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select k, 'competences' as src
    from public.subject_course c,
         unnest(public.job_skill_keys(c.subject) || public.job_skill_keys(c.label)) k
    where c.user_id = (select auth.uid())
      and c.kind = 'skill'
      and (btrim(c.body) <> ''
           or exists (select 1 from public.subject_course_entry e where e.user_id = c.user_id and e.subject = c.subject)
           or exists (select 1 from public.subject_cv_line l where l.user_id = c.user_id and l.subject = c.subject))
    union all
    select k, 'cv'
    from public.cv_line l, unnest(public.job_skills_in(l.text)) k
    where l.user_id = (select auth.uid()) and l.retired_at is null
  )
  select coalesce(jsonb_object_agg(k, src), '{}'::jsonb)
  from (select distinct on (k) k, src from mine order by k, src) d
$$;
revoke all on function public.skill_demand_held() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- La lecture d'un rôle
-- -----------------------------------------------------------------------------
create or replace function public.skill_demand(p_role text, p_post uuid default null) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := left(btrim(coalesce(p_role, '')), 120);
  v_total int;
  v_held jsonb;
  v_prio jsonb := '{}'::jsonb;
  v_skills jsonb;
  v_next jsonb;
  v_held_shown jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'skill_demand : compte requis' using errcode = '42501';
  end if;
  if not (select public.kairo_has_access()) then
    raise exception 'skill_demand : abonnement requis' using errcode = '42501';
  end if;

  v_held := public.skill_demand_held();

  -- La priorité de chaque compétence dans la fiche (la plus haute quand deux libellés visent la même clé).
  if p_post is not null then
    select coalesce(jsonb_object_agg(k, lvl), '{}'::jsonb) into v_prio
    from (
      select distinct on (k) k, (p.skill_priority ->> lab) as lvl
      from public.skill_post p,
           unnest(p.skills) lab,
           unnest(public.job_skill_keys(lab)) k
      where p.id = p_post and p.user_id = (select auth.uid())
        and (p.skill_priority ->> lab) in ('core', 'useful', 'bonus')
      order by k, array_position(array['core', 'useful', 'bonus'], p.skill_priority ->> lab)
    ) x;
  end if;

  with ro as (
    select * from public.skill_demand_role_offers(v_role)
  ), cnt as (
    select k as key, count(*)::int as n from ro, unnest(ro.skills) k group by k
  ), ranked as (
    select c.key, j.label, c.n,
           v_prio ->> c.key as priority,
           v_held ->> c.key as held,
           array_position(array['core', 'useful', 'bonus'], v_prio ->> c.key) as rank
    from cnt c
    join public.job_skill j on j.key = c.key
  )
  select
    (select count(*)::int from ro),
    coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'offers', t.n,
                                                  'priority', t.priority, 'held', t.held)
                               order by t.n desc, t.rank nulls last, t.key)
              from (select * from ranked r order by r.n desc, r.rank nulls last, r.key limit 30) t),
             '[]'::jsonb),
    (select jsonb_build_object('key', r.key, 'label', r.label, 'offers', r.n, 'priority', r.priority, 'basis', 'offers')
     from ranked r where r.held is null
     -- La feuille de route de la personne d'abord (une compétence que sa fiche priorise), puis
     -- les autres : « Git » ou « Agile », très cités partout, ne passent pas devant sa fiche.
     order by (r.priority is not null) desc, r.n desc, r.rank nulls last, r.key limit 1),
    (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
     from jsonb_each(v_held) e
     where v_prio ? e.key or exists (select 1 from cnt c where c.key = e.key))
  into v_total, v_skills, v_next, v_held_shown;

  -- Aucune offre du rôle (ou toutes acquises) : la première compétence indispensable, puis utile, de
  -- la fiche, non acquise — dite comme telle (`basis` = fiche, 0 offre).
  if v_next is null then
    select jsonb_build_object('key', j.key, 'label', j.label, 'offers', 0, 'priority', v_prio ->> j.key, 'basis', 'fiche')
    into v_next
    from public.job_skill j
    where v_prio ? j.key and v_prio ->> j.key in ('core', 'useful') and not v_held ? j.key
    order by array_position(array['core', 'useful'], v_prio ->> j.key), j.key
    limit 1;
  end if;

  return jsonb_build_object(
    'role', v_role,
    'words', to_jsonb(public.skill_demand_role_shown(v_role)),
    'offers', coalesce(v_total, 0),
    'skills', v_skills,
    'next', v_next,
    'held', v_held_shown
  );
end;
$$;
revoke all on function public.skill_demand(text, uuid) from public, anon;
grant execute on function public.skill_demand(text, uuid) to authenticated;

-- Les offres du rôle (qui nomment une compétence, au choix), les plus récentes d'abord.
create or replace function public.skill_demand_offers(p_role text, p_skill text default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if (select auth.uid()) is null or not (select public.kairo_has_access()) then
    raise exception 'skill_demand_offers : abonnement requis' using errcode = '42501';
  end if;
  with ro as (
    select * from public.skill_demand_role_offers(left(btrim(coalesce(p_role, '')), 120))
    where p_skill is null or p_skill = any(skills)
  )
  select jsonb_build_object(
    'total', (select count(*) from ro),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'company', company, 'location', location,
                                          'kind', kind, 'posted_at', posted_at)
                       order by coalesce(posted_at, scraped_at) desc nulls last, id)
      from (select * from ro order by coalesce(posted_at, scraped_at) desc nulls last, id
            limit greatest(least(coalesce(p_limit, 20), 50), 1)) t), '[]'::jsonb))
  into v_out;
  return v_out;
end;
$$;
revoke all on function public.skill_demand_offers(text, text, int) from public, anon;
grant execute on function public.skill_demand_offers(text, text, int) to authenticated;

notify pgrst, 'reload schema';
