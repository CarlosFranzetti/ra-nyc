-- The DJ dossier: what we know about an RA artist before anyone asks
-- SoundCloud about them, kept so it is not rebuilt on every resolve.
--
-- Where they are based, what they are tied to (labels, parties, radio shows,
-- residencies, the venues the index has seen them at), the names they go by and
-- the handles RA gives for them: one structured record per artist, each item
-- carrying its source and a confidence. The resolver reads it to decide which
-- SoundCloud account to accept, what to search for and which tracks to keep.
--
-- ## Why a table of its own
--
-- `artist_links` already holds the resolver's *answer* (links and sets), and
-- nothing in it fits: `bio` is prose with a source, `links` is a display list,
-- and bolting a jsonb column onto it would tie the dossier to that table's
-- lifetime. A resolved row is thrown away whenever the resolver's judgement
-- changes (RESOLVER_EPOCH; migration 0006 deleted every non-manual row), which
-- is exactly when you do not want to forget that Penelope is a Lisbon DJ.
-- A dossier is mostly RA's own facts, and who a DJ is changes slowly.
--
-- ## Lifetime (in the code, not here)
--
-- 180 days for a dossier RA fully answered; 30 where RA had nothing to say (no
-- biography, no labels); one day where RA only partly answered. `version` is
-- the shape: a code change that should retire every stored dossier bumps
-- DOSSIER_VERSION in api/_lib/dossier.ts, and a row with another version is
-- rebuilt on its next resolve. Nothing here needs deleting to do that.
--
-- ## Without it
--
-- Everything works before this runs: the code asks `to_regclass` whether the
-- table exists, and without it rebuilds the dossier in memory on each cold
-- resolve (three RA requests) and `/api/artist` answers `dossier: null` for a
-- DJ whose links came from the saved copy. `/api/health` reports
-- `database.tables.artist_dossier` either way.
--
-- Apply with:  psql "$DATABASE_URL" -f migrations/0008_artist_dossier.sql

create table if not exists artist_dossier (
  -- RA's artist id, as in artist_links. RA reuses artist *names*, never ids.
  ra_artist_id  text primary key,
  name          text not null,

  -- DOSSIER_VERSION when it was built. A different value means rebuild.
  version       integer not null,

  -- True only when every RA question was answered. An incomplete dossier is
  -- never allowed to replace a complete one (see the upsert in dossier.ts).
  complete      boolean not null default false,

  -- The whole dossier. jsonb so the shape can grow without a migration; the
  -- columns above are only what a query needs to see.
  dossier       jsonb not null,

  -- When RA was last asked. The index-derived part of a dossier moves weekly
  -- and is re-read on every resolve; this is the age of the RA part.
  ra_fetched_at timestamptz not null default now(),
  built_at      timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- For the health count and for finding the stalest dossiers first.
create index if not exists artist_dossier_built_at_idx on artist_dossier (built_at);
