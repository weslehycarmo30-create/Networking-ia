// OLIMPO-112: address and publishable key of the pilot server. Read by vite.config.ts when the app is
// built; without them the build is the local demo. A wrong or secret key stops the build, because
// everything in the app is public.
export type ServerConfig = { url: string; publishableKey: string }

function isPublishable(key: string): boolean {
  if (/^sb_publishable_\w+/.test(key)) return true
  // Older projects: a JWT whose role says what it is.
  try {
    const payload = key.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    return (JSON.parse(atob(payload)) as { role?: string }).role === 'anon'
  } catch { return false }
}

export function readServerConfig(env: Record<string, string | undefined>): ServerConfig | null {
  const url = env.OLIMPO_SUPABASE_URL?.trim() ?? ''
  const publishableKey = env.OLIMPO_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  if (!url && !publishableKey) return null
  if (!url || !publishableKey) throw new Error('Set both OLIMPO_SUPABASE_URL and OLIMPO_SUPABASE_PUBLISHABLE_KEY, or neither.')
  // The messages never show the key.
  if (!isPublishable(publishableKey)) throw new Error('OLIMPO_SUPABASE_PUBLISHABLE_KEY is not a publishable key. Never use a secret or service_role key in the app.')
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) throw new Error('OLIMPO_SUPABASE_URL must use https.')
  return { url: parsed.origin, publishableKey }
}
