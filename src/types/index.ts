// Types de base pour Unilien

import { PCH_TARIFFS_2026, type PchType, type PchAllocation } from '@/lib/pch/pchTariffs'
export type { PchType, PchAllocation }

// Rôles utilisateur
export type UserRole = 'employer' | 'employee' | 'caregiver'

// Profil utilisateur
export interface Profile {
  id: string
  role: UserRole
  firstName: string
  lastName: string
  email: string
  phone?: string
  avatarUrl?: string
  accessibilitySettings: AccessibilitySettings
  accountPending?: boolean  // salarié ajouté par l'employeur, jamais connecté
  createdAt: Date
  updatedAt: Date
}

// Paramètres d'accessibilité
export interface AccessibilitySettings {
  highContrast: boolean
  largeText: boolean         // active le texte agrandi
  textScale: number          // 80–130, taille choisie quand largeText = true
  reducedMotion: boolean
  screenReaderOptimized: boolean
  voiceControlEnabled: boolean
}

// Employeur
export interface Employer {
  profileId: string
  address: Address
  handicapType?: string
  handicapName?: string
  specificNeeds?: string
  cesuNumber?: string
  pchBeneficiary: boolean
  pchMonthlyAmount?: number
  pchAllocations?: PchAllocation[]  // Heures allouées par dispositif PCH (plusieurs possibles)
  pchMonthlyHours?: number  // Total des heures allouées (h/mois), dérivé de pchAllocations
  emergencyContacts: EmergencyContact[]
}

// Permis de conduire
export interface DriversLicense {
  hasLicense: boolean
  licenseType?: 'B' | 'A' | 'C' | 'D' | 'BE' | 'other'
  hasVehicle: boolean
}

// Auxiliaire de vie
export interface Employee {
  profileId: string
  qualifications: string[]
  languages: string[]
  maxDistanceKm?: number
  availabilityTemplate: AvailabilityTemplate
  driversLicense?: DriversLicense
  address?: Address
  dateOfBirth?: string
  socialSecurityNumber?: string
  iban?: string
  emergencyContacts?: EmergencyContact[]
}

// Types de relation aidant
export type CaregiverRelationship =
  | 'parent'
  | 'child'
  | 'spouse'
  | 'sibling'
  | 'grandparent'
  | 'grandchild'
  | 'friend'
  | 'neighbor'
  | 'legal_guardian'
  | 'curator'
  | 'other'

// Statut juridique aidant
export type CaregiverLegalStatus =
  | 'none'
  | 'tutor'
  | 'curator'
  | 'safeguard_justice'
  | 'family_caregiver'

// Aidant familial
export interface Caregiver {
  profileId: string
  employerId: string
  permissions: CaregiverPermissions
  permissionsLocked?: boolean // true si tuteur/curateur - permissions non modifiables
  relationship?: CaregiverRelationship
  relationshipDetails?: string
  legalStatus?: CaregiverLegalStatus
  address?: Address
  emergencyPhone?: string
  availabilityHours?: string
  canReplaceEmployer?: boolean
  createdAt: Date
}

// Permissions aidant
export interface CaregiverPermissions {
  canViewPlanning: boolean
  canEditPlanning: boolean
  canViewLiaison: boolean
  canWriteLiaison: boolean
  canManageTeam: boolean
  canExportData: boolean
}

// Adresse
export interface Address {
  street: string
  city: string
  postalCode: string
  country: string
  coordinates?: {
    lat: number
    lng: number
  }
}

// Contact d'urgence
export interface EmergencyContact {
  name: string
  phone: string
  relationship: string
}

// Modèle de disponibilité
export interface AvailabilityTemplate {
  monday: TimeSlot[]
  tuesday: TimeSlot[]
  wednesday: TimeSlot[]
  thursday: TimeSlot[]
  friday: TimeSlot[]
  saturday: TimeSlot[]
  sunday: TimeSlot[]
}

export interface TimeSlot {
  startTime: string // "09:00"
  endTime: string // "17:00"
}

// Catégorie contrat
export type ContractCategory = 'employment' | 'caregiver_pch'
export type CaregiverContractStatus = 'active' | 'full_time' | 'voluntary'

// Taux PCH CNSA — dérivés de PCH_TARIFFS_2026 (source unique des tarifs)
// active = aidant familial dédommagé (50% SMIC net)
// full_time = aidant ayant cessé son activité (75% SMIC net)
export const PCH_RATES = {
  active: PCH_TARIFFS_2026.aidantFamilial,
  full_time: PCH_TARIFFS_2026.aidantFamilialCessation,
} as const

// Contrat
export interface Contract {
  id: string
  employerId: string
  employeeId?: string
  caregiverId?: string
  contractCategory: ContractCategory
  contractType: 'CDI' | 'CDD'
  startDate: Date
  endDate?: Date
  weeklyHours: number
  hourlyRate: number
  pasRate: number
  pchHourlyRate?: number
  caregiverStatus?: CaregiverContractStatus
  status: 'active' | 'terminated' | 'suspended'
  /** Couleur de l'auxiliaire sur le calendrier (palette Chakra, cf. CALENDAR_COLORS) */
  calendarColor?: string
  createdAt: Date
  updatedAt: Date
}

// Type d'intervention (Convention Collective IDCC 3239)
export type ShiftType = 'effective' | 'presence_day' | 'presence_night' | 'guard_24h'

// Segment d'une Garde 24h libre (N segments)
export interface GuardSegment {
  startTime: string   // "HH:mm" — début du segment
  type: 'effective' | 'presence_day' | 'presence_night'
  breakMinutes?: number   // minutes de pause, seulement pour type='effective'
}

// Intervention (Shift)
export interface Shift {
  id: string
  contractId: string
  employeeId?: string // Disponible quand le shift est chargé avec JOIN contract
  employeeName?: string // Disponible quand le shift est chargé avec JOIN contract+profile
  employeeAvatarUrl?: string // Avatar de l'employé (JOIN contract+profile)
  employeeColor?: string // Couleur calendrier du contrat (JOIN contract, employeur)
  date: Date
  startTime: string
  endTime: string
  breakDuration: number // minutes — pour guard_24h : somme des breakMinutes des segments effectifs
  tasks: string[]
  notes?: string
  hasNightAction?: boolean // true = acte de nuit (majoration 20%), false/undefined = présence seule
  shiftType: ShiftType // Type d'intervention (défaut: 'effective')
  nightInterventionsCount?: number // Nombre d'interventions pendant présence nuit
  isRequalified: boolean // Requalifié en travail effectif si >= 4 interventions nuit
  effectiveHours?: number // Heures effectives après conversion (2/3 pour présence jour)
  guardSegments?: GuardSegment[] // Garde 24h : N segments libres [{startTime, type, breakMinutes?}]
  status: 'planned' | 'completed' | 'cancelled' | 'absent'
  computedPay: ComputedPay
  validatedByEmployer: boolean
  validatedByEmployee: boolean
  lateEntry?: boolean
  replacesShiftId?: string // Remplacement d'absence : intervention annulée couverte
  createdAt: Date
  updatedAt: Date
}

// Calcul de paie
export interface ComputedPay {
  basePay: number
  sundayMajoration: number
  holidayMajoration: number
  nightMajoration: number
  overtimeMajoration: number
  presenceResponsiblePay: number // Heures converties (2/3) × taux horaire (présence jour)
  nightPresenceAllowance: number // Indemnité forfaitaire nuit (>= 1/4 du taux horaire)
  totalPay: number
}

// Entrée cahier de liaison
export interface LogEntry {
  id: string
  employerId: string
  authorId: string
  authorRole: UserRole
  type: 'info' | 'alert' | 'incident' | 'instruction'
  importance: 'normal' | 'urgent'
  content: string
  audioUrl?: string
  attachments: Attachment[]
  recipientId?: string
  readBy: string[]
  createdAt: Date
  updatedAt: Date
}

// Pièce jointe
export interface Attachment {
  id: string
  url: string
  type: 'image' | 'document' | 'audio'
  name: string
  size: number
}

// Absence
export type AbsenceType = 'sick' | 'vacation' | 'family_event' | 'training' | 'unavailable' | 'emergency'

export interface Absence {
  id: string
  employeeId: string
  absenceType: AbsenceType
  startDate: Date
  endDate: Date
  reason?: string
  justificationUrl?: string
  status: 'pending' | 'approved' | 'rejected'
  businessDaysCount?: number
  justificationDueDate?: Date
  familyEventType?: FamilyEventType
  leaveYear?: string
  createdAt: Date
}

// Types d'événements familiaux (IDCC 3239)
export type FamilyEventType =
  | 'marriage'
  | 'pacs'
  | 'birth'
  | 'adoption'
  | 'death_spouse'
  | 'death_parent'
  | 'death_child'
  | 'death_sibling'
  | 'death_in_law'
  | 'child_marriage'
  | 'disability_announcement'

// Solde de congés
export interface LeaveBalance {
  id: string
  employeeId: string
  employerId: string
  contractId: string
  leaveYear: string
  acquiredDays: number
  takenDays: number
  adjustmentDays: number
  remainingDays: number
  isManualInit: boolean
}

// Types de notification
export type NotificationType =
  | 'compliance_critical'      // Violation critique de conformité
  | 'compliance_warning'       // Avertissement de conformité (approche seuil)
  | 'compliance_resolved'      // Violation résolue
  | 'shift_created'           // Nouvelle intervention créée
  | 'shift_cancelled'         // Intervention annulée
  | 'shift_reminder'          // Rappel intervention à venir
  | 'message_received'        // Nouveau message liaison
  | 'team_member_added'       // Nouvel aidant ajouté à l'équipe
  | 'team_member_removed'     // Aidant retiré de l'équipe
  | 'contract_created'        // Nouveau contrat créé
  | 'contract_terminated'     // Contrat terminé
  | 'logbook_urgent'          // Entrée urgente au cahier de liaison
  | 'logbook_entry_directed'  // Entrée cahier destinée à un membre spécifique
  | 'permissions_updated'     // Permissions aidant modifiées
  | 'shift_modified'          // Intervention modifiée (horaire/date)
  | 'absence_requested'       // Demande d'absence reçue
  | 'absence_resolved'        // Absence approuvée ou refusée
  | 'system'                  // Notification système

// Priorité de notification
export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent'

// Notification
export interface Notification {
  id: string
  userId: string
  type: NotificationType
  priority: NotificationPriority
  title: string
  message: string
  data: NotificationData
  actionUrl?: string
  isRead: boolean
  isDismissed: boolean
  createdAt: Date
  readAt?: Date
  expiresAt?: Date
}

// Données structurées de notification
export interface NotificationData {
  // Compliance-related
  employeeId?: string
  employeeName?: string
  violationType?: string
  currentValue?: number
  threshold?: number
  affectedDate?: string
  shiftId?: string
  // Message-related
  senderId?: string
  senderName?: string
  messagePreview?: string
  // Generic
  [key: string]: unknown
}

// Préférences de notification utilisateur
export interface NotificationPreferences {
  emailEnabled: boolean
  pushEnabled: boolean
  complianceAlerts: boolean
  shiftReminders: boolean
  messageNotifications: boolean
  reminderHoursBefore: number
}

// Résultat validation conformité
export interface ComplianceResult {
  valid: boolean
  errors: ComplianceError[]
  warnings: ComplianceWarning[]
}

export interface ComplianceError {
  code: string
  message: string
  rule: string
  blocking: boolean
}

export interface ComplianceWarning {
  code: string
  message: string
  rule: string
}

// Conversation (fil d'équipe ou privée)
export interface Conversation {
  id: string
  employerId: string
  type: 'team' | 'private'
  participantIds: string[]
  createdAt: Date
  updatedAt: Date
  // computed au fetch
  otherParticipant?: {
    id: string
    firstName: string
    lastName: string
    avatarUrl?: string
  }
  lastMessage?: string
  unreadCount: number
}

// Message de liaison (chat en temps réel)
export interface LiaisonMessage {
  id: string
  employerId: string
  conversationId: string
  senderId: string
  senderRole: UserRole
  content: string
  audioUrl?: string
  attachments: Attachment[]
  isEdited: boolean
  readBy: string[]
  createdAt: Date
  updatedAt: Date
}

export interface LiaisonMessageWithSender extends LiaisonMessage {
  sender?: {
    firstName: string
    lastName: string
    avatarUrl?: string
  }
}

// ── Bulletin de paie (historique) ────────────────────────────────────────────

export interface Payslip {
  id: string
  employerId: string
  employeeId: string
  contractId: string
  year: number
  month: number
  periodLabel: string | null
  grossPay: number | null
  netPay: number | null
  totalHours: number | null
  pasRate: number
  isExemptPatronalSS: boolean
  storagePath: string | null
  storageUrl: string | null
  generatedAt: Date
  createdAt: Date
}

// ── Déclaration CESU (historique persisté) ───────────────────────────────────

export interface CesuDeclarationRecord {
  id: string
  employerId: string
  year: number
  month: number
  periodLabel: string
  totalEmployees: number
  totalHours: number
  totalGrossPay: number
  declarationData: import('@/lib/export/types').MonthlyDeclarationData
  storagePath: string | null
  generatedAt: Date
  createdAt: Date
}

// État authentification
export interface AuthState {
  user: Profile | null
  isLoading: boolean
  isAuthenticated: boolean
  error: string | null
}
