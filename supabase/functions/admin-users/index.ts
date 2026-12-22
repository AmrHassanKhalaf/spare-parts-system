// Supabase Edge Function: admin-users
// Deploy with: supabase functions deploy admin-users
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '');

    if (!jwt) {
      return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: 'INVALID_TOKEN' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: caller } = await adminClient
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', userData.user.id)
      .single();

    if (!caller || !caller.is_active || caller.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'ADMIN_ONLY' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'list') {
      const { data, error } = await adminClient
        .from('profiles')
        .select('id, full_name, email, role, is_active, permissions, created_at')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return new Response(JSON.stringify({ users: data }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'create') {
      const { email, password, full_name, role, permissions } = body;
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (createErr) throw createErr;

      const { error: profErr } = await adminClient.from('profiles').insert({
        id: created.user.id,
        email,
        full_name,
        role: role === 'admin' ? 'admin' : 'technician',
        is_active: true,
        permissions: permissions ?? { can_view_prices: true, can_export: true, can_view_gaps: false },
      });
      if (profErr) throw profErr;

      await adminClient.from('audit_logs').insert({
        user_id: caller.id,
        action: 'user_admin',
        entity: 'profiles',
        entity_id: created.user.id,
        new_data: { email, full_name, role },
      });

      return new Response(JSON.stringify({ ok: true, id: created.user.id }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'update') {
      const { id, full_name, role, is_active, permissions } = body;

      // Prevent disabling or demoting the last active admin
      const { data: target } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', id)
        .single();

      if (target && target.role === 'admin' && target.is_active) {
        const removingAdmin = role === 'technician' || is_active === false;
        if (removingAdmin) {
          const { count } = await adminClient
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'admin')
            .eq('is_active', true);
          if ((count ?? 0) <= 1) {
            return new Response(JSON.stringify({ error: 'لا يمكن تعطيل أو تخفيض صلاحية آخر أدمن نشط' }), {
              status: 400,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
          }
        }
      }

      const { error } = await adminClient
        .from('profiles')
        .update({ full_name, role, is_active, permissions, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'reset_password') {
      const { id, password } = body;
      const { error } = await adminClient.auth.admin.updateUserById(id, { password });
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'UNKNOWN_ACTION' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
