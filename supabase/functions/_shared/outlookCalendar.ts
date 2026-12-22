// ============================================
// Agenda Outlook (Microsoft Graph) : OAuth et événements.
// Mêmes exports que googleCalendar.ts : l'Edge Function `google-calendar`
// choisit le module selon le fournisseur de la connexion.
// ============================================
import { env, eventId, redirectUri, type CalendarEvent, type OAuthTokens } from './googleCalendar.ts'

// Pas de scope « agendas créés par l'app » chez Microsoft : l'accès couvre tous les agendas
// du compte. Le code ne doit JAMAIS lire ni écrire hors de l'agenda « Unilien » (calendar_id).
const SCOPE = 'offline_access https://graph.microsoft.com/Calendars.ReadWrite'
const OAUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0'
const GRAPH = 'https://graph.microsoft.com/v1.0'

// Graph n'accepte pas d'id choisi : l'id d'intervention est rangé dans une propriété étendue
const SHIFT_PROPERTY = 'String {8f0c1c5e-6a5b-4c0e-9d53-2b7e41f0a9c4} Name UnilienShiftId'

// ─── OAuth ─────────────────────────────────────────────────────────────────

export function authUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env('OUTLOOK_CALENDAR_CLIENT_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPE,
    prompt: 'select_account',
    state,
  })
  return `${OAUTH}/authorize?${params}`
}

async function tokenRequest(body: Record<string, string>): Promise<OAuthTokens> {
  const res = await fetch(`${OAUTH}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('OUTLOOK_CALENDAR_CLIENT_ID'),
      client_secret: env('OUTLOOK_CALENDAR_CLIENT_SECRET'),
      scope: SCOPE,
      ...body,
    }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`Microsoft token error: ${json.error ?? res.status}`)
  return json
}

export function exchangeCode(code: string): Promise<OAuthTokens> {
  return tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() })
}

/** Microsoft renvoie un nouveau refresh token à chaque appel : le stocker prolonge l'accès (90 j). */
export function refreshTokens(refreshToken: string): Promise<OAuthTokens> {
  return tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' })
}

export function hasCalendarScope(scope: string | undefined): boolean {
  // Renvoyé avec ou sans le préfixe https://graph.microsoft.com/
  return /(^|[ /])calendars\.readwrite( |$)/i.test(scope ?? '')
}

/** Microsoft n'a pas de révocation par token : l'utilisateur retire l'accès depuis son compte. */
export async function revokeToken(): Promise<void> {}

// ─── Agenda & événements ──────────────────────────────────────────────────

/** Graph limite à 4 requêtes simultanées par boîte : une création en masse déclenche des 429. */
async function graphFetch(accessToken: string, path: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${GRAPH}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    })
    if (res.status !== 429 || attempt === 4) return res
    await res.body?.cancel()
    const seconds = Math.min(Number(res.headers.get('Retry-After')) || 2 ** attempt, 10)
    await new Promise((resolve) => setTimeout(resolve, (seconds + Math.random()) * 1000))
  }
}

export async function createUnilienCalendar(accessToken: string): Promise<string> {
  // Nom déjà pris : on en crée un autre, jamais réutiliser un agenda existant (supprimé à la déconnexion)
  for (const name of ['Unilien', 'Unilien 2', 'Unilien 3']) {
    const res = await graphFetch(accessToken, '/me/calendars', { method: 'POST', body: JSON.stringify({ name }) })
    const json = await res.json()
    if (res.ok) return json.id
    if (res.status !== 409 && json.error?.code !== 'ErrorFolderExists') {
      throw new Error(`Outlook calendar create error: ${res.status}`)
    }
  }
  throw new Error('Outlook calendar create error: name taken')
}

export async function deleteCalendar(accessToken: string, calendarId: string): Promise<void> {
  const res = await graphFetch(accessToken, `/me/calendars/${encodeURIComponent(calendarId)}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw new Error(`Outlook calendar delete error: ${res.status}`)
}

async function findEventIds(accessToken: string, calendarId: string, id: string): Promise<string[]> {
  const filter = `singleValueExtendedProperties/any(ep:ep/id eq '${SHIFT_PROPERTY}' and ep/value eq '${id}')`
  const res = await graphFetch(accessToken, `/me/calendars/${encodeURIComponent(calendarId)}/events?$select=id&$filter=${encodeURIComponent(filter)}`)
  if (!res.ok) throw new Error(`Outlook event lookup error: ${res.status}`)
  return ((await res.json()).value as { id: string }[]).map((e) => e.id)
}

async function removeEvents(accessToken: string, ids: string[]): Promise<void> {
  for (const id of ids) {
    const res = await graphFetch(accessToken, `/me/events/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404) throw new Error(`Outlook event delete error: ${res.status}`)
  }
}

/** Crée ou met à jour l'événement d'une intervention (et retire un doublon né de deux synchros simultanées). */
export async function upsertEvent(accessToken: string, calendarId: string, event: CalendarEvent): Promise<void> {
  const [existing, ...duplicates] = await findEventIds(accessToken, calendarId, event.id)
  const body = {
    subject: event.summary,
    body: { contentType: 'text', content: event.description },
    start: event.start,
    end: event.end,
  }
  const res = existing
    ? await graphFetch(accessToken, `/me/events/${encodeURIComponent(existing)}`, { method: 'PATCH', body: JSON.stringify(body) })
    : await graphFetch(accessToken, `/me/calendars/${encodeURIComponent(calendarId)}/events`, {
        method: 'POST',
        body: JSON.stringify({ ...body, singleValueExtendedProperties: [{ id: SHIFT_PROPERTY, value: event.id }] }),
      })
  if (!res.ok) throw new Error(`Outlook event upsert error: ${res.status}`)
  await removeEvents(accessToken, duplicates)
}

export async function deleteEvent(accessToken: string, calendarId: string, shiftId: string): Promise<void> {
  await removeEvents(accessToken, await findEventIds(accessToken, calendarId, eventId(shiftId)))
}
