import { z } from 'zod'
import { supabase } from '@/lib/supabase/client'
import { resolveAvatarUrl } from '@/lib/supabase/avatars'
import { logger } from '@/lib/logger'
import { sanitizeText, sanitizeFileExtension } from '@/lib/sanitize'
import { logAudit } from '@/services/auditService'
import type { Profile, Employer, Employee, PchAllocation } from '@/types'
import { PCH_TARIFFS_2026, totalPchHours } from '@/lib/pch/pchTariffs'
import type { ProfileDbRow } from '@/types/database'
import { mapProfileFromDb } from '@/lib/mappers'

// ============================================
// PROFILE (informations personnelles)
// ============================================

/**
 * Récupère un profil par son ID utilisateur.
 * emailOverride permet de forcer l'email depuis le token auth (source de vérité).
 */
/**
 * Retourne le nom complet d'un profil (prénom + nom).
 * Fallback : 'Utilisateur' si le profil n'existe pas.
 */
export async function getProfileName(profileId: string): Promise<string> {
  const { data } = await supabase
    .from('profiles')
    .select('first_name, last_name')
    .eq('id', profileId)
    .single()

  if (!data) return 'Utilisateur'
  return `${data.first_name} ${data.last_name}`.trim() || 'Utilisateur'
}

export async function getProfileById(
  userId: string,
  emailOverride?: string
): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, first_name, last_name, email, phone, avatar_url, accessibility_settings, account_pending, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle()

  if (error) {
    logger.error('Erreur récupération profil:', error)
    return null
  }

  return data ? mapProfileFromDb(data as ProfileDbRow, emailOverride) : null
}

/**
 * Première connexion d'un salarié ajouté par son employeur : le compte n'est
 * plus « en attente » (fin du blocage des emails applicatifs, plus d'invitation).
 */
export async function activateOwnAccount(userId: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ account_pending: false })
    .eq('id', userId)
    .eq('account_pending', true)

  if (error) {
    logger.error('Erreur activation du compte:', error)
  }
}

/**
 * Crée un profil minimal (fallback si le trigger Supabase ne l'a pas créé).
 * Retourne true si la création a réussi.
 */
export async function createFallbackProfile(profile: {
  id: string
  role: string
  firstName: string
  lastName: string
  email: string | null
}): Promise<boolean> {
  const { error } = await supabase.from('profiles').insert({
    id: profile.id,
    role: profile.role,
    first_name: profile.firstName,
    last_name: profile.lastName,
    email: profile.email,
    phone: null,
    avatar_url: null,
    accessibility_settings: {},
  })

  if (error) {
    logger.error('Erreur création profil fallback:', error)
    return false
  }

  return true
}

export async function updateProfile(
  profileId: string,
  data: Partial<Pick<Profile, 'firstName' | 'lastName' | 'phone'>>
) {
  const { error } = await supabase
    .from('profiles')
    .update({
      first_name: data.firstName ? sanitizeText(data.firstName) : undefined,
      last_name: data.lastName ? sanitizeText(data.lastName) : undefined,
      phone: data.phone ? sanitizeText(data.phone) : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileId)

  if (error) {
    logger.error('Erreur mise à jour profil:', error)
    throw new Error(error.message)
  }
}

// ============================================
// AVATAR
// ============================================

const AVATAR_BUCKET = 'avatars'
const MAX_FILE_SIZE = 2 * 1024 * 1024 // 2MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

export interface AvatarUploadResult {
  url: string
}

/**
 * Valide un fichier avatar
 */
export function validateAvatarFile(file: File): { valid: boolean; error?: string } {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: 'Format non supporté. Utilisez JPG, PNG, GIF ou WebP.',
    }
  }

  if (file.size > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: 'Le fichier est trop volumineux. Taille maximum : 2 Mo.',
    }
  }

  return { valid: true }
}

/**
 * Upload un avatar et retourne l'URL publique
 */
export async function uploadAvatar(
  profileId: string,
  file: File
): Promise<AvatarUploadResult> {
  // Valider le fichier
  const validation = validateAvatarFile(file)
  if (!validation.valid) {
    throw new Error(validation.error)
  }

  // Générer un nom de fichier unique
  const fileExt = sanitizeFileExtension(file.name.split('.').pop() || 'jpg')
  const fileName = `${profileId}/${Date.now()}.${fileExt}`

  // Supprimer l'ancien avatar s'il existe
  try {
    const { data: existingFiles } = await supabase.storage
      .from(AVATAR_BUCKET)
      .list(profileId)

    if (existingFiles && existingFiles.length > 0) {
      const filesToDelete = existingFiles.map((f) => `${profileId}/${f.name}`)
      await supabase.storage.from(AVATAR_BUCKET).remove(filesToDelete)
    }
  } catch (err) {
    // Continuer même si la suppression échoue
    logger.warn('Avertissement suppression ancien avatar:', err)
  }

  // Upload le nouveau fichier
  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(fileName, file, {
      cacheControl: '3600',
      upsert: true,
    })

  if (uploadError) {
    logger.error('Erreur upload avatar:', uploadError)
    throw new Error('Erreur lors de l\'upload de l\'image.')
  }

  // Stocker le path dans la DB (pas l'URL publique — immuable face aux migrations)
  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      avatar_url: fileName,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileId)

  if (updateError) {
    logger.error('Erreur mise à jour avatar_url:', updateError)
    throw new Error('Erreur lors de la mise à jour du profil.')
  }

  const resolved = resolveAvatarUrl(fileName)
  if (!resolved) {
    throw new Error('Impossible de résoudre l\'URL de l\'avatar uploadé.')
  }
  return { url: resolved }
}

/**
 * Supprime l'avatar d'un profil
 */
export async function deleteAvatar(profileId: string): Promise<void> {
  // Supprimer les fichiers du storage
  try {
    const { data: existingFiles } = await supabase.storage
      .from(AVATAR_BUCKET)
      .list(profileId)

    if (existingFiles && existingFiles.length > 0) {
      const filesToDelete = existingFiles.map((f) => `${profileId}/${f.name}`)
      await supabase.storage.from(AVATAR_BUCKET).remove(filesToDelete)
    }
  } catch (err) {
    logger.warn('Avertissement suppression fichiers avatar:', err)
  }

  // Mettre à jour le profil
  const { error } = await supabase
    .from('profiles')
    .update({
      avatar_url: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileId)

  if (error) {
    logger.error('Erreur suppression avatar:', error)
    throw new Error('Erreur lors de la suppression de l\'avatar.')
  }
}

// ============================================
// EMPLOYER (profil employeur)
// ============================================

export async function getEmployer(profileId: string): Promise<Employer | null> {
  // Données générales (accessibles aux employés/aidants via RLS)
  const { data, error } = await supabase
    .from('employers')
    .select('profile_id, address, cesu_number, pch_beneficiary, pch_monthly_amount, pch_allocations, pch_monthly_hours, emergency_contacts')
    .eq('profile_id', profileId)
    .maybeSingle()

  if (error) {
    logger.error('Erreur récupération employeur:', error)
    return null
  }

  if (!data) return null

  // Données de santé (RLS strict : propriétaire uniquement)
  // Lecture via vue déchiffrée (pgsodium, migration 058)
  const { data: healthData } = await supabase
    .from('employer_health_data_v')
    .select('handicap_type, handicap_name, specific_needs')
    .eq('profile_id', profileId)
    .maybeSingle()

  if (healthData) {
    logAudit({
      action: 'read',
      resource: 'employer_health_data',
      resourceId: profileId,
      fields: ['handicap_type', 'handicap_name', 'specific_needs'],
    })
  }

  return {
    profileId: data.profile_id,
    address: data.address as Employer['address'],
    handicapType: healthData?.handicap_type || undefined,
    handicapName: healthData?.handicap_name || undefined,
    specificNeeds: healthData?.specific_needs || undefined,
    cesuNumber: data.cesu_number || undefined,
    pchBeneficiary: data.pch_beneficiary ?? false,
    pchMonthlyAmount: data.pch_monthly_amount || undefined,
    pchAllocations: sanitizePchAllocations(data.pch_allocations),
    pchMonthlyHours: data.pch_monthly_hours || undefined,
    emergencyContacts: (data.emergency_contacts || []) as Employer['emergencyContacts'],
  }
}

/** Garde uniquement les dispositifs connus avec un nombre d'heures valide (0–744 h/mois) */
function sanitizePchAllocations(raw: unknown): PchAllocation[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (a): a is PchAllocation =>
      !!a && typeof a === 'object' &&
      a.type in PCH_TARIFFS_2026 &&
      Number.isFinite(a.hours) && a.hours >= 0 && a.hours <= 744,
  ).map(({ type, hours }) => ({ type, hours }))
}

const VALID_HANDICAP_TYPES = ['moteur', 'visuel', 'auditif', 'cognitif', 'psychique', 'polyhandicap', 'maladie_invalidante', 'autre']

export async function upsertEmployer(profileId: string, data: Partial<Employer>) {
  const sanitizedAddress = data.address ? {
    street: data.address.street ? sanitizeText(data.address.street) : '',
    city: data.address.city ? sanitizeText(data.address.city) : '',
    postalCode: data.address.postalCode ? sanitizeText(data.address.postalCode) : '',
    country: data.address.country || 'France',
  } : {}

  const pchAllocations = sanitizePchAllocations(data.pchAllocations)

  // Données générales (table employers)
  const payload = {
    profile_id: profileId,
    address: sanitizedAddress,
    cesu_number: data.cesuNumber ? sanitizeText(data.cesuNumber) : null,
    pch_beneficiary: data.pchBeneficiary ?? false,
    pch_monthly_amount: Number.isFinite(data.pchMonthlyAmount) ? data.pchMonthlyAmount : null,
    pch_allocations: pchAllocations,
    pch_monthly_hours: pchAllocations.length ? totalPchHours(pchAllocations) : null,
    emergency_contacts: data.emergencyContacts || [],
  }

  const { error } = await supabase
    .from('employers')
    .upsert(payload, { onConflict: 'profile_id' })

  if (error) {
    logger.error('Erreur mise à jour employeur:', error)
    throw new Error(error.message)
  }

  // Données de santé (table séparée, RLS strict, chiffrées pgsodium)
  // Écriture via RPC qui chiffre côté serveur (migration 058)
  const hasHealthData = data.handicapType || data.handicapName || data.specificNeeds
  if (hasHealthData !== undefined) {
    const healthType = data.handicapType && VALID_HANDICAP_TYPES.includes(data.handicapType) ? data.handicapType : null
    const healthName = data.handicapName ? sanitizeText(data.handicapName) : null
    const healthNeeds = data.specificNeeds ? sanitizeText(data.specificNeeds) : null

    const { error: healthError } = await supabase.rpc('upsert_employer_health_data', {
      p_handicap_type: healthType,
      p_handicap_name: healthName,
      p_specific_needs: healthNeeds,
    })

    if (healthError) {
      logger.error('Erreur mise à jour données santé employeur:', healthError)
      throw new Error(healthError.message)
    }

    const modifiedFields = [
      data.handicapType !== undefined && 'handicap_type',
      data.handicapName !== undefined && 'handicap_name',
      data.specificNeeds !== undefined && 'specific_needs',
    ].filter(Boolean) as string[]

    logAudit({
      action: 'update',
      resource: 'employer_health_data',
      resourceId: profileId,
      fields: modifiedFields,
    })
  }
}

// ============================================
// EMPLOYEE (profil auxiliaire)
// ============================================

export async function getEmployee(profileId: string): Promise<Employee | null> {
  const { data, error } = await supabase
    .from('employees')
    .select('profile_id, qualifications, languages, max_distance_km, availability_template, drivers_license, address, date_of_birth, social_security_number, iban, emergency_contacts')
    .eq('profile_id', profileId)
    .maybeSingle()

  if (error) {
    logger.error('Erreur récupération employé:', error)
    return null
  }

  if (!data) return null

  // Mapper drivers_license si présent
  const driversLicense = data.drivers_license
    ? {
        hasLicense: data.drivers_license.has_license,
        licenseType: data.drivers_license.license_type,
        hasVehicle: data.drivers_license.has_vehicle,
      }
    : undefined

  // Mapper address si présent
  const address = data.address
    ? {
        street: data.address.street || '',
        city: data.address.city || '',
        postalCode: data.address.postalCode || '',
        country: 'France',
      }
    : undefined

  const hasSensitiveData = data.social_security_number || data.iban || data.date_of_birth
  if (hasSensitiveData) {
    logAudit({
      action: 'read',
      resource: 'employee_sensitive',
      resourceId: profileId,
      fields: [
        data.social_security_number && 'social_security_number',
        data.iban && 'iban',
        data.date_of_birth && 'date_of_birth',
      ].filter(Boolean) as string[],
    })
  }

  return {
    profileId: data.profile_id,
    qualifications: data.qualifications || [],
    languages: data.languages || [],
    maxDistanceKm: data.max_distance_km || undefined,
    availabilityTemplate: data.availability_template as Employee['availabilityTemplate'],
    driversLicense,
    address,
    dateOfBirth: data.date_of_birth || undefined,
    socialSecurityNumber: data.social_security_number || undefined,
    iban: data.iban || undefined,
    emergencyContacts: data.emergency_contacts || [],
  }
}

export async function upsertEmployee(profileId: string, data: Partial<Employee>) {
  // Mapper driversLicense vers le format DB
  const driversLicenseDb = data.driversLicense
    ? {
        has_license: data.driversLicense.hasLicense,
        license_type: data.driversLicense.licenseType || null,
        has_vehicle: data.driversLicense.hasVehicle,
      }
    : null

  // Mapper address vers le format DB
  const addressDb = data.address
    ? {
        street: data.address.street ? sanitizeText(data.address.street) : null,
        city: data.address.city ? sanitizeText(data.address.city) : null,
        postalCode: data.address.postalCode ? sanitizeText(data.address.postalCode) : null,
      }
    : null

  const payload = {
    profile_id: profileId,
    qualifications: data.qualifications || [],
    languages: data.languages || [],
    max_distance_km: data.maxDistanceKm || null,
    availability_template: data.availabilityTemplate || {},
    drivers_license: driversLicenseDb,
    address: addressDb,
    date_of_birth: data.dateOfBirth || null,
    social_security_number: data.socialSecurityNumber ? sanitizeText(data.socialSecurityNumber) : null,
    iban: data.iban ? sanitizeText(data.iban) : null,
    emergency_contacts: (data.emergencyContacts || []).map(c => ({
      name: sanitizeText(c.name),
      phone: sanitizeText(c.phone),
      relationship: sanitizeText(c.relationship),
    })),
  }

  const { error } = await supabase
    .from('employees')
    .upsert(payload, { onConflict: 'profile_id' })

  if (error) {
    logger.error('Erreur mise à jour employé:', error)
    throw new Error(error.message)
  }

  const sensitiveFields = [
    data.socialSecurityNumber !== undefined && 'social_security_number',
    data.iban !== undefined && 'iban',
    data.dateOfBirth !== undefined && 'date_of_birth',
  ].filter(Boolean) as string[]

  if (sensitiveFields.length > 0) {
    logAudit({
      action: 'update',
      resource: 'employee_sensitive',
      resourceId: profileId,
      fields: sensitiveFields,
    })
  }
}

/**
 * Demande le changement d'email du compte connecté. Supabase envoie un lien à
 * l'ancienne ET à la nouvelle adresse ; `profiles.email` suit par trigger (mig 010).
 */
export async function requestEmailChange(newEmail: string): Promise<void> {
  if (!z.string().email().safeParse(newEmail).success) {
    throw new Error('Adresse email invalide.')
  }
  const { error } = await supabase.auth.updateUser(
    { email: newEmail },
    { emailRedirectTo: `${window.location.origin}/parametres` },
  )
  if (!error) return

  logger.error("Erreur changement d'email:", error.code)
  if (error.code === 'email_exists' || error.code === 'email_address_invalid') {
    throw new Error('Cette adresse ne peut pas être utilisée. Essayez-en une autre.')
  }
  if (error.code === 'over_email_send_rate_limit') {
    throw new Error('Trop de demandes. Réessayez dans quelques minutes.')
  }
  throw new Error("Le changement d'email a échoué. Réessayez.")
}
