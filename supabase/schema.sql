-- PlayEvent hébergé : comptes régisseurs et e-mails transférés.
-- À exécuter une fois dans Supabase → SQL Editor. Accès réservé au serveur (clé service_role).
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  token_hash text unique not null,
  nom text not null,
  email text,
  alias text unique not null,           -- ex. yann.serra.3fa2c1@in.playevent.fr
  google_email text,
  google_refresh text,                  -- jeton Google chiffré (AES-256-GCM)
  created_at timestamptz default now()
);
create table if not exists inbound_emails (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  message_id text,
  in_reply_to text,
  sender text, recipient text, subject text,
  date timestamptz default now(),
  snippet text, body_text text,
  attachments jsonb default '[]',
  raw_b64 text,
  created_at timestamptz default now(),
  unique (account_id, message_id)
);
create index if not exists inbound_by_account on inbound_emails(account_id, date desc);
alter table accounts enable row level security;
alter table inbound_emails enable row level security;
-- Aucune politique : seul le serveur (service_role) lit et écrit.

-- Liens de confirmation envoyés aux VTC et leurs réponses
create table if not exists vtc_links (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  vtc text, ev text, trips jsonb not null,
  created_at timestamptz default now()
);
create table if not exists vtc_replies (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  link_id bigint references vtc_links(id) on delete cascade,
  codes text[] not null, statut text not null,
  chauffeur text, tel text, plaque text, remarque text, refuses text[] default '{}',
  created_at timestamptz default now()
);
alter table vtc_links enable row level security;
alter table vtc_replies enable row level security;

-- Choix de l'IA par régisseur et suivi de la consommation
alter table accounts add column if not exists ai_provider text;
create table if not exists ai_usage (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  provider text, model text, tokens_in int default 0, tokens_out int default 0,
  created_at timestamptz default now()
);
create index if not exists ai_usage_by_account on ai_usage(account_id, created_at desc);
alter table ai_usage enable row level security;

-- Feuilles de route partagées (si le stockage Cloudflare KV n'est pas utilisé)
create table if not exists shares (
  token text primary key,
  key_hash text not null,
  data jsonb not null,
  updated bigint not null
);
alter table shares enable row level security;

-- Index des clés étrangères
create index if not exists vtc_links_by_account on vtc_links(account_id);
create index if not exists vtc_replies_by_account on vtc_replies(account_id, id desc);
create index if not exists vtc_replies_by_link on vtc_replies(link_id);

-- Notifications push (un abonnement par appareil)
create table if not exists push_subs (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  agent text,
  created_at timestamptz default now()
);
create index if not exists push_subs_by_account on push_subs(account_id);
alter table push_subs enable row level security;

-- Accréditations : liens d'agents d'accueil / surveillance et contrôles enregistrés
create table if not exists agent_links (token text primary key, account_id uuid references accounts(id) on delete cascade, key_hash text not null, data jsonb not null, updated bigint not null);
create table if not exists agent_scans (id bigint generated always as identity primary key, token text not null references agent_links(token) on delete cascade, person text, nom text, zone text, ok boolean, motif text, agent text, at timestamptz default now());
create index if not exists agent_scans_by_token on agent_scans(token, id desc);
alter table agent_links enable row level security;
alter table agent_scans enable row level security;

-- Synchronisation cloud des données (un document JSON par clé : base, ev_<id>). Accès serveur uniquement.
create table if not exists user_docs (
  user_id uuid not null references auth.users(id) on delete cascade,
  k text not null check (length(k) <= 80),
  json text not null,
  v bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, k)
);
create index if not exists user_docs_updated on user_docs (user_id, updated_at);
alter table user_docs enable row level security;
revoke all on user_docs from anon, authenticated;

-- Durcissement (déc. 2026) : RLS forcée partout, aucun droit pour anon / authenticated, tout passe par le serveur.
-- Voir la migration « hardening_max_protection ».

-- Boucle d'amélioration continue (12 déc. 2026) : idées et demandes d'évolution des utilisateurs.
-- Accès serveur uniquement (RLS forcée, aucun droit pour anon/authenticated).
create table if not exists public.feature_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid, auteur text, texte text not null, titre text, besoin text, solution text,
  categorie text, statut text not null default 'Reçue', reponse text, votes int not null default 1, votants uuid[] not null default '{}',
  doublon_de uuid references public.feature_requests(id) on delete set null, priorite int, pr_url text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.feature_requests enable row level security; alter table public.feature_requests force row level security;
revoke all on public.feature_requests from anon, authenticated;
