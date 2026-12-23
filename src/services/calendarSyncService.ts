import { supabase } from '@/lib/supabase/client'
import { getEdgeFunctionError } from '@/lib/supabase/edgeFunctionError'

interface CalendarConnectionRow {
  provider: string
  last_synced_at: string | null
  sync_error: string | null
  created_at: string
}

export type CalendarProvider = 'google' | 'outlook'

export interface CalendarConnection {
  provider: CalendarProvider
  lastSyncedAt: Date | null
  syncError: string | null
  createdAt: Date
}

/** Connexion agenda de l'utilisateur courant (RLS : la sienne uniquement, jamais le token). */
export async function getCalendarConnection(): Promise<CalendarConnection | null> {
  const { data, error } = await supabase
    .from('calendar_connections')
    .select('provider, last_synced_at, sync_error, created_at')
    .maybeSingle()
  if (error) throw error
  const row = data as CalendarConnectionRow | null
  if (!row) return null
  return {
    provider: row.provider as CalendarProvider,
    lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at) : null,
    syncError: row.sync_error,
    createdAt: new Date(row.created_at),
  }
}

async function callCalendarFunction<T>(
  body: { action: 'connect'; provider: CalendarProvider } | { action: 'disconnect' },
  fallback: string,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke('google-calendar', { body })
  if (error) throw new Error(await getEdgeFunctionError(error, fallback))
  return data as T
}

/** URL de l'écran de consentement Google ou Microsoft (le callback revient sur /parametres#agenda). */
export async function startCalendarConnection(provider: CalendarProvider): Promise<string> {
  const { url } = await callCalendarFunction<{ url: string }>(
    { action: 'connect', provider },
    'Impossible de contacter votre agenda.',
  )
  return url
}

export async function disconnectCalendar(): Promise<void> {
  await callCalendarFunction({ action: 'disconnect' }, 'Erreur lors de la déconnexion de votre agenda.')
}
