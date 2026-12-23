// ============================================
// Google Agenda : chiffrement du refresh token, OAuth, événements.
// Utilisé par l'Edge Function `google-calendar` (connexion et synchro).
// Chiffrement, state et lecture des interventions sont communs avec outlookCalendar.ts.
// ============================================
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
const CAL_API = 'https://www.googleapis.com/calendar/v3'
const TIME_ZONE = 'Europe/Paris'

const SHIFT_TYPE_LABELS: Record<string, string> = {
  effective: 'Intervention',
  presence_day: 'Présence jour',
  presence_night: 'Présence nuit',
  guard_24h: 'Garde 24h',
}

export function env(name: string): string {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`Missing env ${name}`)
  return v
}

// ─── Chiffrement / signature (clé CALENDAR_TOKEN_KEY, hors base) ───────────

const enc = new TextEncoder()
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function deriveKey(usage: 'aes' | 'hmac'): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`${usage}:${env('CALENDAR_TOKEN_KEY')}`))
  return usage === 'aes'
    ? crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    : crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export async function encryptToken(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey('aes'), enc.encode(plain)))
  const out = new Uint8Array(iv.length + ct.length)
  out.set(iv)
  out.set(ct, iv.length)
  return b64(out)
}

export async function decryptToken(stored: string): Promise<string> {
  const data = unb64(stored)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, await deriveKey('aes'), data.slice(12))
  return new TextDecoder().decode(plain)
}

/** State OAuth signé (anti-CSRF) : lie le callback à l'utilisateur et au fournisseur, valable 10 min. */
export async function signState(userId: string, provider: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ uid: userId, provider, exp: Date.now() + 10 * 60_000 })))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await deriveKey('hmac'), enc.encode(payload)))
  return `${payload}.${b64url(sig)}`
}

export async function verifyState(state: string): Promise<{ userId: string; provider: string } | null> {
  const [payload, sig] = state.split('.')
  if (!payload || !sig) return null
  const fromUrl = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  try {
    const ok = await crypto.subtle.verify('HMAC', await deriveKey('hmac'), fromUrl(sig), enc.encode(payload))
    if (!ok) return null
    const { uid, provider, exp } = JSON.parse(new TextDecoder().decode(fromUrl(payload)))
    return typeof uid === 'string' && exp > Date.now() ? { userId: uid, provider } : null
  } catch {
    return null
  }
}

/**
 * Secret des appels internes DB → fonction (triggers pg_net), dérivé de CALENDAR_TOKEN_KEY :
 * pas de variable d'env en plus. Même valeur dans le secret Vault `calendar_sync_secret`.
 */
async function syncSecret(): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await deriveKey('hmac'), enc.encode('calendar-sync')))
}

export async function verifySyncSecret(received: string | null): Promise<boolean> {
  if (!received) return false
  const expected = await syncSecret()
  const got = enc.encode(received)
  const exp = enc.encode(b64url(expected))
  // Comparaison à temps constant
  let diff = got.length ^ exp.length
  for (let i = 0; i < exp.length; i++) diff |= exp[i] ^ (got[i] ?? 0)
  return diff === 0
}

// ─── OAuth ─────────────────────────────────────────────────────────────────

export interface OAuthTokens {
  access_token: string
  refresh_token?: string
  scope?: string
}

/** Commune aux deux fournisseurs : le state signé dit lequel rappelle. */
export function redirectUri(): string {
  return `${env('SUPABASE_PUBLIC_URL')}/functions/v1/google-calendar`
}

export function authUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env('GOOGLE_CALENDAR_CLIENT_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: GOOGLE_SCOPE,
    access_type: 'offline',
    prompt: 'consent', // garantit un refresh_token même après une 1re connexion
    include_granted_scopes: 'false',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

async function tokenRequest(body: Record<string, string>): Promise<OAuthTokens> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_CALENDAR_CLIENT_ID'),
      client_secret: env('GOOGLE_CALENDAR_CLIENT_SECRET'),
      ...body,
    }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`Google token error: ${json.error ?? res.status}`)
  return json
}

export function exchangeCode(code: string) {
  return tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() })
}

export function refreshTokens(refreshToken: string): Promise<OAuthTokens> {
  return tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' })
}

/** L'utilisateur peut décocher le scope sur l'écran de consentement. */
export function hasCalendarScope(scope: string | undefined): boolean {
  return scope?.split(' ').includes(GOOGLE_SCOPE) ?? false
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' })
}

// ─── Agenda & événements ──────────────────────────────────────────────────

async function calFetch(accessToken: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${CAL_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
  })
}

export async function createUnilienCalendar(accessToken: string): Promise<string> {
  const res = await calFetch(accessToken, '/calendars', {
    method: 'POST',
    body: JSON.stringify({ summary: 'Unilien', description: 'Mes interventions Unilien', timeZone: TIME_ZONE }),
  })
  if (!res.ok) throw new Error(`Google calendar create error: ${res.status}`)
  return (await res.json()).id
}

export async function deleteCalendar(accessToken: string, calendarId: string): Promise<void> {
  const res = await calFetch(accessToken, `/calendars/${encodeURIComponent(calendarId)}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google calendar delete error: ${res.status}`)
}

export interface ShiftRow {
  id: string
  date: string // YYYY-MM-DD
  start_time: string // HH:MM[:SS]
  end_time: string
  status: string
  shift_type: string
  /** Prénom de l'autre partie : l'employeur (agenda d'un auxi) ou l'auxi (agenda d'un employeur) */
  counterpartFirstName: string | null
}

/** ID d'événement Google déterministe (base32hex) : une intervention = un événement, sans doublon. */
export function eventId(shiftId: string): string {
  return `u${shiftId.replace(/-/g, '').toLowerCase()}`
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Contenu minimal (pas d'adresse, de notes ni de donnée de santé) : l'agenda est stocké chez Google ou Microsoft. */
export function shiftToEvent(shift: ShiftRow, siteUrl: string) {
  const start = shift.start_time.slice(0, 5)
  const end = shift.end_time.slice(0, 5)
  // Fin <= début : l'intervention finit le lendemain (nuit, garde 24h)
  const endDate = end <= start ? nextDay(shift.date) : shift.date
  const label = SHIFT_TYPE_LABELS[shift.shift_type] ?? 'Intervention'
  return {
    id: eventId(shift.id),
    summary: shift.counterpartFirstName ? `${label} · ${shift.counterpartFirstName}` : label,
    description: `Détails dans Unilien : ${siteUrl}/planning`,
    start: { dateTime: `${shift.date}T${start}:00`, timeZone: TIME_ZONE },
    end: { dateTime: `${endDate}T${end}:00`, timeZone: TIME_ZONE },
    status: 'confirmed',
    reminders: { useDefault: true },
  }
}

export type CalendarEvent = ReturnType<typeof shiftToEvent>

/** Crée ou met à jour l'événement d'une intervention. */
export async function upsertEvent(accessToken: string, calendarId: string, event: CalendarEvent): Promise<void> {
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`
  let res = await calFetch(accessToken, `${base}/${event.id}`, { method: 'PUT', body: JSON.stringify(event) })
  if (res.status === 404) {
    res = await calFetch(accessToken, base, { method: 'POST', body: JSON.stringify(event) })
  }
  if (!res.ok) throw new Error(`Google event upsert error: ${res.status}`)
}

export async function deleteEvent(accessToken: string, calendarId: string, shiftId: string): Promise<void> {
  const res = await calFetch(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${eventId(shiftId)}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google event delete error: ${res.status}`)
}

export type CalendarRole = 'employee' | 'employer'

/**
 * Interventions à synchroniser : J-7 → J+90, hors annulées/absences.
 * Auxi : ses interventions (titre = prénom de l'employeur).
 * Employeur : toutes celles de son équipe (titre = prénom de l'auxi).
 * Avec `shiftId` : cette intervention seule, sans fenêtre de dates (synchro d'une modification).
 */
export async function loadShiftsFor(admin: SupabaseClient, userId: string, role: CalendarRole, shiftId?: string): Promise<ShiftRow[]> {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const counterpart = role === 'employee'
    ? 'party:employers(profile:profiles(first_name))'
    : 'party:employees(profile:profiles(first_name))'
  const query = admin
    .from('shifts')
    .select(`id, date, start_time, end_time, status, shift_type, contract:contracts!inner(employee_id, employer_id, ${counterpart})`)
    .eq(role === 'employee' ? 'contract.employee_id' : 'contract.employer_id', userId)
    .in('status', ['planned', 'completed'])
  const { data, error } = await (shiftId ? query.eq('id', shiftId) : query.gte('date', day(-7)).lte('date', day(90)))
  if (error) throw new Error(`Load shifts error: ${error.message}`)
  type Row = Omit<ShiftRow, 'counterpartFirstName'> & {
    contract: { party: { profile: { first_name: string | null } | null } | null } | null
  }
  return ((data ?? []) as unknown as Row[]).map((s) => ({
    id: s.id,
    date: s.date,
    start_time: s.start_time,
    end_time: s.end_time,
    status: s.status,
    shift_type: s.shift_type,
    counterpartFirstName: s.contract?.party?.profile?.first_name ?? null,
  }))
}
