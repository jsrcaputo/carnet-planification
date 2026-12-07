-- Ma planif — Schéma Supabase (PostgreSQL + RLS + RPC atomiques)
-- Script idempotent : peut être exécuté sans danger dans SQL Editor.

create table if not exists public.notebooks (
  user_id uuid not null references auth.users (id) on delete cascade,
  year_id text not null,
  year_label text not null default '',
  doc jsonb not null,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, year_id),
  constraint notebooks_year_id_len check (char_length(year_id) between 1 and 80),
  constraint notebooks_year_label_len check (char_length(year_label) <= 80),
  constraint notebooks_revision_pos check (revision >= 1),
  constraint notebooks_doc_size check (octet_length(doc::text) <= 2097152)
);

create index if not exists notebooks_user_updated_idx
  on public.notebooks (user_id, updated_at desc);

alter table public.notebooks enable row level security;

revoke all on table public.notebooks from public, anon;
grant select, insert, update, delete on table public.notebooks to authenticated;

drop policy if exists "notebooks_select_own" on public.notebooks;
create policy "notebooks_select_own"
  on public.notebooks
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "notebooks_insert_own" on public.notebooks;
create policy "notebooks_insert_own"
  on public.notebooks
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "notebooks_update_own" on public.notebooks;
create policy "notebooks_update_own"
  on public.notebooks
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "notebooks_delete_own" on public.notebooks;
create policy "notebooks_delete_own"
  on public.notebooks
  for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.save_notebook(
  p_year_id text,
  p_year_label text,
  p_doc jsonb,
  p_expected_revision integer default 0,
  p_force boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.notebooks%rowtype;
  v_count integer;
  v_new_rev integer;
  v_updated timestamptz;
  v_attempts integer := 0;
begin
  if v_uid is null then
    raise exception 'Non authentifié.';
  end if;

  if p_year_id is null or char_length(trim(p_year_id)) = 0 or char_length(p_year_id) > 80 then
    raise exception 'Identifiant d''année invalide.';
  end if;

  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then
    raise exception 'Document invalide.';
  end if;

  if octet_length(p_doc::text) > 2097152 then
    raise exception 'Le carnet dépasse la limite de 2 Mo.';
  end if;

  loop
    v_attempts := v_attempts + 1;

    select *
      into v_row
      from public.notebooks
     where user_id = v_uid
       and year_id = p_year_id
       for update;

    if found then
      if not coalesce(p_force, false) and v_row.revision <> coalesce(p_expected_revision, 0) then
        return jsonb_build_object(
          'ok', false,
          'conflict', true,
          'revision', v_row.revision,
          'updated_at', v_row.updated_at,
          'doc', v_row.doc
        );
      end if;

      update public.notebooks
         set year_label = left(coalesce(p_year_label, ''), 80),
             doc = p_doc,
             revision = v_row.revision + 1,
             updated_at = now()
       where user_id = v_uid
         and year_id = p_year_id
       returning revision, updated_at
        into v_new_rev, v_updated;

      return jsonb_build_object(
        'ok', true,
        'revision', v_new_rev,
        'updated_at', v_updated
      );
    end if;

    select count(*)
      into v_count
      from public.notebooks
     where user_id = v_uid;

    if v_count >= 15 then
      raise exception 'Limite de 15 années scolaires atteinte pour ce compte.';
    end if;

    begin
      insert into public.notebooks (user_id, year_id, year_label, doc, revision, updated_at)
      values (
        v_uid,
        p_year_id,
        left(coalesce(p_year_label, ''), 80),
        p_doc,
        1,
        now()
      )
      returning revision, updated_at
      into v_new_rev, v_updated;

      return jsonb_build_object(
        'ok', true,
        'revision', v_new_rev,
        'updated_at', v_updated
      );
    exception
      when unique_violation then
        if v_attempts >= 3 then
          raise;
        end if;
    end;
  end loop;
end;
$$;

revoke execute on function public.save_notebook(text, text, jsonb, integer, boolean) from public, anon;
grant execute on function public.save_notebook(text, text, jsonb, integer, boolean) to authenticated;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Non authentifié.';
  end if;

  delete from auth.users
   where id = auth.uid();
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
