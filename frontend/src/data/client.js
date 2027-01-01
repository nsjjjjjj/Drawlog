import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;
if (!url || !key) throw new Error('VITE_SUPABASE_URL과 VITE_SUPABASE_KEY가 필요합니다.');
export const supabase = createClient(url, key, { auth: { storageKey: 'drawlog.session' } });

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// Our own SQL errors use P0001 with a Korean message and a stable code in `details`.
export function toApiError(error) {
  if (error.code === 'P0001') return new ApiError(error.message, error.details);
  console.error(error);
  if (error.code === 'PGRST301' || error.code === 'PGRST303') return new ApiError('다시 로그인해 주세요.', 'UNAUTHORIZED');
  return new ApiError('연결에 문제가 있습니다. 잠시 뒤 다시 시도해 주세요.', 'NETWORK');
}

export async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toApiError(error);
  return data;
}
