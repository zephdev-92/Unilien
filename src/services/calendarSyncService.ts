import { supabase } from '@/lib/supabase/client'
import { getEdgeFunctionError } from '@/lib/supabase/edgeFunctionError'

interface CalendarConnectionRow {
  provider: string
  last_synced_at: string | null
  sync_error: string | null
  created_at: string
}

export interface CalendarConnection {
  provider: 'google'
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
    provider: row.provider as 'google',
    lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at) : null,
    syncError: row.sync_error,
    createdAt: new Date(row.created_at),
  }
}

async function callCalendarFunction<T>(action: 'connect' | 'disconnect', fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('google-calendar', { body: { action } })
  if (error) throw new Error(await getEdgeFunctionError(error, fallback))
  return data as T
}

/** URL de l'écran de consentement Google (le callback revient sur /parametres#agenda). */
export async function startGoogleCalendarConnection(): Promise<string> {
  const { url } = await callCalendarFunction<{ url: string }>('connect', 'Impossible de contacter Google Agenda.')
  return url
}

export async function disconnectGoogleCalendar(): Promise<void> {
  await callCalendarFunction('disconnect', 'Erreur lors de la déconnexion de Google Agenda.')
}
