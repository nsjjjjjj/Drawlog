import { createClient } from '@supabase/supabase-js';

export const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export function adminClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
