// ============================================
// SUPABASE EDGE FUNCTION: invite-employee
// Deux actions (employeur uniquement) :
// - action 'create' (défaut) : crée le compte d'un salarié (email et/ou
//   téléphone). Avec sendInvite + email, envoie aussi l'email d'invitation ;
//   sinon le compte reste « en attente » mais peut être planifié.
// - action 'invite' : invite un salarié déjà créé et jamais connecté, par
//   email ou en renvoyant un lien à partager (SMS, WhatsApp...). Avec
//   delivery 'none', corrige seulement son email.
// ============================================
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'
import { createRateLimiter } from '../_shared/rateLimit.ts'

const rateLimiter = createRateLimiter(5) // max 5 invitations/min

interface CreatePayload {
  action?: 'create'
  email?: string
  phone?: string
  firstName: string
  lastName: string
  employerId: string
  sendInvite?: boolean
}

interface InvitePayload {
  action: 'invite'
  employeeId: string
  employerId: string
  email?: string
  delivery: 'email' | 'link' | 'none'
}

const ALLOWED_ORIGINS = [
  'https://unilien.app',
  'https://www.unilien.app',
]

// Mêmes règles que les CHECK de public.profiles
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^(\+33|0)[1-9][0-9]{8}$/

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

function normalizeEmail(email?: string): string | undefined {
  const e = email?.toLowerCase().trim()
  return e ? e : undefined
}

/** 06 12 34 56 78 → +33612345678 (format attendu par GoTrue et profiles) */
function normalizePhone(phone?: string): string | undefined {
  const p = phone?.replace(/[\s.-]/g, '')
  if (!p) return undefined
  return p.startsWith('0') ? `+33${p.slice(1)}` : p
}

function inviteRedirect(): string {
  return `${Deno.env.get('SITE_URL') || 'https://unilien.app'}/reinitialisation`
}

async function emailTaken(admin: SupabaseClient, email: string, exceptId?: string): Promise<boolean> {
  const { data } = await admin.from('profiles').select('id').eq('email', email).maybeSingle()
  return !!data && data.id !== exceptId
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) })
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
    })

  try {
    const authHeader = req.headers.get('authorization')
    if (!authHeader) {
      return json({ error: 'Authorization required' }, 401)
    }

    const payload = (await req.json()) as CreatePayload | InvitePayload

    if (!payload.employerId) {
      return json({ error: 'Missing required field: employerId' }, 400)
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    // Verify the caller is actually the employer
    const token = authHeader.replace('Bearer ', '')
    const { data: { user: caller }, error: authError } = await supabaseAdmin.auth.getUser(token)

    // Rate limiting par utilisateur authentifié
    if (caller && rateLimiter.isLimited(caller.id)) {
      return rateLimiter.tooManyRequestsResponse({ ...corsHeaders(req), 'Content-Type': 'application/json' })
    }

    if (authError || !caller || caller.id !== payload.employerId) {
      console.error('Auth check failed:', authError?.message, 'caller:', caller?.id)
      return json({ error: 'Unauthorized: caller must be the employer' }, 403)
    }

    // Identity match is not enough: an employee/caregiver account could pass
    // its own id as employerId. Only the employer role may send invitations.
    const { data: callerProfile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', caller.id)
      .maybeSingle()

    if (callerProfile?.role !== 'employer') {
      console.error('Role check failed: caller', caller.id, 'has role', callerProfile?.role)
      return json({ error: 'Unauthorized: caller must be the employer' }, 403)
    }

    if (payload.action === 'invite') {
      return await inviteExisting(supabaseAdmin, payload, json)
    }
    return await createEmployee(supabaseAdmin, payload, json)
  } catch (err) {
    console.error('Unexpected error:', err)
    return json({ error: 'Internal server error' }, 500)
  }
})

type Json = (body: unknown, status?: number) => Response

async function createEmployee(admin: SupabaseClient, p: CreatePayload, json: Json): Promise<Response> {
  const firstName = p.firstName?.trim()
  const lastName = p.lastName?.trim()
  const email = normalizeEmail(p.email)
  const phone = normalizePhone(p.phone)
  // Rétrocompatible : l'ancien client envoyait toujours un email et attendait l'invitation
  const sendInvite = p.sendInvite ?? true

  if (!firstName || !lastName) {
    return json({ error: 'Missing required fields: firstName, lastName' }, 400)
  }
  if (!email && !phone) {
    return json({ error: 'Renseignez au moins un email ou un numéro de téléphone.' }, 400)
  }
  if (email && !EMAIL_RE.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400)
  }
  if (phone && !PHONE_RE.test(phone)) {
    return json({ error: 'Numéro de téléphone invalide.' }, 400)
  }

  // Do not echo the existing profile's id or role back to the caller:
  // that would let any employer enumerate accounts and harvest UUIDs.
  if (email && await emailTaken(admin, email)) {
    return json({
      error: "Cette adresse email est déjà utilisée par un autre compte Unilien (employeur ou aidant). "
        + "Saisissez une autre adresse, ou ajoutez l'auxiliaire avec son numéro de téléphone seul.",
    }, 409)
  }

  const metadata = { first_name: firstName, last_name: lastName, role: 'employee' }
  let userId: string

  if (sendInvite && email) {
    // Crée le compte auth + envoie le lien d'invitation
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: metadata,
      redirectTo: inviteRedirect(),
    })
    if (error) {
      console.error('Invite error:', error)
      return json({ error: "L'email d'invitation n'a pas pu être envoyé. Vérifiez l'adresse puis réessayez dans quelques minutes." }, 500)
    }
    userId = data.user.id
  } else {
    // Compte sans mot de passe ni email envoyé : planifiable, invitable plus tard
    const { data, error } = await admin.auth.admin.createUser({
      email,
      phone,
      email_confirm: false,
      phone_confirm: false,
      user_metadata: metadata,
    })
    if (error) {
      console.error('Create user error:', error)
      // GoTrue refuse un téléphone déjà utilisé : message générique (pas d'énumération)
      return json({
        error: "Impossible d'ajouter cet auxiliaire : son email ou son numéro de téléphone est déjà "
          + 'utilisé par un autre compte Unilien. Vérifiez-les ou essayez avec un autre.',
      }, 409)
    }
    userId = data.user.id
  }

  const { error: profileError } = await admin.from('profiles').upsert({
    id: userId,
    email: email ?? null,
    phone: phone ?? null,
    first_name: firstName,
    last_name: lastName,
    role: 'employee',
    account_pending: true,
  })
  if (profileError) {
    console.error('Profile creation error:', profileError)
    // Sans profil, le contrat ne peut pas être créé : on annule le compte auth
    await admin.auth.admin.deleteUser(userId)
    return json({ error: 'Erreur lors de la création du profil.' }, 500)
  }

  const { error: employeeError } = await admin.from('employees').upsert({
    profile_id: userId,
    qualifications: [],
    languages: [],
  })
  if (employeeError) {
    console.error('Employee creation error:', employeeError)
    await admin.auth.admin.deleteUser(userId) // cascade sur profiles
    return json({ error: 'Erreur lors de la création du salarié.' }, 500)
  }

  return json({ success: true, userId, invited: sendInvite && !!email })
}

async function inviteExisting(admin: SupabaseClient, p: InvitePayload, json: Json): Promise<Response> {
  if (!p.employeeId || !['email', 'link', 'none'].includes(p.delivery)) {
    return json({ error: 'Missing required fields: employeeId, delivery' }, 400)
  }

  // L'employeur ne peut inviter que ses propres salariés
  const { data: contract } = await admin
    .from('contracts')
    .select('id')
    .eq('employer_id', p.employerId)
    .eq('employee_id', p.employeeId)
    .limit(1)
    .maybeSingle()
  if (!contract) {
    return json({ error: 'Salarié introuvable.' }, 404)
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('email, first_name, last_name, account_pending')
    .eq('id', p.employeeId)
    .maybeSingle()
  if (!profile) {
    return json({ error: 'Salarié introuvable.' }, 404)
  }
  // Un compte déjà utilisé ne doit jamais redonner de lien de connexion à l'employeur
  if (!profile.account_pending) {
    return json({ error: 'Ce salarié a déjà activé son compte.' }, 409)
  }

  const email = normalizeEmail(p.email) ?? profile.email ?? undefined
  if (!email) {
    return json({ error: "Ajoutez l'email du salarié pour l'inviter." }, 400)
  }
  if (!EMAIL_RE.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400)
  }

  if (email !== profile.email) {
    if (await emailTaken(admin, email, p.employeeId)) {
      return json({
        error: 'Cette adresse email est déjà utilisée par un autre compte Unilien. Saisissez une autre adresse.',
      }, 409)
    }
    const { error: updErr } = await admin.auth.admin.updateUserById(p.employeeId, { email, email_confirm: false })
    if (updErr) {
      console.error('Update email error:', updErr)
      return json({ error: "Impossible d'enregistrer cet email : vérifiez l'adresse ou essayez-en une autre." }, 409)
    }
    await admin.from('profiles').update({ email }).eq('id', p.employeeId)
  }

  const data = { first_name: profile.first_name, last_name: profile.last_name, role: 'employee' }

  if (p.delivery === 'email') {
    const { error } = await admin.auth.admin.inviteUserByEmail(email, { data, redirectTo: inviteRedirect() })
    if (error) {
      console.error('Invite error:', error)
      return json({ error: "L'email d'invitation n'a pas pu être envoyé. Vérifiez l'adresse puis réessayez dans quelques minutes." }, 500)
    }
    return json({ success: true })
  }

  // Aussi pour 'none' : un nouveau lien invalide celui déjà parti à la mauvaise adresse
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: 'invite',
    email,
    options: { data, redirectTo: inviteRedirect() },
  })
  if (error || !link?.properties?.action_link) {
    console.error('Generate link error:', error)
    return json({
      error: p.delivery === 'none'
        ? "Email enregistré, mais l'ancienne invitation n'a pas pu être annulée. Réessayez."
        : "Impossible de générer le lien d'invitation.",
    }, 500)
  }
  return json(p.delivery === 'none' ? { success: true } : { success: true, link: link.properties.action_link })
}
