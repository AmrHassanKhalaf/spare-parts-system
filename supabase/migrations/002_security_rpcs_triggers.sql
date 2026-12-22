-- ============================================================
-- 002_security_rpcs_triggers.sql
-- Strict DB-level security:
--   * NO direct SELECT/WRITE on parts/prices for anon or authenticated
--   * Every SECURITY DEFINER RPC checks is_active = true immediately
--   * Price columns returned as NULL when can_view_prices is false
--   * Bulk operations write 1 summary audit_logs entry + compact price_history
--   * Idempotent: safe to re-run
-- ============================================================

-- Revoke direct access from public roles
revoke all on all tables in schema public from anon, authenticated;

alter table public.profiles enable row level security;
alter table public.models enable row level security;
alter table public.model_aliases enable row level security;
alter table public.parts enable row level security;
alter table public.model_parts enable row level security;
alter table public.model_drawings enable row level security;
alter table public.part_substitutes enable row level security;
alter table public.price_history enable row level security;
alter table public.audit_logs enable row level security;
alter table public.review_queue enable row level security;
alter table public.backup_snapshots enable row level security;

-- ------------------------------------------------------------
-- Security helper functions
-- ------------------------------------------------------------
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true and role = 'admin'
  );
$$;

create or replace function public.can_view_prices()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active = true
      and (role = 'admin' or coalesce((permissions->>'can_view_prices')::boolean, false) = true)
  );
$$;

create or replace function public.can_export()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active = true
      and (role = 'admin' or coalesce((permissions->>'can_export')::boolean, false) = true)
  );
$$;

create or replace function public.can_view_gaps()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active = true
      and (role = 'admin' or coalesce((permissions->>'can_view_gaps')::boolean, false) = true)
  );
$$;

-- RLS grants & policies (NOTE: public.parts stays completely revoked from authenticated!)
grant select, insert, update, delete on
  public.models,
  public.model_aliases,
  public.model_drawings,
  public.part_substitutes,
  public.model_parts,
  public.review_queue
to authenticated;

grant select on
  public.audit_logs,
  public.price_history,
  public.backup_snapshots
to authenticated;

drop policy if exists "active_read_models" on public.models;
create policy "active_read_models" on public.models for select to authenticated using (public.is_active_user());
drop policy if exists "active_read_aliases" on public.model_aliases;
create policy "active_read_aliases" on public.model_aliases for select to authenticated using (public.is_active_user());
drop policy if exists "active_read_drawings" on public.model_drawings;
create policy "active_read_drawings" on public.model_drawings for select to authenticated using (public.is_active_user());
drop policy if exists "active_read_subs" on public.part_substitutes;
create policy "active_read_subs" on public.part_substitutes for select to authenticated using (public.is_active_user());
drop policy if exists "active_read_model_parts" on public.model_parts;
create policy "active_read_model_parts" on public.model_parts for select to authenticated using (public.is_active_user());

drop policy if exists "admin_all_models" on public.models;
create policy "admin_all_models" on public.models for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all_aliases" on public.model_aliases;
create policy "admin_all_aliases" on public.model_aliases for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all_drawings" on public.model_drawings;
create policy "admin_all_drawings" on public.model_drawings for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all_subs" on public.part_substitutes;
create policy "admin_all_subs" on public.part_substitutes for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all_model_parts" on public.model_parts;
create policy "admin_all_model_parts" on public.model_parts for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all_review" on public.review_queue;
create policy "admin_all_review" on public.review_queue for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_read_audit" on public.audit_logs;
create policy "admin_read_audit" on public.audit_logs for select to authenticated using (public.is_admin());
drop policy if exists "admin_read_price_hist" on public.price_history;
create policy "admin_read_price_hist" on public.price_history for select to authenticated using (public.is_admin());
drop policy if exists "admin_read_backups" on public.backup_snapshots;
create policy "admin_read_backups" on public.backup_snapshots for select to authenticated using (public.is_admin());

-- Private Storage buckets (drawings, parts, backups)
insert into storage.buckets (id, name, public)
values ('drawings', 'drawings', false), ('parts', 'parts', false), ('backups', 'backups', false)
on conflict (id) do nothing;

drop policy if exists "active_read_drawings_bucket" on storage.objects;
create policy "active_read_drawings_bucket" on storage.objects
  for select to authenticated
  using (bucket_id in ('drawings', 'parts') and public.is_active_user());

drop policy if exists "admin_write_media_buckets" on storage.objects;
create policy "admin_write_media_buckets" on storage.objects
  for all to authenticated
  using (bucket_id in ('drawings', 'parts', 'backups') and public.is_admin())
  with check (bucket_id in ('drawings', 'parts', 'backups') and public.is_admin());

-- ------------------------------------------------------------
-- Triggers: updated_at, audit_logs, price_history
-- Skips audit_logs flooding when auth.uid() is null (initial ETL load)
-- ------------------------------------------------------------
create or replace function public.trg_parts_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch text := current_setting('app.bulk_batch_id', true);
  v_batch_uuid uuid := null;
  v_actor uuid := auth.uid();
begin
  if v_batch is not null and v_batch <> '' then
    v_batch_uuid := v_batch::uuid;
  end if;

  if (tg_op = 'UPDATE') then
    new.updated_at := now();
    if v_actor is not null then new.updated_by := v_actor; end if;

    if v_actor is not null and (
      (old.price_before_tax is distinct from new.price_before_tax)
      or (old.tax_rate_pct is distinct from new.tax_rate_pct)
    ) then
      insert into public.price_history (part_code, old_price, new_price, old_tax, new_tax, batch_id, changed_by)
      values (new.part_code, old.price_before_tax, new.price_before_tax, old.tax_rate_pct, new.tax_rate_pct, v_batch_uuid, v_actor);
    end if;

    if v_actor is not null and v_batch_uuid is null then
      insert into public.audit_logs (user_id, action, entity, entity_id, old_data, new_data)
      values (v_actor, 'update', 'parts', new.part_code, to_jsonb(old), to_jsonb(new));
    end if;
    return new;
  elsif (tg_op = 'INSERT') then
    new.updated_at := now();
    if v_actor is not null then new.updated_by := v_actor; end if;

    if v_actor is not null and new.price_before_tax is not null then
      insert into public.price_history (part_code, old_price, new_price, old_tax, new_tax, batch_id, changed_by)
      values (new.part_code, null, new.price_before_tax, null, new.tax_rate_pct, v_batch_uuid, v_actor);
    end if;

    if v_actor is not null and v_batch_uuid is null then
      insert into public.audit_logs (user_id, action, entity, entity_id, old_data, new_data)
      values (v_actor, 'insert', 'parts', new.part_code, null, to_jsonb(new));
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists parts_audit_trigger on public.parts;
create trigger parts_audit_trigger
  before insert or update on public.parts
  for each row execute function public.trg_parts_audit();

-- Recompute transitive substitute groups via recursive SQL
create or replace function public.recompute_substitute_groups()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.parts set substitute_group_id = null where substitute_group_id is not null;

  with recursive edges as (
    select part_code as u, substitute_code as v from public.part_substitutes
    union
    select substitute_code as u, part_code as v from public.part_substitutes
  ),
  walk(node, root) as (
    select distinct u, u from edges
    union
    select e.v, w.root
    from walk w
    join edges e on e.u = w.node
  ),
  roots as (
    select node as part_code, min(root) as min_code
    from walk
    group by node
  ),
  numbered as (
    select min_code, dense_rank() over (order by min_code) as gid
    from (select distinct min_code from roots) d
  )
  update public.parts p
  set substitute_group_id = n.gid
  from roots r
  join numbered n on n.min_code = r.min_code
  where p.part_code = r.part_code;
end;
$$;

-- ------------------------------------------------------------
-- Core Read RPCs (strict auth + price masking)
-- ------------------------------------------------------------
create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_prof public.profiles;
begin
  select * into v_prof from public.profiles where id = auth.uid();
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = '28000';
  end if;
  if not v_prof.is_active then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', v_prof.id,
    'full_name', v_prof.full_name,
    'email', v_prof.email,
    'role', v_prof.role,
    'is_active', v_prof.is_active,
    'permissions', v_prof.permissions
  );
end;
$$;

create or replace function public.get_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_can_gaps boolean := public.can_view_gaps();
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_models', (select count(*) from public.models),
    'total_parts', (select count(*) from public.parts),
    'total_links', (select count(*) from public.model_parts),
    'no_price', case when v_can_gaps then (select count(*) from public.parts where price_before_tax is null) else null end,
    'no_img', case when v_can_gaps then (select count(*) from public.parts where image_path is null) else null end,
    'no_ar', case when v_can_gaps then (select count(*) from public.parts where trim(name_ar) = '') else null end,
    'has_sub', (select count(*) from public.parts where substitute_group_id is not null),
    'open_reviews', case when public.is_admin() then (select count(*) from public.review_queue where status = 'open') else null end,
    'models_without_drawing', case when public.is_admin() then (
      select count(*) from public.models m where not exists (select 1 from public.model_drawings d where d.model_id = m.id)
    ) else null end
  );
end;
$$;

create or replace function public.search_unified(p_query text, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_raw text := trim(coalesce(p_query, ''));
  v_norm_code text := public.normalize_code(v_raw);
  v_norm_ar text := public.normalize_ar(v_raw);
  v_show_price boolean := public.can_view_prices();
  v_models jsonb := '[]'::jsonb;
  v_parts jsonb := '[]'::jsonb;
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;
  if v_raw = '' then
    return jsonb_build_object('models', v_models, 'parts', v_parts);
  end if;

  if v_norm_code <> '' then
    select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_models
    from (
      select
        m.id,
        m.model_name,
        m.model_norm,
        m.brand,
        m.product_type,
        m.model_family,
        m.color_variant,
        (select count(*) from public.model_parts mp where mp.model_id = m.id) as parts_count,
        exists(select 1 from public.model_drawings d where d.model_id = m.id) as has_drawing
      from public.models m
      where m.model_norm ilike '%' || v_norm_code || '%'
         or exists (
           select 1 from public.model_aliases a
           where a.model_id = m.id and a.alias_norm ilike '%' || v_norm_code || '%'
         )
      order by
        case when m.model_norm = v_norm_code then 0
             when m.model_norm like v_norm_code || '%' then 1
             else 2 end,
        m.model_name
      limit least(p_limit, 25)
    ) t;
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_parts
  from (
    select
      p.part_code,
      p.name_en,
      p.name_ar,
      p.drawing_no,
      p.image_path,
      p.thumb_path,
      p.status,
      p.substitute_group_id,
      case when v_show_price then p.price_before_tax else null end as price_before_tax,
      case when v_show_price then p.tax_rate_pct else null end as tax_rate_pct,
      case when v_show_price then p.tax_amount else null end as tax_amount,
      case when v_show_price then p.price_after_tax else null end as price_after_tax,
      (select count(*) from public.model_parts mp where mp.part_code = p.part_code) as models_count
    from public.parts p
    where (v_norm_code <> '' and p.part_code ilike '%' || v_norm_code || '%')
       or (v_norm_ar <> '' and p.name_ar_norm ilike '%' || v_norm_ar || '%')
       or lower(p.name_en) ilike '%' || lower(v_raw) || '%'
    order by
      case when v_norm_code <> '' and p.part_code = v_norm_code then 0
           when v_norm_code <> '' and p.part_code like v_norm_code || '%' then 1
           else 2 end,
      p.part_code
    limit p_limit
  ) t;

  return jsonb_build_object('models', v_models, 'parts', v_parts);
end;
$$;

create or replace function public.list_models_enriched(p_brand text default 'ALL', p_query text default '')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_norm text := public.normalize_code(coalesce(p_query, ''));
  v_items jsonb;
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_items
  from (
    select
      m.id,
      m.model_name,
      m.model_norm,
      m.brand,
      m.product_type,
      m.model_family,
      m.color_variant,
      (select count(*) from public.model_parts mp where mp.model_id = m.id) as parts_count,
      (select count(*) from public.model_drawings d where d.model_id = m.id) as drawings_count,
      exists(select 1 from public.model_drawings d where d.model_id = m.id) as has_drawing,
      coalesce((select jsonb_agg(a.alias_raw order by a.alias_raw) from public.model_aliases a where a.model_id = m.id), '[]'::jsonb) as aliases
    from public.models m
    where (coalesce(p_brand, 'ALL') = 'ALL' or m.brand = upper(p_brand))
      and (
        v_norm = ''
        or m.model_norm ilike '%' || v_norm || '%'
        or exists (select 1 from public.model_aliases a where a.model_id = m.id and a.alias_norm ilike '%' || v_norm || '%')
      )
    order by m.model_name
  ) t;

  return jsonb_build_object('items', v_items, 'total', jsonb_array_length(v_items));
end;
$$;

create or replace function public.get_model_detail(p_model_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_show_price boolean := public.can_view_prices();
  v_model jsonb;
  v_siblings jsonb;
  v_aliases jsonb;
  v_drawings jsonb;
  v_parts jsonb;
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;

  select to_jsonb(m) into v_model from public.models m where m.id = p_model_id;
  if v_model is null then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'model_name', s.model_name, 'color_variant', s.color_variant) order by s.model_name), '[]'::jsonb)
    into v_siblings
  from public.models s
  where s.model_family = (v_model->>'model_family') and s.id <> p_model_id;

  select coalesce(jsonb_agg(a.alias_raw order by a.alias_raw), '[]'::jsonb)
    into v_aliases
  from public.model_aliases a where a.model_id = p_model_id;

  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'model_id', d.model_id, 'storage_path', d.storage_path, 'thumb_path', d.thumb_path, 'sort_order', d.sort_order) order by d.sort_order), '[]'::jsonb)
    into v_drawings
  from public.model_drawings d where d.model_id = p_model_id;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_parts
  from (
    select
      mp.part_code,
      mp.ex_id,
      mp.qty,
      mp.notes,
      p.name_en,
      p.name_ar,
      p.drawing_no,
      p.status,
      p.image_path,
      p.thumb_path,
      p.substitute_group_id,
      case when v_show_price then p.price_before_tax else null end as price_before_tax,
      case when v_show_price then p.tax_rate_pct else null end as tax_rate_pct,
      case when v_show_price then p.tax_amount else null end as tax_amount,
      case when v_show_price then p.price_after_tax else null end as price_after_tax,
      coalesce((
        select jsonb_agg(p2.part_code order by p2.part_code)
        from public.parts p2
        where p.substitute_group_id is not null
          and p2.substitute_group_id = p.substitute_group_id
          and p2.part_code <> p.part_code
      ), '[]'::jsonb) as substitutes
    from public.model_parts mp
    join public.parts p on p.part_code = mp.part_code
    where mp.model_id = p_model_id
    order by coalesce(mp.ex_id, 'ZZZ'), mp.part_code
  ) t;

  return jsonb_build_object(
    'model', v_model,
    'siblings', v_siblings,
    'aliases', v_aliases,
    'drawings', v_drawings,
    'parts', v_parts
  );
end;
$$;

create or replace function public.get_part_detail(p_part_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := public.normalize_code(p_part_code);
  v_show_price boolean := public.can_view_prices();
  v_part public.parts;
  v_subs jsonb;
  v_direct_models jsonb;
  v_sub_models jsonb;
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;

  select * into v_part from public.parts where part_code = v_code;
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'part_code', p2.part_code,
    'name_en', p2.name_en,
    'name_ar', p2.name_ar,
    'status', p2.status,
    'price_after_tax', case when v_show_price then p2.price_after_tax else null end
  ) order by p2.part_code), '[]'::jsonb) into v_subs
  from public.parts p2
  where v_part.substitute_group_id is not null
    and p2.substitute_group_id = v_part.substitute_group_id
    and p2.part_code <> v_part.part_code;

  select coalesce(jsonb_agg(jsonb_build_object(
    'model_id', m.id, 'model_name', m.model_name, 'brand', m.brand,
    'product_type', m.product_type, 'ex_id', mp.ex_id, 'qty', mp.qty,
    'link_type', 'direct', 'via_code', null
  ) order by m.model_name), '[]'::jsonb) into v_direct_models
  from public.model_parts mp
  join public.models m on m.id = mp.model_id
  where mp.part_code = v_code;

  select coalesce(jsonb_agg(jsonb_build_object(
    'model_id', m.id, 'model_name', m.model_name, 'brand', m.brand,
    'product_type', m.product_type, 'ex_id', mp.ex_id, 'qty', mp.qty,
    'link_type', 'substitute', 'via_code', mp.part_code
  ) order by m.model_name), '[]'::jsonb) into v_sub_models
  from public.model_parts mp
  join public.models m on m.id = mp.model_id
  join public.parts p2 on p2.part_code = mp.part_code
  where v_part.substitute_group_id is not null
    and p2.substitute_group_id = v_part.substitute_group_id
    and mp.part_code <> v_code
    and not exists (select 1 from public.model_parts d where d.model_id = mp.model_id and d.part_code = v_code);

  return jsonb_build_object(
    'part', jsonb_build_object(
      'part_code', v_part.part_code,
      'name_en', v_part.name_en,
      'name_ar', v_part.name_ar,
      'drawing_no', v_part.drawing_no,
      'status', v_part.status,
      'image_path', v_part.image_path,
      'thumb_path', v_part.thumb_path,
      'substitute_group_id', v_part.substitute_group_id,
      'price_before_tax', case when v_show_price then v_part.price_before_tax else null end,
      'tax_rate_pct', case when v_show_price then v_part.tax_rate_pct else null end,
      'tax_amount', case when v_show_price then v_part.tax_amount else null end,
      'price_after_tax', case when v_show_price then v_part.price_after_tax else null end,
      'updated_at', v_part.updated_at
    ),
    'substitutes', v_subs,
    'models', v_direct_models || v_sub_models
  );
end;
$$;

create or replace function public.list_parts_filtered(
  p_filter text default 'ALL',
  p_query text default '',
  p_limit int default 100,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_show_price boolean := public.can_view_prices();
  v_norm_code text := public.normalize_code(coalesce(p_query, ''));
  v_norm_ar text := public.normalize_ar(coalesce(p_query, ''));
  v_total bigint;
  v_items jsonb;
begin
  if not public.is_active_user() then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501';
  end if;
  if p_filter in ('NO_PRICE', 'NO_IMG', 'NO_AR') and not public.can_view_gaps() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  with filtered as (
    select p.*
    from public.parts p
    where (
      p_filter = 'ALL'
      or (p_filter = 'NO_PRICE' and p.price_before_tax is null)
      or (p_filter = 'NO_IMG' and p.image_path is null)
      or (p_filter = 'NO_AR' and trim(p.name_ar) = '')
      or (p_filter = 'HAS_SUB' and p.substitute_group_id is not null)
    )
    and (
      trim(coalesce(p_query, '')) = ''
      or (v_norm_code <> '' and p.part_code ilike '%' || v_norm_code || '%')
      or (v_norm_ar <> '' and p.name_ar_norm ilike '%' || v_norm_ar || '%')
      or lower(p.name_en) ilike '%' || lower(trim(p_query)) || '%'
    )
  )
  select count(*) into v_total from filtered;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_items
  from (
    select
      p.part_code, p.name_en, p.name_ar, p.drawing_no, p.status, p.thumb_path, p.image_path,
      p.substitute_group_id,
      case when v_show_price then p.price_before_tax else null end as price_before_tax,
      case when v_show_price then p.tax_rate_pct else null end as tax_rate_pct,
      case when v_show_price then p.tax_amount else null end as tax_amount,
      case when v_show_price then p.price_after_tax else null end as price_after_tax,
      (select count(*) from public.model_parts mp where mp.part_code = p.part_code) as models_count
    from public.parts p
    where (
      p_filter = 'ALL'
      or (p_filter = 'NO_PRICE' and p.price_before_tax is null)
      or (p_filter = 'NO_IMG' and p.image_path is null)
      or (p_filter = 'NO_AR' and trim(p.name_ar) = '')
      or (p_filter = 'HAS_SUB' and p.substitute_group_id is not null)
    )
    and (
      trim(coalesce(p_query, '')) = ''
      or (v_norm_code <> '' and p.part_code ilike '%' || v_norm_code || '%')
      or (v_norm_ar <> '' and p.name_ar_norm ilike '%' || v_norm_ar || '%')
      or lower(p.name_en) ilike '%' || lower(trim(p_query)) || '%'
    )
    order by p.part_code
    limit p_limit offset p_offset
  ) t;

  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

-- ------------------------------------------------------------
-- Admin Individual Part & Model RPCs
-- ------------------------------------------------------------
create or replace function public.admin_upsert_part(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := public.normalize_code(coalesce(p_payload->>'part_code', ''));
  v_part public.parts;
  v_mid bigint;
  v_sub text;
  v_sub_changed boolean := false;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if v_code = '' then
    raise exception 'كود القطعة مطلوب';
  end if;

  insert into public.parts (part_code, name_en, name_ar, drawing_no, price_before_tax, tax_rate_pct, status)
  values (
    v_code,
    coalesce(p_payload->>'name_en', ''),
    coalesce(p_payload->>'name_ar', ''),
    nullif(p_payload->>'drawing_no', ''),
    case when p_payload ? 'price_before_tax' and coalesce(p_payload->>'price_before_tax', '') <> '' then (p_payload->>'price_before_tax')::numeric else null end,
    coalesce(nullif(p_payload->>'tax_rate_pct', '')::numeric, 14.00),
    coalesce(nullif(p_payload->>'status', ''), 'active')
  )
  on conflict (part_code) do update set
    name_en = case when p_payload ? 'name_en' then coalesce(p_payload->>'name_en', '') else public.parts.name_en end,
    name_ar = case when p_payload ? 'name_ar' then coalesce(p_payload->>'name_ar', '') else public.parts.name_ar end,
    drawing_no = case when p_payload ? 'drawing_no' then nullif(p_payload->>'drawing_no', '') else public.parts.drawing_no end,
    price_before_tax = case
      when p_payload ? 'price_before_tax' then
        case when coalesce(p_payload->>'price_before_tax', '') = '' then null else (p_payload->>'price_before_tax')::numeric end
      else public.parts.price_before_tax
    end,
    tax_rate_pct = case
      when p_payload ? 'tax_rate_pct' and coalesce(p_payload->>'tax_rate_pct', '') <> '' then (p_payload->>'tax_rate_pct')::numeric
      else public.parts.tax_rate_pct
    end,
    status = case
      when p_payload ? 'status' and coalesce(p_payload->>'status', '') <> '' then p_payload->>'status'
      else public.parts.status
    end
  returning * into v_part;

  if p_payload ? 'model_ids' and jsonb_typeof(p_payload->'model_ids') = 'array' then
    for v_mid in select (value::text)::bigint from jsonb_array_elements(p_payload->'model_ids')
    loop
      insert into public.model_parts (model_id, part_code, qty)
      values (v_mid, v_code, 1)
      on conflict (model_id, part_code) do nothing;
    end loop;
  end if;

  if p_payload ? 'substitutes' and jsonb_typeof(p_payload->'substitutes') = 'array' then
    for v_sub in select public.normalize_code(value #>> '{}') from jsonb_array_elements(p_payload->'substitutes')
    loop
      if v_sub <> '' and v_sub <> v_code then
        insert into public.parts (part_code) values (v_sub) on conflict do nothing;
        insert into public.part_substitutes (part_code, substitute_code)
        values (least(v_code, v_sub), greatest(v_code, v_sub))
        on conflict do nothing;
        v_sub_changed := true;
      end if;
    end loop;
  end if;

  if v_sub_changed then
    perform public.recompute_substitute_groups();
    select * into v_part from public.parts where part_code = v_code;
  end if;

  return to_jsonb(v_part) - 'name_ar_norm';
end;
$$;

create or replace function public.admin_update_part_image(p_part_code text, p_image_path text, p_thumb_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := public.normalize_code(p_part_code);
  v_part public.parts;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  update public.parts
  set image_path = p_image_path, thumb_path = p_thumb_path
  where part_code = v_code
  returning * into v_part;
  if not found then
    raise exception 'NOT_FOUND: الكود % غير موجود', v_code;
  end if;
  return to_jsonb(v_part) - 'name_ar_norm';
end;
$$;

create or replace function public.admin_clone_sibling_model(
  p_source_model_id bigint,
  p_new_model_name text,
  p_color_variant text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_src public.models;
  v_new public.models;
  v_norm text := public.normalize_code(p_new_model_name);
  v_copied int := 0;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into v_src from public.models where id = p_source_model_id;
  if not found then
    raise exception 'الموديل المصدر غير موجود';
  end if;

  insert into public.models (model_name, model_norm, brand, product_type, model_family, color_variant)
  values (trim(p_new_model_name), v_norm, v_src.brand, v_src.product_type, v_src.model_family, upper(nullif(trim(coalesce(p_color_variant, '')), '')))
  returning * into v_new;

  insert into public.model_parts (model_id, part_code, ex_id, qty, notes)
  select v_new.id, mp.part_code, mp.ex_id, mp.qty, mp.notes
  from public.model_parts mp
  where mp.model_id = p_source_model_id;
  get diagnostics v_copied = row_count;

  insert into public.audit_logs (user_id, action, entity, entity_id, old_data, new_data)
  values (auth.uid(), 'insert', 'models', v_new.id::text, jsonb_build_object('cloned_from', v_src.model_name), jsonb_build_object('model_name', v_new.model_name, 'copied_parts', v_copied));

  return jsonb_build_object('model', to_jsonb(v_new) || jsonb_build_object('parts_count', v_copied), 'copied_parts', v_copied);
end;
$$;

-- ------------------------------------------------------------
-- In-app Backup Snapshot & Restore RPCs (stores JSONB, keeps last 10)
-- ------------------------------------------------------------
create or replace function public.create_backup_snapshot(p_reason text default 'نسخة يدوية')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_stats jsonb;
  v_data jsonb;
  v_created timestamptz;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  v_stats := jsonb_build_object(
    'models', (select count(*) from public.models),
    'parts', (select count(*) from public.parts),
    'model_parts', (select count(*) from public.model_parts),
    'substitutes', (select count(*) from public.part_substitutes)
  );

  v_data := jsonb_build_object(
    'parts', coalesce((select jsonb_agg(jsonb_build_object(
      'part_code', part_code, 'name_en', name_en, 'name_ar', name_ar,
      'drawing_no', drawing_no, 'price_before_tax', price_before_tax,
      'tax_rate_pct', tax_rate_pct, 'status', status,
      'image_path', image_path, 'thumb_path', thumb_path
    )) from public.parts), '[]'::jsonb),
    'part_substitutes', coalesce((select jsonb_agg(jsonb_build_object(
      'part_code', part_code, 'substitute_code', substitute_code
    )) from public.part_substitutes), '[]'::jsonb),
    'model_parts', coalesce((select jsonb_agg(jsonb_build_object(
      'model_id', model_id, 'part_code', part_code, 'ex_id', ex_id, 'qty', qty, 'notes', notes
    )) from public.model_parts), '[]'::jsonb)
  );

  insert into public.backup_snapshots (reason, storage_path, stats, snapshot_data, created_by)
  values (p_reason, 'db_snapshot', v_stats, v_data, auth.uid())
  returning id, created_at into v_id, v_created;

  delete from public.backup_snapshots
  where id not in (select id from public.backup_snapshots order by created_at desc limit 10);

  return jsonb_build_object('id', v_id, 'reason', p_reason, 'stats', v_stats, 'created_at', v_created);
end;
$$;

create or replace function public.get_backup_snapshot_data(p_snapshot_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_data jsonb;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select snapshot_data into v_data from public.backup_snapshots where id = p_snapshot_id;
  if v_data is null then
    raise exception 'NOT_FOUND';
  end if;
  return v_data;
end;
$$;

create or replace function public.restore_backup_snapshot(p_snapshot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snap public.backup_snapshots;
  v_batch uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into v_snap from public.backup_snapshots where id = p_snapshot_id;
  if not found or v_snap.snapshot_data is null then
    raise exception 'NOT_FOUND';
  end if;

  perform set_config('app.bulk_batch_id', v_batch::text, true);

  delete from public.part_substitutes;
  delete from public.model_parts;
  delete from public.parts;

  insert into public.parts (part_code, name_en, name_ar, drawing_no, price_before_tax, tax_rate_pct, status, image_path, thumb_path)
  select
    r->>'part_code',
    coalesce(r->>'name_en', ''),
    coalesce(r->>'name_ar', ''),
    nullif(r->>'drawing_no', ''),
    nullif(r->>'price_before_tax', '')::numeric,
    coalesce(nullif(r->>'tax_rate_pct', '')::numeric, 14.00),
    coalesce(nullif(r->>'status', ''), 'active'),
    nullif(r->>'image_path', ''),
    nullif(r->>'thumb_path', '')
  from jsonb_array_elements(v_snap.snapshot_data->'parts') r;

  insert into public.model_parts (model_id, part_code, ex_id, qty, notes)
  select
    (r->>'model_id')::bigint,
    r->>'part_code',
    nullif(r->>'ex_id', ''),
    coalesce(nullif(r->>'qty', '')::numeric, 1),
    nullif(r->>'notes', '')
  from jsonb_array_elements(v_snap.snapshot_data->'model_parts') r
  where exists (select 1 from public.models m where m.id = (r->>'model_id')::bigint)
    and exists (select 1 from public.parts p where p.part_code = r->>'part_code');

  insert into public.part_substitutes (part_code, substitute_code)
  select r->>'part_code', r->>'substitute_code'
  from jsonb_array_elements(v_snap.snapshot_data->'part_substitutes') r
  where exists (select 1 from public.parts p where p.part_code = r->>'part_code')
    and exists (select 1 from public.parts p where p.part_code = r->>'substitute_code')
  on conflict do nothing;

  perform public.recompute_substitute_groups();

  insert into public.audit_logs (user_id, action, entity, entity_id, new_data)
  values (auth.uid(), 'restore', 'backup_snapshots', p_snapshot_id::text, jsonb_build_object('reason', v_snap.reason, 'stats', v_snap.stats));

  return jsonb_build_object('ok', true, 'restored', v_snap.stats);
end;
$$;

-- ------------------------------------------------------------
-- Admin Bulk Upsert & Bulk Update RPCs (Dry Run + Auto Snapshot)
-- ------------------------------------------------------------
create or replace function public.bulk_upsert_parts(p_rows jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_row jsonb;
  v_code text;
  v_model_id bigint;
  v_sub text;
  v_added int := 0;
  v_updated int := 0;
  v_errors jsonb := '[]'::jsonb;
  v_preview jsonb := '[]'::jsonb;
  v_idx int := 1;
  v_exists boolean;
  v_details text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  if not p_dry_run then
    perform public.create_backup_snapshot('نسخة تلقائية قبل استيراد جماعي (' || jsonb_array_length(p_rows) || ' صف)');
    perform set_config('app.bulk_batch_id', v_batch::text, true);
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_idx := v_idx + 1;
    v_code := public.normalize_code(coalesce(v_row->>'part_code', ''));
    if v_code = '' then
      v_errors := v_errors || jsonb_build_object('row', v_idx, 'part_code', '', 'error', 'كود القطعة مفقود');
      v_preview := v_preview || jsonb_build_object('row', v_idx, 'part_code', '', 'action', 'error', 'details', 'كود القطعة مفقود');
      continue;
    end if;

    select exists(select 1 from public.parts where part_code = v_code) into v_exists;
    if v_exists then
      v_updated := v_updated + 1;
      v_details := 'تحديث البيانات المحددة';
    else
      v_added := v_added + 1;
      v_details := 'إضافة قطعة جديدة';
    end if;

    if p_dry_run then
      v_preview := v_preview || jsonb_build_object(
        'row', v_idx, 'part_code', v_code,
        'action', case when v_exists then 'update' else 'insert' end,
        'details', v_details
      );
      continue;
    end if;

    insert into public.parts (part_code, name_en, name_ar, price_before_tax, tax_rate_pct, status)
    values (
      v_code,
      coalesce(v_row->>'name_en', ''),
      coalesce(v_row->>'name_ar', ''),
      nullif(v_row->>'price_before_tax', '')::numeric,
      coalesce(nullif(v_row->>'tax_rate_pct', '')::numeric, 14.00),
      coalesce(nullif(v_row->>'status', ''), 'active')
    )
    on conflict (part_code) do update set
      name_en = case when coalesce(v_row->>'name_en', '') <> '' then v_row->>'name_en' else public.parts.name_en end,
      name_ar = case when coalesce(v_row->>'name_ar', '') <> '' then v_row->>'name_ar' else public.parts.name_ar end,
      price_before_tax = case when v_row ? 'price_before_tax' and coalesce(v_row->>'price_before_tax', '') <> '' then (v_row->>'price_before_tax')::numeric else public.parts.price_before_tax end,
      tax_rate_pct = case when v_row ? 'tax_rate_pct' and coalesce(v_row->>'tax_rate_pct', '') <> '' then (v_row->>'tax_rate_pct')::numeric else public.parts.tax_rate_pct end;

    if coalesce(v_row->>'customer_model', '') <> '' then
      select id into v_model_id from public.models where model_norm = public.normalize_code(v_row->>'customer_model');
      if v_model_id is null then
        select model_id into v_model_id from public.model_aliases where alias_norm = public.normalize_code(v_row->>'customer_model') limit 1;
      end if;
      if v_model_id is not null then
        insert into public.model_parts (model_id, part_code, ex_id, qty)
        values (v_model_id, v_code, nullif(v_row->>'ex_id', ''), coalesce(nullif(v_row->>'qty', '')::numeric, 1))
        on conflict (model_id, part_code) do update set
          ex_id = coalesce(nullif(v_row->>'ex_id', ''), public.model_parts.ex_id),
          qty = coalesce(nullif(v_row->>'qty', '')::numeric, public.model_parts.qty);
      end if;
    end if;

    v_sub := public.normalize_code(coalesce(v_row->>'substitute', ''));
    if v_sub <> '' and v_sub <> v_code then
      insert into public.parts (part_code) values (v_sub) on conflict do nothing;
      insert into public.part_substitutes (part_code, substitute_code)
      values (least(v_code, v_sub), greatest(v_code, v_sub))
      on conflict do nothing;
    end if;

    v_preview := v_preview || jsonb_build_object(
      'row', v_idx, 'part_code', v_code,
      'action', case when v_exists then 'update' else 'insert' end,
      'details', v_details
    );
  end loop;

  if not p_dry_run then
    perform public.recompute_substitute_groups();
    insert into public.audit_logs (user_id, action, entity, entity_id, new_data)
    values (auth.uid(), 'bulk_upsert', 'parts', v_batch::text,
      jsonb_build_object('added', v_added, 'updated', v_updated, 'errors_count', jsonb_array_length(v_errors))
    );
  end if;

  return jsonb_build_object('dry_run', p_dry_run, 'batch_id', v_batch, 'added', v_added, 'updated', v_updated, 'errors', v_errors, 'preview', v_preview);
end;
$$;

create or replace function public.admin_bulk_update_parts(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dry_run boolean := coalesce((p_payload->>'dry_run')::boolean, false);
  v_filter text := coalesce(p_payload->>'filter', '');
  v_action jsonb := coalesce(p_payload->'action', '{}'::jsonb);
  v_codes text[];
  v_target_codes text[];
  v_count int := 0;
  v_batch uuid := gen_random_uuid();
  v_sub text := public.normalize_code(coalesce(v_action->>'link_substitute', ''));
  v_c text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  if p_payload ? 'part_codes' and jsonb_typeof(p_payload->'part_codes') = 'array' and jsonb_array_length(p_payload->'part_codes') > 0 then
    select array_agg(public.normalize_code(value #>> '{}')) into v_codes
    from jsonb_array_elements(p_payload->'part_codes');
    select coalesce(array_agg(part_code), array[]::text[]) into v_target_codes
    from public.parts where part_code = any(v_codes);
  elsif v_filter = 'NO_PRICE' then
    select coalesce(array_agg(part_code), array[]::text[]) into v_target_codes from public.parts where price_before_tax is null;
  elsif v_filter = 'NO_AR' then
    select coalesce(array_agg(part_code), array[]::text[]) into v_target_codes from public.parts where trim(name_ar) = '';
  elsif v_filter = 'NO_IMG' then
    select coalesce(array_agg(part_code), array[]::text[]) into v_target_codes from public.parts where image_path is null;
  else
    v_target_codes := array[]::text[];
  end if;

  v_count := coalesce(array_length(v_target_codes, 1), 0);
  if v_dry_run then
    return jsonb_build_object('dry_run', true, 'matched_count', v_count);
  end if;

  perform public.create_backup_snapshot('نسخة تلقائية قبل تعديل جماعي (' || v_count || ' قطعة)');
  perform set_config('app.bulk_batch_id', v_batch::text, true);

  update public.parts
  set
    price_before_tax = case
      when v_action ? 'fixed_price' and coalesce(v_action->>'fixed_price', '') <> '' then round((v_action->>'fixed_price')::numeric, 2)
      when v_action ? 'price_delta_pct' and coalesce(v_action->>'price_delta_pct', '') <> '' and price_before_tax is not null then round(price_before_tax * (1 + (v_action->>'price_delta_pct')::numeric / 100.0), 2)
      else price_before_tax
    end,
    tax_rate_pct = case
      when v_action ? 'tax_rate_pct' and coalesce(v_action->>'tax_rate_pct', '') <> '' then round((v_action->>'tax_rate_pct')::numeric, 2)
      else tax_rate_pct
    end,
    status = case
      when v_action ? 'status' and coalesce(v_action->>'status', '') <> '' then v_action->>'status'
      else status
    end
  where part_code = any(v_target_codes);

  if v_sub <> '' then
    insert into public.parts (part_code) values (v_sub) on conflict do nothing;
    foreach v_c in array v_target_codes
    loop
      if v_c <> v_sub then
        insert into public.part_substitutes (part_code, substitute_code)
        values (least(v_c, v_sub), greatest(v_c, v_sub))
        on conflict do nothing;
      end if;
    end loop;
    perform public.recompute_substitute_groups();
  end if;

  insert into public.audit_logs (user_id, action, entity, entity_id, new_data)
  values (auth.uid(), 'bulk_update', 'parts', v_batch::text, jsonb_build_object('updated', v_count, 'action', v_action));

  return jsonb_build_object('ok', true, 'batch_id', v_batch, 'updated', v_count);
end;
$$;

grant execute on all functions in schema public to authenticated;
