-- ============================================================
-- 003_app_settings.sql
-- Branch Branding, Operations & Support Strip, Team Banner
-- Idempotent: safe to re-run
-- ============================================================

create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  branch_title_en text not null default 'Minya Branch — Spare Parts & Exploded View System',
  branch_title_ar text not null default 'نظام قطع الغيار والرسومات التفكيكية — فرع المنيا',
  admin_lead_name text not null default 'Tarek Hassan Khalaf',
  supervisor_name text not null default '',
  support_whatsapp text not null default '01005502597',
  show_team_banner boolean not null default false,
  team_banner_caption text not null default 'فريق الإدارة والتشغيل والمخزن — فرع المنيا',
  team_banner_url text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

-- Public storage bucket for branch branding / team banner image
insert into storage.buckets (id, name, public)
values ('branding', 'branding', true)
on conflict (id) do update set public = true;

drop policy if exists branding_public_read on storage.objects;
create policy branding_public_read
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'branding');

drop policy if exists branding_admin_write on storage.objects;
create policy branding_admin_write
  on storage.objects for all
  to authenticated
  using (bucket_id = 'branding' and public.is_admin())
  with check (bucket_id = 'branding' and public.is_admin());

-- Read RPC (public so LoginPage shows branding & WhatsApp before login)
create or replace function public.get_app_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'branch_title_en', s.branch_title_en,
    'branch_title_ar', s.branch_title_ar,
    'admin_lead_name', s.admin_lead_name,
    'supervisor_name', s.supervisor_name,
    'support_whatsapp', s.support_whatsapp,
    'show_team_banner', s.show_team_banner,
    'team_banner_caption', s.team_banner_caption,
    'team_banner_url', s.team_banner_url,
    'updated_at', s.updated_at
  )
  from public.app_settings s
  where s.id = 1;
$$;

-- Admin Update RPC
create or replace function public.admin_update_app_settings(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.app_settings;
  v_new public.app_settings;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  insert into public.app_settings (id) values (1) on conflict (id) do nothing;
  select * into v_old from public.app_settings where id = 1;

  update public.app_settings
  set
    branch_title_en = case when p_payload ? 'branch_title_en' and trim(coalesce(p_payload->>'branch_title_en', '')) <> '' then trim(p_payload->>'branch_title_en') else branch_title_en end,
    branch_title_ar = case when p_payload ? 'branch_title_ar' and trim(coalesce(p_payload->>'branch_title_ar', '')) <> '' then trim(p_payload->>'branch_title_ar') else branch_title_ar end,
    admin_lead_name = case when p_payload ? 'admin_lead_name' then trim(coalesce(p_payload->>'admin_lead_name', '')) else admin_lead_name end,
    supervisor_name = case when p_payload ? 'supervisor_name' then trim(coalesce(p_payload->>'supervisor_name', '')) else supervisor_name end,
    support_whatsapp = case when p_payload ? 'support_whatsapp' then trim(coalesce(p_payload->>'support_whatsapp', '')) else support_whatsapp end,
    show_team_banner = case when p_payload ? 'show_team_banner' then coalesce((p_payload->>'show_team_banner')::boolean, false) else show_team_banner end,
    team_banner_caption = case when p_payload ? 'team_banner_caption' then trim(coalesce(p_payload->>'team_banner_caption', '')) else team_banner_caption end,
    team_banner_url = case
      when p_payload ? 'team_banner_url' then nullif(trim(coalesce(p_payload->>'team_banner_url', '')), '')
      else team_banner_url
    end,
    updated_at = now(),
    updated_by = auth.uid()
  where id = 1
  returning * into v_new;

  insert into public.audit_logs (user_id, action, entity, entity_id, old_data, new_data)
  values (
    auth.uid(),
    'update',
    'app_settings',
    '1',
    to_jsonb(v_old) - 'team_banner_url',
    to_jsonb(v_new) - 'team_banner_url'
  );

  return jsonb_build_object(
    'branch_title_en', v_new.branch_title_en,
    'branch_title_ar', v_new.branch_title_ar,
    'admin_lead_name', v_new.admin_lead_name,
    'supervisor_name', v_new.supervisor_name,
    'support_whatsapp', v_new.support_whatsapp,
    'show_team_banner', v_new.show_team_banner,
    'team_banner_caption', v_new.team_banner_caption,
    'team_banner_url', v_new.team_banner_url,
    'updated_at', v_new.updated_at
  );
end;
$$;

grant execute on function public.get_app_settings() to anon, authenticated;
grant execute on function public.admin_update_app_settings(jsonb) to authenticated;
