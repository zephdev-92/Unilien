// ============================================
// SUPABASE EDGE FUNCTION: google-calendar
// Connexion de l'agenda Google ou Outlook d'un auxiliaire ou d'un employeur
// (nom conservé : l'URL est déclarée chez Google et dans les triggers) :
// - POST { action: 'connect', provider } (JWT) → URL d'autorisation
// - GET  ?code&state               (callback OAuth, sans JWT, state signé)
//   → crée l'agenda « Unilien », stocke le refresh token chiffré,
//     remplit l'agenda avec les interventions à venir
// - POST { action: 'disconnect' } (JWT) → supprime l'agenda, révoque le token
// - POST interne (triggers pg_net, header x-calendar-sync-secret, mig 008) :
//   { action: 'sync-shift', shift_id, user_ids } → réconcilie l'événement
//   { action: 'cleanup', provider, calendar_id, refresh_token_enc } → connexion supprimée
// Requiert FUNCTIONS_VERIFY_JWT=false (le callback OAuth n'a pas de JWT).
// ============================================
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'
import { createRateLimiter } from '../_shared/rateLimit.ts'
import * as google from '../_shared/googleCalendar.ts'
import * as outlook from '../_shared/outlookCalendar.ts'
import {
  decryptToken,
  encryptToken,
  loadShiftsFor,
  shiftToEvent,
  signState,
  verifyState,
  verifySyncSecret,
  type CalendarRole,
} from '../_shared/googleCalendar.ts'

const PROVIDERS = { google, outlook }
type Provider = keyof typeof PROVIDERS
const isProvider = (p: unknown): p is Provider => p === 'google' || p === 'outlook'

interface StoredConnection {
  provider: Provider
  calendar_id: string
  refresh_token_enc: string
}

const rateLimiter = createRateLimiter(5)

const ALLOWED_ORIGINS = ['https://unilien.app', 'https://www.unilien.app']

function getCorsOrigin(req: Request): string {
  const origin = req.headers.get('origin') || ''
  if (ALLOWED_ORIGINS.includes(origin)) return origin
  if (origin.includes('localhost') || origin.includes('127.0.0.1')) return origin
  return ALLOWED_ORIGINS[0]
}

function corsHeaders(req: Request) {
  return {
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

const siteUrl = () => Deno.env.get('SITE_URL') || 'https://unilien.app'

/** Retour vers Paramètres > Agenda avec le résultat (pas de détail d'erreur dans l'URL). */
function backToSettings(result: 'connected' | 'error' | 'denied'): Response {
  return Response.redirect(`${siteUrl()}/parametres?calendar=${result}#agenda`, 302)
}

function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) })
  }
  if (req.method === 'GET') {
    return await handleCallback(new URL(req.url))
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
    })

  if (req.headers.has('x-calendar-sync-secret')) {
    return await handleInternal(req)
  }

  try {
    const authHeader = req.headers.get('authorization')
    if (!authHeader) return json({ error: 'Authorization required' }, 401)

    const admin = adminClient()
    const { data: { user }, error: authError } = await admin.auth.getUser(authHeader.replace('Bearer ', ''))
    if (authError || !user) return json({ error: 'Unauthorized' }, 401)

    if (rateLimiter.isLimited(user.id)) {
      return rateLimiter.tooManyRequestsResponse({ ...corsHeaders(req), 'Content-Type': 'application/json' })
    }

    const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
    if (profile?.role !== 'employee' && profile?.role !== 'employer') {
      return json({ error: 'La synchronisation agenda est réservée aux auxiliaires et aux employeurs.' }, 403)
    }

    // Sans provider : ancien front encore en cache (PWA), Google uniquement
    const { action, provider = 'google' } = (await req.json()) as { action?: string; provider?: string }
    if (action === 'connect') {
      if (!isProvider(provider)) return json({ error: 'Unknown provider' }, 400)
      return json({ url: PROVIDERS[provider].authUrl(await signState(user.id, provider)) })
    }
    if (action === 'disconnect') {
      await disconnect(admin, user.id)
      return json({ ok: true })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    console.error('google-calendar error:', err instanceof Error ? err.message : err)
    return json({ error: 'Erreur lors de la connexion à votre agenda.' }, 500)
  }
})

async function handleCallback(url: URL): Promise<Response> {
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  if (url.searchParams.get('error') || !code || !state) return backToSettings('denied')

  const verified = await verifyState(state)
  if (!verified || !isProvider(verified.provider)) return backToSettings('error')
  const { userId, provider } = verified
  const api = PROVIDERS[provider]

  const admin = adminClient()
  try {
    const tokens = await api.exchangeCode(code)
    if (!tokens.refresh_token || !api.hasCalendarScope(tokens.scope)) {
      return backToSettings('denied')
    }

    // Reconnexion : nettoie l'ancien agenda/token avant de le remplacer
    await disconnect(admin, userId).catch(() => {})

    const calendarId = await api.createUnilienCalendar(tokens.access_token)
    const { error } = await admin.from('calendar_connections').upsert({
      user_id: userId,
      provider,
      calendar_id: calendarId,
      refresh_token_enc: await encryptToken(tokens.refresh_token),
      sync_error: null,
    })
    if (error) throw new Error(`Store connection error: ${error.message}`)

    // Rôle relu en base (le state ne porte que l'id)
    const { data: profile } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle()
    await backfill(admin, provider, userId, profile?.role as CalendarRole, tokens.access_token, calendarId)
    return backToSettings('connected')
  } catch (err) {
    console.error('google-calendar callback error:', err instanceof Error ? err.message : err)
    return backToSettings('error')
  }
}

/** Appels des triggers DB (pg_net, réseau Docker interne). Pas de CORS : jamais appelé par un navigateur. */
async function handleInternal(req: Request): Promise<Response> {
  if (!(await verifySyncSecret(req.headers.get('x-calendar-sync-secret')))) {
    return new Response('Forbidden', { status: 403 })
  }
  const body = (await req.json()) as {
    action?: string
    shift_id?: string
    user_ids?: string[]
    provider?: string
    calendar_id?: string
    refresh_token_enc?: string
  }
  const admin = adminClient()

  if (body.action === 'sync-shift' && body.shift_id && Array.isArray(body.user_ids)) {
    for (const userId of body.user_ids) {
      await syncShift(admin, userId, body.shift_id)
    }
    return new Response('ok')
  }
  if (body.action === 'cleanup' && body.calendar_id && body.refresh_token_enc) {
    try {
      // Sans provider : trigger d'avant la migration 009
      const provider = body.provider ?? 'google'
      if (!isProvider(provider)) return new Response('Bad request', { status: 400 })
      await removeRemote({ provider, calendar_id: body.calendar_id, refresh_token_enc: body.refresh_token_enc })
    } catch (err) {
      // Attendu après un « Déconnecter » : agenda et token déjà supprimés
      console.error('google-calendar cleanup:', err instanceof Error ? err.message : err)
    }
    return new Response('ok')
  }
  return new Response('Bad request', { status: 400 })
}

/**
 * Réconcilie l'événement d'une intervention avec son état courant en base :
 * présente et synchronisable → créé/mis à jour, sinon (supprimée, annulée, absence, autre contrat) → supprimé.
 * Idempotent : l'ordre d'arrivée des appels pg_net n'a pas d'importance.
 */
async function syncShift(admin: SupabaseClient, userId: string, shiftId: string): Promise<void> {
  const { data: conn } = await admin
    .from('calendar_connections')
    .select('provider, calendar_id, refresh_token_enc')
    .eq('user_id', userId)
    .maybeSingle()
  if (!conn) return

  try {
    const { data: profile } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle()
    const api = PROVIDERS[conn.provider as Provider]
    const tokens = await api.refreshTokens(await decryptToken(conn.refresh_token_enc))
    if (tokens.refresh_token) {
      // Rotation (Microsoft). Filtre sur l'ancien token : ne pas écraser une reconnexion simultanée
      await admin.from('calendar_connections')
        .update({ refresh_token_enc: await encryptToken(tokens.refresh_token) })
        .eq('user_id', userId)
        .eq('refresh_token_enc', conn.refresh_token_enc)
    }
    const [shift] = await loadShiftsFor(admin, userId, profile?.role as CalendarRole, shiftId)
    if (shift) {
      await api.upsertEvent(tokens.access_token, conn.calendar_id, shiftToEvent(shift, siteUrl()))
    } else {
      await api.deleteEvent(tokens.access_token, conn.calendar_id, shiftId)
    }
    await admin.from('calendar_connections')
      .update({ last_synced_at: new Date().toISOString(), sync_error: null })
      .eq('user_id', userId)
  } catch (err) {
    // Effacé à la prochaine synchro réussie
    console.error('google-calendar sync error:', err instanceof Error ? err.message : err)
    await admin.from('calendar_connections')
      .update({ sync_error: 'La synchronisation a échoué.' })
      .eq('user_id', userId)
  }
}

async function backfill(admin: SupabaseClient, provider: Provider, userId: string, role: CalendarRole, accessToken: string, calendarId: string) {
  try {
    const shifts = await loadShiftsFor(admin, userId, role)
    // Par 4 : maximum simultané accepté par Microsoft Graph pour une boîte
    for (let i = 0; i < shifts.length; i += 4) {
      await Promise.all(shifts.slice(i, i + 4).map((shift) =>
        PROVIDERS[provider].upsertEvent(accessToken, calendarId, shiftToEvent(shift, siteUrl()))
      ))
    }
    await admin.from('calendar_connections')
      .update({ last_synced_at: new Date().toISOString(), sync_error: null })
      .eq('user_id', userId)
  } catch (err) {
    // La connexion reste valide : on signale l'échec à l'utilisateur sans tout annuler
    console.error('google-calendar backfill error:', err instanceof Error ? err.message : err)
    await admin.from('calendar_connections')
      .update({ sync_error: 'La synchronisation initiale a échoué.' })
      .eq('user_id', userId)
  }
}

/** Supprime l'agenda « Unilien » chez le fournisseur et révoque l'accès. */
async function removeRemote(conn: StoredConnection): Promise<void> {
  const api = PROVIDERS[conn.provider]
  const refreshToken = await decryptToken(conn.refresh_token_enc)
  await api.deleteCalendar((await api.refreshTokens(refreshToken)).access_token, conn.calendar_id)
  await api.revokeToken(refreshToken)
}

async function disconnect(admin: SupabaseClient, userId: string): Promise<void> {
  const { data: conn } = await admin
    .from('calendar_connections')
    .select('provider, calendar_id, refresh_token_enc')
    .eq('user_id', userId)
    .maybeSingle()
  if (!conn) return

  try {
    await removeRemote(conn as StoredConnection)
  } catch (err) {
    // Accès déjà révoqué par l'utilisateur : on supprime quand même la connexion
    console.error('google-calendar disconnect cleanup error:', err instanceof Error ? err.message : err)
  }

  const { error } = await admin.from('calendar_connections').delete().eq('user_id', userId)
  if (error) throw new Error(`Delete connection error: ${error.message}`)
}
