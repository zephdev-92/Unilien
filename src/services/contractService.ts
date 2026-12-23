import { supabase } from '@/lib/supabase/client'
import { getEdgeFunctionError } from '@/lib/supabase/edgeFunctionError'
import { logger } from '@/lib/logger'
import type { Contract, CaregiverContractStatus } from '@/types'
import type {
  ContractDbRow,
  ContractWithEmployeeDbRow,
  ContractWithEmployerDbRow,
  ContractWithCaregiverDbRow,
} from '@/types/database'
import {
  createContractCreatedNotification,
  createContractTerminatedNotification,
} from '@/services/notificationService'
import { getProfileName } from '@/services/profileService'
import { calculateAcquiredFromMonths, getLeaveYear } from '@/lib/absence'
import { initializeLeaveBalanceWithOverride } from '@/services/leaveBalanceService'

export interface ContractWithEmployee extends Contract {
  employee?: {
    firstName: string
    lastName: string
  }
  caregiver?: {
    firstName: string
    lastName: string
  }
}

interface ContractCreateData {
  contractType: 'CDI' | 'CDD'
  startDate: Date
  endDate?: Date
  weeklyHours: number
  hourlyRate: number
  // Reprise historique congés (contrat antérieur)
  initialMonthsWorked?: number
  initialTakenDays?: number
}

interface CaregiverContractCreateData {
  startDate: Date
  endDate?: Date
  weeklyHours: number
  pchHourlyRate: number
  caregiverStatus: CaregiverContractStatus
}

interface ContractUpdateData {
  weeklyHours?: number
  hourlyRate?: number
  pchHourlyRate?: number
  caregiverStatus?: CaregiverContractStatus
  status?: 'active' | 'terminated' | 'suspended'
  endDate?: Date
  /** null = retirer la couleur */
  calendarColor?: string | null
}

// ============================================================
// READ OPERATIONS
// ============================================================

export async function getContractById(contractId: string): Promise<Contract | null> {
  const { data, error } = await supabase
    .from('contracts')
    .select('id, employer_id, employee_id, caregiver_id, contract_category, contract_type, start_date, end_date, weekly_hours, hourly_rate, pas_rate, pch_hourly_rate, caregiver_status, status, created_at, updated_at')
    .eq('id', contractId)
    .single()

  if (error) {
    logger.error('Erreur récupération contrat:', error)
    return null
  }

  return mapContractFromDb(data as ContractDbRow)
}

export async function getContractsForEmployer(
  employerId: string
): Promise<ContractWithEmployee[]> {
  // Contrats employé
  const { data: empData, error: empError } = await supabase
    .from('contracts')
    .select(`
      *,
      employee_profile:employees!employee_id(
        profile:profiles!profile_id(
          first_name,
          last_name
        )
      )
    `)
    .eq('employer_id', employerId)
    .eq('status', 'active')
    .eq('contract_category', 'employment')
    .order('created_at', { ascending: false })

  if (empError) {
    logger.error('Erreur récupération contrats employé:', empError)
  }

  const employeeContracts = (empData || []).map((row) =>
    mapContractWithEmployeeFromDb(row as ContractWithEmployeeDbRow)
  )

  // Contrats aidant PCH
  const { data: cgData, error: cgError } = await supabase
    .from('contracts')
    .select(`
      *,
      caregiver_profile:profiles!caregiver_id(
        first_name,
        last_name
      )
    `)
    .eq('employer_id', employerId)
    .eq('status', 'active')
    .eq('contract_category', 'caregiver_pch')
    .order('created_at', { ascending: false })

  if (cgError) {
    logger.error('Erreur récupération contrats aidant:', cgError)
  }

  const caregiverContracts = (cgData || []).map((row) =>
    mapContractWithCaregiverFromDb(row as ContractWithCaregiverDbRow)
  )

  return [...employeeContracts, ...caregiverContracts]
}

export async function getContractsForEmployee(
  employeeId: string
): Promise<ContractWithEmployee[]> {
  const { data, error } = await supabase
    .from('contracts')
    .select(`
      *,
      employer_profile:employers!employer_id(
        profile:profiles!profile_id(
          first_name,
          last_name
        )
      )
    `)
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })

  if (error) {
    logger.error('Erreur récupération contrats employé:', error)
    return []
  }

  return (data || []).map((row) => {
    const contract = row as ContractWithEmployerDbRow
    const mapped = mapContractFromDb(contract)
    const employerProfile = contract.employer_profile?.profile
    return {
      ...mapped,
      employee: employerProfile
        ? {
            firstName: employerProfile.first_name || '',
            lastName: employerProfile.last_name || '',
          }
        : undefined,
    }
  })
}

export async function getActiveContractsCount(employerId: string): Promise<number> {
  const { count, error } = await supabase
    .from('contracts')
    .select('id', { count: 'exact', head: true })
    .eq('employer_id', employerId)
    .eq('status', 'active')

  if (error) {
    logger.error('Erreur comptage contrats:', error)
    return 0
  }

  return count || 0
}

// ============================================================
// CREATE OPERATIONS
// ============================================================

export async function createContract(
  employerId: string,
  employeeId: string,
  contractData: ContractCreateData
): Promise<Contract> {
  const { data, error } = await supabase
    .from('contracts')
    .insert({
      employer_id: employerId,
      employee_id: employeeId,
      contract_category: 'employment',
      contract_type: contractData.contractType,
      start_date: contractData.startDate.toISOString().split('T')[0],
      end_date: contractData.endDate?.toISOString().split('T')[0] || null,
      weekly_hours: contractData.weeklyHours,
      hourly_rate: contractData.hourlyRate,
      status: 'active',
    })
    .select()
    .single()

  if (error) {
    logger.error('Erreur création contrat:', error)
    if (error.code === '23505') {
      throw new Error('Un contrat actif existe déjà avec cet auxiliaire')
    }
    if (error.code === '23503') {
      throw new Error(
        'L\'auxiliaire n\'a pas encore complété son profil. ' +
        'Demandez-lui de se connecter et de remplir ses informations dans la page Profil.'
      )
    }
    throw new Error('Erreur lors de la création du contrat')
  }

  // Initialiser le solde de congés si reprise historique fournie
  if (contractData.initialMonthsWorked !== undefined && contractData.initialMonthsWorked > 0) {
    try {
      const leaveYear = getLeaveYear(new Date())
      const acquiredDays = calculateAcquiredFromMonths(contractData.initialMonthsWorked)
      await initializeLeaveBalanceWithOverride(
        data.id,
        employeeId,
        employerId,
        leaveYear,
        acquiredDays,
        contractData.initialTakenDays || 0
      )
    } catch (err) {
      logger.error('Erreur initialisation reprise congés:', err)
      // Non-bloquant : le contrat est créé même si la reprise échoue
    }
  }

  // Notifier l'auxiliaire du nouveau contrat
  try {
    const employerName = await getProfileName(employerId)
    await createContractCreatedNotification(
      employeeId,
      employerName,
      contractData.contractType
    )
  } catch (err) {
    logger.error('Erreur notification nouveau contrat:', err)
  }

  return mapContractFromDb(data as ContractDbRow)
}

export async function createCaregiverContract(
  employerId: string,
  caregiverId: string,
  contractData: CaregiverContractCreateData
): Promise<Contract> {
  const { data, error } = await supabase
    .from('contracts')
    .insert({
      employer_id: employerId,
      caregiver_id: caregiverId,
      contract_category: 'caregiver_pch',
      contract_type: 'CDI',
      start_date: contractData.startDate.toISOString().split('T')[0],
      end_date: contractData.endDate?.toISOString().split('T')[0] || null,
      weekly_hours: contractData.weeklyHours,
      hourly_rate: 0,
      pch_hourly_rate: contractData.pchHourlyRate,
      caregiver_status: contractData.caregiverStatus,
      status: 'active',
    })
    .select()
    .single()

  if (error) {
    logger.error('Erreur création contrat aidant PCH:', error)
    if (error.code === '23505') {
      throw new Error('Un contrat actif existe déjà avec cet aidant')
    }
    throw new Error('Erreur lors de la création du contrat aidant')
  }

  // Notifier l'aidant du nouveau contrat
  try {
    const employerName = await getProfileName(employerId)
    await createContractCreatedNotification(
      caregiverId,
      employerName,
      'CDI'
    )
  } catch (err) {
    logger.error('Erreur notification nouveau contrat aidant:', err)
  }

  return mapContractFromDb(data as ContractDbRow)
}

// ============================================================
// UPDATE OPERATIONS
// ============================================================

export async function updateContract(
  contractId: string,
  updates: ContractUpdateData
): Promise<void> {
  const dbUpdates: Record<string, unknown> = {}

  if (updates.weeklyHours !== undefined) {
    dbUpdates.weekly_hours = updates.weeklyHours
  }
  if (updates.hourlyRate !== undefined) {
    dbUpdates.hourly_rate = updates.hourlyRate
  }
  if (updates.pchHourlyRate !== undefined) {
    dbUpdates.pch_hourly_rate = updates.pchHourlyRate
  }
  if (updates.caregiverStatus !== undefined) {
    dbUpdates.caregiver_status = updates.caregiverStatus
  }
  if (updates.status !== undefined) {
    dbUpdates.status = updates.status
  }
  if (updates.endDate !== undefined) {
    dbUpdates.end_date = updates.endDate.toISOString().split('T')[0]
  }
  if (updates.calendarColor !== undefined) {
    dbUpdates.calendar_color = updates.calendarColor
  }

  dbUpdates.updated_at = new Date().toISOString()

  const { error } = await supabase
    .from('contracts')
    .update(dbUpdates)
    .eq('id', contractId)

  if (error) {
    logger.error('Erreur mise à jour contrat:', error)
    throw new Error('Erreur lors de la mise à jour du contrat')
  }
}

// ============================================================
// STATUS MANAGEMENT
// ============================================================

/**
 * Termine un contrat (soft delete)
 */
export async function terminateContract(
  contractId: string,
  endDate: Date = new Date()
): Promise<void> {
  // Récupérer les infos du contrat avant terminaison pour la notification
  let employeeId: string | null = null
  let employerName = 'Utilisateur'

  try {
    const { data: contract } = await supabase
      .from('contracts')
      .select('employee_id, employer_id')
      .eq('id', contractId)
      .single()

    if (contract) {
      employeeId = contract.employee_id
      employerName = await getProfileName(contract.employer_id)
    }
  } catch {
    // Fallback silencieux
  }

  await updateContract(contractId, {
    status: 'terminated',
    endDate,
  })

  // Notifier l'auxiliaire de la fin de contrat
  if (employeeId) {
    try {
      await createContractTerminatedNotification(employeeId, employerName)
    } catch (err) {
      logger.error('Erreur notification fin contrat:', err)
    }
  }
}

/**
 * Suspend un contrat temporairement
 */
export async function suspendContract(contractId: string): Promise<void> {
  const { data: contract } = await supabase
    .from('contracts')
    .select('status')
    .eq('id', contractId)
    .single()

  if (contract?.status !== 'active') {
    throw new Error('Seul un contrat actif peut être suspendu')
  }

  await updateContract(contractId, { status: 'suspended' })
}

/**
 * Réactive un contrat suspendu
 */
export async function resumeContract(contractId: string): Promise<void> {
  const { data: contract } = await supabase
    .from('contracts')
    .select('status')
    .eq('id', contractId)
    .single()

  if (contract?.status !== 'suspended') {
    throw new Error('Seul un contrat suspendu peut être réactivé')
  }

  await updateContract(contractId, { status: 'active' })
}

// ============================================================
// SEARCH
// ============================================================

/**
 * Recherche un auxiliaire par email pour l'ajouter
 */
export async function searchEmployeeByEmail(
  email: string
): Promise<{ id: string; firstName: string; lastName: string } | null> {
  // RPC : la RLS profiles ne laisse plus lire les comptes hors équipe (mig 003)
  const { data, error } = await supabase
    .rpc('find_profile_by_email', { p_email: email.toLowerCase().trim(), p_role: 'employee' })
    .maybeSingle<{ id: string; first_name: string; last_name: string }>()

  if (error || !data) {
    return null
  }

  return {
    id: data.id,
    firstName: data.first_name,
    lastName: data.last_name,
  }
}

/** Appelle l'Edge Function `invite-employee` et remonte son message d'erreur */
async function invokeInviteEmployee<T>(body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()

  if (!session?.access_token) {
    throw new Error('Session expirée. Veuillez vous reconnecter.')
  }

  const response = await supabase.functions.invoke('invite-employee', {
    body,
    headers: { Authorization: `Bearer ${session.access_token}` },
  })

  if (response.error) {
    throw new Error(await getEdgeFunctionError(response.error, "Erreur lors de l'invitation"))
  }
  const result = response.data as (T & { error?: string }) | null
  if (!result || result.error) {
    throw new Error(result?.error || "Erreur lors de l'invitation")
  }
  return result
}

/**
 * Crée le compte d'un auxiliaire (email et/ou téléphone) via Edge Function.
 * Avec `sendInvite` et un email, l'invitation part tout de suite ; sinon le
 * compte reste en attente mais l'auxiliaire peut déjà être planifié.
 */
export async function createEmployeeAccount(params: {
  employerId: string
  firstName: string
  lastName: string
  email?: string
  phone?: string
  sendInvite: boolean
}): Promise<{ userId: string; invited: boolean }> {
  const result = await invokeInviteEmployee<{ userId?: string; invited?: boolean }>({
    action: 'create',
    ...params,
  })
  if (!result.userId) {
    throw new Error("Erreur inattendue: aucun identifiant utilisateur retourné")
  }
  return { userId: result.userId, invited: !!result.invited }
}

/**
 * Invite un auxiliaire déjà créé mais jamais connecté : par email, ou en
 * renvoyant un lien d'invitation que l'employeur partage lui-même.
 * `none` corrige seulement son email (l'ancienne invitation est annulée).
 */
export async function sendEmployeeInvitation(params: {
  employerId: string
  employeeId: string
  delivery: 'email' | 'link' | 'none'
  email?: string
}): Promise<{ link?: string }> {
  const result = await invokeInviteEmployee<{ link?: string }>({ action: 'invite', ...params })
  return { link: result.link }
}

/**
 * Retourne l'id de l'employeur associé à un employé via son contrat actif.
 * Utilisé par `useEmployerResolution` pour les utilisateurs de rôle `employee`.
 *
 * @returns L'`employer_id` du contrat actif, ou `null` si aucun contrat trouvé.
 */
export async function getActiveEmployerIdForEmployee(
  employeeId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('contracts')
    .select('employer_id')
    .eq('employee_id', employeeId)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (error) {
    logger.error('Erreur résolution employeur (contrat actif):', error)
    return null
  }

  return data?.employer_id ?? null
}

export async function hasActiveContract(
  employerId: string,
  employeeId: string
): Promise<boolean> {
  // Boolean check : on s'arrête à la première ligne trouvée plutôt que de
  // faire un COUNT(*) qui scanne toute la table.
  const { data, error } = await supabase
    .from('contracts')
    .select('id')
    .eq('employer_id', employerId)
    .eq('employee_id', employeeId)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (error) {
    logger.error('Erreur vérification contrat:', error)
    return false
  }

  return data !== null
}

export async function getActiveCaregiverContract(
  employerId: string,
  caregiverId: string
): Promise<Contract | null> {
  const { data, error } = await supabase
    .from('contracts')
    .select('id, employer_id, employee_id, caregiver_id, contract_category, contract_type, start_date, end_date, weekly_hours, hourly_rate, pas_rate, pch_hourly_rate, caregiver_status, status, created_at, updated_at')
    .eq('employer_id', employerId)
    .eq('caregiver_id', caregiverId)
    .eq('status', 'active')
    .maybeSingle()

  if (error) {
    logger.error('Erreur récupération contrat aidant:', error)
    return null
  }

  return data ? mapContractFromDb(data as ContractDbRow) : null
}

// ============================================================
// MAPPING FUNCTIONS
// ============================================================

function mapContractFromDb(data: ContractDbRow): Contract {
  return {
    id: data.id,
    employerId: data.employer_id,
    employeeId: data.employee_id ?? undefined,
    caregiverId: data.caregiver_id ?? undefined,
    contractCategory: data.contract_category,
    contractType: data.contract_type,
    startDate: new Date(data.start_date),
    endDate: data.end_date ? new Date(data.end_date) : undefined,
    weeklyHours: data.weekly_hours,
    hourlyRate: data.hourly_rate,
    pasRate: data.pas_rate ?? 0,
    pchHourlyRate: data.pch_hourly_rate ?? undefined,
    caregiverStatus: data.caregiver_status ?? undefined,
    status: data.status,
    calendarColor: data.calendar_color ?? undefined,
    createdAt: new Date(data.created_at),
    updatedAt: new Date(data.updated_at),
  }
}

function mapContractWithEmployeeFromDb(data: ContractWithEmployeeDbRow): ContractWithEmployee {
  return {
    ...mapContractFromDb(data),
    employee: data.employee_profile?.profile
      ? {
          firstName: data.employee_profile.profile.first_name || '',
          lastName: data.employee_profile.profile.last_name || '',
        }
      : undefined,
  }
}

function mapContractWithCaregiverFromDb(data: ContractWithCaregiverDbRow): ContractWithEmployee {
  return {
    ...mapContractFromDb(data),
    caregiver: data.caregiver_profile
      ? {
          firstName: data.caregiver_profile.first_name || '',
          lastName: data.caregiver_profile.last_name || '',
        }
      : undefined,
  }
}
