-- Taste judgements: what each thing Krish said was about, what he liked or disliked, and why.
--
-- Ruling (Krish, 2026-12-30): "The Taste Engine should not just file feedback. It should file what that
-- feedback was about, what I actually liked or disliked, and why."
-- Ruling (Krish, 2026-12-30): an instruction he types is in force the same day (decision 1 of the five he
-- answered "All five" to), so a lasting instruction in his exact words is served from taste_in_force.
--
-- One row per piece of his-words evidence and reader revision. Additive: no existing table changes.
-- Every phrase stored as his (liked, disliked, wanted, instruction, and why when why_origin is 'krish')
-- must be his words character for character on the cited evidence row; the trigger refuses anything else.

create table if not exists public.taste_judgements (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references public.taste_evidence(id) on delete cascade,
  venture text not null,
  rev text not null,

  about_kind text check (about_kind is null or about_kind in
    ('piece','card','idea','page','screen','asset','draft','title','proposal','brand','other')),
  about_ref text,
  about_label text,
  about_part text,
  about_origin text not null default 'none'
    check (about_origin in ('session','source','transcript','model_guess','none')),
  shown text,
  reader text,

  verdict text not null check (verdict in ('liked','disliked','mixed','instruction','approval','none')),
  liked text,
  disliked text,
  wanted text,
  why text,
  why_origin text not null default 'none' check (why_origin in ('krish','model_guess','none')),

  kind text not null check (kind in ('taste','way_of_working','not_his_words','no_content')),
  standing text not null default 'unknown' check (standing in ('lasting','one_off','unknown')),
  grade text not null check (grade in ('anchored','partial','unanchored','set_aside')),

  in_force boolean not null default false,
  instruction text,
  scope jsonb not null default '{}'::jsonb,
  struck_at timestamptz,
  struck_note text,

  model text,
  run_id uuid,
  created_at timestamptz not null default now(),
  superseded_at timestamptz,

  unique (evidence_id, rev),
  -- Anchored means it says what it was about and what he thought of it.
  constraint taste_judgements_anchored_has_about check
    (grade <> 'anchored' or (about_label is not null and about_origin <> 'none' and verdict <> 'none')),
  -- Only a lasting instruction in his own words, about taste, may be in force.
  constraint taste_judgements_in_force_rule check
    (not in_force or (verdict = 'instruction' and kind = 'taste' and standing = 'lasting'
                      and grade in ('anchored','partial') and instruction is not null)),
  constraint taste_judgements_why_origin check
    ((why is null) = (why_origin = 'none'))
);

create index if not exists taste_judgements_evidence on public.taste_judgements (evidence_id) where superseded_at is null;
create index if not exists taste_judgements_venture_grade on public.taste_judgements (venture, grade) where superseded_at is null;
create index if not exists taste_judgements_in_force on public.taste_judgements (venture) where in_force and superseded_at is null and struck_at is null;

create or replace function public.taste_judgements_check()
returns trigger
language plpgsql
as $function$
declare
  ev record;
  words text;
  phrase text;
begin
  select attribution, venture, excerpt, meta into ev from public.taste_evidence where id = new.evidence_id;
  if ev.attribution is distinct from 'krish_words' then
    raise exception 'taste_judgements: a judgement must cite a krish_words evidence row';
  end if;
  if new.venture is distinct from ev.venture then
    raise exception 'taste_judgements: a judgement keeps the venture of its evidence row';
  end if;
  words := regexp_replace(concat_ws(' | ', ev.excerpt, ev.meta->>'full_text', ev.meta->>'why_here',
                                    ev.meta->>'would_do', ev.meta->>'why', ev.meta->>'reason', ev.meta->>'instead'),
                          '\s+', ' ', 'g');
  foreach phrase in array array[new.liked, new.disliked, new.wanted, new.instruction,
                                case when new.why_origin = 'krish' then new.why end]
  loop
    if phrase is not null and strpos(words, regexp_replace(btrim(phrase), '\s+', ' ', 'g')) = 0 then
      raise exception 'taste_judgements: a phrase stored as his must be his words verbatim on the cited evidence row';
    end if;
  end loop;
  -- His strike is never undone or invented by a rewrite of the row.
  if tg_op = 'UPDATE' and old.struck_at is not null and new.struck_at is null then
    raise exception 'taste_judgements: a strike is never removed';
  end if;
  return new;
end;
$function$;

drop trigger if exists taste_judgements_check on public.taste_judgements;
create trigger taste_judgements_check
  before insert or update on public.taste_judgements
  for each row execute function public.taste_judgements_check();

alter table public.taste_judgements enable row level security;
drop policy if exists taste_judgements_service_all on public.taste_judgements;
create policy taste_judgements_service_all on public.taste_judgements
  for all to service_role using (true) with check (true);
revoke all on public.taste_judgements from anon, authenticated;
grant all on public.taste_judgements to service_role;

-- What makers read the same day: his lasting instructions, in his exact words, with what each was about.
create or replace view public.taste_in_force
with (security_invoker = true) as
select j.id,
       j.venture,
       j.instruction,
       j.about_kind,
       j.about_label,
       j.about_part,
       j.reader,
       j.scope,
       j.why,
       j.why_origin,
       e.lane,
       e.occurred_at as said_at,
       e.meta->>'said_where' as said_where
from public.taste_judgements j
join public.taste_evidence e on e.id = j.evidence_id
where j.in_force
  and j.superseded_at is null
  and j.struck_at is null
  and e.withdrawn_at is null
  and e.attribution = 'krish_words';

revoke all on public.taste_in_force from anon, authenticated;
grant select on public.taste_in_force to service_role;

-- How much of what he said can be used: the share that says what it was about.
create or replace view public.taste_judgement_health
with (security_invoker = true) as
select e.venture,
       count(*)::int as his_words,
       count(j.id)::int as judged,
       count(*) filter (where j.grade = 'anchored')::int as anchored,
       count(*) filter (where j.grade = 'partial')::int as partial,
       count(*) filter (where j.grade = 'unanchored')::int as unanchored,
       count(*) filter (where j.grade = 'set_aside')::int as set_aside,
       count(*) filter (where j.in_force and j.struck_at is null)::int as in_force
from public.taste_evidence e
left join public.taste_judgements j on j.evidence_id = e.id and j.superseded_at is null
where e.attribution = 'krish_words' and e.withdrawn_at is null
group by e.venture;

revoke all on public.taste_judgement_health from anon, authenticated;
grant select on public.taste_judgement_health to service_role;
